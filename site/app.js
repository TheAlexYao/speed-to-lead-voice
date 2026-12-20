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
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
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

  const selectContents = (target) => {
    if (!target || !window.getSelection) return;
    const range = document.createRange();
    range.selectNodeContents(target);
    const selection = window.getSelection();
    if (!selection) return;
    selection.removeAllRanges();
    selection.addRange(range);
  };

  const wireCopy = (button, getText, doneLabel = "Copied", target = null) => {
    button.addEventListener("click", async () => {
      let ok = false;
      try { ok = await copyText(getText()); } catch { ok = false; }
      if (ok) {
        flash(button, doneLabel);
        return;
      }
      selectContents(target);
      flash(button, "Select and copy");
      button.focus();
    });
  };

  // Demo line: copy the number.
  const copyNumber = $("#copy-number");
  const demoNumber = $("#demo-number");
  if (copyNumber) wireCopy(copyNumber, () => copyNumber.dataset.copy || "", "Copied", demoNumber);

  // Demo prompt cards (two distinct turns so the live business-name parser matches cleanly).
  const scenarios = {
    plumbing: {
      business: "Pelican Cove Plumbing & Air",
      urgency: "Urgent",
      badgeClass: "badge-p1",
      stepOne: "Pelican Cove Plumbing & Air",
      script: "A pipe burst under my sink and water is spreading fast.",
      next: "She checks whether the water is shut off, asks if you own the home, and grabs your ZIP code and best time for a callback.",
    },
    hvac: {
      business: "Bayshore Comfort Heating & Cooling",
      urgency: "Same day",
      badgeClass: "badge-p2",
      stepOne: "Bayshore Comfort Heating & Cooling",
      script: "Our AC stopped cooling last night. Can someone come out today?",
      next: "She checks if anyone at home is struggling with the heat, grabs your ZIP code, and asks when your crew should call back.",
    },
    roofing: {
      business: "Pinellas Ridge Roofing",
      urgency: "Urgent",
      badgeClass: "badge-p1",
      stepOne: "Pinellas Ridge Roofing",
      script: "A storm tore off shingles and water is coming through the hallway ceiling.",
      next: "She asks if it is still leaking right now, confirms you are the homeowner, and takes your ZIP code.",
    },
    custom: {
      business: "Try your own shop",
      urgency: "Custom",
      badgeClass: "badge-custom",
      stepOne: "Your business name or website",
      script: "Describe a call you get every week.",
      next: "Sarah checks your website, greets you as your own company, and handles whatever job you throw at her.",
    },
  };

  const pills = Array.from(document.querySelectorAll(".pill[data-scenario]"));
  const demoCard = $("#demo-card");
  const demoBusiness = $("#demo-business");
  const demoUrgency = $("#demo-urgency");
  const demoStepOne = $("#demo-step-one");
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
    if (demoBusiness) demoBusiness.textContent = data.business;
    if (demoUrgency) demoUrgency.className = "badge " + data.badgeClass;
    if (demoUrgency) demoUrgency.textContent = data.urgency;
    if (demoStepOne) demoStepOne.textContent = data.stepOne;
    if (demoScript) demoScript.textContent = data.script;
    if (demoNext) demoNext.textContent = data.next;
    if (copyScript) copyScript.hidden = key === "custom";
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
  if (copyScript) wireCopy(copyScript, () => (demoScript ? demoScript.textContent : ""), "Copied", demoScript);

  // Sample call walkthrough. The first 2 turns are pre-populated on load.
  const turns = [
    {
      speaker: "Sarah",
      text: "Thanks for calling Pelican Cove Plumbing & Air, this is Sarah. How can I help?",
      intake: { business: "Pelican Cove Plumbing & Air" },
    },
    {
      speaker: "Caller",
      text: "Hi, a pipe burst under our kitchen sink and water is spreading fast.",
      intake: { urgency: "Urgent", issue: "Burst pipe under kitchen sink, water spreading" },
    },
    {
      speaker: "Sarah",
      text: "That sounds urgent, I’ll mark this right away. Are you the homeowner, or able to approve the repair?",
      interruptedAfter: "That sounds urgent, I’ll mark this right away. Are you the homeowner,",
      cutIn: { speaker: "Caller", text: "Yes, I own it, and I already shut the main water off." },
      intake: { authorized: "Yes (main water off)" },
    },
    {
      speaker: "Caller",
      text: "I’m Dana Whitfield, ZIP 33704. Call me at 727-555-0146. Can someone call me back within 30 minutes?",
      intake: { caller: "Dana Whitfield", phone: "(727) 555-0146", zip: "33704", callback: "Within 30 minutes" },
    },
    {
      speaker: "Sarah",
      text: "Thanks, Dana. I’ve marked this urgent and noted that you’d like a call within 30 minutes. I’ve also noted today afternoon as your requested estimate window; the team will confirm the exact arrival time. If water is near electrical outlets, stay clear.",
      intake: {
        window: "Today afternoon (requested)",
        summary: "Urgent burst pipe under kitchen sink. Homeowner shut off main. Requested a callback within 30 minutes. Requested estimate window: today afternoon.",
      },
    },
  ];

  const transcript = $("#transcript");
  const turnCount = $("#call-turn-count");
  const callStatus = $("#call-status");
  const progressFill = $("#progress-fill");
  const intakeUrgency = $("#intake-urgency");
  const intakeRemaining = $("#intake-remaining");
  const nextBtn = $("#call-next");
  const showAllBtn = $("#call-play");
  const resetBtn = $("#call-reset");
  const totalFields = document.querySelectorAll(".intake-row").length;
  let shown = 0;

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
    if (opts.cutIn) head.appendChild(el("span", "interrupt-tag", "Cut in"));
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
    const done = shown >= turns.length;
    if (turnCount) turnCount.textContent = shown + " of " + turns.length;
    if (progressFill) progressFill.style.width = Math.round((shown / turns.length) * 100) + "%";
    const filledCount = document.querySelectorAll(".intake-row.is-filled").length;
    if (intakeRemaining) {
      const left = totalFields - filledCount;
      if (left <= 0) intakeRemaining.textContent = "Ready to call back.";
      else if (left === 1) intakeRemaining.textContent = "1 detail left.";
      else intakeRemaining.textContent = left + " details left.";
    }
    if (callStatus) {
      if (done) callStatus.textContent = "Sample call finished. Press Restart to run it again.";
      else callStatus.textContent = "Read the conversation and see what Sarah writes down.";
    }
    const hidingFocused = done && (document.activeElement === nextBtn || document.activeElement === showAllBtn);
    if (nextBtn) nextBtn.hidden = done;
    if (showAllBtn) showAllBtn.hidden = done;
    if (resetBtn) {
      resetBtn.className = done ? "btn btn-primary btn-small" : "btn btn-ghost btn-small";
      if (hidingFocused) resetBtn.focus();
    }
  };

  const scrollTranscriptToEnd = () => {
    if (transcript) transcript.scrollTop = transcript.scrollHeight;
  };

  const renderUpTo = (count) => {
    if (!transcript) return;
    transcript.replaceChildren();
    resetIntake();
    for (let i = 0; i < count && i < turns.length; i += 1) renderTurn(turns[i]);
    shown = Math.min(count, turns.length);
    transcript.scrollTop = 0;
    updateStatus();
  };

  // Pre-populate the first 2 turns so the walkthrough never starts empty.
  const showInitial = () => renderUpTo(2);

  const nextTurn = () => {
    if (shown >= turns.length) return false;
    renderTurn(turns[shown]);
    shown += 1;
    updateStatus();
    scrollTranscriptToEnd();
    return shown < turns.length;
  };

  if (nextBtn) {
    nextBtn.addEventListener("click", () => {
      if (shown >= turns.length) return;
      nextTurn();
    });
  }
  if (resetBtn) resetBtn.addEventListener("click", () => { showInitial(); });
  if (showAllBtn) {
    showAllBtn.addEventListener("click", () => {
      renderUpTo(turns.length);
      scrollTranscriptToEnd();
    });
  }
  showInitial();
})();
