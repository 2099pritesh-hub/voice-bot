import { buildBasicAuthHeader } from "../../server/lib/exotel";
import type { AppConfig } from "../../server/lib/types";

export class ExotelSmsService {
  constructor(private readonly config: AppConfig) {}

  async send(to: string, body: string): Promise<void> {
    if (!this.config.exotelSmsFrom) {
      return;
    }

    const url = `https://${this.config.exotelSubdomain}/v1/Accounts/${this.config.exotelAccountSid}/Sms/send`;
    const params = new URLSearchParams();
    params.set("From", this.config.exotelSmsFrom);
    params.set("To", to);
    params.set("Body", body);

    if (this.config.exotelSmsDltEntityId) {
      params.set("DltEntityId", this.config.exotelSmsDltEntityId);
    }
    if (this.config.exotelSmsDltTemplateId) {
      params.set("DltTemplateId", this.config.exotelSmsDltTemplateId);
    }

    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: buildBasicAuthHeader(this.config.exotelApiKey, this.config.exotelApiToken),
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: params
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Exotel SMS failed with ${response.status}: ${text}`);
    }
  }
}
