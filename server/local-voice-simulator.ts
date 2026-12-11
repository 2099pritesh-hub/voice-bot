import type { PrismaClient } from "@prisma/client";
import type { AppServices } from "./app";
import { pcm16ToWavBuffer } from "./lib/audio";
import { encryptJson, hashValue, normalizePhoneNumber } from "./lib/crypto";
import { enrichLeadQualification } from "./lib/lead-qualification";
import type {
  ActiveCallState,
  AppConfig,
  AppointmentCapture,
  ConversationMessage,
  LeadCapture,
  MessageCapture,
  OutboundCallContext,
  ToolCallRequest,
  ToolExecutionResult,
  TranscriptTurn
} from "./lib/types";

interface PersistenceEvent {
  timestamp: string;
  label: string;
  details: string;
  status: "memory" | "database";
}

export interface SimulatorSessionSnapshot {
  sessionId: string;
  callState: {
    direction: string;
    callType?: string;
    status: string;
    outcome?: string;
    summary?: string;
    afterHours: boolean;
    endedAt?: string;
  };
  transcript: TranscriptTurn[];
  lead: LeadCapture;
  appointment?: AppointmentCapture;
  message?: MessageCapture;
  persistenceMode: "database" | "memory";
  persistenceEvents: PersistenceEvent[];
}

export interface SimulatorStartPayload {
  callType: OutboundCallContext["callType"];
  phoneNumber: string;
  recipientTimezone: string;
  context: Record<string, unknown>;
}

interface SynthesizedAudioResult {
  audioBase64: string;
  audioWarning?: string;
}

export interface SimulatorSessionInternal {
  callSid: string;
  dbCallId?: string;
  status: "in_progress" | "completed" | "transferred";
  endedAt?: string;
  state: ActiveCallState;
  outboundContext: OutboundCallContext;
  persistenceMode: "database" | "memory";
  persistenceEvents: PersistenceEvent[];
}

function nowIso(): string {
  return new Date().toISOString();
}

function formatIsoForSpeech(isoValue: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: timezone
    }).format(new Date(isoValue));
  } catch {
    return isoValue;
  }
}

export class LocalVoiceSimulator {
  constructor(
    private readonly config: AppConfig,
    private readonly services: AppServices,
    private readonly prisma: PrismaClient
  ) {}

  createInitialState(payload: SimulatorStartPayload): SimulatorSessionInternal {
    const callSid = `SIM-${Date.now()}`;
    return {
      callSid,
      status: "in_progress",
      outboundContext: {
        callType: payload.callType,
        phoneNumber: normalizePhoneNumber(payload.phoneNumber),
        recipientTimezone: payload.recipientTimezone,
        context: payload.context
      },
      persistenceMode: "database",
      persistenceEvents: [],
      state: {
        callSid,
        direction: "outbound",
        callType: payload.callType,
        transcript: [],
        history: [],
        lead: {
          phone: normalizePhoneNumber(payload.phoneNumber)
        },
        botSpeaking: false,
        callerInterrupted: false,
        afterHours: false,
        shouldEndCall: false,
        shouldTransfer: false
      }
    };
  }

  async startSession(sessionId: string, session: SimulatorSessionInternal): Promise<{
    text: string;
    audioBase64: string;
    audioWarning?: string;
    snapshot: SimulatorSessionSnapshot;
  }> {
    await this.ensureCallRecord(session);
    const opening = this.buildOpeningLine(session);

    session.state.history.push({
      role: "assistant",
      content: opening
    });
    this.pushTranscript(session, "assistant", opening);
    const audio = await this.synthesizeSpeechBase64(opening);

    return {
      text: opening,
      audioBase64: audio.audioBase64,
      audioWarning: audio.audioWarning,
      snapshot: this.buildSnapshot(sessionId, session)
    };
  }

