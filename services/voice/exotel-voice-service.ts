import { buildBasicAuthHeader, buildExotelFlowUrl, buildExotelStreamWebsocketUrl } from "../../server/lib/exotel";
import type { AppConfig, OutboundCallContext } from "../../server/lib/types";

interface ExotelOutboundCallResult {
  callSid: string;
  status: string;
  raw: unknown;
  streamUrl: string;
}

export class ExotelVoiceService {
  constructor(private readonly config: AppConfig) {}

  private get agentStreamConnectUrl(): string {
    return `https://${this.config.exotelSubdomain}/v1/accounts/${this.config.exotelAccountSid}/calls/connect`;
  }

  private get flowConnectUrl(): string {
    return `https://${this.config.exotelSubdomain}/v1/Accounts/${this.config.exotelAccountSid}/Calls/connect`;
  }

  private async postForm(url: string, body: URLSearchParams): Promise<Response> {
    return fetch(url, {
      method: "POST",
      headers: {
        Authorization: buildBasicAuthHeader(this.config.exotelApiKey, this.config.exotelApiToken),
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body
    });
  }

  async createOutboundStreamingCall(
    payload: OutboundCallContext,
    jobId: string
  ): Promise<ExotelOutboundCallResult> {
    const streamUrl = buildExotelStreamWebsocketUrl(this.config, {
      direction: "outbound",
      jobId,
      callType: payload.callType
    });

    const params = new URLSearchParams();
    params.set("from", payload.phoneNumber);
    params.set("callerid", this.config.exotelCallerId);
    params.set("streamurl", streamUrl);
    params.set("streamtype", "bidirectional");
    params.set("customfield", jobId);
    params.set("record", this.config.exotelRecordCalls ? "true" : "false");
    params.set("statuscallback", `${this.config.publicBaseUrl}/voice/exotel/status`);
    params.append("statuscallbackevents[]", "answered");
    params.append("statuscallbackevents[]", "terminal");

    const response = await this.postForm(this.agentStreamConnectUrl, params);
    const result = (await response.json()) as Record<string, any>;

    if (!response.ok) {
      throw new Error(result?.message || `Exotel outbound call failed with ${response.status}`);
    }

    const call = (result.call ?? result.Call ?? {}) as Record<string, any>;
    return {
      callSid: String(call.sid ?? call.Sid ?? ""),
      status: String(call.status ?? call.Status ?? "unknown"),
      raw: result,
      streamUrl
    };
  }

  async createOutboundFlowCall(
    payload: OutboundCallContext,
    flowUrl: string,
    jobId: string
  ): Promise<ExotelOutboundCallResult> {
    const params = new URLSearchParams();
    params.set("From", payload.phoneNumber);
    params.set("CallerId", this.config.exotelCallerId);
    params.set("Url", flowUrl);
    params.set("CustomField", jobId);
    params.set("Record", this.config.exotelRecordCalls ? "true" : "false");
    params.set("StatusCallback", `${this.config.publicBaseUrl}/voice/exotel/status`);
    params.set("StatusCallbackEvents", "terminal,answered");

    const response = await this.postForm(this.flowConnectUrl, params);
    const result = (await response.json()) as Record<string, any>;

    if (!response.ok) {
      throw new Error(result?.message || `Exotel flow call failed with ${response.status}`);
    }

    const call = (result.call ?? result.Call ?? {}) as Record<string, any>;
    return {
      callSid: String(call.sid ?? call.Sid ?? ""),
      status: String(call.status ?? call.Status ?? "unknown"),
      raw: result,
      streamUrl: flowUrl
    };
  }

  getConfiguredFlowUrl(): string | undefined {
    return buildExotelFlowUrl(this.config);
  }
}
