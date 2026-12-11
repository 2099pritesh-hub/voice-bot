import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import YAML from "yaml";
import { z } from "zod";
import type { AppConfig, FaqConfig, PersonaConfig } from "./types";

dotenv.config();

const emptyStringToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema);

const envSchema = z.object({
  PORT: z.coerce.number().default(3000),
  PUBLIC_BASE_URL: z.string().url(),
  APP_TIMEZONE: z.string().default("America/New_York"),
  DEMO_MODE: z.string().default("false"),
  EXOTEL_API_KEY: z.string().min(1),
  EXOTEL_API_TOKEN: z.string().min(1),
  EXOTEL_ACCOUNT_SID: z.string().min(1),
  EXOTEL_SUBDOMAIN: z.string().default("api.in.exotel.com"),
  EXOTEL_CALLER_ID: z.string().min(1),
  EXOTEL_FLOW_ID: emptyStringToUndefined(z.string().optional()),
  EXOTEL_FLOW_URL: emptyStringToUndefined(z.string().url().optional()),
  EXOTEL_SMS_FROM: emptyStringToUndefined(z.string().optional()),
  EXOTEL_SMS_DLT_ENTITY_ID: emptyStringToUndefined(z.string().optional()),
  EXOTEL_SMS_DLT_TEMPLATE_ID: emptyStringToUndefined(z.string().optional()),
  EXOTEL_RECORD_CALLS: z.string().default("true"),
  DEEPGRAM_API_KEY: z.string().min(1),
  DEEPGRAM_MODEL: z.string().default("nova-3"),
  DEEPGRAM_LANGUAGE: z.string().default("en-IN"),
  DEEPGRAM_ENDPOINTING_MS: z.coerce.number().int().min(100).max(5000).default(650),
  DEEPGRAM_UTTERANCE_END_MS: z.coerce.number().int().min(1000).max(10000).default(1600),
  LLM_PROVIDER: z.enum(["gemini", "anthropic"]).default("gemini"),
  GEMINI_API_KEY: emptyStringToUndefined(z.string().optional()),
  GEMINI_MODEL: z.string().default("gemini-3.6-flash"),
  ANTHROPIC_API_KEY: emptyStringToUndefined(z.string().optional()),
  ANTHROPIC_MODEL: z.string().default("claude-sonnet-4-20250514"),
  TTS_PROVIDER: z.enum(["sarvam", "elevenlabs"]).default("sarvam"),
  ELEVENLABS_API_KEY: emptyStringToUndefined(z.string().optional()),
  ELEVENLABS_VOICE_ID: emptyStringToUndefined(z.string().optional()),
  ELEVENLABS_MODEL_ID: z.string().default("eleven_flash_v2_5"),
  SARVAM_API_KEY: emptyStringToUndefined(z.string().optional()),
  SARVAM_MODEL_ID: z.string().default("bulbul:v3"),
  SARVAM_LANGUAGE_CODE: z.string().default("en-IN"),
  SARVAM_SPEAKER: z.string().default("shubh"),
  SARVAM_SAMPLE_RATE: z.coerce.number().default(8000),
  DATABASE_URL: z.string().min(1),
  GOOGLE_CALENDAR_ID: z.string().min(1),
  GOOGLE_CLIENT_EMAIL: z.string().min(1),
  GOOGLE_PRIVATE_KEY: z.string().min(1),
  CRM_WEBHOOK_URL: emptyStringToUndefined(z.string().url().optional()),
  CRM_PROVIDER: z.enum(["webhook", "hubspot"]).default("webhook"),
  HUBSPOT_ACCESS_TOKEN: emptyStringToUndefined(z.string().optional()),
  HUBSPOT_PORTAL_ID: emptyStringToUndefined(z.string().optional()),
  SENDGRID_API_KEY: emptyStringToUndefined(z.string().optional()),
  SENDGRID_FROM_EMAIL: emptyStringToUndefined(z.string().email().optional()),
  HUMAN_TRANSFER_NUMBER: z.string().min(1),
  DATA_ENCRYPTION_KEY_BASE64: z.string().min(1),
  DEFAULT_OUTBOUND_WINDOW_START: z.string().default("08:00"),
  DEFAULT_OUTBOUND_WINDOW_END: z.string().default("21:00"),
  ENABLE_RECORDING_NOTICE: z.string().default("false")
});

function readYamlFile<T>(filePath: string): T {
  const raw = fs.readFileSync(filePath, "utf8");
  return YAML.parse(raw) as T;
}

function loadPersonaConfig(rootDir: string): PersonaConfig {
  const raw = readYamlFile<Record<string, unknown>>(path.join(rootDir, "prompts", "persona.yaml"));

  return {
    agencyName: String(raw.agency_name ?? "Replace With Your Agency"),
    botName: String(raw.bot_name ?? "Ava"),
    servicesList: Array.isArray(raw.services_list) ? raw.services_list.map(String) : [],
    timezone: String(raw.timezone ?? "America/New_York"),
    businessHours: (raw.business_hours ?? {}) as PersonaConfig["businessHours"],
    humanTransferNumber: String(raw.human_transfer_number ?? ""),
    pricingRanges: ((raw.pricing_ranges ?? {}) as Record<string, unknown>) satisfies Record<string, unknown>
      ? Object.fromEntries(
          Object.entries((raw.pricing_ranges ?? {}) as Record<string, unknown>).map(([key, value]) => [key, String(value)])
        )
      : {},
    recordingNoticeEnabled: Boolean((raw.recording_notice as { enabled?: boolean } | undefined)?.enabled ?? false),
    recordingNoticeMessage: String(
      (raw.recording_notice as { message?: string } | undefined)?.message ??
        "Please confirm recording notice requirements for your state or country before enabling this."
    ),
    systemPromptTemplate: String(raw.system_prompt_template ?? "")
  };
}

