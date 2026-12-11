import { TextToSpeechService } from "./types";

const FRAME_SIZE_BYTES = 3200;

function padLinear16Chunk(input: Buffer): Buffer {
  const rounded = Math.ceil(input.length / 320) * 320;
  const target = Math.max(FRAME_SIZE_BYTES, rounded);

  if (target === input.length) {
    return input;
  }

  const padded = Buffer.alloc(target);
  input.copy(padded);
  return padded;
}

interface SarvamErrorResponse {
  error?: { message?: string; code?: string };
  detail?: string | { message?: string; code?: string; type?: string };
  message?: string;
}

export class SarvamTextToSpeech implements TextToSpeechService {
  constructor(
    private readonly apiKey: string,
    private readonly modelId: string,
    private readonly languageCode: string,
    private readonly speaker: string,
    private readonly sampleRate: number
  ) {}

  private async createError(response: Response): Promise<Error> {
    let detail = "";

    try {
      const payload = (await response.json()) as SarvamErrorResponse;
      if (typeof payload.detail === "string") {
        detail = payload.detail;
      } else if (payload.detail) {
        detail = [payload.detail.message, payload.detail.code, payload.detail.type].filter(Boolean).join(" · ");
      } else if (payload.error) {
        detail = [payload.error.message, payload.error.code].filter(Boolean).join(" · ");
      } else if (payload.message) {
        detail = payload.message;
      }
    } catch {
      detail = response.statusText;
    }

    return new Error(detail ? `Sarvam TTS failed with ${response.status}: ${detail}` : `Sarvam TTS failed with ${response.status}`);
  }

  async synthesize(
    text: string,
    onFrame: (frame: Buffer) => Promise<void>,
    signal?: AbortSignal
  ): Promise<void> {
    const response = await fetch("https://api.sarvam.ai/text-to-speech/stream", {
      method: "POST",
      headers: {
        "api-subscription-key": this.apiKey,
        "content-type": "application/json",
        accept: "application/octet-stream"
      },
      body: JSON.stringify({
        text,
        model: this.modelId,
        target_language_code: this.languageCode,
        speaker: this.speaker,
        speech_sample_rate: this.sampleRate,
        output_audio_codec: "linear16",
        pace: 1.08,
        temperature: 0.4,
        enable_preprocessing: true
      }),
      signal
    });

    if (!response.ok) {
      throw await this.createError(response);
    }

    if (!response.body) {
      throw new Error("Sarvam streaming TTS returned an empty audio stream.");
    }

    const reader = response.body.getReader();
    let pending = Buffer.alloc(0);

    while (true) {
      if (signal?.aborted) {
        await reader.cancel();
        return;
      }

      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      pending = Buffer.concat([pending, Buffer.from(value)]);
      while (pending.length >= FRAME_SIZE_BYTES) {
        const frame = pending.subarray(0, FRAME_SIZE_BYTES);
        pending = pending.subarray(FRAME_SIZE_BYTES);
        await onFrame(frame);
      }
    }

    if (pending.length > 0 && !signal?.aborted) {
      await onFrame(padLinear16Chunk(pending));
    }
  }
}
