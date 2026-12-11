import type { AppConfig } from "./types";

interface DemoDashboardPayload {
  meta: {
    demoMode: boolean;
    dataSource: "demo";
    generatedAt: string;
  };
  analytics: {
    callsHandled: number;
    leadsQualified: number;
    bookingsMade: number;
    transferRate: number;
  };
  agency: {
    agencyName: string;
    botName: string;
    timezone: string;
    llmProvider: string;
    crmProvider: string;
    servicesList: string[];
    recordingNoticeEnabled: boolean;
    businessHours: AppConfig["persona"]["businessHours"];
  };
  recentCalls: Array<Record<string, unknown>>;
  recentLeads: Array<Record<string, unknown>>;
  upcomingAppointments: Array<Record<string, unknown>>;
  openMessages: Array<Record<string, unknown>>;
  suppressionList: Array<Record<string, unknown>>;
}

function isoOffsetFromNow(hours: number): string {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

function daysFromNow(days: number, hour: number, minute: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(hour, minute, 0, 0);
  return date.toISOString();
}

export function buildDemoAnalytics() {
  return {
    callsHandled: 42,
    leadsQualified: 16,
    bookingsMade: 7,
    transferRate: 0.19
  };
}

export function buildDemoDashboard(config: AppConfig): DemoDashboardPayload {
  const analytics = buildDemoAnalytics();

  return {
    meta: {
      demoMode: true,
      dataSource: "demo",
      generatedAt: new Date().toISOString()
    },
    analytics,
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
    recentCalls: [
      {
        sid: "CA_demo_001",
        direction: "inbound",
        status: "completed",
        outcome: "booked",
        summary: "Prospect asked about SEO pricing, shared their growth goals, and booked a consultation.",
        startedAt: isoOffsetFromNow(-2.5),
        endedAt: isoOffsetFromNow(-2.3)
      },
      {
        sid: "CA_demo_002",
        direction: "inbound",
        status: "completed",
        outcome: "transferred",
        summary: "Existing client requested a human update on campaign pacing and was transferred immediately.",
        startedAt: isoOffsetFromNow(-5.2),
        endedAt: isoOffsetFromNow(-5.0)
      },
      {
        sid: "CA_demo_003",
        direction: "outbound",
        status: "completed",
        outcome: "callback_requested",
        summary: "Consultation reminder reached voicemail, then the contact texted asking for a callback window.",
        startedAt: isoOffsetFromNow(-20),
        endedAt: isoOffsetFromNow(-19.8)
      },
      {
        sid: "CA_demo_004",
        direction: "outbound",
        status: "completed",
        outcome: "opted_out",
        summary: "Cold re-engagement recipient asked to be removed from future calls and was added to suppression.",
        startedAt: isoOffsetFromNow(-27),
        endedAt: isoOffsetFromNow(-26.9)
      }
    ],
    recentLeads: [
      {
        id: "lead_demo_001",
        name: "Jamie Rivera",
        phone: "+1 555 201 0142",
        email: "jamie@harborfitness.co",
        company: "Harbor Fitness",
        industry: "Fitness",
        currentMarketingChannels: ["Google Business Profile", "referrals"],
        mainChallenge: "Needs stronger local SEO and landing page conversion.",
        timeline: "Within 30 days",
        budgetRange: "$2,000-$4,000/month",
        isDecisionMaker: true,
        leadScore: 85,
        leadTemperature: "hot",
        qualified: true,
        servicesOfInterest: ["SEO", "Web Design"],
        createdAt: isoOffsetFromNow(-2.1)
      },
      {
        id: "lead_demo_002",
        name: "Priya Shah",
        phone: "+1 555 201 0177",
        email: "priya@verdantlegal.com",
        company: "Verdant Legal",
        industry: "Legal",
        currentMarketingChannels: ["Google Ads"],
        mainChallenge: "Wants more qualified PPC leads with better cost control.",
        timeline: "This quarter",
        budgetRange: "$5,000+/month",
        isDecisionMaker: true,
        leadScore: 85,
        leadTemperature: "hot",
        qualified: true,
        servicesOfInterest: ["PPC"],
        createdAt: isoOffsetFromNow(-11)
      },
      {
        id: "lead_demo_003",
        name: "Marcus Bell",
        phone: "+1 555 201 0193",
        email: "marcus@northforkdental.com",
        company: "North Fork Dental",
        industry: "Healthcare",
        currentMarketingChannels: ["referrals", "Instagram"],
        mainChallenge: "Needs a steady appointment pipeline and better reputation management.",
        timeline: "Next month",
        budgetRange: "Not disclosed",
        isDecisionMaker: false,
        leadScore: 45,
        leadTemperature: "warm",
        qualified: false,
        servicesOfInterest: ["SEO", "Social Media Marketing"],
        createdAt: isoOffsetFromNow(-30)
      }
    ],
    upcomingAppointments: [
      {
        id: "appt_demo_001",
        name: "Jamie Rivera",
        phone: "+1 555 201 0142",
        email: "jamie@harborfitness.co",
        slotStart: daysFromNow(1, 15, 0),
        slotEnd: daysFromNow(1, 15, 30),
        timezone: "America/New_York",
        status: "booked",
        notes: "Interested in local SEO and landing page refresh."
      },
      {
        id: "appt_demo_002",
        name: "Priya Shah",
        phone: "+1 555 201 0177",
        email: "priya@verdantlegal.com",
        slotStart: daysFromNow(2, 18, 0),
        slotEnd: daysFromNow(2, 18, 30),
        timezone: "America/Chicago",
        status: "booked",
        notes: "Wants paid search review before August planning."
      }
    ],
    openMessages: [
      {
        id: "msg_demo_001",
        name: "Alex Monroe",
        callbackNumber: "+1 555 201 0159",
        reason: "Existing client asking whether their July reporting deck will arrive before Friday.",
        urgency: "urgent",
        createdAt: isoOffsetFromNow(-3.4)
      },
      {
        id: "msg_demo_002",
        name: "Sofia Turner",
        callbackNumber: "+1 555 201 0184",
        reason: "Vendor checking on partnership inquiry follow-up.",
        urgency: "normal",
        createdAt: isoOffsetFromNow(-9)
      }
    ],
    suppressionList: [
      {
        id: "sup_demo_001",
        phoneHashPreview: "0f7d9c2a1b...",
        reason: "Recipient said stop calling during outbound re-engagement follow-up.",
        createdAt: isoOffsetFromNow(-26.9)
      }
    ]
  };
}
