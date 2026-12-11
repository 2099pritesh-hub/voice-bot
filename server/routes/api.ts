import type { FastifyInstance } from "fastify";
import type { AppConfig, DashboardPayload, OutboundCallContext } from "../lib/types";
import type { AppServices } from "../app";
import { decryptJson, hashValue, normalizePhoneNumber } from "../lib/crypto";
import { isWithinCallingWindow } from "../lib/time";
import { buildDemoAnalytics, buildDemoDashboard } from "../lib/demo-data";
import { buildExotelFlowUrl } from "../lib/exotel";

function safeDecrypt<T>(ciphertext: string, iv: string, key: string): T | null {
  try {
    return decryptJson<T>({ ciphertext, iv }, key);
  } catch {
    return null;
  }
}

function mergeUniqueRecords<T extends Record<string, unknown>>(
  primary: T[],
  secondary: T[],
  keyOf: (item: T) => string,
  limit: number
): T[] {
  const merged: T[] = [];
  const seen = new Set<string>();

  for (const item of [...primary, ...secondary]) {
    const key = keyOf(item);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(item);
    if (merged.length >= limit) {
      break;
    }
  }

  return merged;
}

async function buildDatabaseDashboardPayload(config: AppConfig, services: AppServices): Promise<DashboardPayload> {
  const [callsHandled, leadsQualified, bookingsMade, transferred, recentCalls, recentLeads, appointments, messages, suppression] =
    await Promise.all([
      services.prisma.call.count(),
      services.prisma.lead.count(),
      services.prisma.appointment.count({
        where: { status: "booked" }
      }),
      services.prisma.call.count({
        where: { outcome: "transferred" }
      }),
      services.prisma.call.findMany({
        orderBy: { startedAt: "desc" },
        take: 10
      }),
      services.prisma.lead.findMany({
        orderBy: { createdAt: "desc" },
        take: 8
      }),
      services.prisma.appointment.findMany({
        where: {
          slotStart: { gte: new Date() }
        },
        orderBy: { slotStart: "asc" },
        take: 8
      }),
      services.prisma.message.findMany({
        where: { resolvedFlag: false },
        orderBy: { createdAt: "desc" },
        take: 8
      }),
      services.prisma.suppressionList.findMany({
        orderBy: { createdAt: "desc" },
        take: 8
      })
    ]);

  return {
    meta: {
      demoMode: false,
      dataSource: "database",
      generatedAt: new Date().toISOString()
    },
    analytics: {
      callsHandled,
      leadsQualified,
      bookingsMade,
      transferRate: callsHandled === 0 ? 0 : transferred / callsHandled
    },
    agency: {
      agencyName: config.persona.agencyName,
      botName: config.persona.botName,
      timezone: config.persona.timezone,
      llmProvider: config.llmProvider,
      crmProvider: config.crmProvider,
      servicesList: config.persona.servicesList,
      recordingNoticeEnabled: config.enableRecordingNotice || config.persona.recordingNoticeEnabled,
      businessHours: config.persona.businessHours
    },
    recentCalls: recentCalls.map((call) => ({
      sid: call.sid,
      direction: call.direction,
      status: call.status,
      outcome: call.outcome,
      summary: call.summary,
      startedAt: call.startedAt,
      endedAt: call.endedAt
    })),
    recentLeads: recentLeads.map((lead) => {
      const contact = safeDecrypt<Record<string, unknown>>(lead.contactCiphertext, lead.contactIv, config.dataEncryptionKey);
      return {
        id: lead.id,
        name: typeof contact?.name === "string" ? contact.name : "Unknown",
        phone: typeof contact?.phone === "string" ? contact.phone : null,
        email: typeof contact?.email === "string" ? contact.email : null,
        company: typeof contact?.company === "string" ? contact.company : null,
        industry: lead.industry,
        businessType: typeof contact?.businessType === "string" ? contact.businessType : null,
        city: typeof contact?.city === "string" ? contact.city : null,
        website: typeof contact?.website === "string" ? contact.website : null,
        currentMarketingChannels: Array.isArray(contact?.currentMarketingChannels)
          ? contact.currentMarketingChannels
          : [],
        mainChallenge: lead.mainChallenge,
        businessGoals: typeof contact?.businessGoals === "string" ? contact.businessGoals : null,
        monthlyCustomers: typeof contact?.monthlyCustomers === "string" ? contact.monthlyCustomers : null,
        teamSize: typeof contact?.teamSize === "string" ? contact.teamSize : null,
        revenueRange: typeof contact?.revenueRange === "string" ? contact.revenueRange : null,
        hasAgency: typeof contact?.hasAgency === "boolean" ? contact.hasAgency : null,
        agencyProblems: typeof contact?.agencyProblems === "string" ? contact.agencyProblems : null,
        timeline: lead.timeline,
        budgetRange: lead.budgetRange,
        isDecisionMaker: lead.isDecisionMaker,
        decisionMakerName: typeof contact?.decisionMakerName === "string" ? contact.decisionMakerName : null,
        leadScore: typeof contact?.leadScore === "number" ? contact.leadScore : 0,
        leadTemperature: typeof contact?.leadTemperature === "string" ? contact.leadTemperature : "cold",
        qualified: typeof contact?.qualified === "boolean" ? contact.qualified : false,
        servicesOfInterest: Array.isArray(lead.servicesInterested) ? lead.servicesInterested : [],
        createdAt: lead.createdAt
      };
    }),
    upcomingAppointments: appointments.map((appointment) => {
      const contact = safeDecrypt<Record<string, unknown>>(
        appointment.contactCiphertext,
        appointment.contactIv,
        config.dataEncryptionKey
      );
      return {
        id: appointment.id,
        name: typeof contact?.name === "string" ? contact.name : "Unknown",
        phone: typeof contact?.phone === "string" ? contact.phone : null,
        email: typeof contact?.email === "string" ? contact.email : null,
        slotStart: appointment.slotStart,
        slotEnd: appointment.slotEnd,
        timezone: appointment.timezone,
        status: appointment.status,
        notes: appointment.notes
      };
    }),
    openMessages: messages.map((message) => {
      const contact = safeDecrypt<Record<string, unknown>>(message.contactCiphertext, message.contactIv, config.dataEncryptionKey);
      return {
        id: message.id,
        name: typeof contact?.name === "string" ? contact.name : "Unknown",
        callbackNumber: typeof contact?.callbackNumber === "string" ? contact.callbackNumber : null,
        reason: typeof contact?.reason === "string" ? contact.reason : "No reason captured",
        urgency: message.urgency,
        createdAt: message.createdAt
      };
    }),
    suppressionList: suppression.map((entry) => ({
      id: entry.id,
      phoneHashPreview: `${entry.phoneHash.slice(0, 10)}...`,
      reason: entry.reason,
      createdAt: entry.createdAt
    }))
  };
}

