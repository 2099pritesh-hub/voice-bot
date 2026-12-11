import type { AppConfig } from "../../server/lib/types";
import { HubSpotAdapter, type CrmLeadPayload } from "./hubspot-adapter";

export class CrmService {
  private readonly hubspot?: HubSpotAdapter;

  constructor(private readonly config: AppConfig) {
    if (config.crmProvider === "hubspot" && config.hubspotAccessToken) {
      this.hubspot = new HubSpotAdapter(config.hubspotAccessToken);
    }
  }

  async sendLead(payload: CrmLeadPayload): Promise<void> {
    if (this.config.crmWebhookUrl) {
      const response = await fetch(this.config.crmWebhookUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json"
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        throw new Error(`CRM webhook failed with ${response.status}`);
      }
    }

    if (this.hubspot) {
      await this.hubspot.sendLead(payload);
    }
  }
}
