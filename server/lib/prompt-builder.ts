import type { ActiveCallState, AppConfig, OutboundCallContext } from "./types";

export function buildFaqSection(config: AppConfig): string {
  return config.faq.faqs.map((faq) => `Q: ${faq.question}\nA: ${faq.answer}`).join("\n\n");
}

export function buildSystemPrompt(
  config: AppConfig,
  state: ActiveCallState,
  outboundContext?: Partial<OutboundCallContext>
): string {
  const servicesSentence = config.persona.servicesList.join(", ");
  const template = config.persona.systemPromptTemplate
    .replace(/{{bot_name}}/g, config.persona.botName)
    .replace(/{{agency_name}}/g, config.persona.agencyName)
    .replace(/{{services_sentence}}/g, servicesSentence);

  const runtimeFacts = [
    `Agency timezone: ${config.persona.timezone}`,
    `Business hours active: ${state.afterHours ? "no, after-hours flow is active" : "yes"}`,
    `Human transfer number available: ${config.persona.humanTransferNumber || config.humanTransferNumber}`,
    `Recording notice enabled: ${String(config.enableRecordingNotice || config.persona.recordingNoticeEnabled)}`,
    outboundContext?.callType ? `Outbound call type: ${outboundContext.callType}` : "",
    outboundContext?.context ? `Outbound context JSON: ${JSON.stringify(outboundContext.context)}` : "",
    `Lead details captured so far: ${JSON.stringify(state.lead)}`,
    state.lastToolResult ? `Most recent tool result: ${state.lastToolResult}` : ""
  ].filter(Boolean);

  return [
    template,
    "",
    "Knowledge base:",
    buildFaqSection(config),
    "",
    "Runtime facts:",
    runtimeFacts.join("\n")
  ].join("\n");
}