  async handleTranscriptTurn(
    sessionId: string,
    session: SimulatorSessionInternal,
    userText: string
  ): Promise<{
    text: string;
    audioBase64: string;
    audioWarning?: string;
    snapshot: SimulatorSessionSnapshot;
  }> {
    if (session.status !== "in_progress") {
      throw new Error("This simulator session has already ended. Start a new demo call to continue.");
    }

    session.state.history.push({
      role: "user",
      content: userText
    });
    this.pushTranscript(session, "caller", userText);
    await this.persistCallTranscript(session);

    let assistantText = "";
    for await (const event of this.services.conversationEngine.runTurn({
      state: session.state,
      outboundContext: session.outboundContext,
      executeTool: async (toolCall) => this.executeTool(session, toolCall)
    })) {
      if (event.type === "text-delta" && event.text) {
        assistantText += event.text;
      }
    }

    const trimmedAssistantText = assistantText.trim();
    if (trimmedAssistantText) {
      this.pushTranscript(session, "assistant", trimmedAssistantText);
    }

    const audioPromise: Promise<SynthesizedAudioResult> = trimmedAssistantText
      ? this.synthesizeSpeechBase64(trimmedAssistantText)
      : Promise.resolve({ audioBase64: "" });
    const persistencePromise = (async () => {
      if ((session.state.shouldEndCall || session.state.shouldTransfer) && !session.state.summary) {
        session.state.summary = this.buildFallbackSummary(session);
      }

      if (session.state.shouldTransfer || session.state.shouldEndCall) {
        await this.finalizeSession(session);
      }

      await this.persistCallTranscript(session);
    })();
    const [audio] = await Promise.all([audioPromise, persistencePromise]);

    return {
      text: trimmedAssistantText,
      audioBase64: audio.audioBase64,
      audioWarning: audio.audioWarning,
      snapshot: this.buildSnapshot(sessionId, session)
    };
  }

  private buildOpeningLine(session: SimulatorSessionInternal): string {
    const callType = session.state.callType;
    const contactName = this.readContextString(session, "contactName") || this.readContextString(session, "name");
    const service = this.readContextString(session, "service");
    const appointmentIso = this.readContextString(session, "appointmentIso");

    switch (callType) {
      case "consultation_reminder":
        return `Hi${contactName ? ` ${contactName}` : ""}, this is ${this.config.persona.botName}, the AI assistant for ${this.config.persona.agencyName}. I'm calling with a quick reminder about your upcoming consultation${appointmentIso ? ` on ${formatIsoForSpeech(appointmentIso, session.outboundContext.recipientTimezone || this.config.appTimezone)}` : ""}.`;
      case "review_request":
        return `Hi${contactName ? ` ${contactName}` : ""}, this is ${this.config.persona.botName}, the AI assistant for ${this.config.persona.agencyName}. I'm following up to ask about your recent experience with us${service ? ` on the ${service} work` : ""}.`;
      case "re_engagement":
        return `Hi${contactName ? ` ${contactName}` : ""}, this is ${this.config.persona.botName}, the AI assistant for ${this.config.persona.agencyName}. I'm checking in to see whether you'd like to revisit your marketing plans${service ? ` around ${service}` : ""}.`;
      default:
        return `Hi${contactName ? ` ${contactName}` : ""}, this is ${this.config.persona.botName}, the AI assistant for ${this.config.persona.agencyName}. I'm following up on your recent interest${service ? ` in ${service}` : " in our services"}.`;
    }
  }

  private readContextString(session: SimulatorSessionInternal, key: string): string | undefined {
    const value = session.outboundContext.context[key];
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
  }

  private async synthesizeSpeechBase64(text: string): Promise<SynthesizedAudioResult> {
    try {
      const frames: Buffer[] = [];
      await this.services.ttsService.synthesize(text, async (frame) => {
        frames.push(frame);
      });
      const wav = pcm16ToWavBuffer(Buffer.concat(frames));
      return {
        audioBase64: wav.toString("base64")
      };
    } catch (error) {
      return {
        audioBase64: "",
        audioWarning: error instanceof Error ? error.message : "Speech synthesis is unavailable."
      };
    }
  }

  private pushTranscript(session: SimulatorSessionInternal, speaker: TranscriptTurn["speaker"], text: string): void {
    session.state.transcript.push({
      speaker,
      text,
      timestamp: nowIso()
    });
  }

  private recordPersistenceEvent(
    session: SimulatorSessionInternal,
    label: string,
    details: string,
    status: "memory" | "database"
  ): void {
    session.persistenceEvents.unshift({
      timestamp: nowIso(),
      label,
      details,
      status
    });
    session.persistenceEvents = session.persistenceEvents.slice(0, 12);
  }

  private async ensureCallRecord(session: SimulatorSessionInternal): Promise<void> {
    try {
      const record = await this.prisma.call.upsert({
        where: { sid: session.callSid },
        update: {
          direction: session.state.direction,
          status: "in_progress"
        },
        create: {
          sid: session.callSid,
          direction: session.state.direction,
          fromNumberHash: hashValue(session.outboundContext.phoneNumber),
          toNumberHash: hashValue(this.config.exotelCallerId),
          status: "in_progress",
          startedAt: new Date()
        }
      });
      session.dbCallId = record.id;
      this.recordPersistenceEvent(session, "Call session", "Created simulator call record.", "database");
    } catch {
      session.persistenceMode = "memory";
      this.recordPersistenceEvent(session, "Call session", "Database unavailable, using in-memory simulator state.", "memory");
    }
  }

