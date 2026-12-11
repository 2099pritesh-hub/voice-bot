CREATE TABLE IF NOT EXISTS "Call" (
  "id" TEXT PRIMARY KEY,
  "sid" TEXT NOT NULL UNIQUE,
  "direction" TEXT NOT NULL,
  "fromNumberHash" TEXT NOT NULL,
  "toNumberHash" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "outcome" TEXT,
  "summary" TEXT,
  "transcriptCiphertext" TEXT,
  "transcriptIv" TEXT,
  "metadataJson" JSONB,
  "startedAt" TIMESTAMP NOT NULL,
  "endedAt" TIMESTAMP,
  "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "Lead" (
  "id" TEXT PRIMARY KEY,
  "callId" TEXT NOT NULL UNIQUE REFERENCES "Call"("id") ON DELETE CASCADE,
  "phoneHash" TEXT NOT NULL,
  "emailHash" TEXT,
  "contactCiphertext" TEXT NOT NULL,
  "contactIv" TEXT NOT NULL,
  "industry" TEXT,
  "mainChallenge" TEXT,
  "servicesInterested" JSONB,
  "timeline" TEXT,
  "budgetRange" TEXT,
  "isDecisionMaker" BOOLEAN,
  "source" TEXT,
  "crmStatus" TEXT,
  "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "Appointment" (
  "id" TEXT PRIMARY KEY,
  "callId" TEXT REFERENCES "Call"("id") ON DELETE SET NULL,
  "leadId" TEXT REFERENCES "Lead"("id") ON DELETE SET NULL,
  "contactCiphertext" TEXT NOT NULL,
  "contactIv" TEXT NOT NULL,
  "slotStart" TIMESTAMP NOT NULL,
  "slotEnd" TIMESTAMP NOT NULL,
  "timezone" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "calendarEventId" TEXT,
  "notes" TEXT,
  "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "Message" (
  "id" TEXT PRIMARY KEY,
  "callId" TEXT NOT NULL REFERENCES "Call"("id") ON DELETE CASCADE,
  "phoneHash" TEXT NOT NULL,
  "contactCiphertext" TEXT NOT NULL,
  "contactIv" TEXT NOT NULL,
  "urgency" TEXT NOT NULL,
  "resolvedFlag" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "SuppressionList" (
  "id" TEXT PRIMARY KEY,
  "phoneHash" TEXT NOT NULL UNIQUE,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "Lead_phoneHash_idx" ON "Lead" ("phoneHash");
CREATE INDEX IF NOT EXISTS "Message_phoneHash_idx" ON "Message" ("phoneHash");
