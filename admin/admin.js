const dashboardUrl = "/api/admin/dashboard";
const outboundUrl = "/api/outbound-calls";
const simulatorStartUrl = "/api/simulator/start";

const HANDS_FREE_SILENCE_MS = 1800;
const HANDS_FREE_MIN_SPEECH_MS = 700;
const HANDS_FREE_MIN_RMS_THRESHOLD = 0.011;

const elements = {
  metricCards: document.querySelector("#metric-cards"),
  agencyOverview: document.querySelector("#agency-overview"),
  recentCalls: document.querySelector("#recent-calls"),
  recentLeads: document.querySelector("#recent-leads"),
  appointments: document.querySelector("#appointments"),
  messages: document.querySelector("#messages"),
  suppressionList: document.querySelector("#suppression-list"),
  statusPill: document.querySelector("#status-pill"),
  lastUpdated: document.querySelector("#last-updated"),
  outboundForm: document.querySelector("#outbound-form"),
  outboundResult: document.querySelector("#outbound-result"),
  deleteForm: document.querySelector("#delete-form"),
  deleteResult: document.querySelector("#delete-result"),
  refreshButton: document.querySelector("#refresh-dashboard"),
  emptyStateTemplate: document.querySelector("#empty-state-template"),
  simulatorStartForm: document.querySelector("#simulator-start-form"),
  simulatorTextForm: document.querySelector("#simulator-text-form"),
  simulatorText: document.querySelector("#simulator-text"),
  simulatorStatus: document.querySelector("#simulator-status"),
  simulatorTranscript: document.querySelector("#simulator-transcript"),
  simulatorFields: document.querySelector("#simulator-fields"),
  simulatorPersistence: document.querySelector("#simulator-persistence"),
  simulatorAutoVoice: document.querySelector("#simulator-auto-voice"),
  simulatorRecordButton: document.querySelector("#simulator-record"),
  simulatorStopButton: document.querySelector("#simulator-stop"),
  simulatorAudio: document.querySelector("#simulator-audio")
};

const simulatorState = {
  sessionId: null,
  busy: false,
  autoMode: false,
  audioChunks: [],
  mediaRecorder: null,
  stream: null,
  audioObjectUrl: null,
  assistantSpeaking: false,
  lastSnapshot: null,
  monitorFrame: null,
  audioContext: null,
  analyser: null,
  sourceNode: null
};

