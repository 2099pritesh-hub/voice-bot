# AI Voice Receptionist

A production-oriented starter for an Exotel-based AI voice receptionist for a digital marketing agency. It supports inbound calls routed through Exotel flows, outbound follow-up calls through Exotel Voice API / AgentStream, live speech-to-text, LLM tool orchestration, Sarvam voice responses, Google Calendar booking, CRM handoff, Exotel SMS, SendGrid email, and a built-in admin panel.

The editable business voice lives in `prompts/persona.yaml` and `prompts/faq.yaml`. Update those first so the receptionist sounds like your agency instead of the scaffold defaults.

## What’s Included

- `server/`: Fastify app, Exotel voice routes, websocket media orchestration, admin page serving
- `services/`: Deepgram, LLM, Sarvam/ElevenLabs TTS, Google Calendar, CRM, Exotel voice, and Exotel SMS adapters
- `prompts/`: editable YAML persona and FAQ files for non-developers
- `state/`: in-memory stores for active calls and outbound job context
- `prisma/`: Prisma schema
- `db/migrations/`: starter SQL migration
- `admin/`: built-in operations dashboard
- `tests/`: helper coverage for time-window and encryption logic

## Admin Panel

The app includes a built-in admin panel at:

```text
/admin
```

It includes:

- live analytics cards
- recent call summaries
- recent lead intake
- upcoming appointments
- open message queue
- suppression-list visibility
- outbound call launcher
- caller data-deletion action

## Architecture

1. Inbound calls are routed by Exotel into a Voicebot applet or AgentStream websocket connection.
2. Exotel opens a websocket to `/ws/exotel-media` and streams base64-encoded linear PCM audio.
3. The server forwards that PCM audio to Deepgram and combines finalized fragments until the complete utterance ends.
4. Complete caller turns are sent into the LLM conversation engine.
5. The LLM can call tools for availability, booking, lead logging, message capture, transfer, and wrap-up.
6. Each concise assistant reply is synthesized as one continuous response through the configured TTS provider.
7. The TTS output is emitted as 8kHz PCM audio and streamed back to Exotel; a playback marker prevents the final words from being clipped.
8. At call end, transcripts are encrypted and persisted, and follow-up actions are triggered from the tool layer.

## Exotel Modes

This project supports two Exotel voice patterns:

### 1. AgentStream direct connect

Best for outbound AI calls where you want Exotel to connect directly to your bot websocket without a separate flow.

Used by:

- `POST /api/outbound-calls` when no `EXOTEL_FLOW_ID` or `EXOTEL_FLOW_URL` is configured

### 2. Exotel flow + Voicebot applet

Best for inbound calls and any setup where you want greetings, IVR menus, DTMF collection, or transfer behavior after the bot stream ends.

Used by:

- inbound numbers configured in the Exotel dashboard
- `POST /api/outbound-calls` when `EXOTEL_FLOW_ID` or `EXOTEL_FLOW_URL` is configured

Important note:

- If you want a human handoff after the bot requests transfer, configure your Exotel flow as `Voicebot -> Transfer`.
- If you want the bot to simply end the call, configure the next applet as `Hangup` instead.
- Exotel flow behavior after the websocket closes is controlled in the Exotel dashboard, not inside this repo.

## Environment Variables

Copy `.env.example` to `.env` and replace the placeholder values with your real credentials:

```bash
cp .env.example .env
```

Important keys:

- `DEMO_MODE`: set to `true` if you want the admin panel to show polished sample data without real infrastructure
- `PUBLIC_BASE_URL`: public URL Exotel can reach. For real calls this should be public and typically HTTPS
- `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_ACCOUNT_SID`, `EXOTEL_SUBDOMAIN`: Exotel Voice API credentials
- `EXOTEL_CALLER_ID`: your ExoPhone or approved virtual number
- `EXOTEL_FLOW_ID` or `EXOTEL_FLOW_URL`: optional Exotel flow for inbound routing and transfer/hangup chaining
- `EXOTEL_SMS_FROM`: sender ID or ExoPhone for SMS
- `EXOTEL_SMS_DLT_ENTITY_ID`, `EXOTEL_SMS_DLT_TEMPLATE_ID`: required when sending SMS to Indian numbers under DLT rules
- `DEEPGRAM_API_KEY`: streaming and prerecorded STT
- `DEEPGRAM_MODEL`, `DEEPGRAM_LANGUAGE`: recognition model and caller language/accent
- `DEEPGRAM_ENDPOINTING_MS`, `DEEPGRAM_UTTERANCE_END_MS`: live-call pause and full-utterance timing controls
- `LLM_PROVIDER`, `GEMINI_*`, `ANTHROPIC_*`: choose the active LLM provider
- `TTS_PROVIDER`, `SARVAM_*`, `ELEVENLABS_*`: choose and configure the active TTS provider
- `DATABASE_URL`: PostgreSQL connection string
- `GOOGLE_*`: service account credentials for Calendar
- `CRM_WEBHOOK_URL` or `HUBSPOT_ACCESS_TOKEN`: lead handoff target
- `DATA_ENCRYPTION_KEY_BASE64`: 32-byte base64 key used to encrypt transcripts and contact payloads

