import Fastify from "fastify";
import fastifyFormbody from "@fastify/formbody";
import fastifyWebsocket from "@fastify/websocket";
import { prisma } from "./lib/prisma";
import type { AppConfig } from "./lib/types";
import { CallSessionStore } from "../state/call-session-store";
import { OutboundJobStore } from "../state/outbound-job-store";
import { SimulatorSessionStore } from "../state/simulator-session-store";
import { DeepgramStream } from "../services/stt/deepgram-stream";
import { DeepgramPrerecordedService } from "../services/stt/deepgram-prerecorded";
import { ElevenLabsStreamingTts } from "../services/tts/elevenlabs-stream";
import { SarvamTextToSpeech } from "../services/tts/sarvam-tts";
import type { TextToSpeechService } from "../services/tts/types";
import { GoogleCalendarService } from "../services/calendar/google-calendar-service";
import { CrmService } from "../services/crm/crm-service";
import { ExotelSmsService } from "../services/sms/exotel-sms-service";
import { ExotelVoiceService } from "../services/voice/exotel-voice-service";
import { SendGridEmailService } from "../services/email/sendgrid-email-service";
import { ConversationEngine } from "../services/llm/conversation-engine";
import { registerHealthRoutes } from "./routes/health";
import { registerVoiceRoutes } from "./routes/voice";
import { registerApiRoutes } from "./routes/api";
import { registerAdminRoutes } from "./routes/admin";
import { LocalVoiceSimulator, type SimulatorSessionInternal } from "./local-voice-simulator";

export interface AppServices {
  prisma: typeof prisma;
  exotelVoiceService: ExotelVoiceService;
  callSessionStore: CallSessionStore;
  outboundJobStore: OutboundJobStore;
  simulatorSessionStore: SimulatorSessionStore<SimulatorSessionInternal>;
  createDeepgramStream: () => DeepgramStream;
  deepgramPrerecordedService: DeepgramPrerecordedService;
  ttsService: TextToSpeechService;
  calendarService: GoogleCalendarService;
  crmService: CrmService;
  smsService: ExotelSmsService;
  emailService: SendGridEmailService;
  conversationEngine: ConversationEngine;
  localVoiceSimulator: LocalVoiceSimulator;
}

function buildTtsService(config: AppConfig): TextToSpeechService {
  if (config.ttsProvider === "elevenlabs") {
    return new ElevenLabsStreamingTts(config.elevenLabsApiKey!, config.elevenLabsVoiceId!, config.elevenLabsModelId!);
  }

  return new SarvamTextToSpeech(
    config.sarvamApiKey!,
    config.sarvamModelId,
    config.sarvamLanguageCode,
    config.sarvamSpeaker,
    config.sarvamSampleRate
  );
}

export async function buildApp(config: AppConfig) {
  const app = Fastify({
    logger: {
      level: "info"
    }
  });

  const services = {
    prisma,
    exotelVoiceService: new ExotelVoiceService(config),
    callSessionStore: new CallSessionStore(),
    outboundJobStore: new OutboundJobStore(),
    simulatorSessionStore: new SimulatorSessionStore<SimulatorSessionInternal>(),
    createDeepgramStream: () =>
      new DeepgramStream(
        config.deepgramApiKey,
        config.deepgramModel,
        config.deepgramLanguage,
        config.deepgramEndpointingMs,
        config.deepgramUtteranceEndMs
      ),
    deepgramPrerecordedService: new DeepgramPrerecordedService(
      config.deepgramApiKey,
      config.deepgramModel,
      config.deepgramLanguage
    ),
    ttsService: buildTtsService(config),
    calendarService: new GoogleCalendarService(
      config.googleCalendarId,
      config.googleClientEmail,
      config.googlePrivateKey
    ),
    crmService: new CrmService(config),
    smsService: new ExotelSmsService(config),
    emailService: new SendGridEmailService(config.sendGridApiKey, config.sendGridFromEmail),
    conversationEngine: new ConversationEngine(config)
  } as Omit<AppServices, "localVoiceSimulator">;

  const appServices: AppServices = {
    ...services,
    localVoiceSimulator: undefined as unknown as LocalVoiceSimulator
  };
  appServices.localVoiceSimulator = new LocalVoiceSimulator(config, appServices, prisma);

  await app.register(fastifyFormbody);
  await app.register(fastifyWebsocket);

  await registerHealthRoutes(app);
  await registerVoiceRoutes(app, config, appServices);
  await registerApiRoutes(app, config, appServices);
  await registerAdminRoutes(app);

  app.addHook("onClose", async () => {
    await prisma.$disconnect();
  });

  return app;
}
