import crypto from "node:crypto";

export interface SimulatorSessionRecord {
  id: string;
  state: any;
}

export class SimulatorSessionStore<TState> {
  private readonly sessions = new Map<string, TState>();

  create(initialState: TState): { id: string; state: TState } {
    const id = crypto.randomUUID();
    this.sessions.set(id, initialState);
    return { id, state: initialState };
  }

  get(id: string): TState | undefined {
    return this.sessions.get(id);
  }

  set(id: string, state: TState): void {
    this.sessions.set(id, state);
  }

  list(): Array<{ id: string; state: TState }> {
    return Array.from(this.sessions.entries()).map(([id, state]) => ({ id, state }));
  }

  delete(id: string): void {
    this.sessions.delete(id);
  }
}
