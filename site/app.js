// Speed to Lead Voice public site. Vanilla JS, DOM built with textContent only.
(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  // Brief "Copied" feedback on a button, then restore its label.
  const flash = (button, label) => {
    const original = button.dataset.label || button.textContent;
    button.dataset.label = original;
    button.textContent = label;
    clearTimeout(button._flashTimer);
    button._flashTimer = setTimeout(() => { button.textContent = original; }, 1600);
  };

  const copyText = async (text) => {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const area = el("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    area.remove();
    return ok;
  };

  const wireCopy = (button, getText, doneLabel = "Copied") => {
    button.addEventListener("click", async () => {
      try {
        if (await copyText(getText())) flash(button, doneLabel);
        else flash(button, "Press Ctrl+C");
      } catch {
        flash(button, "Copy failed");
      }
    });
  };

  // Hero: copy the demo number.
  const copyNumber = $("#copy-number");
  if (copyNumber) wireCopy(copyNumber, () => copyNumber.dataset.copy || "");

  // Demo prompt cards.
  const scenarios = {
    plumbing: {
      trade: "Plumbing",
      business: "Suncoast Air & Plumbing",
      urgency: "P1 Emergency",
      badgeClass: "badge-p1",
      script: "Hi, I'm calling about Suncoast Air & Plumbing. A pipe burst under my kitchen sink and water is spreading fast.",
      next: "Is the water shut off, and are you the homeowner or authorized to approve the repair? What is the service ZIP, and what callback window works?",
    },
    hvac: {
      trade: "HVAC",
      business: "Bayshore Comfort Heating & Cooling",
      urgency: "P2 Same day",
      badgeClass: "badge-p2",
      script: "Hi, our AC stopped cooling last night. Can someone come out today?",
      next: "Is anyone in the home elderly, an infant, or struggling with the heat? What ZIP are you in, and when can the crew call you back?",
    },
    roofing: {
      trade: "Roofing",
      business: "Pinellas Ridge Roofing",
      urgency: "P1 Emergency",
      badgeClass: "badge-p1",
      script: "Hi, a storm tore shingles off our roof and water is coming through the ceiling in the hallway.",
      next: "Is the leak active right now? Are you the homeowner, and what ZIP is the house in?",
    },
    custom: {
      trade: "Custom URL",
      business: "Your own company",
      urgency: "Custom",
      badgeClass: "badge-custom",
      script: "Hi, my company is yourcompany.com. We do [your trade] in St. Pete.",
      next: "If the site is reachable, Sarah greets you as that company and asks how she can help. Then pitch a real job, like a burst pipe or a dead AC.",
    },
  };

  const pills = Array.from(document.querySelectorAll(".pill[data-scenario]"));
  const demoCard = $("#demo-card");
  const demoKicker = $("#demo-trade");
  const demoBusiness = $("#demo-business");
  const demoUrgency = $("#demo-urgency");
  const demoScript = $("#demo-script");
  const demoNext = $("#demo-next");
  const copyScript = $("#copy-script");

  const renderScenario = (key, pill) => {
    const data = scenarios[key];
    if (!data) return;
    for (const item of pills) {
      const selected = item === pill;
      item.setAttribute("aria-selected", selected ? "true" : "false");
      item.tabIndex = selected ? 0 : -1;
    }
    if (demoCard && pill) demoCard.setAttribute("aria-labelledby", pill.id);
    if (demoKicker) demoKicker.textContent = data.trade;
    if (demoBusiness) demoBusiness.textContent = data.business;
    if (demoUrgency) demoUrgency.className = "badge " + data.badgeClass;
    if (demoUrgency) demoUrgency.textContent = data.urgency;
    if (demoScript) demoScript.textContent = data.script;
    if (demoNext) demoNext.textContent = data.next;
  };

  pills.forEach((pill, index) => {
    pill.addEventListener("click", () => renderScenario(pill.dataset.scenario, pill));
    pill.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      event.preventDefault();
      const step = event.key === "ArrowRight" ? 1 : -1;
      const next = pills[(index + step + pills.length) % pills.length];
      next.focus();
      renderScenario(next.dataset.scenario, next);
    });
  });
  renderScenario("plumbing", pills.find((pill) => pill.dataset.scenario === "plumbing") || pills[0]);
  if (copyScript) wireCopy(copyScript, () => (demoScript ? demoScript.textContent : ""));

  // Sample call walkthrough.
  const turns = [
    {
      speaker: "Sarah",
      text: "Thanks for calling Suncoast Air & Plumbing, this is Sarah. How can I help?",
      tag: "Site lookup 395 ms · ~260 ms",
      intake: { business: "Suncoast Air & Plumbing" },
    },
    {
      speaker: "Caller",
      text: "Hi, a pipe burst under our kitchen sink and water is going everywhere.",
      intake: { urgency: "P1", issue: "Burst pipe under kitchen sink, water spreading" },
    },
    {
      speaker: "Sarah",
      text: "That sounds urgent, I'm marking this as an emergency. Are you the homeowner or authorized to approve the repair?",
      tag: "~260 ms",
      interruptedAfter: "That sounds urgent, I'm marking this as an emergency.",
      barge: { speaker: "Caller", text: "Yes, I own the home, and I already shut the main water off." },
      intake: { authorized: "Yes, homeowner; main water shut off" },
    },
    {
      speaker: "Caller",
      text: "I'm Dana Whitfield, ZIP 33704. I need someone out in the next 30 minutes.",
      intake: { caller: "Dana Whitfield", zip: "33704", callback: "Within 30 minutes" },
    },
    {
      speaker: "Sarah",
      text: "Thanks Dana. I've logged this as a P1 emergency for Suncoast Air & Plumbing. The on-call team will call you back within 30 minutes. If water is near electrical outlets, stay clear.",
      tag: "~260 ms",
      intake: {
        summary: "P1 burst pipe under kitchen sink, water spreading. Homeowner shut off main. Wants callback within 30 minutes.",
      },
    },
  ];

  const transcript = $("#transcript");
  const turnCount = $("#call-turn-count");
  const callStatus = $("#call-status");
  const nextBtn = $("#call-next");
  const playBtn = $("#call-play");
  const resetBtn = $("#call-reset");
  const intakeUrgency = $("#intake-urgency");
  let shown = 0;
  let playTimer = null;

  const setIntake = (field, value) => {
    const row = document.querySelector('.intake-row[data-field="' + field + '"]');
    if (!row) return;
    const dd = row.querySelector("dd");
    if (dd) dd.textContent = value;
    row.classList.add("is-filled");
  };

  const resetIntake = () => {
    for (const row of document.querySelectorAll(".intake-row")) {
      const dd = row.querySelector("dd");
      if (dd) dd.textContent = "Pending";
      row.classList.remove("is-filled");
    }
    if (intakeUrgency) {
      intakeUrgency.textContent = "Pending";
      intakeUrgency.classList.add("is-muted");
    }
  };

  const bubble = (speaker, text, opts = {}) => {
    const item = el("li", "turn " + (speaker === "Sarah" ? "turn-sarah" : "turn-caller"));
    const head = el("div", "turn-head");
    head.appendChild(el("span", "turn-speaker", speaker));
    if (opts.tag) head.appendChild(el("span", "turn-latency", opts.tag));
    if (opts.barge) head.appendChild(el("span", "barge-tag", "[Barge-in]"));
    item.appendChild(head);
    const body = el("p", "turn-text");
    if (opts.interruptedAfter && text.startsWith(opts.interruptedAfter)) {
      body.appendChild(document.createTextNode(opts.interruptedAfter + " "));
      body.appendChild(el("span", "turn-interrupted", text.slice(opts.interruptedAfter.length).trim()));
    } else {
      body.textContent = text;
    }
    item.appendChild(body);
    return item;
  };

  const stopPlay = () => {
    clearInterval(playTimer);
    playTimer = null;
    if (playBtn) {
      playBtn.textContent = "Play";
      playBtn.setAttribute("aria-pressed", "false");
    }
  };

  const renderTurn = (turn) => {
    if (!transcript) return;
    transcript.appendChild(bubble(turn.speaker, turn.text, {
      tag: turn.tag,
      interruptedAfter: turn.interruptedAfter,
    }));
    if (turn.barge) {
      const barge = bubble(turn.barge.speaker, turn.barge.text, { barge: true });
      transcript.appendChild(barge);
    }
    for (const [field, value] of Object.entries(turn.intake || {})) {
      setIntake(field, value);
      if (field === "urgency" && intakeUrgency) {
        intakeUrgency.textContent = value;
        intakeUrgency.classList.remove("is-muted");
      }
    }
  };

  const updateStatus = () => {
    if (turnCount) turnCount.textContent = "Turn " + shown + " of " + turns.length;
    if (callStatus) {
      if (shown === 0) callStatus.textContent = "Press Next turn to start the call.";
      else if (shown < turns.length) callStatus.textContent = "Turn " + shown + " shown. Press Next turn to continue.";
      else callStatus.textContent = "Sample intake complete. No database write occurs during this replay. Press Reset to replay.";
    }
    if (nextBtn) nextBtn.disabled = shown >= turns.length;
  };

  const nextTurn = () => {
    if (shown >= turns.length) return false;
    renderTurn(turns[shown]);
    shown += 1;
    updateStatus();
    return shown < turns.length;
  };

  const resetCall = () => {
    stopPlay();
    shown = 0;
    if (transcript) transcript.replaceChildren();
    resetIntake();
    updateStatus();
  };

  if (nextBtn) nextBtn.addEventListener("click", () => nextTurn());
  if (resetBtn) resetBtn.addEventListener("click", resetCall);
  if (playBtn) {
    playBtn.addEventListener("click", () => {
      if (playTimer) { stopPlay(); return; }
      if (shown >= turns.length) resetCall();
      playBtn.textContent = "Pause";
      playBtn.setAttribute("aria-pressed", "true");
      if (!nextTurn()) { stopPlay(); return; }
      playTimer = setInterval(() => {
        if (!nextTurn()) stopPlay();
      }, 1700);
    });
  }
  resetCall();
})();
