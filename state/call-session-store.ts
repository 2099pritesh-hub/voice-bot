import type { ActiveCallState } from "../server/lib/types";

export class CallSessionStore {
  private readonly sessions = new Map<string, ActiveCallState>();

  set(callSid: string, state: ActiveCallState): void {
    this.sessions.set(callSid, state);
  }

  get(callSid: string): ActiveCallState | undefined {
    return this.sessions.get(callSid);
  }

  delete(callSid: string): void {
    this.sessions.delete(callSid);
  }
}