  private async persistCallTranscript(session: SimulatorSessionInternal): Promise<void> {
    if (!session.dbCallId) {
      return;
    }

    try {
      const encryptedTranscript = encryptJson(session.state.transcript, this.config.dataEncryptionKey);
      await this.prisma.call.update({
        where: { id: session.dbCallId },
        data: {
          outcome: session.state.outcome,
          summary: session.state.summary,
          transcriptCiphertext: encryptedTranscript.ciphertext,
          transcriptIv: encryptedTranscript.iv
        }
      });
      this.recordPersistenceEvent(session, "Transcript", "Updated transcript snapshot in database.", "database");
    } catch {
      session.persistenceMode = "memory";
      this.recordPersistenceEvent(session, "Transcript", "Could not persist transcript, continuing in memory.", "memory");
    }
  }

  private async executeTool(session: SimulatorSessionInternal, toolCall: ToolCallRequest): Promise<ToolExecutionResult> {
    const args = JSON.parse(toolCall.argumentsJson || "{}") as Record<string, any>;

    switch (toolCall.name) {
      case "check_availability": {
        const start = new Date(args.date_range?.start ?? Date.now());
        const slots = Array.from({ length: 3 }, (_, index) => {
          const slot = new Date(start.getTime() + index * 60 * 60 * 1000);
          return slot.toISOString();
        });
        const result = `Available slots: ${slots.join(", ")}`;
        session.state.lastToolResult = result;
        this.recordPersistenceEvent(session, "Availability", "Generated simulator consultation slots.", "memory");
        return { name: toolCall.name, result };
      }
      case "book_consultation": {
        const appointment: AppointmentCapture = {
          name: String(args.name),
          phone: normalizePhoneNumber(String(args.phone)),
          email: String(args.email),
          slot: String(args.slot),
          timezone: String(args.timezone),
          notes: typeof args.notes === "string" ? args.notes : undefined
        };

        session.state.lead = this.mergeLeadCapture(session.state.lead, {
          name: appointment.name,
          phone: appointment.phone,
          email: appointment.email,
          notes: appointment.notes
        });
        await this.persistLead(session, session.state.lead);
        session.state.appointment = appointment;
        session.state.outcome = "booked";
        await this.persistAppointment(session, appointment);
        const result = `Consultation booked for ${appointment.slot}.`;
        session.state.lastToolResult = result;
        return { name: toolCall.name, result };
      }
      case "log_lead": {
        const lead = this.mergeLeadCapture(session.state.lead, args);
        session.state.lead = lead;
        session.state.outcome = session.state.outcome ?? (lead.qualified ? "lead_qualified" : "lead_captured");
        await this.persistLead(session, lead);
        const result = "Lead details were saved.";
        session.state.lastToolResult = result;
        return { name: toolCall.name, result };
      }
      case "take_message": {
        const message: MessageCapture = {
          name: typeof args.name === "string" ? args.name : undefined,
          callbackNumber: normalizePhoneNumber(String(args.callback_number)),
          reason: String(args.reason),
          urgency: String(args.urgency)
        };
        session.state.message = message;
        session.state.outcome = session.state.outcome ?? "callback_requested";
        await this.persistMessage(session, message);
        const result = "The message was saved for the team.";
        session.state.lastToolResult = result;
        return { name: toolCall.name, result };
      }
      case "transfer_call": {
        session.state.shouldTransfer = true;
        session.state.outcome = "transferred";
        session.state.summary = String(args.reason ?? "Requested human transfer.");
        this.recordPersistenceEvent(session, "Transfer", "Marked this simulator call for human transfer.", "memory");
        return { name: toolCall.name, result: "The call is marked for transfer." };
      }
      case "end_call": {
        session.state.shouldEndCall = true;
        session.state.summary = String(args.summary ?? "Call completed.");
        session.state.outcome = session.state.outcome ?? "completed";
        this.recordPersistenceEvent(session, "Call end", "Marked this simulator call as complete.", "memory");
        return { name: toolCall.name, result: "The call can be wrapped up now." };
      }
      default:
        return { name: toolCall.name, result: "Unknown tool." };
    }
  }

