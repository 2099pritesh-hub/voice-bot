import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import { buildSystemPrompt } from "../../server/lib/prompt-builder";
import { assistantToolSchemas } from "../../server/lib/tool-schemas";
import type {
  ActiveCallState,
  AppConfig,
  AssistantStreamEvent,
  ConversationMessage,
  OutboundCallContext,
  ToolCallRequest,
  ToolExecutionResult
} from "../../server/lib/types";

interface ToolEnabledCompletion {
  text: string;
  toolCalls: ToolCallRequest[];
}

const GEMINI_VOICE_GENERATION_CONFIG = {
  temperature: 0.3,
  max_output_tokens: 512,
  thinking_level: "minimal"
} as const;

interface ProviderMessage {
  role: "user" | "assistant";
  content: string;
}

interface GeminiFunctionTool {
  type: "function";
  name: string;
  description?: string;
  parameters: Record<string, unknown>;
}

function toProviderMessages(history: ConversationMessage[]): ProviderMessage[] {
  return history
    .filter(
      (message): message is ConversationMessage & { role: "user" | "assistant" } =>
        message.role === "user" || message.role === "assistant"
    )
    .map((message) => ({
      role: message.role,
      content: message.content
    }));
}

function toTranscript(messages: ProviderMessage[]): string {
  if (messages.length === 0) {
    return "No conversation history yet.";
  }

  return messages.map((message) => `${message.role === "user" ? "Caller" : "Assistant"}: ${message.content}`).join("\n");
}

function* streamText(text: string): Generator<AssistantStreamEvent> {
  const words = text.trim().split(/\s+/).filter(Boolean);
  let chunk = "";

  for (const word of words) {
    chunk = `${chunk} ${word}`.trim();
    if (chunk.split(/\s+/).length >= 8 || /[.!?]$/.test(word)) {
      yield { type: "text-delta", text: `${chunk} ` };
      chunk = "";
    }
  }

  if (chunk) {
    yield { type: "text-delta", text: chunk };
  }
}

export class ConversationEngine {
  private readonly gemini?: GoogleGenAI;
  private readonly anthropic?: Anthropic;
  private readonly geminiTools: GeminiFunctionTool[];

  constructor(private readonly config: AppConfig) {
    if (config.geminiApiKey) {
      this.gemini = new GoogleGenAI({ apiKey: config.geminiApiKey });
    }

    if (config.anthropicApiKey) {
      this.anthropic = new Anthropic({ apiKey: config.anthropicApiKey });
    }

    this.geminiTools = assistantToolSchemas.map((tool) => ({
      type: "function",
      name: tool.function.name,
      description: tool.function.description,
      parameters: tool.function.parameters as Record<string, unknown>
    }));
  }

  async *runTurn(params: {
    state: ActiveCallState;
    outboundContext?: Partial<OutboundCallContext>;
    executeTool: (toolCall: ToolCallRequest) => Promise<ToolExecutionResult>;
  }): AsyncGenerator<AssistantStreamEvent> {
    const systemPrompt = buildSystemPrompt(this.config, params.state, params.outboundContext);
    const messages = toProviderMessages(params.state.history);
    const assistantText = await this.resolveWithTools(systemPrompt, messages, params.executeTool);

    if (assistantText.trim()) {
      params.state.history.push({
        role: "assistant",
        content: assistantText
      });
    }

    yield* streamText(assistantText);
  }

  private async resolveWithTools(
    systemPrompt: string,
    baseMessages: ProviderMessage[],
    executeTool: (toolCall: ToolCallRequest) => Promise<ToolExecutionResult>
  ): Promise<string> {
    if (this.config.llmProvider === "anthropic") {
      return this.resolveWithAnthropic(systemPrompt, baseMessages, executeTool);
    }

    return this.resolveWithGemini(systemPrompt, baseMessages, executeTool);
  }

