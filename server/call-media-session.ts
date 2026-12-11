import type { FastifyBaseLogger } from "fastify";
import WebSocket from "ws";
import type { AppServices } from "./app";
import { encryptJson, hashValue, normalizePhoneNumber } from "./lib/crypto";
import { enrichLeadQualification } from "./lib/lead-qualification";
import { isWithinBusinessHours } from "./lib/time";
import type {
  ActiveCallState,
  AppConfig,
  AppointmentCapture,
  Direction,
  LeadCapture,
  MessageCapture,
  OutboundCallContext,
  ToolCallRequest,
  ToolExecutionResult,
  TranscriptEvent,
  TranscriptTurn
} from "./lib/types";
import { DeepgramStream } from "../services/stt/deepgram-stream";

interface ExotelStartPayload {
  stream_sid: string;
  call_sid: string;
  account_sid: string;
  from: string;
  to: string;
  custom_parameters?: Record<string, string>;
  media_format?: {
    encoding?: string;
    sample_rate?: string;
    bit_rate?: string;
  };
}

interface ExotelSocketEvent {
  event: "connected" | "start" | "media" | "stop" | "dtmf" | "mark";
  sequence_number?: string;
  stream_sid?: string;
  start?: ExotelStartPayload;
  media?: { payload: string; chunk?: string; timestamp?: string };
  stop?: { call_sid: string; account_sid: string; reason: string };
  dtmf?: { digit: string; duration: string };
  mark?: { name: string };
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

function includesOptOut(text: string): boolean {
  return /(stop calling|remove me|do not call|don't call|opt me out|unsubscribe)/i.test(text);
}

export class CallMediaSession {
  private readonly deepgram: DeepgramStream;
  private readonly state: ActiveCallState = {
    direction: "inbound",
    transcript: [],
    history: [],
    lead: {},
    botSpeaking: false,
    callerInterrupted: false,
    afterHours: false,
    shouldEndCall: false,
    shouldTransfer: false
  };
  private readonly pendingUserTurns: string[] = [];
  private readonly finalizedTranscriptParts: string[] = [];
  private readonly playbackWaiters = new Map<
    string,
    { resolve: () => void; timeout: ReturnType<typeof setTimeout> }
  >();
  private processingTurn = false;
  private transcriptFlushTimer?: ReturnType<typeof setTimeout>;
  private ttsAbortController?: AbortController;
  private playbackSequence = 0;
  private shuttingDown = false;
  private dbCallId?: string;
  private outboundContext?: Partial<OutboundCallContext>;

  constructor(
    private readonly socket: WebSocket,
    private readonly logger: FastifyBaseLogger,
    private readonly config: AppConfig,
    private readonly services: AppServices
  ) {
    this.deepgram = services.createDeepgramStream();
  }

  async start(): Promise<void> {
    await this.deepgram.connect();
    this.deepgram.on("transcript", (event: TranscriptEvent) => {
      void this.handleTranscript(event);
    });
    this.deepgram.on("error", (error) => {
      this.logger.error({ err: error }, "Deepgram stream error");
    });

    this.socket.on("message", (message: WebSocket.RawData) => {
      void this.handleSocketMessage(message.toString());
    });
    this.socket.on("close", () => {
      void this.shutdown("socket_closed");
    });
  }

  private async handleSocketMessage(raw: string): Promise<void> {
    const payload = JSON.parse(raw) as ExotelSocketEvent;

    switch (payload.event) {
      case "start":
        await this.handleStart(payload);
        break;
      case "media":
        if (payload.media?.payload) {
          this.deepgram.sendAudio(payload.media.payload);
        }
        break;
      case "stop":
        await this.shutdown(payload.stop?.reason === "callended" ? "completed" : "stopped");
        break;
      case "mark":
        if (payload.mark?.name) {
          this.resolvePlaybackMark(payload.mark.name);
        }
        break;
      default:
        break;
    }
  }

  private async handleStart(payload: ExotelSocketEvent): Promise<void> {
    if (!payload.start) {
      return;
    }

    this.state.streamSid = payload.start.stream_sid;
    this.state.callSid = payload.start.call_sid;
    this.state.fromNumber = payload.start.from;
    this.state.toNumber = payload.start.to;
    this.state.direction = (payload.start.custom_parameters?.direction as Direction | undefined) ?? "inbound";
    this.state.callType = payload.start.custom_parameters?.callType as OutboundCallContext["callType"] | undefined;
    this.state.afterHours = !isWithinBusinessHours(
      new Date(),
      this.config.persona.timezone,
      this.config.persona.businessHours
    );

    if (payload.start.custom_parameters?.jobId) {
      const job = this.services.outboundJobStore.get(payload.start.custom_parameters.jobId);
      if (job) {
        this.outboundContext = job;
      }
    }

    this.services.callSessionStore.set(payload.start.call_sid, this.state);
    await this.ensureCallRecord();
    await this.playOpeningLine();
  }

  private async ensureCallRecord(): Promise<void> {
    if (!this.state.callSid) {
      return;
    }

    const fromNumber = normalizePhoneNumber(
      this.state.fromNumber ?? this.outboundContext?.phoneNumber ?? this.config.exotelCallerId
    );
    const toNumber = normalizePhoneNumber(this.state.toNumber ?? this.config.exotelCallerId);
    const record = await this.services.prisma.call.upsert({
      where: { sid: this.state.callSid },
      update: {
        direction: this.state.direction,
        status: "in_progress"
      },
      create: {
        sid: this.state.callSid,
        direction: this.state.direction,
        fromNumberHash: hashValue(fromNumber),
        toNumberHash: hashValue(toNumber),
        status: "in_progress",
        startedAt: new Date()
      }
    });

    this.dbCallId = record.id;
  }

  private async playOpeningLine(): Promise<void> {
    const recordingNotice =
      this.config.enableRecordingNotice || this.config.persona.recordingNoticeEnabled
        ? ` ${this.config.persona.recordingNoticeMessage}`
        : "";

    let opening: string;
    if (this.state.direction === "outbound") {
      opening = this.buildOutboundOpeningLine();
    } else if (this.state.afterHours) {
      opening = `Hi, this is ${this.config.persona.botName}, the AI assistant for ${this.config.persona.agencyName}. ${this.config.faq.afterHoursMessage}`;
    } else {
      opening = `Hi, this is ${this.config.persona.botName}, the AI assistant for ${this.config.persona.agencyName}. How can I help you today?`;
    }

    this.state.history.push({
      role: "assistant",
      content: opening
    });
    this.pushTranscript("assistant", opening);
    await this.speakText(`${opening}${recordingNotice}`);
  }

  private buildOutboundOpeningLine(): string {
    const contactName = this.readOutboundContextString("contactName") || this.readOutboundContextString("name");
    const service = this.readOutboundContextString("service");
    const appointmentIso = this.readOutboundContextString("appointmentIso");

    switch (this.state.callType) {
      case "consultation_reminder":
        return `Hi${contactName ? ` ${contactName}` : ""}, this is ${this.config.persona.botName}, the AI assistant for ${this.config.persona.agencyName}. I'm calling with a quick reminder about your upcoming consultation${appointmentIso ? ` on ${formatIsoForSpeech(appointmentIso, this.outboundContext?.recipientTimezone || this.config.appTimezone)}` : ""}.`;
      case "review_request":
        return `Hi${contactName ? ` ${contactName}` : ""}, this is ${this.config.persona.botName}, the AI assistant for ${this.config.persona.agencyName}. I'm following up to ask about your recent experience with us${service ? ` on the ${service} work` : ""}.`;
      case "re_engagement":
        return `Hi${contactName ? ` ${contactName}` : ""}, this is ${this.config.persona.botName}, the AI assistant for ${this.config.persona.agencyName}. I'm checking in to see whether you'd like to revisit your marketing plans${service ? ` around ${service}` : ""}.`;
      default:
        return `Hi${contactName ? ` ${contactName}` : ""}, this is ${this.config.persona.botName}, the AI assistant for ${this.config.persona.agencyName}. I'm following up on your recent interest${service ? ` in ${service}` : " in our services"}.`;
    }
  }

  private readOutboundContextString(key: string): string | undefined {
    const value = this.outboundContext?.context?.[key];
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
  }

  private async handleTranscript(event: TranscriptEvent): Promise<void> {
    if (event.utteranceEnd) {
      await this.flushTranscriptBuffer();
      return;
    }

    const transcript = event.transcript.trim();
    if (!transcript) {
      return;
    }

    if (!event.isFinal) {
      if (this.state.botSpeaking && transcript.length >= 3) {
        await this.interruptPlayback();
      }
      return;
    }

    if (this.state.botSpeaking) {
      await this.interruptPlayback();
    }

    if (this.finalizedTranscriptParts[this.finalizedTranscriptParts.length - 1] !== transcript) {
      this.finalizedTranscriptParts.push(transcript);
    }

    if (this.transcriptFlushTimer) {
      clearTimeout(this.transcriptFlushTimer);
    }

    if (event.speechFinal) {
      await this.flushTranscriptBuffer();
      return;
    }

    this.transcriptFlushTimer = setTimeout(() => {
      void this.flushTranscriptBuffer();
    }, this.config.deepgramUtteranceEndMs + 250);
  }

  private async flushTranscriptBuffer(): Promise<void> {
    if (this.transcriptFlushTimer) {
      clearTimeout(this.transcriptFlushTimer);
      this.transcriptFlushTimer = undefined;
    }

    const userText = this.finalizedTranscriptParts.join(" ").replace(/\s+/g, " ").trim();
    this.finalizedTranscriptParts.length = 0;
    if (!userText) {
      return;
    }

    this.pendingUserTurns.push(userText);
    await this.processPendingUserTurns();
  }

  private async processPendingUserTurns(): Promise<void> {
    if (this.processingTurn) {
      return;
    }

    this.processingTurn = true;
    try {
      while (this.pendingUserTurns.length > 0) {
        const userText = this.pendingUserTurns.shift();
        if (!userText) {
          continue;
        }

        this.state.history.push({
          role: "user",
          content: userText
        });
        this.pushTranscript("caller", userText);

        if (this.state.direction === "outbound" && includesOptOut(userText)) {
          await this.handleImmediateOptOut(userText);
          continue;
        }

        await this.generateAssistantReply();
      }
    } finally {
      this.processingTurn = false;
    }
  }

  private async handleImmediateOptOut(reason: string): Promise<void> {
    const phoneNumber = this.outboundContext?.phoneNumber;
    if (phoneNumber) {
      await this.services.prisma.suppressionList.upsert({
        where: { phoneHash: hashValue(normalizePhoneNumber(phoneNumber)) },
        update: { reason },
        create: {
          phoneHash: hashValue(normalizePhoneNumber(phoneNumber)),
          reason
        }
      });
    }

    this.state.outcome = "opted_out";
    this.state.summary = "Recipient opted out of future outbound calls.";
    await this.speakText("Understood. I've removed this number from future outbound calls.");
    this.state.shouldEndCall = true;
    await this.finalizeCallActions();
  }

  private async generateAssistantReply(): Promise<void> {
    let assistantText = "";

    for await (const event of this.services.conversationEngine.runTurn({
      state: this.state,
      outboundContext: this.outboundContext,
      executeTool: async (toolCall) => this.executeTool(toolCall)
    })) {
      if (event.type !== "text-delta" || !event.text) {
        continue;
      }

      assistantText += event.text;
    }

    const completeReply = assistantText.trim();
    if (completeReply) {
      this.pushTranscript("assistant", completeReply);
      await this.speakText(completeReply);
    }

    await this.finalizeCallActions();
  }

  private async speakText(text: string): Promise<void> {
    if (!this.state.streamSid) {
      return;
    }

    this.ttsAbortController = new AbortController();
    this.state.botSpeaking = true;
    let audioBytesSent = 0;

    try {
      await this.services.ttsService.synthesize(
        text,
        async (frame) => {
          if (this.socket.readyState === WebSocket.OPEN) {
            audioBytesSent += frame.length;
            this.socket.send(
              JSON.stringify({
                event: "media",
                stream_sid: this.state.streamSid,
                media: {
                  payload: frame.toString("base64")
                }
              })
            );
          }
        },
        this.ttsAbortController.signal
      );

      if (!this.ttsAbortController.signal.aborted && audioBytesSent > 0) {
        await this.waitForPlaybackCompletion(audioBytesSent);
      }
    } catch (error) {
      if (!this.ttsAbortController.signal.aborted) {
        this.logger.error({ err: error }, "TTS synthesis failed");
      }
    } finally {
      this.state.botSpeaking = false;
      this.ttsAbortController = undefined;
    }
  }

  private async interruptPlayback(): Promise<void> {
    this.ttsAbortController?.abort();
    if (this.socket.readyState === WebSocket.OPEN && this.state.streamSid) {
      this.socket.send(
        JSON.stringify({
          event: "clear",
          stream_sid: this.state.streamSid
        })
      );
    }
    this.resolveAllPlaybackMarks();
    this.state.botSpeaking = false;
    this.state.callerInterrupted = true;
  }

  private async waitForPlaybackCompletion(audioBytes: number): Promise<void> {
    if (this.socket.readyState !== WebSocket.OPEN || !this.state.streamSid) {
      return;
    }

    const markerName = `assistant-playback-${++this.playbackSequence}`;
    const estimatedAudioMs = Math.ceil(audioBytes / 16);

    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        this.playbackWaiters.delete(markerName);
        resolve();
      }, Math.max(2_000, estimatedAudioMs + 1_500));

      this.playbackWaiters.set(markerName, { resolve, timeout });
      this.socket.send(
        JSON.stringify({
          event: "mark",
          stream_sid: this.state.streamSid,
          mark: { name: markerName }
        })
      );
    });
  }

  private resolvePlaybackMark(name: string): void {
    const waiter = this.playbackWaiters.get(name);
    if (!waiter) {
      return;
    }

    clearTimeout(waiter.timeout);
    this.playbackWaiters.delete(name);
    waiter.resolve();
  }

  private resolveAllPlaybackMarks(): void {
    for (const [name, waiter] of this.playbackWaiters) {
      clearTimeout(waiter.timeout);
      this.playbackWaiters.delete(name);
      waiter.resolve();
    }
  }

  private pushTranscript(speaker: TranscriptTurn["speaker"], text: string): void {
    this.state.transcript.push({
      speaker,
      text,
      timestamp: nowIso()
    });
  }

  private async executeTool(toolCall: ToolCallRequest): Promise<ToolExecutionResult> {
    const args = JSON.parse(toolCall.argumentsJson || "{}") as Record<string, any>;

    switch (toolCall.name) {
      case "check_availability": {
        const slots = await this.services.calendarService.checkAvailability(args.date_range);
        const preview = slots.slice(0, 3).map((slot) => slot.start).join(", ");
        const result = slots.length > 0 ? `Available slots: ${preview}` : "No open slots were found in that range.";
        this.state.lastToolResult = result;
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

        this.state.lead = enrichLeadQualification({
          ...this.state.lead,
          name: appointment.name,
          phone: appointment.phone,
          email: appointment.email,
          notes: appointment.notes ?? this.state.lead.notes
        });
        await this.persistLead(this.state.lead);
        const calendarEvent = await this.services.calendarService.bookConsultation(appointment);
        this.state.appointment = appointment;
        this.state.outcome = "booked";

        await this.persistAppointment(appointment, calendarEvent.eventId, calendarEvent.end);
        await this.services.smsService.send(
          appointment.phone,
          `You're booked with ${this.config.persona.agencyName} on ${appointment.slot}. We'll send any updates here.`
        );
        await this.services.emailService.send(
          appointment.email,
          `${this.config.persona.agencyName} consultation confirmed`,
          `Your consultation is booked for ${appointment.slot} (${appointment.timezone}).`
        );

        const result = `Consultation booked for ${appointment.slot}. SMS and email confirmations were sent.`;
        this.state.lastToolResult = result;
        return { name: toolCall.name, result };
      }
      case "log_lead": {
        const lead = this.mergeLeadCapture(args);
        await this.persistLead(lead);
        await this.services.crmService.sendLead({
          name: lead.name,
          phone:
            lead.phone ??
            normalizePhoneNumber(this.outboundContext?.phoneNumber ?? this.state.fromNumber ?? this.config.exotelCallerId),
          email: lead.email,
          company: lead.company,
          industry: lead.industry,
          businessType: lead.businessType,
          city: lead.city,
          website: lead.website,
          currentMarketingChannels: lead.currentMarketingChannels,
          mainChallenge: lead.mainChallenge,
          businessGoals: lead.businessGoals,
          monthlyCustomers: lead.monthlyCustomers,
          teamSize: lead.teamSize,
          revenueRange: lead.revenueRange,
          hasAgency: lead.hasAgency,
          agencyProblems: lead.agencyProblems,
          servicesOfInterest: lead.servicesOfInterest,
          timeline: lead.timeline,
          budgetRange: lead.budgetRange,
          isDecisionMaker: lead.isDecisionMaker,
          decisionMakerName: lead.decisionMakerName,
          leadScore: lead.leadScore,
          leadTemperature: lead.leadTemperature,
          qualified: lead.qualified,
          notes: lead.notes,
          sourceCallSid: this.state.callSid
        });

        this.state.outcome = this.state.outcome ?? (lead.qualified ? "lead_qualified" : "lead_captured");
        const result = "Lead details were saved and sent to the CRM.";
        this.state.lastToolResult = result;
        return { name: toolCall.name, result };
      }
      case "take_message": {
        const message = this.mergeMessageCapture(args);
        await this.persistMessage(message);
        this.state.message = message;
        this.state.outcome = this.state.outcome ?? "callback_requested";
        const result = "The message was saved for a human teammate to review.";
        this.state.lastToolResult = result;
        return { name: toolCall.name, result };
      }
      case "transfer_call": {
        this.state.shouldTransfer = true;
        this.state.summary = String(args.reason ?? "Requested human transfer.");
        this.state.outcome = "transferred";
        const result = "The call is ready for immediate transfer.";
        this.state.lastToolResult = result;
        return { name: toolCall.name, result };
      }
      case "end_call": {
        this.state.shouldEndCall = true;
        this.state.summary = String(args.summary ?? "Call completed.");
        const result = "The call can be wrapped up now.";
        this.state.lastToolResult = result;
        return { name: toolCall.name, result };
      }
      default:
        return {
          name: toolCall.name,
          result: "Unknown tool."
        };
    }
  }

  private mergeLeadCapture(args: Record<string, any>): LeadCapture {
    this.state.lead = enrichLeadQualification({
      ...this.state.lead,
      name: typeof args.name === "string" ? args.name : this.state.lead.name,
      phone: typeof args.phone === "string" ? normalizePhoneNumber(args.phone) : this.state.lead.phone,
      email: typeof args.email === "string" ? args.email : this.state.lead.email,
      company: typeof args.company === "string" ? args.company : this.state.lead.company,
      industry: typeof args.industry === "string" ? args.industry : this.state.lead.industry,
      businessType: typeof args.business_type === "string" ? args.business_type : this.state.lead.businessType,
      city: typeof args.city === "string" ? args.city : this.state.lead.city,
      website: typeof args.website === "string" ? args.website : this.state.lead.website,
      currentMarketingChannels: Array.isArray(args.current_marketing_channels)
        ? args.current_marketing_channels.map(String)
        : this.state.lead.currentMarketingChannels,
      mainChallenge: typeof args.main_challenge === "string" ? args.main_challenge : this.state.lead.mainChallenge,
      businessGoals: typeof args.business_goals === "string" ? args.business_goals : this.state.lead.businessGoals,
      monthlyCustomers:
        typeof args.monthly_customers === "string" ? args.monthly_customers : this.state.lead.monthlyCustomers,
      teamSize: typeof args.team_size === "string" ? args.team_size : this.state.lead.teamSize,
      revenueRange: typeof args.revenue_range === "string" ? args.revenue_range : this.state.lead.revenueRange,
      hasAgency: typeof args.has_agency === "boolean" ? args.has_agency : this.state.lead.hasAgency,
      agencyProblems: typeof args.agency_problems === "string" ? args.agency_problems : this.state.lead.agencyProblems,
      servicesOfInterest: Array.isArray(args.services_of_interest)
        ? args.services_of_interest.map(String)
        : this.state.lead.servicesOfInterest,
      timeline: typeof args.timeline === "string" ? args.timeline : this.state.lead.timeline,
      budgetRange: typeof args.budget_range === "string" ? args.budget_range : this.state.lead.budgetRange,
      isDecisionMaker:
        typeof args.decision_maker_status === "boolean" ? args.decision_maker_status : this.state.lead.isDecisionMaker,
      decisionMakerName:
        typeof args.decision_maker_name === "string" ? args.decision_maker_name : this.state.lead.decisionMakerName,
      notes: typeof args.notes === "string" ? args.notes : this.state.lead.notes
    });

    return this.state.lead;
  }

  private mergeMessageCapture(args: Record<string, any>): MessageCapture {
    return {
      name: typeof args.name === "string" ? args.name : undefined,
      callbackNumber: normalizePhoneNumber(String(args.callback_number)),
      reason: String(args.reason),
      urgency: String(args.urgency)
    };
  }

  private async persistLead(lead: LeadCapture): Promise<void> {
    if (!this.dbCallId || !lead.phone) {
      return;
    }

    const encrypted = encryptJson(lead, this.config.dataEncryptionKey);
    await this.services.prisma.lead.upsert({
      where: { callId: this.dbCallId },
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
        source: this.state.direction,
        crmStatus: "sent"
      },
      create: {
        callId: this.dbCallId,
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
        source: this.state.direction,
        crmStatus: "sent"
      }
    });
  }

  private async persistAppointment(appointment: AppointmentCapture, eventId: string, slotEnd: string): Promise<void> {
    if (!this.dbCallId) {
      return;
    }

    const encrypted = encryptJson(appointment, this.config.dataEncryptionKey);
    const leadRecord = this.dbCallId
      ? await this.services.prisma.lead.findUnique({ where: { callId: this.dbCallId } })
      : null;

    await this.services.prisma.appointment.create({
      data: {
        callId: this.dbCallId,
        leadId: leadRecord?.id,
        contactCiphertext: encrypted.ciphertext,
        contactIv: encrypted.iv,
        slotStart: new Date(appointment.slot),
        slotEnd: new Date(slotEnd),
        timezone: appointment.timezone,
        status: "booked",
        calendarEventId: eventId,
        notes: appointment.notes
      }
    });
  }

  private async persistMessage(message: MessageCapture): Promise<void> {
    if (!this.dbCallId || !message.callbackNumber) {
      return;
    }

    const encrypted = encryptJson(message, this.config.dataEncryptionKey);
    await this.services.prisma.message.create({
      data: {
        callId: this.dbCallId,
        phoneHash: hashValue(message.callbackNumber),
        contactCiphertext: encrypted.ciphertext,
        contactIv: encrypted.iv,
        urgency: message.urgency
      }
    });
  }

  private async finalizeCallActions(): Promise<void> {
    if (this.state.shouldTransfer) {
      await this.shutdown("transferred");
      return;
    }

    if (this.state.shouldEndCall) {
      await this.shutdown(this.state.outcome ?? "completed");
    }
  }

  async shutdown(status: string): Promise<void> {
    if (this.shuttingDown) {
      return;
    }
    this.shuttingDown = true;

    if (this.transcriptFlushTimer) {
      clearTimeout(this.transcriptFlushTimer);
      this.transcriptFlushTimer = undefined;
    }
    this.ttsAbortController?.abort();
    this.resolveAllPlaybackMarks();

    if (this.state.callSid) {
      this.services.callSessionStore.delete(this.state.callSid);
    }
    this.deepgram.close();

    if (this.dbCallId) {
      const encryptedTranscript = encryptJson(this.state.transcript, this.config.dataEncryptionKey);
      await this.services.prisma.call.updateMany({
        where: { id: this.dbCallId },
        data: {
          status,
          outcome: this.state.outcome,
          summary: this.state.summary,
          transcriptCiphertext: encryptedTranscript.ciphertext,
          transcriptIv: encryptedTranscript.iv,
          endedAt: new Date()
        }
      });
    }

    if (this.socket.readyState === WebSocket.OPEN) {
      this.socket.close();
    }
  }
}