  private mergeLeadCapture(existing: LeadCapture, args: Record<string, any>): LeadCapture {
    return enrichLeadQualification({
      ...existing,
      name: typeof args.name === "string" ? args.name : existing.name,
      phone: typeof args.phone === "string" ? normalizePhoneNumber(args.phone) : existing.phone,
      email: typeof args.email === "string" ? args.email : existing.email,
      company: typeof args.company === "string" ? args.company : existing.company,
      industry: typeof args.industry === "string" ? args.industry : existing.industry,
      businessType: typeof args.business_type === "string" ? args.business_type : existing.businessType,
      city: typeof args.city === "string" ? args.city : existing.city,
      website: typeof args.website === "string" ? args.website : existing.website,
      currentMarketingChannels: Array.isArray(args.current_marketing_channels)
        ? args.current_marketing_channels.map(String)
        : existing.currentMarketingChannels,
      mainChallenge: typeof args.main_challenge === "string" ? args.main_challenge : existing.mainChallenge,
      businessGoals: typeof args.business_goals === "string" ? args.business_goals : existing.businessGoals,
      monthlyCustomers:
        typeof args.monthly_customers === "string" ? args.monthly_customers : existing.monthlyCustomers,
      teamSize: typeof args.team_size === "string" ? args.team_size : existing.teamSize,
      revenueRange: typeof args.revenue_range === "string" ? args.revenue_range : existing.revenueRange,
      hasAgency: typeof args.has_agency === "boolean" ? args.has_agency : existing.hasAgency,
      agencyProblems: typeof args.agency_problems === "string" ? args.agency_problems : existing.agencyProblems,
      servicesOfInterest: Array.isArray(args.services_of_interest)
        ? args.services_of_interest.map(String)
        : existing.servicesOfInterest,
      timeline: typeof args.timeline === "string" ? args.timeline : existing.timeline,
      budgetRange: typeof args.budget_range === "string" ? args.budget_range : existing.budgetRange,
      isDecisionMaker:
        typeof args.decision_maker_status === "boolean" ? args.decision_maker_status : existing.isDecisionMaker,
      decisionMakerName:
        typeof args.decision_maker_name === "string" ? args.decision_maker_name : existing.decisionMakerName,
      notes: typeof args.notes === "string" ? args.notes : existing.notes
    });
  }

  private buildFallbackSummary(session: SimulatorSessionInternal): string {
    if (session.state.appointment) {
      return `Booked a consultation for ${session.state.appointment.name} at ${session.state.appointment.slot}.`;
    }

    if (session.state.message) {
      return `Captured a ${session.state.message.urgency} message from ${session.state.message.name ?? "the caller"} about ${session.state.message.reason}.`;
    }

    if (session.state.lead.name || session.state.lead.company || session.state.lead.mainChallenge) {
      return `Qualified ${session.state.lead.name ?? "a prospect"}${session.state.lead.company ? ` from ${session.state.lead.company}` : ""}${session.state.lead.mainChallenge ? ` about ${session.state.lead.mainChallenge}` : ""}.`;
    }

    return "Completed the call and captured the caller's next step.";
  }

  private async finalizeSession(session: SimulatorSessionInternal): Promise<void> {
    if (session.status !== "in_progress") {
      return;
    }

    session.status = session.state.shouldTransfer ? "transferred" : "completed";
    session.endedAt = nowIso();

    if (!session.state.outcome) {
      session.state.outcome = session.state.shouldTransfer ? "transferred" : "completed";
    }

    if (!session.state.summary) {
      session.state.summary = this.buildFallbackSummary(session);
    }

    if (!session.dbCallId) {
      this.recordPersistenceEvent(session, "Call end", "Closed simulator call in memory.", "memory");
      return;
    }

    try {
      const encryptedTranscript = encryptJson(session.state.transcript, this.config.dataEncryptionKey);
      await this.prisma.call.update({
        where: { id: session.dbCallId },
        data: {
          status: session.status,
          outcome: session.state.outcome,
          summary: session.state.summary,
          transcriptCiphertext: encryptedTranscript.ciphertext,
          transcriptIv: encryptedTranscript.iv,
          endedAt: new Date(session.endedAt)
        }
      });
      this.recordPersistenceEvent(session, "Call end", "Persisted final simulator call outcome.", "database");
    } catch {
      session.persistenceMode = "memory";
      this.recordPersistenceEvent(session, "Call end", "Could not persist final call status, continuing in memory.", "memory");
    }
  }

