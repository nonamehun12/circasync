export const DRINK_PRESETS = [
  { id: "espresso", name: "Single Espresso (30 ml)", mg: 63, category: "Coffee" },
  { id: "double_espresso", name: "Double Espresso / Flat White", mg: 126, category: "Coffee" },
  { id: "filter_coffee", name: "Filter / Drip Coffee (250 ml)", mg: 140, category: "Coffee" },
  { id: "cold_brew", name: "Cold Brew (350 ml)", mg: 205, category: "Coffee" },
  { id: "matcha", name: "Ceremonial Matcha Latte", mg: 70, category: "Tea" },
  { id: "black_tea", name: "Black Tea (250 ml)", mg: 47, category: "Tea" },
  { id: "red_bull", name: "Red Bull (250 ml)", mg: 80, category: "Energy" },
  { id: "monster", name: "Energy Drink (500 ml)", mg: 160, category: "Energy" },
  { id: "cola", name: "Cola (330 ml)", mg: 34, category: "Soda" },
];

export const DEFAULT_DRINKS = [
  { id: "d-1", name: "Double Espresso / Flat White", mg: 126, hour: 8.5 },
  { id: "d-2", name: "Filter / Drip Coffee (250 ml)", mg: 140, hour: 13.5 },
  { id: "d-3", name: "Red Bull (250 ml)", mg: 80, hour: 16.5 },
];

export const DEFAULT_SLEEP_LOG = [
  { id: "s-1", date: "2026-12-20", hours: 7.5, caffeineMg: 210, note: "Normal weekend rest" },
  { id: "s-2", date: "2026-12-21", hours: 6.2, caffeineMg: 310, note: "Late study session + afternoon coffee" },
  { id: "s-3", date: "2026-12-22", hours: 5.8, caffeineMg: 360, note: "Exam prep crunch" },
  { id: "s-4", date: "2026-12-23", hours: 6.5, caffeineMg: 280, note: "Slightly better wind-down" },
  { id: "s-5", date: "2026-12-24", hours: 7.2, caffeineMg: 190, note: "Cut caffeine before 14:00" },
  { id: "s-6", date: "2026-12-25", hours: 8.1, caffeineMg: 140, note: "Full recovery sleep" },
  { id: "s-7", date: "2026-12-26", hours: 6.8, caffeineMg: 346, note: "Hackathon sprint day" },
];

export const SHIFT_PRESETS = [
  { id: "exam_reset", label: "Exam-Week Reset (02:30 → 23:00)", currentBed: 2.5, targetBed: 23.0 },
  { id: "bud_sin", label: "Budapest → Singapore (+7h East)", currentBed: 6.0, targetBed: 23.0 },
  { id: "bud_nyc", label: "Budapest → New York (-6h West)", currentBed: 17.0, targetBed: 23.0 },
  { id: "bud_tok", label: "Budapest → Tokyo (+8h East)", currentBed: 7.0, targetBed: 23.0 },
  { id: "early_bird", label: "Night Owl → Early Bird (01:30 → 22:30)", currentBed: 1.5, targetBed: 22.5 },
];

export function normalizeHour(h) {
  let v = Number(h);
  if (!Number.isFinite(v)) v = 0;
  return ((v % 24) + 24) % 24;
}