function formatDate(value) {
  if (!value) {
    return "Unknown time";
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

function formatPercent(value) {
  return `${Math.round((value || 0) * 100)}%`;
}

function createEmptyState(label = "Nothing here yet.") {
  const fragment = elements.emptyStateTemplate.content.cloneNode(true);
  fragment.querySelector(".empty-state").textContent = label;
  return fragment;
}

function createBadge(label, tone = "") {
  const badge = document.createElement("span");
  badge.className = `badge ${tone}`.trim();
  badge.textContent = label;
  return badge;
}

function createListItem(title, body, metaBadges = []) {
  const item = document.createElement("article");
  item.className = "list-item";

  const heading = document.createElement("strong");
  heading.textContent = title;

  const paragraph = document.createElement("p");
  paragraph.textContent = body;

  const meta = document.createElement("div");
  meta.className = "list-meta";
  metaBadges.forEach((badge) => meta.appendChild(badge));

  item.append(heading, paragraph);
  if (metaBadges.length > 0) {
    item.appendChild(meta);
  }

  return item;
}

function renderMetrics(analytics) {
  const cards = [
    {
      label: "Calls handled",
      value: analytics.callsHandled,
      subtext: "Total inbound and outbound sessions recorded"
    },
    {
      label: "Leads qualified",
      value: analytics.leadsQualified,
      subtext: "Prospects saved to the qualification pipeline"
    },
    {
      label: "Bookings made",
      value: analytics.bookingsMade,
      subtext: "Consultations converted on the phone"
    },
    {
      label: "Transfer rate",
      value: formatPercent(analytics.transferRate),
      subtext: "Share of calls handed to a human"
    }
  ];

  elements.metricCards.innerHTML = "";
  cards.forEach((card) => {
    const wrapper = document.createElement("article");
    wrapper.className = "metric-card";
    wrapper.innerHTML = `
      <p class="metric-label">${card.label}</p>
      <p class="metric-value">${card.value}</p>
      <p class="metric-subtext">${card.subtext}</p>
    `;
    elements.metricCards.appendChild(wrapper);
  });
}

function renderAgency(agency) {
  elements.agencyOverview.innerHTML = "";

  const items = [
    {
      title: `${agency.botName} for ${agency.agencyName}`,
      body: `Timezone: ${agency.timezone}. LLM provider: ${agency.llmProvider}. CRM mode: ${agency.crmProvider}.`
    },
    {
      title: "Services covered",
      body: agency.servicesList.join(", ") || "No services configured yet."
    },
    {
      title: "Recording notice",
      body: agency.recordingNoticeEnabled
        ? "Enabled. Confirm the legal language is correct for your location."
        : "Disabled. Only enable after confirming legal requirements."
    },
    {
      title: "Business hours",
      body: Object.entries(agency.businessHours || {})
        .map(([day, window]) => `${day}: ${window.start} - ${window.end}`)
        .join(" | ") || "No business hours configured."
    }
  ];

  items.forEach((item) => {
    const node = document.createElement("article");
    node.className = "config-item";
    node.innerHTML = `<strong>${item.title}</strong><p>${item.body}</p>`;
    elements.agencyOverview.appendChild(node);
  });
}

function renderCollection(container, items, mapItem, emptyText) {
  container.innerHTML = "";
  if (!items || items.length === 0) {
    container.appendChild(createEmptyState(emptyText));
    return;
  }

  items.forEach((item) => container.appendChild(mapItem(item)));
}

function renderDashboard(data) {
  renderMetrics(data.analytics);
  renderAgency(data.agency);

  renderCollection(
    elements.recentCalls,
    data.recentCalls,
    (call) =>
      createListItem(
        `${call.direction.toUpperCase()} · ${call.sid}`,
        `${call.summary || "No call summary captured yet."} Started ${formatDate(call.startedAt)}.`,
        [
          createBadge(call.status || "unknown"),
          createBadge(call.outcome || "no outcome"),
          createBadge(call.endedAt ? `Ended ${formatDate(call.endedAt)}` : "Still active")
        ]
      ),
    "No calls recorded yet."
  );

  renderCollection(
    elements.recentLeads,
    data.recentLeads,
    (lead) =>
      createListItem(
        `${lead.name}${lead.company ? ` · ${lead.company}` : ""}`,
        `${lead.mainChallenge || "No primary challenge captured yet."}${
          lead.currentMarketingChannels?.length ? ` Current channels: ${lead.currentMarketingChannels.join(", ")}.` : ""
        }${lead.phone ? ` Contact: ${lead.phone}.` : ""}`,
        [
          createBadge(`${lead.leadTemperature || "cold"} · ${lead.leadScore || 0}/100`, lead.leadTemperature === "hot" ? "warning" : ""),
          createBadge(lead.industry || "industry n/a"),
          createBadge(lead.timeline || "timeline n/a"),
          createBadge(lead.budgetRange || "budget n/a"),
          createBadge(lead.qualified ? "qualified" : lead.isDecisionMaker ? "decision maker" : "qualifying")
        ]
      ),
    "No qualified leads yet."
  );

  renderCollection(
    elements.appointments,
    data.upcomingAppointments,
    (appointment) =>
      createListItem(
        `${appointment.name} · ${formatDate(appointment.slotStart)}`,
        `${appointment.email || "No email"}${appointment.phone ? ` · ${appointment.phone}` : ""}`,
        [createBadge(appointment.status), createBadge(appointment.timezone)]
      ),
    "No upcoming appointments."
  );

  renderCollection(
    elements.messages,
    data.openMessages,
    (message) =>
      createListItem(
        `${message.name} · ${message.callbackNumber || "No callback number"}`,
        message.reason,
        [
          createBadge(message.urgency, String(message.urgency).toLowerCase().includes("urgent") ? "warning" : ""),
          createBadge(formatDate(message.createdAt))
        ]
      ),
    "No open messages."
  );

  renderCollection(
    elements.suppressionList,
    data.suppressionList,
    (entry) =>
      createListItem(
        `Suppressed ${entry.phoneHashPreview}`,
        entry.reason,
        [createBadge(formatDate(entry.createdAt), "danger")]
      ),
    "No numbers are currently suppressed."
  );

  const isDemo = Boolean(data.meta?.demoMode);
  elements.statusPill.textContent = isDemo ? "Demo Mode" : "Synced";
  elements.lastUpdated.textContent = isDemo
    ? `Sample and live demo data refreshed ${new Date().toLocaleTimeString()}`
    : `Last updated ${new Date().toLocaleTimeString()}`;
}

async function loadDashboard() {
  elements.statusPill.textContent = "Syncing";

  try {
    const response = await fetch(dashboardUrl);
    if (!response.ok) {
      const problem = await response.json().catch(() => null);
      throw new Error(problem?.error || `Dashboard request failed with ${response.status}`);
    }

    const data = await response.json();
    renderDashboard(data);
  } catch (error) {
    elements.statusPill.textContent = "Error";
    elements.lastUpdated.textContent = error.message;
  }
}

function setSimulatorStatus(message) {
  elements.simulatorStatus.textContent = message;
}

function bytesFromBase64(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function revokeSimulatorAudioUrl() {
  if (simulatorState.audioObjectUrl) {
    URL.revokeObjectURL(simulatorState.audioObjectUrl);
    simulatorState.audioObjectUrl = null;
  }
}

function canUseBrowserSpeech() {
  return typeof window.speechSynthesis !== "undefined" && typeof window.SpeechSynthesisUtterance !== "undefined";
}

function isSessionClosed(snapshot = simulatorState.lastSnapshot) {
  return Boolean(snapshot?.callState?.status && snapshot.callState.status !== "in_progress");
}

function setVoiceButtons() {
  elements.simulatorRecordButton.disabled = simulatorState.autoMode || !simulatorState.sessionId || isSessionClosed();
  elements.simulatorStopButton.disabled = !simulatorState.autoMode;
}

function cleanupMonitor() {
  if (simulatorState.monitorFrame) {
    cancelAnimationFrame(simulatorState.monitorFrame);
    simulatorState.monitorFrame = null;
  }
}

function stopCurrentRecorder() {
  cleanupMonitor();
  if (simulatorState.mediaRecorder && simulatorState.mediaRecorder.state !== "inactive") {
    simulatorState.mediaRecorder.stop();
  }
}

function releaseMicrophone() {
  simulatorState.stream?.getTracks().forEach((track) => track.stop());
  simulatorState.stream = null;

  simulatorState.sourceNode?.disconnect();
  simulatorState.sourceNode = null;
  simulatorState.analyser = null;

  if (simulatorState.audioContext && simulatorState.audioContext.state !== "closed") {
    void simulatorState.audioContext.close();
  }
  simulatorState.audioContext = null;
}

function stopHandsFreeVoiceDemo(message, releaseMic = true) {
  simulatorState.autoMode = false;
  cleanupMonitor();
  stopCurrentRecorder();
  if (releaseMic) {
    releaseMicrophone();
  }
  setVoiceButtons();
  if (message) {
    setSimulatorStatus(message);
  }
}

async function ensureMicrophoneStream() {
  if (simulatorState.stream) {
    return simulatorState.stream;
  }

  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    throw new Error("This browser does not support microphone recording. Use the text turn box instead.");
  }

  simulatorState.stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    }
  });

  if (!simulatorState.audioContext || simulatorState.audioContext.state === "closed") {
    simulatorState.audioContext = new AudioContext();
  }
  if (simulatorState.audioContext.state === "suspended") {
    await simulatorState.audioContext.resume();
  }

  simulatorState.sourceNode?.disconnect();
  simulatorState.sourceNode = simulatorState.audioContext.createMediaStreamSource(simulatorState.stream);
  simulatorState.analyser = simulatorState.audioContext.createAnalyser();
  simulatorState.analyser.fftSize = 2048;
  simulatorState.sourceNode.connect(simulatorState.analyser);

  return simulatorState.stream;
}

