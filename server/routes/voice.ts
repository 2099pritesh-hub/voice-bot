import type { FastifyInstance } from "fastify";
import WebSocket from "ws";
import type { AppConfig } from "../lib/types";
import type { AppServices } from "../app";
import { buildExotelDynamicStreamResponse } from "../lib/exotel";
import { CallMediaSession } from "../call-media-session";

export async function registerVoiceRoutes(
  app: FastifyInstance,
  config: AppConfig,
  services: AppServices
): Promise<void> {
  app.get<{
    Querystring: {
      direction?: "inbound" | "outbound";
      jobId?: string;
      callType?: "lead_follow_up" | "consultation_reminder" | "re_engagement" | "review_request";
    };
  }>("/voice/exotel/stream-url", async (request) => {
    return buildExotelDynamicStreamResponse(config, {
      direction: request.query.direction ?? "inbound",
      jobId: request.query.jobId,
      callType: request.query.callType
    });
  });

  app.post<{
    Querystring: {
      direction?: "inbound" | "outbound";
      jobId?: string;
      callType?: "lead_follow_up" | "consultation_reminder" | "re_engagement" | "review_request";
    };
  }>("/voice/exotel/stream-url", async (request) => {
    return buildExotelDynamicStreamResponse(config, {
      direction: request.query.direction ?? "inbound",
      jobId: request.query.jobId,
      callType: request.query.callType
    });
  });

  app.post("/voice/exotel/status", async (request, reply) => {
    const body = request.body as Record<string, unknown>;
    app.log.info({ body }, "Exotel status callback");
    return reply.send({ ok: true });
  });

  app.get(
    "/ws/exotel-media",
    { websocket: true },
    async (socket: WebSocket) => {
      const session = new CallMediaSession(socket, app.log, config, services);
      await session.start();
    }
  );
}