export function formatHourMin(hourFloat) {
  const norm = normalizeHour(hourFloat);
  const totalMin = Math.round(norm * 60) % (24 * 60);
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function parseTimeToHour(hhmm) {
  const m = String(hhmm || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return 7.0;
  const h = Math.max(0, Math.min(23, Number(m[1])));
  const min = Math.max(0, Math.min(59, Number(m[2])));
  return h + min / 60;
}

function elapsedSinceDrink(drinkHour, targetHour) {
  const dh = normalizeHour(drinkHour);
  const th = Number(targetHour);
  // Treat bedtime hours 0..5 as next calendar day relative to daytime drinks
  let delta = th - dh;
  if (delta < 0 && th <= 5.5 && dh >= 6.0) {
    delta += 24;
  }
  return delta;
}

/**
 * First-order exponential pharmacokinetic decay:
 * C(t) = sum_i D_i * 2^(-(t - t_i) / t_half)
 */
export function computeCaffeineCurve(drinks, { halfLifeHours = 5.5, bedtimeHour = 23.0, thresholdMg = 25 } = {}) {
  const hl = Math.max(2.0, Math.min(12.0, Number(halfLifeHours) || 5.5));
  const cleanDrinks = (drinks || []).filter((d) => Number.isFinite(Number(d.mg)) && Number(d.mg) > 0);
  const totalDailyMg = cleanDrinks.reduce((acc, d) => acc + Number(d.mg), 0);

  const levelAt = (hour, allowNextDayWrap = false) => {
    let mg = 0;
    for (const d of cleanDrinks) {
      const dh = normalizeHour(d.hour);
      let dt = Number(hour) - dh;
      if (allowNextDayWrap && dt < 0 && Number(hour) <= 5.5 && dh >= 6.0) {
        dt += 24;
      }
      if (dt >= 0) {
        mg += Number(d.mg) * Math.pow(2, -dt / hl);
      }
    }
    return mg;
  };

  const points = [];
  let peakMg = 0;
  let peakHour = 8;
  for (let i = 0; i <= 48; i++) {
    const h = i * 0.5;
    const mg = Number(levelAt(h, false).toFixed(1));
    if (mg > peakMg) {
      peakMg = mg;
      peakHour = h;
    }
    points.push({ hour: h, label: formatHourMin(h), mg });
  }

  const bedNorm = normalizeHour(bedtimeHour);
  const bedEvalHour = bedNorm <= 5.5 ? bedNorm + 24 : bedNorm;
  const bedtimeMg = Number(levelAt(bedEvalHour, true).toFixed(1));
  const deepSleepImpacted = bedtimeMg > thresholdMg;

  // Estimate deep sleep (N3) architecture disruption % based on Drake et al. (JCSM) dose-response
  const estimatedDeepSleepLossPct = bedtimeMg <= thresholdMg
    ? 0
    : Math.min(38, Math.round(((bedtimeMg - thresholdMg) / 140) * 28));

  return {
    points,
    totalDailyMg: Math.round(totalDailyMg),
    peakMg: Number(peakMg.toFixed(1)),
    peakHour,
    bedtimeMg,
    thresholdMg,
    deepSleepImpacted,
    estimatedDeepSleepLossPct,
    fdaLimitExceeded: totalDailyMg > 400,
  };
}

export function computeCaffeineCutoffHour({ doseMg = 120, halfLifeHours = 5.5, bedtimeHour = 23.0, thresholdMg = 25 } = {}) {
  const dose = Math.max(1, Number(doseMg) || 120);
  const hl = Math.max(2.0, Math.min(12.0, Number(halfLifeHours) || 5.5));
  const thresh = Math.max(5, Number(thresholdMg) || 25);
  const hoursNeeded = dose <= thresh ? 0 : hl * Math.log2(dose / thresh);
  return normalizeHour(bedtimeHour - hoursNeeded);
}

export function computeSleepCycles({ wakeHour = 7.0, latencyMin = 15 } = {}) {
  const latHrs = Math.max(0, Math.min(60, Number(latencyMin) || 15)) / 60;
  const presets = [
    { cycles: 6, sleepHours: 9.0, tag: "Peak Recovery", quality: "good" },
    { cycles: 5, sleepHours: 7.5, tag: "Optimal", quality: "good" },
    { cycles: 4, sleepHours: 6.0, tag: "Minimum Viable", quality: "warn" },
    { cycles: 3, sleepHours: 4.5, tag: "Emergency Only", quality: "bad" },
  ];
  return presets.map((p) => {
    const bedtimeHour = normalizeHour(wakeHour - p.sleepHours - latHrs);
    return {
      ...p,
      bedtimeHour,
      bedtimeFormatted: formatHourMin(bedtimeHour),
      wakeFormatted: formatHourMin(wakeHour),
    };
  });
}

export function computeSleepDebtAndReadiness({ nights = [], targetHours = 8.0, bedtimeMg = 0, totalDailyMg = 0 } = {}) {
  const target = Math.max(5.5, Math.min(10, Number(targetHours) || 8.0));
  const clean = (nights || []).map((n) => Math.max(0, Math.min(14, Number(n) || 0)));
  const count = clean.length || 1;
  const avgSleepHours = clean.reduce((a, b) => a + b, 0) / count;

  // Weighted 7-day sleep debt (recent nights weigh heavier on cognitive alertness)
  let rawDebt = 0;
  clean.forEach((h, idx) => {
    const weight = 0.7 + (idx / Math.max(1, count - 1)) * 0.6;
    const deficit = target - h;
    if (deficit > 0) rawDebt += deficit * weight;
    else rawDebt = Math.max(0, rawDebt + deficit * 0.5);
  });
  const sleepDebtHours = Number(Math.max(0, rawDebt).toFixed(1));

  let score = 96;
  score -= Math.min(44, sleepDebtHours * 2.8);
  if (bedtimeMg > 25) score -= Math.min(24, (bedtimeMg - 25) * 0.28);
  if (totalDailyMg > 400) score -= 8;
  const readinessScore = Math.max(10, Math.min(100, Math.round(score)));

  let status = "PEAK READINESS";
  let statusClass = "good";
  if (readinessScore < 50) {
    status = "SLEEP-DEPRIVED";
    statusClass = "bad";
  } else if (readinessScore < 75) {
    status = "MODERATE FATIGUE";
    statusClass = "warn";
  }

  const warnings = [];
  if (sleepDebtHours >= 6) {
    warnings.push(
      `High Sleep Debt (${sleepDebtHours}h): Equivalent to ~${(sleepDebtHours * 0.005).toFixed(2)}% BAC reaction-time slowing. Add +1 extra 90-min cycle tonight.`
    );
  }
  if (bedtimeMg > 25) {
    warnings.push(
      `Bedtime Caffeine Trap (${bedtimeMg} mg active at bedtime): Exceeds 25 mg deep-sleep threshold — shift your last cup earlier.`
    );
  }
  if (totalDailyMg > 400) {
    warnings.push(
      `Daily FDA Safety Ceiling Exceeded (${totalDailyMg} mg > 400 mg): High adenosine rebound risk tomorrow morning.`
    );
  }

  // Actionable recovery nights needed at +1.0h extra sleep per night
  const recoveryNights = sleepDebtHours <= 1 ? 0 : Math.ceil(sleepDebtHours / 1.0);

  return {
    avgSleepHours: Number(avgSleepHours.toFixed(2)),
    sleepDebtHours,
    readinessScore,
    status,
    statusClass,
    recoveryNights,
    warnings,
  };
}

/**
 * Simplified Borbely Two-Process Model (Process C circadian oscillation + Process S homeostatic decay + caffeine antagonism)
 */
export function computeCircadianCurve({ wakeHour = 7.0, sleepDebtHours = 0, drinks = [], halfLifeHours = 5.5 } = {}) {
  const caff = computeCaffeineCurve(drinks, { halfLifeHours, bedtimeHour: normalizeHour(wakeHour + 16) });
  const points = [];
  let bestFocusHour = normalizeHour(wakeHour + 3);
  let bestFocusVal = -1;
  let dipHour = normalizeHour(wakeHour + 7.5);
  let dipVal = 101;

  for (let i = 0; i <= 48; i++) {
    const h = i * 0.5;
    let awakeHrs = h - wakeHour;
    if (awakeHrs < 0) awakeHrs += 24;

    // Process C: bimodal circadian alertness (morning peak +3h, post-lunch dip +7.5h, evening second wind +11.5h, nocturnal trough +18h)
    const phase = ((awakeHrs - 3.0) / 24) * 2 * Math.PI;
    const harmonic = ((awakeHrs - 11.5) / 12) * 2 * Math.PI;
    const processC = 64 + 21 * Math.cos(phase) + 9 * Math.cos(harmonic);

    // Process S: homeostatic sleep pressure grows exponentially while awake
    const processS = awakeHrs <= 17 ? awakeHrs * 1.45 : Math.max(0, (24 - awakeHrs) * 2.2);

    // Sleep inertia during first 45 min after waking
    const inertia = awakeHrs < 0.75 ? (0.75 - awakeHrs) * 22 : 0;

    // Caffeine temporary masking of adenosine pressure
    const caffBoost = Math.min(18, (caff.points[i]?.mg || 0) * 0.11);

    // Chronic debt drag
    const debtDrag = Math.min(20, sleepDebtHours * 1.15);

    const alertness = Math.max(5, Math.min(100, Math.round(processC - processS - inertia - debtDrag + caffBoost)));
    points.push({ hour: h, label: formatHourMin(h), alertness, caffeineMg: caff.points[i]?.mg || 0 });

    if (awakeHrs >= 1.5 && awakeHrs <= 6.5 && alertness > bestFocusVal) {
      bestFocusVal = alertness;
      bestFocusHour = h;
    }
    if (awakeHrs >= 6.0 && awakeHrs <= 10.0 && alertness < dipVal) {
      dipVal = alertness;
      dipHour = h;
    }
  }

  const dlmoHour = normalizeHour(wakeHour + 14.5); // Dim-Light Melatonin Onset (~2h before natural bedtime)
  const peakWindow = `${formatHourMin(bestFocusHour - 0.5)}–${formatHourMin(bestFocusHour + 1.5)}`;
  const dipWindow = `${formatHourMin(dipHour - 0.5)}–${formatHourMin(dipHour + 0.5)}`;
  const napWindow = `${formatHourMin(dipHour)} (20 min NASA nap)`;

  return {
    points,
    peakWindow,
    dipWindow,
    napWindow,
    dlmoHour,
    dlmoFormatted: formatHourMin(dlmoHour),
  };
}

/**
 * Day-by-day circadian phase-shift planner (Eastward Advance vs Westward Delay)
 */
export function computePhaseShiftPlan({ currentBedHour = 2.0, targetBedHour = 23.0, maxDailyShiftHours = 1.0 } = {}) {
  const cur = normalizeHour(currentBedHour);
  const tgt = normalizeHour(targetBedHour);
  let diff = tgt - cur;
  if (diff > 12) diff -= 24;
  if (diff < -12) diff += 24;

  const totalShiftHours = Number(Math.abs(diff).toFixed(1));
  const stepCap = Math.max(0.5, Math.min(2.0, Number(maxDailyShiftHours) || 1.0));

  if (totalShiftHours < 0.25) {
    return {
      direction: "Aligned",
      totalShiftHours: 0,
      days: [
        {
          day: 1,
          targetBed: formatHourMin(tgt),
          targetWake: formatHourMin(tgt + 8),
          lightWindow: `${formatHourMin(tgt + 8)}–${formatHourMin(tgt + 9)} (30m outdoor sunlight)`,
          avoidLightWindow: `After ${formatHourMin(tgt - 2)} (dim screens / warm light)`,
          caffeineCutoff: formatHourMin(tgt - 9.5),
          melatoninNote: "Not needed — schedule already aligned",
        },
      ],
    };
  }

  const isAdvance = diff < 0; // moving bedtime earlier (Eastward jet lag / fixing late exam schedule)
  const direction = isAdvance ? "Advance Earlier" : "Delay Later";
  const numDays = Math.max(1, Math.min(10, Math.ceil(totalShiftHours / stepCap)));
  const dailyStep = diff / numDays;

  const days = [];
  for (let d = 1; d <= numDays; d++) {
    const bed = normalizeHour(cur + dailyStep * d);
    const wake = normalizeHour(bed + 8);
    days.push({
      day: d,
      targetBed: formatHourMin(bed),
      targetWake: formatHourMin(wake),
      lightWindow: isAdvance
        ? `${formatHourMin(wake)}–${formatHourMin(wake + 1)} (bright morning sunlight)`
        : `${formatHourMin(bed - 4)}–${formatHourMin(bed - 2.5)} (late-afternoon bright light)`,
      avoidLightWindow: isAdvance
        ? `After ${formatHourMin(bed - 2.5)} (blue-light block)`
        : `${formatHourMin(wake)}–${formatHourMin(wake + 2)} (sunglasses early AM)`,
      caffeineCutoff: formatHourMin(bed - 9.5),
      melatoninNote: isAdvance
        ? `0.5 mg at ${formatHourMin(bed - 2.5)} (phase-advance cue)`
        : "Skip evening melatonin — rely on late light delay",
    });
  }

  return { direction, totalShiftHours, days };
}

function escapeCsvCell(val) {
  let s = String(val ?? "").replace(/\r?\n/g, " ");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function sleepLogToCsv(entries) {
  const header = "date,sleep_hours,caffeine_mg,note";
  const rows = (entries || []).map((e) =>
    [
      escapeCsvCell(e.date),
      Number(e.hours) || 0,
      Number(e.caffeineMg) || 0,
      escapeCsvCell(e.note || ""),
    ].join(",")
  );
  return `${header}\n${rows.join("\n")}\n`;
}