function explainAudioWarning(warning) {
  if (!warning) {
    return "";
  }

  if (warning.includes("402")) {
    return "The speech provider returned 402, which usually means billing, credits, or plan access needs attention.";
  }

  return warning;
}

function speakWithBrowser(text, complete) {
  if (!text || !canUseBrowserSpeech()) {
    complete();
    return "none";
  }

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = 1.04;
  utterance.pitch = 1;
  utterance.onstart = () => {
    simulatorState.assistantSpeaking = true;
  };
  utterance.onend = complete;
  utterance.onerror = complete;
  window.speechSynthesis.speak(utterance);
  return "browser";
}

async function playAssistantAudio(audioBase64, text, onComplete) {
  revokeSimulatorAudioUrl();
  simulatorState.assistantSpeaking = false;

  elements.simulatorAudio.onplay = null;
  elements.simulatorAudio.onended = null;
  elements.simulatorAudio.onpause = null;
  elements.simulatorAudio.onerror = null;

  if (canUseBrowserSpeech()) {
    window.speechSynthesis.cancel();
  }

  const complete = () => {
    simulatorState.assistantSpeaking = false;
    if (typeof onComplete === "function") {
      onComplete();
    }
  };

  if (audioBase64) {
    const wavBytes = bytesFromBase64(audioBase64);
    const blob = new Blob([wavBytes], { type: "audio/wav" });
    simulatorState.audioObjectUrl = URL.createObjectURL(blob);
    elements.simulatorAudio.src = simulatorState.audioObjectUrl;
    elements.simulatorAudio.onplay = () => {
      simulatorState.assistantSpeaking = true;
    };
    elements.simulatorAudio.onended = complete;

    try {
      await elements.simulatorAudio.play();
      elements.simulatorAudio.onerror = complete;
      return "provider";
    } catch {
      elements.simulatorAudio.removeAttribute("src");
      return speakWithBrowser(text, complete);
    }
  }

  elements.simulatorAudio.removeAttribute("src");

  return speakWithBrowser(text, complete);
}