  private async resolveWithGemini(
    systemPrompt: string,
    baseMessages: ProviderMessage[],
    executeTool: (toolCall: ToolCallRequest) => Promise<ToolExecutionResult>
  ): Promise<string> {
    if (!this.gemini) {
      throw new Error("GEMINI_API_KEY is required when LLM_PROVIDER=gemini.");
    }

    let interaction = await this.gemini.interactions.create({
      model: this.config.geminiModel,
      system_instruction: systemPrompt,
      input: toTranscript(baseMessages),
      tools: this.geminiTools,
      generation_config: GEMINI_VOICE_GENERATION_CONFIG
    });

    let retriedIncompleteResponse = false;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const completion = this.readGeminiCompletion(interaction);

      if (completion.toolCalls.length === 0) {
        if (interaction.status === "incomplete" && !retriedIncompleteResponse) {
          retriedIncompleteResponse = true;
          interaction = await this.gemini.interactions.create({
            model: this.config.geminiModel,
            previous_interaction_id: interaction.id,
            input:
              "Your response was cut off. Restate it as one complete spoken reply under 20 words. Do not mention the cutoff.",
            generation_config: GEMINI_VOICE_GENERATION_CONFIG
          });
          continue;
        }

        if (interaction.status === "incomplete") {
          return "Thanks for sharing that. What is your biggest marketing challenge right now?";
        }

        return this.normalizeSpokenReply(completion.text);
      }

      const toolResults = [];
      for (const toolCall of completion.toolCalls) {
        const toolResult = await executeTool(toolCall);
        toolResults.push({
          type: "function_result" as const,
          name: toolCall.name,
          call_id: toolCall.id,
          result: toolResult.result
        });
      }

      interaction = await this.gemini.interactions.create({
        model: this.config.geminiModel,
        previous_interaction_id: interaction.id,
        input: toolResults,
        tools: this.geminiTools,
        generation_config: GEMINI_VOICE_GENERATION_CONFIG
      });
    }

    return "I have the information I need. A teammate will follow up shortly.";
  }

  private readGeminiCompletion(interaction: {
    output_text?: string;
    steps?: Array<Record<string, unknown>>;
  }): ToolEnabledCompletion {
    const toolCalls = (interaction.steps ?? [])
      .filter((step) => step.type === "function_call")
      .map((step) => ({
        id: String(step.id ?? ""),
        name: String(step.name ?? ""),
        argumentsJson: JSON.stringify(step.arguments ?? {})
      }));

    return {
      text: interaction.output_text ?? "",
      toolCalls
    };
  }

  private normalizeSpokenReply(text: string): string {
    const trimmed = text.trim();
    if (!trimmed || /[.!?]["')\]]?$/.test(trimmed)) {
      return trimmed;
    }

    return `${trimmed}.`;
  }

  private async resolveWithAnthropic(
    systemPrompt: string,
    baseMessages: ProviderMessage[],
    executeTool: (toolCall: ToolCallRequest) => Promise<ToolExecutionResult>
  ): Promise<string> {
    const messages: ProviderMessage[] = [...baseMessages];

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const completion = await this.completeWithAnthropic(systemPrompt, messages);

      if (completion.toolCalls.length === 0) {
        return completion.text;
      }

      messages.push({
        role: "assistant",
        content: `Using tools: ${completion.toolCalls.map((call) => call.name).join(", ")}`
      });

      for (const toolCall of completion.toolCalls) {
        const toolResult = await executeTool(toolCall);
        messages.push({
          role: "user",
          content: `Tool result from ${toolResult.name}: ${toolResult.result}`
        });
      }
    }

    return "I have the information I need. A teammate will follow up shortly.";
  }

  private async completeWithAnthropic(systemPrompt: string, messages: ProviderMessage[]): Promise<ToolEnabledCompletion> {
    if (!this.anthropic) {
      throw new Error("ANTHROPIC_API_KEY is required when LLM_PROVIDER=anthropic.");
    }

    const response = await this.anthropic.messages.create({
      model: this.config.anthropicModel,
      max_tokens: 180,
      system: systemPrompt,
      temperature: 0.3,
      messages,
      tools: assistantToolSchemas.map((tool) => ({
        name: tool.function.name,
        description: tool.function.description,
        input_schema: tool.function.parameters as unknown as Anthropic.Tool.InputSchema
      }))
    });

    const text = response.content
      .filter((item) => item.type === "text")
      .map((item) => item.text)
      .join(" ");

    const toolCalls = response.content
      .filter((item) => item.type === "tool_use")
      .map((item) => ({
        id: item.id,
        name: item.name,
        argumentsJson: JSON.stringify(item.input)
      }));

    return { text, toolCalls };
  }
}