  private async persistLead(session: SimulatorSessionInternal, lead: LeadCapture): Promise<void> {
    if (!session.dbCallId || !lead.phone) {
      this.recordPersistenceEvent(session, "Lead", "Updated simulator lead fields in memory.", "memory");
      return;
    }

    try {
      const encrypted = encryptJson(lead, this.config.dataEncryptionKey);
      await this.prisma.lead.upsert({
        where: { callId: session.dbCallId },
        update: {
          phoneHash: hashValue(lead.phone),
          emailHash: lead.email ? hashValue(lead.email) : null,
          contactCiphertext: encrypted.ciphertext,
          contactIv: encrypted.iv,
          industry: lead.industry,
          mainChallenge: lead.mainChallenge,
          servicesInterested: lead.servicesOfInterest ?? [],
          timeline: lead.timeline,
          budgetRange: lead.budgetRange,
          isDecisionMaker: lead.isDecisionMaker,
          source: session.state.direction,
          crmStatus: "simulator"
        },
        create: {
          callId: session.dbCallId,
          phoneHash: hashValue(lead.phone),
          emailHash: lead.email ? hashValue(lead.email) : null,
          contactCiphertext: encrypted.ciphertext,
          contactIv: encrypted.iv,
          industry: lead.industry,
          mainChallenge: lead.mainChallenge,
          servicesInterested: lead.servicesOfInterest ?? [],
          timeline: lead.timeline,
          budgetRange: lead.budgetRange,
          isDecisionMaker: lead.isDecisionMaker,
          source: session.state.direction,
          crmStatus: "simulator"
        }
      });
      this.recordPersistenceEvent(session, "Lead", "Upserted lead record in database.", "database");
    } catch {
      session.persistenceMode = "memory";
      this.recordPersistenceEvent(session, "Lead", "Could not persist lead, continuing in memory.", "memory");
    }
  }

  private async persistAppointment(session: SimulatorSessionInternal, appointment: AppointmentCapture): Promise<void> {
    if (!session.dbCallId) {
      this.recordPersistenceEvent(session, "Appointment", "Created simulator appointment in memory.", "memory");
      return;
    }

    try {
      const encrypted = encryptJson(appointment, this.config.dataEncryptionKey);
      const leadRecord = await this.prisma.lead.findUnique({ where: { callId: session.dbCallId } });
      await this.prisma.appointment.create({
        data: {
          callId: session.dbCallId,
          leadId: leadRecord?.id,
          contactCiphertext: encrypted.ciphertext,
          contactIv: encrypted.iv,
          slotStart: new Date(appointment.slot),
          slotEnd: new Date(new Date(appointment.slot).getTime() + 30 * 60 * 1000),
          timezone: appointment.timezone,
          status: "booked",
          notes: appointment.notes
        }
      });
      this.recordPersistenceEvent(
        session,
        "Appointment",
        "Created appointment record in database without Google Calendar sync.",
        "database"
      );
    } catch {
      session.persistenceMode = "memory";
      this.recordPersistenceEvent(session, "Appointment", "Could not persist appointment, continuing in memory.", "memory");
    }
  }

  private async persistMessage(session: SimulatorSessionInternal, message: MessageCapture): Promise<void> {
    if (!session.dbCallId || !message.callbackNumber) {
      this.recordPersistenceEvent(session, "Message", "Updated simulator message in memory.", "memory");
      return;
    }

    try {
      const encrypted = encryptJson(message, this.config.dataEncryptionKey);
      await this.prisma.message.create({
        data: {
          callId: session.dbCallId,
          phoneHash: hashValue(message.callbackNumber),
          contactCiphertext: encrypted.ciphertext,
          contactIv: encrypted.iv,
          urgency: message.urgency
        }
      });
      this.recordPersistenceEvent(session, "Message", "Created message record in database.", "database");
    } catch {
      session.persistenceMode = "memory";
      this.recordPersistenceEvent(session, "Message", "Could not persist message, continuing in memory.", "memory");
    }
  }

  buildSnapshot(sessionId: string, session: SimulatorSessionInternal): SimulatorSessionSnapshot {
    return {
      sessionId,
      callState: {
        direction: session.state.direction,
        callType: session.state.callType,
        status: session.status,
        outcome: session.state.outcome,
        summary: session.state.summary,
        afterHours: session.state.afterHours,
        endedAt: session.endedAt
      },
      transcript: session.state.transcript,
      lead: session.state.lead,
      appointment: session.state.appointment,
      message: session.state.message,
      persistenceMode: session.persistenceMode,
      persistenceEvents: session.persistenceEvents
    };
  }
}