function renderTranscript(snapshot) {
  elements.simulatorTranscript.innerHTML = "";
  if (!snapshot?.transcript?.length) {
    elements.simulatorTranscript.appendChild(createEmptyState("No simulator transcript yet."));
    return;
  }

  snapshot.transcript.forEach((turn) => {
    const bubble = document.createElement("article");
    bubble.className = `transcript-bubble ${turn.speaker}`;
    const label = document.createElement("strong");
    label.textContent = turn.speaker === "assistant" ? "Bot" : turn.speaker === "caller" ? "Prospect" : "System";
    const body = document.createElement("p");
    body.textContent = turn.text;
    const time = document.createElement("span");
    time.className = "transcript-time";
    time.textContent = formatDate(turn.timestamp);
    bubble.append(label, body, time);
    elements.simulatorTranscript.appendChild(bubble);
  });
}

function renderFieldCard(title, objectValue, emptyText) {
  const card = document.createElement("article");
  card.className = "config-item";
  const heading = document.createElement("strong");
  heading.textContent = title;
  const body = document.createElement("pre");
  body.className = "code-block";
  body.textContent = objectValue ? JSON.stringify(objectValue, null, 2) : emptyText;
  card.append(heading, body);
  return card;
}

function renderPersistenceEvents(snapshot) {
  elements.simulatorPersistence.innerHTML = "";
  if (!snapshot?.persistenceEvents?.length) {
    elements.simulatorPersistence.appendChild(createEmptyState("No persistence events yet."));
    return;
  }

  snapshot.persistenceEvents.forEach((event) => {
    elements.simulatorPersistence.appendChild(
      createListItem(
        `${event.label} · ${event.status.toUpperCase()}`,
        `${event.details} ${formatDate(event.timestamp)}`,
        [createBadge(snapshot.persistenceMode === "database" ? "database mode" : "memory fallback")]
      )
    );
  });
}

function renderSimulatorSnapshot(snapshot) {
  simulatorState.lastSnapshot = snapshot;
  renderTranscript(snapshot);

  elements.simulatorFields.innerHTML = "";
  elements.simulatorFields.appendChild(
    renderFieldCard("Lead fields", snapshot.lead, "Lead fields will appear here as the bot qualifies the prospect.")
  );
  elements.simulatorFields.appendChild(
    renderFieldCard(
      "Appointment fields",
      snapshot.appointment,
      "Appointment data will appear here if the bot books a consultation."
    )
  );
  elements.simulatorFields.appendChild(
    renderFieldCard("Message fields", snapshot.message, "Message details will appear here if the bot takes a message.")
  );
  elements.simulatorFields.appendChild(
    renderFieldCard("Call state", snapshot.callState, "Current simulated call state will appear here.")
  );

  renderPersistenceEvents(snapshot);
  setVoiceButtons();
}

