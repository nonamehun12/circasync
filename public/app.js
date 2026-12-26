import {
  DRINK_PRESETS,
  DEFAULT_DRINKS,
  DEFAULT_SLEEP_LOG,
  SHIFT_PRESETS,
  formatHourMin,
  parseTimeToHour,
  computeCaffeineCurve,
  computeCaffeineCutoffHour,
  computeSleepCycles,
  computeSleepDebtAndReadiness,
  computeCircadianCurve,
  computePhaseShiftPlan,
  sleepLogToCsv,
} from "/engine/circadian.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const DRINKS_KEY = "circasync_drinks_v1";
const LOG_KEY = "circasync_log_v1";

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // storage disabled
  }
  return fallback.map((x) => ({ ...x }));
}

function saveJson(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore quota errors
  }
}

const state = {
  drinks: loadJson(DRINKS_KEY, DEFAULT_DRINKS),
  sleepLog: loadJson(LOG_KEY, DEFAULT_SLEEP_LOG),
};

function clearNode(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = String(text);
  return n;
}

function tdLabeled(label, className, text) {
  const cell = el("td", className, text);
  cell.dataset.label = label;
  return cell;
}

function svgEl(tag, attrs = {}, text) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text !== undefined) n.textContent = String(text);
  return n;
}

function themeColors() {
  const cs = getComputedStyle(document.documentElement);
  const g = (k, fb) => cs.getPropertyValue(k).trim() || fb;
  return {
    accent: g("--accent", "#a78bfa"),
    teal: g("--teal", "#2dd4bf"),
    amber: g("--amber", "#fbbf24"),
    red: g("--red", "#fb7185"),
    grid: g("--svg-grid", "#283259"),
    axis: g("--svg-axis", "#9ca6c9"),
    dot: g("--svg-dot", "#0d1124"),
  };
}

let toastTimer;
function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

function readProfile() {
  return {
    wakeHour: parseTimeToHour(document.getElementById("wakeTimeInput").value),
    bedtimeHour: parseTimeToHour(document.getElementById("bedTimeInput").value),
    targetHours: Math.max(5.5, Math.min(10, Number(document.getElementById("sleepNeedInput").value) || 8.0)),
    latencyMin: Math.max(0, Math.min(60, Number(document.getElementById("latencyInput").value) || 15)),
    halfLifeHours: Math.max(2.5, Math.min(10, Number(document.getElementById("metabolismSelect").value) || 5.5)),
  };
}

function initSelects() {
  const drinkSel = document.getElementById("drinkPresetSelect");
  clearNode(drinkSel);
  for (const p of DRINK_PRESETS) {
    const opt = el("option", "", `${p.name} (${p.mg} mg)`);
    opt.value = p.id;
    if (p.id === "filter_coffee") opt.selected = true;
    drinkSel.appendChild(opt);
  }

  const shiftSel = document.getElementById("shiftPresetSelect");
  clearNode(shiftSel);
  for (const s of SHIFT_PRESETS) {
    const opt = el("option", "", s.label);
    opt.value = s.id;
    shiftSel.appendChild(opt);
  }
}

