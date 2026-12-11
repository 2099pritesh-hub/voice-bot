import { EventEmitter } from "node:events";
import WebSocket from "ws";
import type { TranscriptEvent } from "../../server/lib/types";

interface DeepgramResultPayload {
  type?: string;
  channel?: {
    alternatives?: Array<{
      transcript?: string;
    }>;
  };
  is_final?: boolean;
  speech_final?: boolean;
}

export class DeepgramStream extends EventEmitter {
  private socket?: WebSocket;

  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly language: string,
    private readonly endpointingMs: number,
    private readonly utteranceEndMs: number
  ) {
    super();
  }

  async connect(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const params = new URLSearchParams({
        encoding: "linear16",
        sample_rate: "8000",
        channels: "1",
        model: this.model,
        language: this.language,
        smart_format: "true",
        punctuate: "true",
        interim_results: "true",
        vad_events: "true",
        endpointing: String(this.endpointingMs),
        utterance_end_ms: String(this.utteranceEndMs)
      });
      this.socket = new WebSocket(
        `wss://api.deepgram.com/v1/listen?${params.toString()}`,
        {
          headers: {
            Authorization: `Token ${this.apiKey}`
          }
        }
      );

      this.socket.once("open", () => resolve());
      this.socket.once("error", reject);
      this.socket.on("message", (message: WebSocket.RawData) => {
        try {
          const parsed = JSON.parse(message.toString()) as DeepgramResultPayload;
          if (parsed.type === "UtteranceEnd") {
            this.emit("transcript", {
              isFinal: true,
              utteranceEnd: true,
              transcript: ""
            } satisfies TranscriptEvent);
            return;
          }

          const transcript = parsed.channel?.alternatives?.[0]?.transcript?.trim();
          if (!transcript) {
            return;
          }

          const event: TranscriptEvent = {
            isFinal: Boolean(parsed.is_final),
            speechFinal: Boolean(parsed.speech_final),
            transcript
          };
          this.emit("transcript", event);
        } catch (error) {
          this.emit("error", error);
        }
      });
      this.socket.on("close", () => this.emit("close"));
    });
  }

  sendAudio(base64Mulaw: string): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(Buffer.from(base64Mulaw, "base64"));
    }
  }

  close(): void {
    this.socket?.close();
  }
}