async function sendRecordedTurn(blob, mimeType) {
  if (!simulatorState.sessionId) {
    return;
  }

  simulatorState.busy = true;
  setSimulatorStatus("Prospect finished speaking. Sending the voice turn to the bot...");

  try {
    const audioBase64 = await blobToBase64(blob);
    const response = await fetch(`/api/simulator/${encodeURIComponent(simulatorState.sessionId)}/audio-turn`, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        audioBase64,
        mimeType: mimeType || "audio/webm"
      })
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Failed to process voice turn.");
    }

    await presentSimulatorResult(`Prospect said: ${result.userTranscript}`, result);
  } catch (error) {
    setSimulatorStatus(error.message);
  } finally {
    simulatorState.busy = false;
  }
}

async function beginHandsFreeCapture() {
  if (!simulatorState.autoMode || !simulatorState.sessionId || simulatorState.busy || simulatorState.assistantSpeaking) {
    return;
  }

  if (isSessionClosed()) {
    stopHandsFreeVoiceDemo("This demo call has already ended.");
    return;
  }

  if (simulatorState.mediaRecorder && simulatorState.mediaRecorder.state !== "inactive") {
    return;
  }

  try {
    const stream = await ensureMicrophoneStream();
    const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/ogg";
    const recorder = new MediaRecorder(stream, { mimeType });
    const analyser = simulatorState.analyser;
    const sampleBuffer = analyser ? new Uint8Array(analyser.fftSize) : null;

    let heardSpeech = false;
    let firstSpeechAt = 0;
    let lastSpeechAt = 0;
    let noiseFloor = HANDS_FREE_MIN_RMS_THRESHOLD / 2;

    simulatorState.audioChunks = [];
    simulatorState.mediaRecorder = recorder;

    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size > 0) {
        simulatorState.audioChunks.push(event.data);
      }
    });

    recorder.addEventListener("stop", async () => {
      cleanupMonitor();
      simulatorState.mediaRecorder = null;
      setVoiceButtons();

      const blob = new Blob(simulatorState.audioChunks, { type: recorder.mimeType });
      simulatorState.audioChunks = [];

      if (!heardSpeech || blob.size === 0) {
        if (simulatorState.autoMode && !isSessionClosed()) {
          setSimulatorStatus("Hands-free mode is still listening for the prospect...");
          void beginHandsFreeCapture();
        }
        return;
      }

      await sendRecordedTurn(blob, blob.type || recorder.mimeType || "audio/webm");
    });

    recorder.start(250);
    setVoiceButtons();
    setSimulatorStatus("Hands-free mode is listening for the prospect...");

    const monitor = () => {
      if (!simulatorState.autoMode || !simulatorState.mediaRecorder || simulatorState.mediaRecorder.state === "inactive") {
        cleanupMonitor();
        return;
      }

      if (analyser && sampleBuffer) {
        analyser.getByteTimeDomainData(sampleBuffer);
        let sumSquares = 0;
        for (let index = 0; index < sampleBuffer.length; index += 1) {
          const normalized = (sampleBuffer[index] - 128) / 128;
          sumSquares += normalized * normalized;
        }

        const rms = Math.sqrt(sumSquares / sampleBuffer.length);
        const now = Date.now();

        if (!heardSpeech) {
          noiseFloor = noiseFloor * 0.96 + Math.min(rms, 0.04) * 0.04;
        }

        const speechStartThreshold = Math.max(HANDS_FREE_MIN_RMS_THRESHOLD, noiseFloor * 2.6);
        const speechContinueThreshold = Math.max(HANDS_FREE_MIN_RMS_THRESHOLD * 0.7, noiseFloor * 1.45);
        const speechDetected = heardSpeech ? rms > speechContinueThreshold : rms > speechStartThreshold;

        if (speechDetected) {
          if (!heardSpeech) {
            heardSpeech = true;
            firstSpeechAt = now;
            setSimulatorStatus("Prospect detected. Waiting for them to finish speaking...");
          }
          lastSpeechAt = now;
        }

        if (
          heardSpeech &&
          now - lastSpeechAt >= HANDS_FREE_SILENCE_MS &&
          now - firstSpeechAt >= HANDS_FREE_MIN_SPEECH_MS
        ) {
          recorder.stop();
          return;
        }
      }

      simulatorState.monitorFrame = requestAnimationFrame(monitor);
    };

    simulatorState.monitorFrame = requestAnimationFrame(monitor);
  } catch (error) {
    stopHandsFreeVoiceDemo(`Microphone access failed: ${error.message}`);
  }
}