function buildSimulatorOverlay(config: AppConfig, services: AppServices): DashboardPayload {
  const snapshots = services.simulatorSessionStore
    .list()
    .map(({ id, state }) => services.localVoiceSimulator.buildSnapshot(id, state));

  const recentCalls = snapshots
    .map((snapshot) => ({
      sid: snapshot.sessionId,
      direction: snapshot.callState.direction,
      status: snapshot.callState.status,
      outcome: snapshot.callState.outcome,
      summary: snapshot.callState.summary || findLastAssistantText(snapshot) || "Simulator call in progress.",
      startedAt: snapshot.transcript[0]?.timestamp ?? new Date().toISOString(),
      endedAt: snapshot.callState.endedAt ?? null
    }))
    .sort((left, right) => new Date(String(right.startedAt)).getTime() - new Date(String(left.startedAt)).getTime());

  const recentLeads = snapshots
    .filter(
      (snapshot) =>
        Boolean(
          snapshot.lead.name ||
            snapshot.lead.company ||
            snapshot.lead.mainChallenge ||
            snapshot.lead.servicesOfInterest?.length ||
            snapshot.lead.email
        )
    )
    .map((snapshot) => ({
      id: `sim-lead-${snapshot.sessionId}`,
      name: snapshot.lead.name || "Prospect",
      phone: snapshot.lead.phone ?? null,
      email: snapshot.lead.email ?? null,
      company: snapshot.lead.company ?? null,
      industry: snapshot.lead.industry ?? null,
      businessType: snapshot.lead.businessType ?? null,
      city: snapshot.lead.city ?? null,
      website: snapshot.lead.website ?? null,
      currentMarketingChannels: snapshot.lead.currentMarketingChannels ?? [],
      mainChallenge: snapshot.lead.mainChallenge ?? "Discovery still in progress.",
      businessGoals: snapshot.lead.businessGoals ?? null,
      monthlyCustomers: snapshot.lead.monthlyCustomers ?? null,
      teamSize: snapshot.lead.teamSize ?? null,
      revenueRange: snapshot.lead.revenueRange ?? null,
      hasAgency: snapshot.lead.hasAgency ?? null,
      agencyProblems: snapshot.lead.agencyProblems ?? null,
      timeline: snapshot.lead.timeline ?? null,
      budgetRange: snapshot.lead.budgetRange ?? null,
      isDecisionMaker: snapshot.lead.isDecisionMaker ?? null,
      decisionMakerName: snapshot.lead.decisionMakerName ?? null,
      leadScore: snapshot.lead.leadScore ?? 0,
      leadTemperature: snapshot.lead.leadTemperature ?? "cold",
      qualified: snapshot.lead.qualified ?? false,
      servicesOfInterest: snapshot.lead.servicesOfInterest ?? [],
      createdAt: snapshot.transcript[0]?.timestamp ?? new Date().toISOString()
    }));

  const upcomingAppointments = snapshots
    .filter((snapshot) => snapshot.appointment)
    .map((snapshot) => ({
      id: `sim-appt-${snapshot.sessionId}`,
      name: snapshot.appointment?.name ?? "Prospect",
      phone: snapshot.appointment?.phone ?? null,
      email: snapshot.appointment?.email ?? null,
      slotStart: snapshot.appointment?.slot ?? null,
      slotEnd: snapshot.appointment?.slot
        ? new Date(new Date(snapshot.appointment.slot).getTime() + 30 * 60 * 1000).toISOString()
        : null,
      timezone: snapshot.appointment?.timezone ?? config.appTimezone,
      status: snapshot.callState.status === "in_progress" ? "pending_confirmation" : "simulator_booked",
      notes: snapshot.appointment?.notes ?? null
    }));

  const openMessages = snapshots
    .filter((snapshot) => snapshot.message)
    .map((snapshot) => ({
      id: `sim-msg-${snapshot.sessionId}`,
      name: snapshot.message?.name ?? "Prospect",
      callbackNumber: snapshot.message?.callbackNumber ?? null,
      reason: snapshot.message?.reason ?? "No reason captured",
      urgency: snapshot.message?.urgency ?? "normal",
      createdAt: snapshot.transcript[0]?.timestamp ?? new Date().toISOString()
    }));

  const completedCalls = recentCalls.filter((call) => call.status !== "in_progress").length;
  const transferredCalls = recentCalls.filter((call) => call.outcome === "transferred").length;

  return {
    meta: {
      demoMode: true,
      dataSource: "demo",
      generatedAt: new Date().toISOString()
    },
    analytics: {
      callsHandled: completedCalls,
      leadsQualified: recentLeads.length,
      bookingsMade: upcomingAppointments.length,
      transferRate: completedCalls === 0 ? 0 : transferredCalls / completedCalls
    },
    agency: {
      agencyName: config.persona.agencyName,
      botName: config.persona.botName,
      timezone: config.persona.timezone,
      llmProvider: config.llmProvider,
      crmProvider: config.crmProvider,
      servicesList: config.persona.servicesList,
      recordingNoticeEnabled: config.enableRecordingNotice || config.persona.recordingNoticeEnabled,
      businessHours: config.persona.businessHours
    },
    recentCalls,
    recentLeads,
    upcomingAppointments,
    openMessages,
    suppressionList: []
  };
}

