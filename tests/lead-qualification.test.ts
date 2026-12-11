import { describe, expect, it } from "vitest";
import { enrichLeadQualification } from "../server/lib/lead-qualification";

describe("enrichLeadQualification", () => {
  it("scores and qualifies a strong near-term prospect", () => {
    const lead = enrichLeadQualification({
      isDecisionMaker: true,
      budgetRange: "$3,000 per month",
      mainChallenge: "We need a steadier flow of qualified leads.",
      currentMarketingChannels: ["Google Ads", "referrals"],
      timeline: "within 2 months",
      revenueRange: "$500k yearly",
      businessGoals: "Scale into two new cities"
    });

    expect(lead.leadScore).toBe(100);
    expect(lead.leadTemperature).toBe("hot");
    expect(lead.qualified).toBe(true);
  });

  it("does not treat a missing budget as positive qualification", () => {
    const lead = enrichLeadQualification({
      isDecisionMaker: true,
      budgetRange: "No budget yet",
      mainChallenge: "We need more customers"
    });

    expect(lead.leadScore).toBe(40);
    expect(lead.leadTemperature).toBe("warm");
    expect(lead.qualified).toBe(false);
  });
});
