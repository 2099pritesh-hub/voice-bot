import type { AppConfig, OutboundCallContext } from "./types";

function normalizeBaseUrl(publicBaseUrl: string): string {
  return publicBaseUrl.replace(/\/+$/, "");
}

function toWebsocketBase(publicBaseUrl: string): string {
  const normalized = normalizeBaseUrl(publicBaseUrl);
  if (normalized.startsWith("https://")) {
    return normalized.replace("https://", "wss://");
  }

  return normalized.replace("http://", "ws://");
}

export function getExotelApiBaseUrl(config: AppConfig): string {
  return `https://${config.exotelSubdomain}/v1/Accounts/${config.exotelAccountSid}`;
}

export function buildExotelFlowUrl(config: AppConfig): string | undefined {
  if (config.exotelFlowUrl) {
    return config.exotelFlowUrl;
  }

  if (!config.exotelFlowId) {
    return undefined;
  }

  return `https://my.exotel.com/${config.exotelAccountSid}/exoml/start_voice/${config.exotelFlowId}`;
}

export function buildExotelStreamWebsocketUrl(
  config: AppConfig,
  params: { direction: "inbound" | "outbound"; jobId?: string; callType?: OutboundCallContext["callType"] }
): string {
  const url = new URL(`${toWebsocketBase(config.publicBaseUrl)}/ws/exotel-media`);
  url.searchParams.set("direction", params.direction);
  if (params.jobId) {
    url.searchParams.set("jobId", params.jobId);
  }
  if (params.callType) {
    url.searchParams.set("callType", params.callType);
  }
  return url.toString();
}

export function buildExotelDynamicStreamResponse(
  config: AppConfig,
  params: { direction: "inbound" | "outbound"; jobId?: string; callType?: OutboundCallContext["callType"] }
): { url: string } {
  return {
    url: buildExotelStreamWebsocketUrl(config, params)
  };
}

export function buildBasicAuthHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
}
