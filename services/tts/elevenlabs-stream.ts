import { TextToSpeechService } from "./types";

function decodeMuLawSample(sample: number): number {
  const muLaw = ~sample & 0xff;
  const sign = muLaw & 0x80;
  const exponent = (muLaw >> 4) & 0x07;
  const mantissa = muLaw & 0x0f;
  const magnitude = ((mantissa << 3) + 0x84) << exponent;
  return sign ? 0x84 - magnitude : magnitude - 0x84;
}

function muLawBufferToLinear16(input: Buffer): Buffer {
  const output = Buffer.allocUnsafe(input.length * 2);
  for (let index = 0; index < input.length; index += 1) {
    output.writeInt16LE(decodeMuLawSample(input[index]), index * 2);
  }
  return output;
}

function padLinear16Chunk(input: Buffer): Buffer {
  const minSize = 3200;
  const rounded = Math.ceil(input.length / 320) * 320;
  const target = Math.max(minSize, rounded);

  if (target === input.length) {
    return input;
  }

  const padded = Buffer.alloc(target);
  input.copy(padded);
  return padded;
}

export class ElevenLabsStreamingTts implements TextToSpeechService {
  constructor(
    private readonly apiKey: string,
    private readonly voiceId: string,
    private readonly modelId: string
  ) {}

  private async createError(response: Response): Promise<Error> {
    let detail = "";

    try {
      const payload = (await response.json()) as {
        detail?: { message?: string; code?: string; type?: string } | string;
        message?: string;
      };
      if (typeof payload.detail === "string") {
        detail = payload.detail;
      } else if (payload.detail) {
        detail = [payload.detail.message, payload.detail.code, payload.detail.type].filter(Boolean).join(" · ");
      } else if (payload.message) {
        detail = payload.message;
      }
    } catch {
      detail = response.statusText;
    }

    if (!detail && response.status === 402) {
      detail = "insufficient credits or billing is required for this ElevenLabs workspace";
    }

    return new Error(detail ? `ElevenLabs TTS failed with ${response.status}: ${detail}` : `ElevenLabs TTS failed with ${response.status}`);
  }

  async synthesize(
    text: string,
    onFrame: (frame: Buffer) => Promise<void>,
    signal?: AbortSignal
  ): Promise<void> {
    const params = new URLSearchParams({
      output_format: "ulaw_8000",
      optimize_streaming_latency: "3"
    });
    const response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${this.voiceId}/stream?${params.toString()}`,
      {
        method: "POST",
        headers: {
          "xi-api-key": this.apiKey,
          "content-type": "application/json",
          accept: "application/octet-stream"
        },
        body: JSON.stringify({
          text,
          model_id: this.modelId,
          voice_settings: {
            stability: 0.4,
            similarity_boost: 0.75
          }
        }),
        signal
      }
    );

    if (!response.ok) {
      throw await this.createError(response);
    }

    if (!response.body) {
      throw new Error("ElevenLabs TTS returned an empty audio stream.");
    }

    const reader = response.body.getReader();
    let pending = Buffer.alloc(0);

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      pending = Buffer.concat([pending, muLawBufferToLinear16(Buffer.from(value))]);
      while (pending.length >= 3200) {
        const frame = pending.subarray(0, 3200);
        pending = pending.subarray(3200);
        await onFrame(frame);
      }
    }

    if (pending.length > 0) {
      await onFrame(padLinear16Chunk(pending));
    }
  }
}