Generate the encryption key like this:

```bash
openssl rand -base64 32
```

## Demo Setup

For a shareable local demo without live Exotel credentials, keep this in `.env`:

```bash
DEMO_MODE=true
```

Then run:

```bash
npm install
npm run dev
```

Open:

```text
http://127.0.0.1:3000/admin
```

## Real Exotel Setup

1. Install dependencies and generate the Prisma client.

```bash
npm install
npm run prisma:generate
```

2. Apply your database migration.

```bash
npx prisma migrate dev --name init
```

3. Start the server.

```bash
npm run dev
```

4. Expose it publicly if you are testing from your laptop.

```bash
ngrok http 3000
```

5. Set `PUBLIC_BASE_URL` to that public URL.

### Inbound setup in Exotel

Create or update an Exotel flow in App Bazaar with a Voicebot applet.

Recommended Voicebot URL:

```text
https://YOUR_PUBLIC_DOMAIN/voice/exotel/stream-url
```

Exotel will call that endpoint and receive a JSON response containing the websocket URL.

If you want a fixed websocket URL instead, you can point the applet directly to:

```text
wss://YOUR_PUBLIC_DOMAIN/ws/exotel-media?direction=inbound
```

### Outbound setup

Use the admin panel or call:

```text
POST /api/outbound-calls
```

Example payload:

```json
{
  "phoneNumber": "+15551234567",
  "callType": "consultation_reminder",
  "recipientTimezone": "America/Chicago",
  "windowStart": "08:00",
  "windowEnd": "21:00",
  "context": {
    "appointmentIso": "2026-07-24T16:00:00.000Z",
    "contactName": "Jamie"
  }
}
```

If `EXOTEL_FLOW_ID` or `EXOTEL_FLOW_URL` is configured, outbound calls use that flow. Otherwise they use direct AgentStream websocket dialing.

## API Endpoints

- `GET /admin`: built-in admin console
- `GET /api/admin/dashboard`: dashboard payload for the built-in admin panel
- `GET /api/analytics`: call counts, leads, bookings, transfer rate
- `POST /api/outbound-calls`: trigger outbound lead follow-up, reminders, re-engagement, or review requests
- `DELETE /api/callers/:phoneNumber`: delete stored records associated with a caller phone number hash
- `GET /voice/exotel/stream-url`: returns a dynamic websocket URL for Exotel Voicebot applets
- `POST /voice/exotel/stream-url`: same as above for providers that request via POST
- `POST /voice/exotel/status`: Exotel status callback receiver
- `GET /ws/exotel-media`: websocket endpoint for Exotel bidirectional media streams
- `GET /health`: health check

## Compliance Notes

- The assistant discloses that it is AI at the start of each call.
- Recording laws vary by location. The scaffold includes a configurable notice, but you should confirm the exact legal language before enabling it.
- Pricing is intentionally framed as general guidance only.
- Marketing outcomes must not be guaranteed; keep that rule in the persona config.
- Outbound opt-outs are treated as immediate and irreversible and are written to the suppression list.
- SMS to Indian numbers requires DLT setup in Exotel.

## Deployment Notes

This app needs a long-running process with persistent websocket support. Good fits include Render, Fly.io, ECS, or EC2.

Before production:

- replace scaffold values in `prompts/`
- replace placeholder secrets in `.env`
- use a real PostgreSQL instance with encryption at rest
- put authentication in front of `/admin` and `/api/admin/*`
- IP-allowlist Exotel webhook and websocket traffic where possible
- verify Exotel flow behavior for `Voicebot -> Transfer` and `Voicebot -> Hangup`
- test DLT-configured SMS delivery if your recipients are in India
- load-test concurrent websocket sessions

## Verification

```bash
npm run build
npm test
```
