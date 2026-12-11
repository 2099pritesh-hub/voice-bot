import { describe, expect, it } from "vitest";
import { decryptJson, encryptJson, normalizePhoneNumber } from "../server/lib/crypto";

const testKey = Buffer.alloc(32, 7).toString("base64");

describe("crypto helpers", () => {
  it("round-trips encrypted JSON payloads", () => {
    const encrypted = encryptJson({ caller: "Jamie", reason: "SEO pricing" }, testKey);
    const decrypted = decryptJson<{ caller: string; reason: string }>(encrypted, testKey);

    expect(decrypted).toEqual({ caller: "Jamie", reason: "SEO pricing" });
  });

  it("normalizes phone numbers with a leading plus sign", () => {
    expect(normalizePhoneNumber("(555) 123-4567")).toBe("+5551234567");
  });
});