function mergeDemoDashboard(base: DashboardPayload, overlays: DashboardPayload[]): DashboardPayload {
  return overlays.reduce((accumulator, overlay) => ({
    ...accumulator,
    analytics: {
      callsHandled: accumulator.analytics.callsHandled + overlay.analytics.callsHandled,
      leadsQualified: accumulator.analytics.leadsQualified + overlay.analytics.leadsQualified,
      bookingsMade: accumulator.analytics.bookingsMade + overlay.analytics.bookingsMade,
      transferRate:
        accumulator.analytics.callsHandled + overlay.analytics.callsHandled === 0
          ? 0
          : (accumulator.analytics.transferRate * accumulator.analytics.callsHandled +
              overlay.analytics.transferRate * overlay.analytics.callsHandled) /
            (accumulator.analytics.callsHandled + overlay.analytics.callsHandled)
    },
    recentCalls: mergeUniqueRecords(
      overlay.recentCalls as Array<Record<string, unknown>>,
      accumulator.recentCalls as Array<Record<string, unknown>>,
      (item) => String(item.sid),
      10
    ),
    recentLeads: mergeUniqueRecords(
      overlay.recentLeads as Array<Record<string, unknown>>,
      accumulator.recentLeads as Array<Record<string, unknown>>,
      (item) => String(item.id),
      8
    ),
    upcomingAppointments: mergeUniqueRecords(
      overlay.upcomingAppointments as Array<Record<string, unknown>>,
      accumulator.upcomingAppointments as Array<Record<string, unknown>>,
      (item) => String(item.id),
      8
    ),
    openMessages: mergeUniqueRecords(
      overlay.openMessages as Array<Record<string, unknown>>,
      accumulator.openMessages as Array<Record<string, unknown>>,
      (item) => String(item.id),
      8
    ),
    suppressionList: mergeUniqueRecords(
      overlay.suppressionList as Array<Record<string, unknown>>,
      accumulator.suppressionList as Array<Record<string, unknown>>,
      (item) => String(item.id),
      8
    )
  }), base);
}