async function startHandsFreeVoiceDemo() {
  if (!simulatorState.sessionId) {
    setSimulatorStatus("Start a demo call first.");
    return;
  }

  if (isSessionClosed()) {
    setSimulatorStatus("This demo call has already ended. Start a new one to use hands-free voice.");
    return;
  }

  try {
    await ensureMicrophoneStream();
    simulatorState.autoMode = true;
    setVoiceButtons();

    if (simulatorState.assistantSpeaking) {
      setSimulatorStatus("Hands-free mode armed. I will listen automatically as soon as the bot finishes speaking.");
      return;
    }

    await beginHandsFreeCapture();
  } catch (error) {
    stopHandsFreeVoiceDemo(`Microphone access failed: ${error.message}`);
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || "");
      const [, base64 = ""] = result.split(",");
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function buildSimulatorStatus(baseMessage, result, playbackMode) {
  const warning = explainAudioWarning(result.audioWarning);

  if (playbackMode === "browser") {
    return warning
      ? `${baseMessage} ${warning} The browser voice fallback is speaking instead.`
      : `${baseMessage} Synthesized audio is unavailable right now, so the browser voice fallback is speaking instead.`;
  }

  if (playbackMode === "none" && result.audioWarning) {
    return warning
      ? `${baseMessage} ${warning} Audio playback is unavailable, but the transcript and live field updates are still working.`
      : `${baseMessage} Audio playback is unavailable, but the transcript and live field updates are still working.`;
  }

  return warning ? `${baseMessage} ${warning}` : baseMessage;
}

async function presentSimulatorResult(baseMessage, result) {
  renderSimulatorSnapshot(result.snapshot);
  await loadDashboard();

  const playbackMode = await playAssistantAudio(result.audioBase64, result.text, () => {
    if (simulatorState.autoMode && !isSessionClosed(result.snapshot)) {
      void beginHandsFreeCapture();
      return;
    }

    if (isSessionClosed(result.snapshot)) {
      stopHandsFreeVoiceDemo("Demo call complete. The final call data is now visible in the admin panel.");
    }
  });

  setSimulatorStatus(buildSimulatorStatus(baseMessage, result, playbackMode));
}

async function startSimulatorSession(event) {
  event.preventDefault();

  const form = new FormData(elements.simulatorStartForm);
  let context = {};
  const rawContext = String(form.get("context") || "").trim();

  if (rawContext) {
    try {
      context = JSON.parse(rawContext);
    } catch {
      setSimulatorStatus("Context JSON is invalid. Please fix it and try again.");
      return;
    }
  }

  const shouldAutoStartVoice = Boolean(elements.simulatorAutoVoice.checked);
  if (shouldAutoStartVoice) {
    try {
      await ensureMicrophoneStream();
      simulatorState.autoMode = true;
    } catch (error) {
      simulatorState.autoMode = false;
      setSimulatorStatus(`Mic permission was not granted, so the demo will start in text mode. ${error.message}`);
    }
  } else {
    stopHandsFreeVoiceDemo("", false);
  }

  const payload = {
    phoneNumber: String(form.get("phoneNumber")),
    callType: String(form.get("callType")),
    recipientTimezone: String(form.get("recipientTimezone")),
    context
  };

  revokeSimulatorAudioUrl();
  elements.simulatorAudio.removeAttribute("src");
  simulatorState.lastSnapshot = null;
  simulatorState.sessionId = null;
  setVoiceButtons();
  setSimulatorStatus("Starting demo outbound call...");

  try {
    const response = await fetch(simulatorStartUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Failed to start simulator session.");
    }

    simulatorState.sessionId = result.snapshot.sessionId;
    setVoiceButtons();
    await presentSimulatorResult(`Demo call started. Session ${result.snapshot.sessionId}.`, result);

    if (simulatorState.autoMode && !simulatorState.assistantSpeaking && !isSessionClosed(result.snapshot)) {
      await beginHandsFreeCapture();
    }
  } catch (error) {
    setSimulatorStatus(error.message);
  }
}

async function sendSimulatorTextTurn(event) {
  event.preventDefault();
  if (!simulatorState.sessionId) {
    setSimulatorStatus("Start a demo call first.");
    return;
  }

  if (isSessionClosed()) {
    setSimulatorStatus("This demo call has already ended. Start a new one to continue.");
    return;
  }

  const text = elements.simulatorText.value.trim();
  if (!text) {
    setSimulatorStatus("Type a prospect response before sending the text turn.");
    return;
  }

  simulatorState.busy = true;
  setSimulatorStatus("Sending text turn to the bot...");

  try {
    const response = await fetch(`/api/simulator/${encodeURIComponent(simulatorState.sessionId)}/text-turn`, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({ text })
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Failed to send text turn.");
    }

    elements.simulatorText.value = "";
    await presentSimulatorResult(`Prospect said: ${result.userTranscript}`, result);
  } catch (error) {
    setSimulatorStatus(error.message);
  } finally {
    simulatorState.busy = false;
  }
}

async function handleOutboundSubmit(event) {
  event.preventDefault();
  const form = new FormData(elements.outboundForm);
  let context = {};

  const rawContext = String(form.get("context") || "").trim();
  if (rawContext) {
    try {
      context = JSON.parse(rawContext);
    } catch {
      elements.outboundResult.textContent = "Context JSON is invalid. Please fix it and try again.";
      return;
    }
  }

  const payload = {
    phoneNumber: String(form.get("phoneNumber")),
    callType: String(form.get("callType")),
    recipientTimezone: String(form.get("recipientTimezone")),
    windowStart: String(form.get("windowStart")),
    windowEnd: String(form.get("windowEnd")),
    context
  };

  elements.outboundResult.textContent = "Launching outbound call...";

  try {
    const response = await fetch(outboundUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    const result = await response.json();
    if (response.ok) {
      elements.outboundResult.textContent = JSON.stringify(result, null, 2);
      await loadDashboard();
    } else {
      elements.outboundResult.textContent = result.error || JSON.stringify(result, null, 2);
    }
  } catch (error) {
    elements.outboundResult.textContent = error.message;
  }
}

async function handleDeleteSubmit(event) {
  event.preventDefault();
  const form = new FormData(elements.deleteForm);
  const phoneNumber = String(form.get("phoneNumber"));
  elements.deleteResult.textContent = "Deleting caller records...";

  try {
    const response = await fetch(`/api/callers/${encodeURIComponent(phoneNumber)}`, {
      method: "DELETE"
    });
    const result = await response.json();
    if (response.ok) {
      elements.deleteResult.textContent = JSON.stringify(result, null, 2);
      await loadDashboard();
    } else {
      elements.deleteResult.textContent = result.error || JSON.stringify(result, null, 2);
    }
  } catch (error) {
    elements.deleteResult.textContent = error.message;
  }
}

elements.refreshButton.addEventListener("click", () => {
  void loadDashboard();
});
elements.outboundForm.addEventListener("submit", handleOutboundSubmit);
elements.deleteForm.addEventListener("submit", handleDeleteSubmit);
elements.simulatorStartForm.addEventListener("submit", startSimulatorSession);
elements.simulatorTextForm.addEventListener("submit", sendSimulatorTextTurn);
elements.simulatorRecordButton.addEventListener("click", () => {
  void startHandsFreeVoiceDemo();
});
elements.simulatorStopButton.addEventListener("click", () => {
  stopHandsFreeVoiceDemo("Hands-free voice demo stopped.");
});

setVoiceButtons();
void loadDashboard();
window.setInterval(loadDashboard, 30000);