function renderAll() {
  const prof = readProfile();
  document.getElementById("halfLifeBadge").textContent = `t½ = ${prof.halfLifeHours.toFixed(1)}h`;

  const caff = computeCaffeineCurve(state.drinks, {
    halfLifeHours: prof.halfLifeHours,
    bedtimeHour: prof.bedtimeHour,
    thresholdMg: 25,
  });
  const cutoffHour = computeCaffeineCutoffHour({
    doseMg: 120,
    halfLifeHours: prof.halfLifeHours,
    bedtimeHour: prof.bedtimeHour,
    thresholdMg: 25,
  });
  const debt = computeSleepDebtAndReadiness({
    nights: state.sleepLog.slice(-7).map((n) => n.hours),
    targetHours: prof.targetHours,
    bedtimeMg: caff.bedtimeMg,
    totalDailyMg: caff.totalDailyMg,
  });
  const circ = computeCircadianCurve({
    wakeHour: prof.wakeHour,
    sleepDebtHours: debt.sleepDebtHours,
    drinks: state.drinks,
    halfLifeHours: prof.halfLifeHours,
  });
  const cycles = computeSleepCycles({ wakeHour: prof.wakeHour, latencyMin: prof.latencyMin });

  // KPIs
  document.getElementById("kpiReadinessVal").textContent = `${debt.readinessScore} / 100`;
  const stBadge = document.getElementById("kpiStatusBadge");
  stBadge.textContent = debt.status;
  stBadge.className = `badge badge-${debt.statusClass}`;
  document.getElementById("kpiDebtSub").textContent =
    `7-Day Avg: ${debt.avgSleepHours.toFixed(1)}h · Sleep Debt: ${debt.sleepDebtHours.toFixed(1)}h`;

  document.getElementById("kpiBedMgVal").textContent = `${caff.bedtimeMg.toFixed(1)} mg`;
  const bedBadge = document.getElementById("kpiBedStatusBadge");
  bedBadge.textContent = caff.deepSleepImpacted ? "ABOVE 25 MG" : "DEEP SLEEP SAFE";
  bedBadge.className = caff.deepSleepImpacted ? "badge badge-bad" : "badge badge-good";
  document.getElementById("kpiBedLossSub").textContent = caff.deepSleepImpacted
    ? `Est. -${caff.estimatedDeepSleepLossPct}% deep N3 sleep disruption at ${formatHourMin(prof.bedtimeHour)}`
    : `Clear below 25 mg deep-sleep floor by ${formatHourMin(prof.bedtimeHour)}`;

  document.getElementById("kpiCutoffVal").textContent = formatHourMin(cutoffHour);
  document.getElementById("kpiTotalMgTag").textContent = `${caff.totalDailyMg} / 400 mg FDA`;
  document.getElementById("kpiCutoffSub").textContent =
    `Latest 120 mg coffee to drop under 25 mg by ${formatHourMin(prof.bedtimeHour)}`;

  document.getElementById("kpiPeakVal").textContent = circ.peakWindow;
  document.getElementById("kpiNapTag").textContent = `Nap: ${circ.napWindow.split(" ")[0]}`;
  document.getElementById("kpiDlmoSub").textContent =
    `Dip: ${circ.dipWindow} · Melatonin Onset: ${circ.dlmoFormatted}`;

  document.getElementById("chartPeakBadge").textContent =
    `Peak Caffeine: ${caff.peakMg} mg @ ${formatHourMin(caff.peakHour)}`;
  document.getElementById("cycleWakeTag").textContent = `Wake ${formatHourMin(prof.wakeHour)} (+${prof.latencyMin}m onset)`;

  renderDrinkList();
  renderAlerts(debt.warnings);
  renderCircadianSvg(circ.points, prof.bedtimeHour, caff.peakMg);
  renderCycleCards(cycles, prof.bedtimeHour);
  renderPhaseShift();
  renderSleepLog(prof.targetHours, debt);
}

function renderDrinkList() {
  const ul = document.getElementById("drinkList");
  clearNode(ul);
  if (!state.drinks.length) {
    ul.appendChild(el("li", "alert-item ok", "0 mg caffeine logged today — cleanest deep sleep baseline."));
    return;
  }
  const sorted = [...state.drinks].sort((a, b) => a.hour - b.hour);
  for (const d of sorted) {
    const li = el("li", "drink-item");
    const meta = el("div", "drink-meta");
    meta.appendChild(el("strong", "", d.name));
    meta.appendChild(el("span", "", `${formatHourMin(d.hour)} · ${d.mg} mg`));
    const rm = el("button", "btn-danger-ghost", "Remove");
    rm.type = "button";
    rm.addEventListener("click", () => {
      state.drinks = state.drinks.filter((x) => x.id !== d.id);
      saveJson(DRINKS_KEY, state.drinks);
      renderAll();
    });
    li.append(meta, rm);
    ul.appendChild(li);
  }
}