function findLastAssistantText(snapshot: {
  transcript: Array<{ speaker: string; text: string }>;
}): string | undefined {
  for (let index = snapshot.transcript.length - 1; index >= 0; index -= 1) {
    const turn = snapshot.transcript[index];
    if (turn.speaker === "assistant") {
      return turn.text;
    }
  }

  return undefined;
}

export async function registerApiRoutes(
  app: FastifyInstance,
  config: AppConfig,
  services: AppServices
): Promise<void> {
  app.get("/api/analytics", async (_request, reply) => {
    if (config.demoMode) {
      return buildDemoAnalytics();
    }

    try {
      const [callsHandled, leadsQualified, bookingsMade, transferred] = await Promise.all([
        services.prisma.call.count(),
        services.prisma.lead.count(),
        services.prisma.appointment.count({
          where: { status: "booked" }
        }),
        services.prisma.call.count({
          where: { outcome: "transferred" }
        })
      ]);

      return {
        callsHandled,
        leadsQualified,
        bookingsMade,
        transferRate: callsHandled === 0 ? 0 : transferred / callsHandled
      };
    } catch (error) {
      app.log.error({ err: error }, "Analytics query failed");
      return reply.code(503).send({
        error: "Analytics are unavailable until the database connection is configured."
      });
    }
  });

  app.get("/api/admin/dashboard", async (_request, reply) => {
    if (config.demoMode) {
      const demoDashboard = buildDemoDashboard(config) as DashboardPayload;
      const simulatorOverlay = buildSimulatorOverlay(config, services);

      try {
        const databaseDashboard = await buildDatabaseDashboardPayload(config, services);
        return mergeDemoDashboard(demoDashboard, [databaseDashboard, simulatorOverlay]);
      } catch (error) {
        app.log.warn({ err: error }, "Database dashboard unavailable during demo mode, falling back to demo + simulator data");
        return mergeDemoDashboard(demoDashboard, [simulatorOverlay]);
      }
    }

    try {
      return await buildDatabaseDashboardPayload(config, services);
    } catch (error) {
      app.log.error({ err: error }, "Admin dashboard query failed");
      return reply.code(503).send({
        error: "Dashboard data is unavailable until the database connection is configured."
      });
    }
  });

  app.post<{
    Body: {
      callType: OutboundCallContext["callType"];
      phoneNumber: string;
      recipientTimezone?: string;
      context?: Record<string, unknown>;
    };
  }>("/api/simulator/start", async (request, reply) => {
    try {
      const session = services.localVoiceSimulator.createInitialState({
        callType: request.body.callType,
        phoneNumber: request.body.phoneNumber,
        recipientTimezone: request.body.recipientTimezone || config.appTimezone,
        context: request.body.context ?? {}
      });
      const created = services.simulatorSessionStore.create(session);
      const result = await services.localVoiceSimulator.startSession(created.id, created.state as any);
      return reply.send(result);
    } catch (error) {
      app.log.error({ err: error }, "Simulator start failed");
      return reply.code(500).send({
        error: error instanceof Error ? error.message : "Failed to start simulator call."
      });
    }
  });

  app.post<{ Body: { text: string }; Params: { sessionId: string } }>("/api/simulator/:sessionId/text-turn", async (request, reply) => {
    const session = services.simulatorSessionStore.get(request.params.sessionId) as any;
    if (!session) {
      return reply.code(404).send({ error: "Simulator session not found." });
    }

    try {
      const result = await services.localVoiceSimulator.handleTranscriptTurn(
        request.params.sessionId,
        session,
        request.body.text.trim()
      );
      return reply.send({
        userTranscript: request.body.text.trim(),
        ...result
      });
    } catch (error) {
      app.log.error({ err: error }, "Simulator text turn failed");
      return reply.code(500).send({
        error: error instanceof Error ? error.message : "Failed to process simulator text turn."
      });
    }
  });

  app.post<{
    Body: { audioBase64: string; mimeType: string };
    Params: { sessionId: string };
  }>("/api/simulator/:sessionId/audio-turn", async (request, reply) => {
    const session = services.simulatorSessionStore.get(request.params.sessionId) as any;
    if (!session) {
      return reply.code(404).send({ error: "Simulator session not found." });
    }

    try {
      const buffer = Buffer.from(request.body.audioBase64, "base64");
      const transcript = await services.deepgramPrerecordedService.transcribeAudio(buffer, request.body.mimeType);
      if (!transcript) {
        return reply.code(422).send({ error: "No transcript was detected in that audio turn." });
      }

      const result = await services.localVoiceSimulator.handleTranscriptTurn(request.params.sessionId, session, transcript);
      return reply.send({
        userTranscript: transcript,
        ...result
      });
    } catch (error) {
      app.log.error({ err: error }, "Simulator audio turn failed");
      return reply.code(500).send({
        error: error instanceof Error ? error.message : "Failed to process simulator audio turn."
      });
    }
  });

  app.delete<{ Params: { phoneNumber: string } }>("/api/callers/:phoneNumber", async (request) => {
    const normalized = normalizePhoneNumber(request.params.phoneNumber);
    const phoneHash = hashValue(normalized);

    if (config.demoMode) {
      return {
        deletedPhoneHash: phoneHash,
        deletedCalls: 2,
        note: "Demo mode is enabled, so this was a simulated deletion only."
      };
    }

    const calls = await services.prisma.call.findMany({
      where: {
        OR: [{ fromNumberHash: phoneHash }, { toNumberHash: phoneHash }]
      },
      select: { id: true }
    });

    const callIds = calls.map((call) => call.id);

    await services.prisma.$transaction([
      services.prisma.appointment.deleteMany({
        where: { OR: [{ callId: { in: callIds } }, { lead: { phoneHash } }] }
      }),
      services.prisma.message.deleteMany({
        where: { phoneHash }
      }),
      services.prisma.lead.deleteMany({
        where: { phoneHash }
      }),
      services.prisma.call.deleteMany({
        where: { id: { in: callIds } }
      })
    ]);

    return {
      deletedPhoneHash: phoneHash,
      deletedCalls: callIds.length
    };
  });

  app.post<{ Body: OutboundCallContext }>("/api/outbound-calls", async (request, reply) => {
    const payload = request.body;
    const normalized = normalizePhoneNumber(payload.phoneNumber);
    const timezone = payload.recipientTimezone || config.appTimezone;
    const windowStart = payload.windowStart || config.defaultOutboundWindowStart;
    const windowEnd = payload.windowEnd || config.defaultOutboundWindowEnd;

    if (config.demoMode) {
      const job = services.outboundJobStore.create({
        ...payload,
        phoneNumber: normalized
      });

      return {
        jobId: job.id,
        callSid: "EXO_demo_outbound_001",
        streamUrlPreview: services.exotelVoiceService.getConfiguredFlowUrl() || "wss://demo.exotel.invalid/ws/exotel-media",
        note: "Demo mode is enabled, so this outbound call was simulated and not placed through Exotel."
      };
    }

    const phoneHash = hashValue(normalized);
    const suppressed = await services.prisma.suppressionList.findUnique({
      where: { phoneHash }
    });

    if (suppressed) {
      return reply.code(409).send({
        error: "Number is on the suppression list."
      });
    }

    if (!isWithinCallingWindow(new Date(), timezone, windowStart, windowEnd)) {
      return reply.code(409).send({
        error: "Current time is outside the allowed calling window."
      });
    }

    const job = services.outboundJobStore.create({
      ...payload,
      phoneNumber: normalized
    });

    const flowUrl = buildExotelFlowUrl(config);
    const call = flowUrl
      ? await services.exotelVoiceService.createOutboundFlowCall(
          {
            ...payload,
            phoneNumber: normalized
          },
          flowUrl,
          job.id
        )
      : await services.exotelVoiceService.createOutboundStreamingCall(
          {
            ...payload,
            phoneNumber: normalized
          },
          job.id
        );

    return {
      jobId: job.id,
      callSid: call.callSid,
      status: call.status,
      streamUrl: call.streamUrl,
      mode: flowUrl ? "flow" : "agentstream"
    };
  });
}
