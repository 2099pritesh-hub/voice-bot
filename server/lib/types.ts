export type Direction = "inbound" | "outbound";

export interface BusinessHourWindow {
  start: string;
  end: string;
}

export interface PersonaConfig {
  agencyName: string;
  botName: string;
  servicesList: string[];
  timezone: string;
  businessHours: Partial<Record<string, BusinessHourWindow>>;
  humanTransferNumber: string;
  pricingRanges: Record<string, string>;
  recordingNoticeEnabled: boolean;
  recordingNoticeMessage: string;
  systemPromptTemplate: string;
}

export interface FaqEntry {
  question: string;
  answer: string;
}

export interface FaqConfig {
  faqs: FaqEntry[];
  qualificationFields: string[];
  afterHoursMessage: string;
  existingClientMessage: string;
  vendorMessage: string;
}

export interface AppConfig {
  port: number;
  publicBaseUrl: string;
  appTimezone: string;
  demoMode: boolean;
  exotelApiKey: string;
  exotelApiToken: string;
  exotelAccountSid: string;
  exotelSubdomain: string;
  exotelCallerId: string;
  exotelFlowId?: string;
  exotelFlowUrl?: string;
  exotelSmsFrom?: string;
  exotelSmsDltEntityId?: string;
  exotelSmsDltTemplateId?: string;
  exotelRecordCalls: boolean;
  deepgramApiKey: string;
  deepgramModel: string;
  deepgramLanguage: string;
  deepgramEndpointingMs: number;
  deepgramUtteranceEndMs: number;
  llmProvider: "gemini" | "anthropic";
  geminiApiKey?: string;
  geminiModel: string;
  anthropicApiKey?: string;
  anthropicModel: string;
  ttsProvider: "sarvam" | "elevenlabs";
  elevenLabsApiKey?: string;
  elevenLabsVoiceId?: string;
  elevenLabsModelId?: string;
  sarvamApiKey?: string;
  sarvamModelId: string;
  sarvamLanguageCode: string;
  sarvamSpeaker: string;
  sarvamSampleRate: number;
  databaseUrl: string;
  googleCalendarId: string;
  googleClientEmail: string;
  googlePrivateKey: string;
  crmWebhookUrl?: string;
  crmProvider: "webhook" | "hubspot";
  hubspotAccessToken?: string;
  hubspotPortalId?: string;
  sendGridApiKey?: string;
  sendGridFromEmail?: string;
  humanTransferNumber: string;
  dataEncryptionKey: string;
  defaultOutboundWindowStart: string;
  defaultOutboundWindowEnd: string;
  enableRecordingNotice: boolean;
  persona: PersonaConfig;
  faq: FaqConfig;
}

export interface TranscriptTurn {
  speaker: "caller" | "assistant" | "system";
  text: string;
  timestamp: string;
}

export interface LeadCapture {
  name?: string;
  phone?: string;
  email?: string;
  company?: string;
  industry?: string;
  businessType?: string;
  city?: string;
  website?: string;
  currentMarketingChannels?: string[];
  mainChallenge?: string;
  businessGoals?: string;
  monthlyCustomers?: string;
  teamSize?: string;
  revenueRange?: string;
  hasAgency?: boolean;
  agencyProblems?: string;
  servicesOfInterest?: string[];
  timeline?: string;
  budgetRange?: string;
  isDecisionMaker?: boolean;
  decisionMakerName?: string;
  leadScore?: number;
  leadTemperature?: "cold" | "warm" | "hot";
  qualified?: boolean;
  notes?: string;
}

export interface MessageCapture {
  name?: string;
  callbackNumber?: string;
  reason: string;
  urgency: string;
}

export interface AppointmentCapture {
  name: string;
  phone: string;
  email: string;
  slot: string;
  timezone: string;
  notes?: string;
}

export interface ConversationMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolCallId?: string;
  toolName?: string;
}

export interface OutboundCallContext {
  phoneNumber: string;
  callType: "lead_follow_up" | "consultation_reminder" | "re_engagement" | "review_request";
  context: Record<string, unknown>;
  recipientTimezone: string;
  windowStart?: string;
  windowEnd?: string;
}

export interface ActiveCallState {
  callSid?: string;
  streamSid?: string;
  direction: Direction;
  callType?: OutboundCallContext["callType"];
  fromNumber?: string;
  toNumber?: string;
  transcript: TranscriptTurn[];
  history: ConversationMessage[];
  lead: LeadCapture;
  message?: MessageCapture;
  appointment?: AppointmentCapture;
  summary?: string;
  outcome?: string;
  botSpeaking: boolean;
  callerInterrupted: boolean;
  afterHours: boolean;
  shouldEndCall: boolean;
  shouldTransfer: boolean;
  lastToolResult?: string;
}

export interface TranscriptEvent {
  isFinal: boolean;
  speechFinal?: boolean;
  utteranceEnd?: boolean;
  transcript: string;
}

export interface CalendarSlot {
  start: string;
  end: string;
}

export interface ToolCallRequest {
  id: string;
  name: string;
  argumentsJson: string;
}

export interface ToolExecutionContext {
  state: ActiveCallState;
}

export interface ToolExecutionResult {
  name: string;
  result: string;
}

export interface AssistantStreamEvent {
  type: "text-delta" | "tool-calls";
  text?: string;
  toolCalls?: ToolCallRequest[];
}

export interface AnalyticsSnapshot {
  callsHandled: number;
  leadsQualified: number;
  bookingsMade: number;
  transferRate: number;
}

export interface DashboardPayload {
  meta: {
    demoMode: boolean;
    dataSource: "demo" | "database";
    generatedAt: string;
  };
  analytics: AnalyticsSnapshot;
  agency: {
    agencyName: string;
    botName: string;
    timezone: string;
    llmProvider: string;
    crmProvider: string;
    servicesList: string[];
    recordingNoticeEnabled: boolean;
    businessHours: PersonaConfig["businessHours"];
  };
  recentCalls: Array<Record<string, unknown>>;
  recentLeads: Array<Record<string, unknown>>;
  upcomingAppointments: Array<Record<string, unknown>>;
  openMessages: Array<Record<string, unknown>>;
  suppressionList: Array<Record<string, unknown>>;
}