function renderAlerts(warnings) {
  const ul = document.getElementById("alertList");
  clearNode(ul);
  if (!warnings.length) {
    ul.appendChild(el("li", "alert-item ok", "All circadian & pharmacokinetic sleep gates look healthy today."));
    return;
  }
  for (const w of warnings) {
    ul.appendChild(el("li", "alert-item", w));
  }
}

function renderCircadianSvg(points, bedtimeHour, peakMg) {
  const svg = document.getElementById("circadianSvg");
  clearNode(svg);
  const c = themeColors();
  const W = 840, H = 270, padL = 56, padR = 56, padT = 26, padB = 32;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxMg = Math.max(100, Math.ceil(peakMg / 50) * 50);

  const xOf = (hour) => padL + (hour / 24) * plotW;
  const yAlert = (a) => padT + plotH - (a / 100) * plotH;
  const yMg = (mg) => padT + plotH - (Math.min(maxMg, mg) / maxMg) * plotH;

  // Horizontal grid + Left (Alertness) & Right (Caffeine mg) axes
  for (let i = 0; i <= 4; i++) {
    const pct = i * 25;
    const y = yAlert(pct);
    svg.appendChild(svgEl("line", { x1: padL, y1: y, x2: W - padR, y2: y, stroke: c.grid, "stroke-dasharray": "3,4" }));
    svg.appendChild(svgEl("text", { x: padL - 8, y: y + 4, "text-anchor": "end", fill: c.teal, "font-size": 10.5 }, `${pct}%`));
    const mgVal = Math.round((pct / 100) * maxMg);
    svg.appendChild(svgEl("text", { x: W - padR + 8, y: y + 4, "text-anchor": "start", fill: c.amber, "font-size": 10.5 }, `${mgVal}mg`));
  }

  // 25 mg Deep-Sleep Safe Threshold line
  const y25 = yMg(25);
  svg.appendChild(svgEl("line", { x1: padL, y1: y25, x2: W - padR, y2: y25, stroke: c.red, "stroke-width": 1.3, "stroke-dasharray": "5,4" }));
  svg.appendChild(svgEl("text", { x: padL + 6, y: y25 - 5, fill: c.red, "font-size": 10, "font-weight": 700 }, "25 mg Deep-Sleep Threshold"));

  // Vertical Bedtime marker
  const bedX = xOf(bedtimeHour);
  svg.appendChild(svgEl("line", { x1: bedX, y1: padT, x2: bedX, y2: padT + plotH, stroke: c.accent, "stroke-width": 1.8, "stroke-dasharray": "4,3" }));
  svg.appendChild(svgEl("text", { x: Math.min(W - padR - 36, Math.max(padL + 36, bedX)), y: padT - 7, "text-anchor": "middle", fill: c.accent, "font-size": 10.5, "font-weight": 700 }, `Bed ${formatHourMin(bedtimeHour)}`));

  // Caffeine Area + Line
  const caffLine = points.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.hour).toFixed(1)},${yMg(p.caffeineMg).toFixed(1)}`).join(" ");
  const caffArea = `${caffLine} L${xOf(24).toFixed(1)},${(padT + plotH).toFixed(1)} L${xOf(0).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;
  svg.appendChild(svgEl("path", { d: caffArea, fill: c.amber, opacity: "0.14" }));
  svg.appendChild(svgEl("path", { d: caffLine, fill: "none", stroke: c.amber, "stroke-width": 2.4 }));

  // Alertness Curve
  const alertLine = points.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.hour).toFixed(1)},${yAlert(p.alertness).toFixed(1)}`).join(" ");
  svg.appendChild(svgEl("path", { d: alertLine, fill: "none", stroke: c.teal, "stroke-width": 2.8 }));

  // X-axis labels every 3 hours
  for (let h = 0; h <= 24; h += 3) {
    svg.appendChild(svgEl("text", { x: xOf(h), y: H - 9, "text-anchor": "middle", fill: c.axis, "font-size": 10.5 }, `${String(h % 24).padStart(2, "0")}:00`));
  }

  // Compact Legend (top-left so it never overlaps late-night Bedtime markers on the right)
  svg.appendChild(svgEl("line", { x1: padL + 4, y1: 11, x2: padL + 24, y2: 11, stroke: c.teal, "stroke-width": 2.8 }));
  svg.appendChild(svgEl("text", { x: padL + 30, y: 14, fill: c.axis, "font-size": 10.5, "font-weight": 600 }, "Alertness (%)"));
  svg.appendChild(svgEl("line", { x1: padL + 122, y1: 11, x2: padL + 142, y2: 11, stroke: c.amber, "stroke-width": 2.4 }));
  svg.appendChild(svgEl("text", { x: padL + 148, y: 14, fill: c.axis, "font-size": 10.5, "font-weight": 600 }, "Active Caffeine (mg)"));
}

function renderCycleCards(cycles, currentBedHour) {
  const grid = document.getElementById("cycleGrid");
  clearNode(grid);
  const curFmt = formatHourMin(currentBedHour);
  for (const cy of cycles) {
    const btn = el("button", cy.bedtimeFormatted === curFmt ? "cycle-btn selected" : "cycle-btn");
    btn.type = "button";
    const top = el("div", "kpi-top");
    top.appendChild(el("span", "cycle-meta", `${cy.cycles} Cycles · ${cy.sleepHours.toFixed(1)}h`));
    top.appendChild(el("span", `badge badge-${cy.quality}`, cy.tag));
    btn.append(top, el("strong", "cycle-time", cy.bedtimeFormatted), el("span", "cycle-meta", `Click to set bedtime`));
    btn.addEventListener("click", () => {
      document.getElementById("bedTimeInput").value = cy.bedtimeFormatted;
      renderAll();
      showToast(`Locked bedtime to ${cy.bedtimeFormatted} (${cy.cycles} full 90-min cycles)`);
    });
    grid.appendChild(btn);
  }
}

function renderPhaseShift() {
  const cur = parseTimeToHour(document.getElementById("shiftCurrentBed").value);
  const tgt = parseTimeToHour(document.getElementById("shiftTargetBed").value);
  const step = Number(document.getElementById("shiftSpeedSelect").value) || 1.0;
  const plan = computePhaseShiftPlan({ currentBedHour: cur, targetBedHour: tgt, maxDailyShiftHours: step });

  const badge = document.getElementById("shiftDirBadge");
  badge.textContent = `${plan.direction} · ${plan.totalShiftHours}h total (${plan.days.length}d)`;
  badge.className = plan.totalShiftHours === 0 ? "badge badge-good" : "badge badge-warn";

  const tbody = document.getElementById("shiftTbody");
  clearNode(tbody);
  for (const d of plan.days) {
    const tr = document.createElement("tr");
    tr.appendChild(el("th", "", `Day ${d.day}`));
    tr.appendChild(tdLabeled("Target Bed → Wake", "pos", `${d.targetBed} → ${d.targetWake}`));
    tr.appendChild(tdLabeled("Seek Bright Light", "", d.lightWindow));
    tr.appendChild(tdLabeled("Avoid Light", "", d.avoidLightWindow));
    tr.appendChild(tdLabeled("Caffeine Cutoff", "", d.caffeineCutoff));
    tr.appendChild(tdLabeled("Melatonin Cue", "", d.melatoninNote));
    tbody.appendChild(tr);
  }
}

function renderSleepLog(targetHours, debt) {
  document.getElementById("recoveryTag").textContent =
    debt.recoveryNights === 0 ? "No Sleep Debt!" : `~${debt.recoveryNights} recovery night(s) at +1h`;

  // Bar Chart
  const svg = document.getElementById("sleepDebtSvg");
  clearNode(svg);
  const c = themeColors();
  const W = 840, H = 210, padL = 48, padR = 24, padT = 22, padB = 30;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const recent = state.sleepLog.slice(-10);
  const maxH = 10;
  const yOf = (h) => padT + plotH - (Math.min(maxH, h) / maxH) * plotH;

  for (const tick of [0, 2.5, 5, 7.5, 10]) {
    const y = yOf(tick);
    svg.appendChild(svgEl("line", { x1: padL, y1: y, x2: W - padR, y2: y, stroke: c.grid, "stroke-dasharray": "3,4" }));
    svg.appendChild(svgEl("text", { x: padL - 7, y: y + 4, "text-anchor": "end", fill: c.axis, "font-size": 10.5 }, `${tick}h`));
  }
  const yTgt = yOf(targetHours);
  svg.appendChild(svgEl("line", { x1: padL, y1: yTgt, x2: W - padR, y2: yTgt, stroke: c.accent, "stroke-width": 1.6, "stroke-dasharray": "5,3" }));
  svg.appendChild(svgEl("text", { x: W - padR - 4, y: yTgt - 5, "text-anchor": "end", fill: c.accent, "font-size": 10.5, "font-weight": 700 }, `Need: ${targetHours.toFixed(1)}h`));

  const slotW = plotW / Math.max(1, recent.length);
  const barW = Math.min(54, slotW * 0.56);
  recent.forEach((entry, i) => {
    const x = padL + i * slotW + (slotW - barW) / 2;
    const y = yOf(entry.hours);
    const h = Math.max(3, padT + plotH - y);
    const fill = entry.hours >= targetHours - 0.3 ? c.teal : entry.hours >= targetHours - 1.3 ? c.amber : c.red;
    svg.appendChild(svgEl("rect", { x, y, width: barW, height: h, rx: 5, fill, opacity: "0.9" }));
    svg.appendChild(svgEl("text", { x: x + barW / 2, y: y - 5, "text-anchor": "middle", fill, "font-size": 10.5, "font-weight": 700 }, `${entry.hours.toFixed(1)}h`));
    svg.appendChild(svgEl("text", { x: x + barW / 2, y: H - 9, "text-anchor": "middle", fill: c.axis, "font-size": 10 }, entry.date.slice(5)));
  });

  // Table
  const tbody = document.getElementById("sleepLogTbody");
  clearNode(tbody);
  for (const entry of [...state.sleepLog].reverse()) {
    const diff = entry.hours - targetHours;
    const tr = document.createElement("tr");
    tr.appendChild(el("th", "", entry.date));
    tr.appendChild(tdLabeled("Sleep Hours", "", `${entry.hours.toFixed(1)} h`));
    tr.appendChild(tdLabeled("Vs. Need", diff >= 0 ? "pos" : "neg", `${diff >= 0 ? "+" : ""}${diff.toFixed(1)} h`));
    tr.appendChild(tdLabeled("Daily Caffeine", "", `${entry.caffeineMg} mg`));
    tr.appendChild(tdLabeled("Notes", "", entry.note || "—"));
    const act = tdLabeled("Action", "");
    const rm = el("button", "btn-danger-ghost", "Delete");
    rm.type = "button";
    rm.addEventListener("click", () => {
      state.sleepLog = state.sleepLog.filter((x) => x.id !== entry.id);
      saveJson(LOG_KEY, state.sleepLog);
      renderAll();
    });
    act.appendChild(rm);
    tr.appendChild(act);
    tbody.appendChild(tr);
  }
}

function selectTab(tabId) {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  for (const tab of tabs) {
    const isSel = tab.id === tabId;
    tab.setAttribute("aria-selected", isSel ? "true" : "false");
    tab.setAttribute("tabindex", isSel ? "0" : "-1");
    const panel = document.getElementById(tab.dataset.panel);
    if (panel) panel.hidden = !isSel;
  }
}

function bindEvents() {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  tabs.forEach((tab, idx) => {
    tab.addEventListener("click", () => selectTab(tab.id));
    tab.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") { const n = tabs[(idx + 1) % tabs.length]; n.focus(); selectTab(n.id); }
      else if (e.key === "ArrowLeft") { const p = tabs[(idx - 1 + tabs.length) % tabs.length]; p.focus(); selectTab(p.id); }
    });
  });

  document.getElementById("themeToggleBtn").addEventListener("click", (e) => {
    const meta = document.querySelector('meta[name="color-scheme"]');
    const next = meta.getAttribute("content") === "dark" ? "light" : "dark";
    meta.setAttribute("content", next);
    e.currentTarget.textContent = next === "dark" ? "Light Mode" : "Dark Mode";
    requestAnimationFrame(renderAll);
  });

  for (const id of ["wakeTimeInput", "bedTimeInput", "sleepNeedInput", "latencyInput", "metabolismSelect"]) {
    document.getElementById(id).addEventListener("input", renderAll);
    document.getElementById(id).addEventListener("change", renderAll);
  }

  document.getElementById("drinkPresetSelect").addEventListener("change", (e) => {
    const preset = DRINK_PRESETS.find((p) => p.id === e.target.value);
    if (preset) document.getElementById("drinkMgInput").value = String(preset.mg);
  });

  document.getElementById("drinkForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const sel = document.getElementById("drinkPresetSelect");
    const preset = DRINK_PRESETS.find((p) => p.id === sel.value) || DRINK_PRESETS[0];
    const hour = parseTimeToHour(document.getElementById("drinkTimeInput").value);
    const mg = Math.max(5, Math.min(400, Number(document.getElementById("drinkMgInput").value) || preset.mg));
    state.drinks.push({ id: `d-${Date.now()}`, name: preset.name, mg, hour });
    saveJson(DRINKS_KEY, state.drinks);
    renderAll();
    showToast(`Added ${preset.name} (${mg} mg @ ${formatHourMin(hour)})`);
  });

  document.getElementById("clearDrinksBtn").addEventListener("click", () => {
    state.drinks = [];
    saveJson(DRINKS_KEY, state.drinks);
    renderAll();
    showToast("Cleared today's caffeine log");
  });

  document.getElementById("shiftPresetSelect").addEventListener("change", (e) => {
    const p = SHIFT_PRESETS.find((x) => x.id === e.target.value);
    if (!p) return;
    document.getElementById("shiftCurrentBed").value = formatHourMin(p.currentBed);
    document.getElementById("shiftTargetBed").value = formatHourMin(p.targetBed);
    renderPhaseShift();
  });
  for (const id of ["shiftCurrentBed", "shiftTargetBed", "shiftSpeedSelect"]) {
    document.getElementById(id).addEventListener("change", renderPhaseShift);
  }

  document.getElementById("sleepLogForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const date = document.getElementById("logDate").value || "2026-12-26";
    const hours = Math.max(1, Math.min(14, Number(document.getElementById("logHours").value) || 7.5));
    const caffeineMg = Math.max(0, Math.min(1000, Number(document.getElementById("logCaff").value) || 0));
    const note = document.getElementById("logNote").value.trim().slice(0, 100);
    state.sleepLog.push({ id: `s-${Date.now()}`, date, hours, caffeineMg, note });
    saveJson(LOG_KEY, state.sleepLog);
    renderAll();
    showToast(`Logged ${hours.toFixed(1)}h sleep for ${date}`);
  });

  document.getElementById("resetDemoBtn").addEventListener("click", () => {
    state.drinks = DEFAULT_DRINKS.map((d) => ({ ...d }));
    state.sleepLog = DEFAULT_SLEEP_LOG.map((s) => ({ ...s }));
    saveJson(DRINKS_KEY, state.drinks);
    saveJson(LOG_KEY, state.sleepLog);
    renderAll();
    showToast("Restored realistic student sleep & caffeine scenario");
  });

  document.getElementById("exportCsvBtn").addEventListener("click", () => {
    const csv = sleepLogToCsv(state.sleepLog);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "circasync-sleep-log.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Exported ${state.sleepLog.length} sleep logs to CSV`);
  });
}

initSelects();
bindEvents();
renderAll();
