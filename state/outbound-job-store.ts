import crypto from "node:crypto";
import type { OutboundCallContext } from "../server/lib/types";

export interface OutboundJobRecord extends OutboundCallContext {
  id: string;
  createdAt: string;
}

export class OutboundJobStore {
  private readonly jobs = new Map<string, OutboundJobRecord>();

  create(payload: OutboundCallContext): OutboundJobRecord {
    const record: OutboundJobRecord = {
      ...payload,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString()
    };
    this.jobs.set(record.id, record);
    return record;
  }

  get(id: string): OutboundJobRecord | undefined {
    return this.jobs.get(id);
  }
}
