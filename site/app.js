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

  // Demo line: copy the number.
  const copyNumber = $("#copy-number");
  if (copyNumber) wireCopy(copyNumber, () => copyNumber.dataset.copy || "");

  // Demo prompt cards.
  const scenarios = {
    plumbing: {
      trade: "Plumbing",
      business: "Suncoast Air & Plumbing",
      urgency: "Urgent",
      badgeClass: "badge-p1",
      script: "Hi, I'm calling about Suncoast Air & Plumbing. A pipe burst under my kitchen sink and water is spreading fast.",
      next: "She checks whether the water is shut off, asks if you own the home, and grabs your ZIP code and best time for a callback.",
    },
    hvac: {
      trade: "AC & Heating",
      business: "Bayshore Comfort Heating & Cooling",
      urgency: "Same day",
      badgeClass: "badge-p2",
      script: "Hi, our AC stopped cooling last night. Can someone come out today?",
      next: "She checks if anyone at home is struggling with the heat, grabs your ZIP code, and asks when your crew should call back.",
    },
    roofing: {
      trade: "Roofing",
      business: "Pinellas Ridge Roofing",
      urgency: "Urgent",
      badgeClass: "badge-p1",
      script: "Hi, a storm tore shingles off our roof and water is coming through the ceiling in the hallway.",
      next: "She asks if it is still leaking right now, confirms you are the homeowner, and takes your ZIP code.",
    },
    custom: {
      trade: "Your business",
      business: "Try your own shop",
      urgency: "Custom",
      badgeClass: "badge-custom",
      script: "Hi, my company is yourcompany.com. We do [your trade] in St. Pete.",
      next: "Sarah checks your website, greets you as your own company, and handles whatever job you throw at her.",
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

  // Sample call walkthrough. The first 2 turns are pre-populated on load.
  const turns = [
    {
      speaker: "Sarah",
      text: "Thanks for calling Suncoast Air & Plumbing, this is Sarah. How can I help?",
      intake: { business: "Suncoast Air & Plumbing" },
    },
    {
      speaker: "Caller",
      text: "Hi, a pipe burst under our kitchen sink and water is going everywhere.",
      intake: { urgency: "Urgent", issue: "Burst pipe under kitchen sink, water spreading" },
    },
    {
      speaker: "Sarah",
      text: "That sounds urgent, I'm marking this as an emergency. Are you the homeowner or able to approve the repair?",
      interruptedAfter: "That sounds urgent, I'm marking this as an emergency.",
      cutIn: { speaker: "Caller", text: "Yes, I own the home, and I already shut the main water off." },
      intake: { authorized: "Yes, homeowner (main water shut off)" },
    },
    {
      speaker: "Caller",
      text: "I'm Dana Whitfield, ZIP 33704. I need someone out in the next 30 minutes.",
      intake: { caller: "Dana Whitfield", zip: "33704", callback: "Within 30 minutes" },
    },
    {
      speaker: "Sarah",
      text: "Thanks Dana. I've marked this as urgent for Suncoast Air & Plumbing. The on-call team will call you back within 30 minutes. If water is near electrical outlets, stay clear.",
      intake: {
        summary: "Urgent burst pipe under kitchen sink, water spreading. Homeowner shut off main. Wants a callback within 30 minutes.",
      },
    },
  ];

  const transcript = $("#transcript");
  const turnCount = $("#call-turn-count");
  const callStatus = $("#call-status");
  const progressFill = $("#progress-fill");
  const intakeUrgency = $("#intake-urgency");
  const intakeRemaining = $("#intake-remaining");
  const callPanel = $(".call-panel");
  const nextBtn = $("#call-next");
  const playBtn = $("#call-play");
  const resetBtn = $("#call-reset");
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
      if (dd) dd.textContent = "";
      row.classList.remove("is-filled");
    }
  };

  const bubble = (speaker, text, opts = {}) => {
    const item = el("li", "turn " + (speaker === "Sarah" ? "turn-sarah" : "turn-caller"));
    const head = el("div", "turn-head");
    head.appendChild(el("span", "turn-speaker", speaker));
    if (opts.tag) head.appendChild(el("span", "turn-latency", opts.tag));
    if (opts.cutIn) head.appendChild(el("span", "interrupt-tag", "Interrupted"));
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
    if (callPanel) callPanel.classList.remove("is-playing");
  };

  const renderTurn = (turn) => {
    if (!transcript) return;
    transcript.appendChild(bubble(turn.speaker, turn.text, {
      tag: turn.tag,
      interruptedAfter: turn.interruptedAfter,
    }));
    if (turn.cutIn) {
      transcript.appendChild(bubble(turn.cutIn.speaker, turn.cutIn.text, { cutIn: true }));
    }
    for (const [field, value] of Object.entries(turn.intake || {})) {
      setIntake(field, value);
      if (field === "urgency" && intakeUrgency) {
        intakeUrgency.textContent = value;
        intakeUrgency.className = "badge badge-p1";
      }
    }
  };

  const updateStatus = () => {
    if (turnCount) turnCount.textContent = shown + " of " + turns.length;
    if (progressFill) progressFill.style.width = Math.round((shown / turns.length) * 100) + "%";
    const filledCount = document.querySelectorAll(".intake-row.is-filled").length;
    if (intakeRemaining) {
      intakeRemaining.textContent = filledCount >= 8 ? "Ready to call back." : (8 - filledCount) + " more details fill in as you continue.";
    }
    if (callStatus) {
      if (shown === 0) callStatus.textContent = "Press Continue example to start the sample call.";
      else if (shown < turns.length) callStatus.textContent = "Step " + shown + " of " + turns.length + ". Press Continue example to keep going.";
      else callStatus.textContent = "Sample call finished. Press Restart or Play to run it again.";
    }
    if (nextBtn) {
      const done = shown >= turns.length;
      nextBtn.textContent = done ? "Done" : "Continue example";
      nextBtn.disabled = done;
    }
  };

  const renderUpTo = (count) => {
    if (!transcript) return;
    transcript.replaceChildren();
    resetIntake();
    for (let i = 0; i < count && i < turns.length; i += 1) renderTurn(turns[i]);
    shown = Math.min(count, turns.length);
    updateStatus();
  };

  // Pre-populate the first 2 turns so the walkthrough never starts empty.
  const showInitial = () => renderUpTo(2);

  const nextTurn = () => {
    if (shown >= turns.length) return false;
    renderTurn(turns[shown]);
    shown += 1;
    updateStatus();
    return shown < turns.length;
  };

  if (nextBtn) {
    nextBtn.addEventListener("click", () => {
      if (shown >= turns.length) return;
      stopPlay();
      nextTurn();
    });
  }
  if (resetBtn) resetBtn.addEventListener("click", () => { stopPlay(); showInitial(); });
  if (playBtn) {
    playBtn.addEventListener("click", () => {
      if (playTimer) { stopPlay(); return; }
      if (shown >= turns.length) renderUpTo(1);
      if (playBtn) {
        playBtn.textContent = "Pause";
        playBtn.setAttribute("aria-pressed", "true");
      }
      if (callPanel) callPanel.classList.add("is-playing");
      if (!nextTurn()) { stopPlay(); return; }
      playTimer = setInterval(() => {
        if (!nextTurn()) stopPlay();
      }, 1700);
    });
  }
  showInitial();
})();
