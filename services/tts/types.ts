export interface TextToSpeechService {
  synthesize(text: string, onFrame: (frame: Buffer) => Promise<void>, signal?: AbortSignal): Promise<void>;
}