function loadFaqConfig(rootDir: string): FaqConfig {
  const raw = readYamlFile<Record<string, unknown>>(path.join(rootDir, "prompts", "faq.yaml"));
  return {
    faqs: Array.isArray(raw.faqs)
      ? raw.faqs.map((entry) => ({
          question: String((entry as Record<string, unknown>).question ?? ""),
          answer: String((entry as Record<string, unknown>).answer ?? "")
        }))
      : [],
    qualificationFields: Array.isArray(raw.qualification_fields) ? raw.qualification_fields.map(String) : [],
    afterHoursMessage: String(raw.after_hours_message ?? ""),
    existingClientMessage: String(raw.existing_client_message ?? ""),
    vendorMessage: String(raw.vendor_message ?? "")
  };
}

export function loadConfig(rootDir = process.cwd()): AppConfig {
  const env = envSchema.parse(process.env);
  const persona = loadPersonaConfig(rootDir);
  const faq = loadFaqConfig(rootDir);

  if (env.LLM_PROVIDER === "gemini" && !env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is required when LLM_PROVIDER=gemini.");
  }

  if (env.LLM_PROVIDER === "anthropic" && !env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY is required when LLM_PROVIDER=anthropic.");
  }

  if (env.TTS_PROVIDER === "sarvam") {
    if (!env.SARVAM_API_KEY) {
      throw new Error("SARVAM_API_KEY is required when TTS_PROVIDER is sarvam.");
    }
    if (env.SARVAM_SAMPLE_RATE !== 8000) {
      throw new Error("SARVAM_SAMPLE_RATE must be 8000 for the Exotel media pipeline.");
    }
  }

  if (env.TTS_PROVIDER === "elevenlabs" && (!env.ELEVENLABS_API_KEY || !env.ELEVENLABS_VOICE_ID)) {
    throw new Error("ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID are required when TTS_PROVIDER is elevenlabs.");
  }

  return {
    port: env.PORT,
    publicBaseUrl: env.PUBLIC_BASE_URL,
    appTimezone: env.APP_TIMEZONE,
    demoMode: env.DEMO_MODE === "true",
    exotelApiKey: env.EXOTEL_API_KEY,
    exotelApiToken: env.EXOTEL_API_TOKEN,
    exotelAccountSid: env.EXOTEL_ACCOUNT_SID,
    exotelSubdomain: env.EXOTEL_SUBDOMAIN,
    exotelCallerId: env.EXOTEL_CALLER_ID,
    exotelFlowId: env.EXOTEL_FLOW_ID,
    exotelFlowUrl: env.EXOTEL_FLOW_URL,
    exotelSmsFrom: env.EXOTEL_SMS_FROM,
    exotelSmsDltEntityId: env.EXOTEL_SMS_DLT_ENTITY_ID,
    exotelSmsDltTemplateId: env.EXOTEL_SMS_DLT_TEMPLATE_ID,
    exotelRecordCalls: env.EXOTEL_RECORD_CALLS === "true",
    deepgramApiKey: env.DEEPGRAM_API_KEY,
    deepgramModel: env.DEEPGRAM_MODEL,
    deepgramLanguage: env.DEEPGRAM_LANGUAGE,
    deepgramEndpointingMs: env.DEEPGRAM_ENDPOINTING_MS,
    deepgramUtteranceEndMs: env.DEEPGRAM_UTTERANCE_END_MS,
    llmProvider: env.LLM_PROVIDER,
    geminiApiKey: env.GEMINI_API_KEY,
    geminiModel: env.GEMINI_MODEL,
    anthropicApiKey: env.ANTHROPIC_API_KEY,
    anthropicModel: env.ANTHROPIC_MODEL,
    ttsProvider: env.TTS_PROVIDER,
    elevenLabsApiKey: env.ELEVENLABS_API_KEY,
    elevenLabsVoiceId: env.ELEVENLABS_VOICE_ID,
    elevenLabsModelId: env.ELEVENLABS_MODEL_ID,
    sarvamApiKey: env.SARVAM_API_KEY,
    sarvamModelId: env.SARVAM_MODEL_ID,
    sarvamLanguageCode: env.SARVAM_LANGUAGE_CODE,
    sarvamSpeaker: env.SARVAM_SPEAKER,
    sarvamSampleRate: env.SARVAM_SAMPLE_RATE,
    databaseUrl: env.DATABASE_URL,
    googleCalendarId: env.GOOGLE_CALENDAR_ID,
    googleClientEmail: env.GOOGLE_CLIENT_EMAIL,
    googlePrivateKey: env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    crmWebhookUrl: env.CRM_WEBHOOK_URL,
    crmProvider: env.CRM_PROVIDER,
    hubspotAccessToken: env.HUBSPOT_ACCESS_TOKEN,
    hubspotPortalId: env.HUBSPOT_PORTAL_ID,
    sendGridApiKey: env.SENDGRID_API_KEY,
    sendGridFromEmail: env.SENDGRID_FROM_EMAIL,
    humanTransferNumber: env.HUMAN_TRANSFER_NUMBER,
    dataEncryptionKey: env.DATA_ENCRYPTION_KEY_BASE64,
    defaultOutboundWindowStart: env.DEFAULT_OUTBOUND_WINDOW_START,
    defaultOutboundWindowEnd: env.DEFAULT_OUTBOUND_WINDOW_END,
    enableRecordingNotice: env.ENABLE_RECORDING_NOTICE === "true",
    persona,
    faq
  };
}
