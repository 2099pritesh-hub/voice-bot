export interface CrmLeadPayload {
  name?: string;
  phone: string;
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
  leadTemperature?: string;
  qualified?: boolean;
  notes?: string;
  sourceCallSid?: string;
}

export class HubSpotAdapter {
  constructor(private readonly accessToken: string) {}

  async sendLead(payload: CrmLeadPayload): Promise<void> {
    const response = await fetch("https://api.hubapi.com/crm/v3/objects/contacts", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        properties: {
          firstname: payload.name,
          email: payload.email,
          phone: payload.phone,
          company: payload.company,
          industry: payload.industry,
          hs_lead_status: "NEW",
          website: payload.website,
          lifecyclestage: "lead"
        }
      })
    });

    if (!response.ok && response.status !== 409) {
      throw new Error(`HubSpot lead sync failed with ${response.status}`);
    }
  }
}
