interface DeepgramPrerecordedResponse {
  results?: {
    channels?: Array<{
      alternatives?: Array<{
        transcript?: string;
      }>;
    }>;
  };
}

export class DeepgramPrerecordedService {
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly language: string
  ) {}

  async transcribeAudio(audioBuffer: Buffer, mimeType: string): Promise<string> {
    const params = new URLSearchParams({
      model: this.model,
      language: this.language,
      smart_format: "true",
      punctuate: "true"
    });
    const response = await fetch(`https://api.deepgram.com/v1/listen?${params.toString()}`, {
      method: "POST",
      headers: {
        Authorization: `Token ${this.apiKey}`,
        "Content-Type": mimeType
      },
      body: new Uint8Array(audioBuffer)
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Deepgram prerecorded transcription failed with ${response.status}: ${text}`);
    }

    const result = (await response.json()) as DeepgramPrerecordedResponse;
    return result.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ?? "";
  }
}
