import type { LeadCapture } from "./types";

function hasPositiveValue(value?: string): boolean {
  if (!value?.trim()) {
    return false;
  }

  return !/\b(no|none|zero|not yet|not set|don't have|do not have)\b/i.test(value);
}

function wantsMoreLeads(lead: LeadCapture): boolean {
  const text = [lead.mainChallenge, lead.businessGoals, lead.notes].filter(Boolean).join(" ");
  return /\b(leads?|customers?|appointments?|sales|revenue|grow|growth|pipeline|conversion)\b/i.test(text);
}

function hasNearTermTimeline(timeline?: string): boolean {
  if (!timeline) {
    return false;
  }

  return /\b(now|asap|immediately|this month|next month|within (?:one|two|three|1|2|3) months?|[1-3]\s*months?|quarter)\b/i.test(
    timeline
  );
}

function hasMeaningfulRevenue(revenueRange?: string): boolean {
  if (!revenueRange) {
    return false;
  }

  const normalized = revenueRange.toLowerCase().replace(/,/g, "");
  if (/\b(six figures?|seven figures?|crore|million)\b/.test(normalized)) {
    return true;
  }

  const amounts = [...normalized.matchAll(/(\d+(?:\.\d+)?)\s*(k|m|lakh)?/g)].map((match) => {
    const value = Number(match[1]);
    const multiplier = match[2] === "m" ? 1_000_000 : match[2] === "lakh" ? 100_000 : match[2] === "k" ? 1_000 : 1;
    return value * multiplier;
  });
  return amounts.some((amount) => amount >= 100_000);
}

export function enrichLeadQualification(lead: LeadCapture): LeadCapture {
  let score = 0;

  if (lead.isDecisionMaker) score += 20;
  if (hasPositiveValue(lead.budgetRange)) score += 20;
  if (wantsMoreLeads(lead)) score += 20;
  if ((lead.currentMarketingChannels?.length ?? 0) > 0) score += 15;
  if (hasNearTermTimeline(lead.timeline)) score += 10;
  if (hasMeaningfulRevenue(lead.revenueRange)) score += 10;
  if (/\b(grow|growth|scale|expan)/i.test(lead.businessGoals ?? "")) score += 5;

  const qualified =
    Boolean(lead.isDecisionMaker) &&
    hasPositiveValue(lead.budgetRange) &&
    (wantsMoreLeads(lead) || Boolean(lead.businessGoals?.trim()));

  return {
    ...lead,
    leadScore: score,
    leadTemperature: score >= 70 ? "hot" : score >= 40 ? "warm" : "cold",
    qualified
  };
}
