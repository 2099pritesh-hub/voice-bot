export class SentenceChunker {
  private buffer = "";

  push(text: string): string[] {
    this.buffer += text;
    const chunks: string[] = [];
    const parts = this.buffer.split(/(?<=[.!?])\s+/);

    if (parts.length === 1) {
      return chunks;
    }

    this.buffer = parts.pop() ?? "";
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed) {
        chunks.push(trimmed);
      }
    }

    return chunks;
  }

  flush(): string[] {
    const trimmed = this.buffer.trim();
    this.buffer = "";
    return trimmed ? [trimmed] : [];
  }
}
