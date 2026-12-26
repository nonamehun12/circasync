import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DRINK_PRESETS,
  computeCaffeineCurve,
  computeCaffeineCutoffHour,
  computeSleepCycles,
  computeSleepDebtAndReadiness,
  computeCircadianCurve,
  computePhaseShiftPlan,
  formatHourMin,
  sleepLogToCsv,
} from "../public/engine/circadian.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

test("DRINK_PRESETS provides common everyday caffeinated beverages with valid mg values", () => {
  assert.ok(DRINK_PRESETS.length >= 7);
  for (const d of DRINK_PRESETS) {
    assert.ok(d.id && d.name && d.mg > 0 && d.mg <= 350);
  }
});

test("computeCaffeineCurve models exact exponential pharmacokinetic decay and bedtime residual mg", () => {
  // Single 160mg drink at 14:00 with 5.5h half-life -> at 19:30 (5.5h later) should be ~80mg
  const drinks = [{ id: "d1", name: "Energy Drink", mg: 160, hour: 14.0 }];
  const res = computeCaffeineCurve(drinks, { halfLifeHours: 5.5, bedtimeHour: 23.0, thresholdMg: 25 });
  assert.equal(res.points.length, 49, "Expected 30-min grid across 24 hours (0..24 inclusive)");
  const pt14 = res.points.find((p) => Math.abs(p.hour - 14.0) < 0.01);
  const pt195 = res.points.find((p) => Math.abs(p.hour - 19.5) < 0.01);
  assert.ok(Math.abs(pt14.mg - 160) < 0.5, `Expected 160mg at 14:00, got ${pt14.mg}`);
  assert.ok(Math.abs(pt195.mg - 80) < 0.8, `Expected ~80mg after 1 half-life, got ${pt195.mg}`);
  // At 23:00 (9h later): 160 * 2^(-9/5.5) = 51.48mg -> exceeds 25mg deep-sleep threshold
  assert.ok(Math.abs(res.bedtimeMg - 51.5) < 1.2, `Expected ~51.5mg at 23:00, got ${res.bedtimeMg}`);
  assert.equal(res.deepSleepImpacted, true);
  assert.equal(res.totalDailyMg, 160);
});

test("computeCaffeineCurve handles zero drinks and post-midnight bedtimes cleanly", () => {
  const empty = computeCaffeineCurve([], { halfLifeHours: 5.5, bedtimeHour: 23.0 });
  assert.equal(empty.bedtimeMg, 0);
  assert.equal(empty.deepSleepImpacted, false);

  // Drink at 18:00, bedtime at 01:00 next morning (7h elapsed)
  const late = computeCaffeineCurve([{ id: "d1", name: "Espresso", mg: 100, hour: 18.0 }], {
    halfLifeHours: 5.5,
    bedtimeHour: 1.0,
    thresholdMg: 25,
  });
  const expected = 100 * Math.pow(2, -7 / 5.5); // ~41.4mg
  assert.ok(Math.abs(late.bedtimeMg - expected) < 1.0, `Expected ~${expected.toFixed(1)}mg, got ${late.bedtimeMg}`);
});

test("computeCaffeineCutoffHour returns exact safe latest drink time to stay under 25mg at bedtime", () => {
  // 100mg -> 25mg is exactly 2 half-lives = 11h before 23:00 = 12:00
  const cutoff = computeCaffeineCutoffHour({ doseMg: 100, halfLifeHours: 5.5, bedtimeHour: 23.0, thresholdMg: 25 });
  assert.ok(Math.abs(cutoff - 12.0) < 0.05, `Expected 12.0, got ${cutoff}`);
});

test("computeSleepCycles produces exact 90-minute ultradian bedtimes with sleep-onset latency", () => {
  // Wake at 07:00, 15m latency -> 5 cycles (7.5h) = 23:15; 6 cycles (9.0h) = 21:45; 4 cycles (6.0h) = 00:45
  const cycles = computeSleepCycles({ wakeHour: 7.0, latencyMin: 15 });
  assert.equal(cycles.length, 4); // 6, 5, 4, 3 cycles
  const c5 = cycles.find((c) => c.cycles === 5);
  assert.ok(c5);
  assert.equal(formatHourMin(c5.bedtimeHour), "23:15");
  assert.equal(c5.sleepHours, 7.5);
  assert.equal(c5.tag, "Optimal");
});

test("computeSleepDebtAndReadiness penalizes chronic sleep debt and bedtime caffeine", () => {
  const wellRested = computeSleepDebtAndReadiness({
    nights: [8.0, 7.8, 8.2, 7.5, 8.0, 8.1, 7.9],
    targetHours: 8.0,
    bedtimeMg: 10,
    totalDailyMg: 140,
  });
  const exhausted = computeSleepDebtAndReadiness({
    nights: [5.5, 5.0, 6.0, 5.2, 4.8, 5.5, 5.0],
    targetHours: 8.0,
    bedtimeMg: 95,
    totalDailyMg: 460,
  });
  assert.ok(wellRested.readinessScore >= 82, `Well rested should be >=82, got ${wellRested.readinessScore}`);
  assert.ok(exhausted.readinessScore <= 45, `Exhausted should be <=45, got ${exhausted.readinessScore}`);
  assert.ok(exhausted.sleepDebtHours > 15);
  assert.ok(exhausted.warnings.length >= 2);
});

test("computeCircadianCurve generates bounded 0-100 alertness curve with DLMO and NASA nap window", () => {
  const res = computeCircadianCurve({
    wakeHour: 7.0,
    sleepDebtHours: 4.5,
    drinks: [{ id: "d1", name: "Coffee", mg: 140, hour: 9.0 }],
    halfLifeHours: 5.5,
  });
  assert.equal(res.points.length, 49);
  assert.ok(res.points.every((p) => p.alertness >= 5 && p.alertness <= 100));
  assert.ok(res.peakWindow && res.dipWindow && res.napWindow && res.dlmoHour !== undefined);
});

test("computePhaseShiftPlan generates day-by-day light & melatonin schedule for Eastward and Westward shifts", () => {
  // Budapest -> Tokyo (+8h eastbound) or Exam-week 03:00 -> 23:00 (-4h advance)
  const east = computePhaseShiftPlan({ currentBedHour: 2.0, targetBedHour: 23.0, maxDailyShiftHours: 1.0 });
  assert.equal(east.direction, "Advance Earlier");
  assert.equal(east.totalShiftHours, 3);
  assert.equal(east.days.length, 3);
  assert.ok(east.days[0].lightWindow && east.days[0].avoidLightWindow && east.days[0].caffeineCutoff);

  const west = computePhaseShiftPlan({ currentBedHour: 23.0, targetBedHour: 3.0, maxDailyShiftHours: 1.5 });
  assert.equal(west.direction, "Delay Later");
  assert.equal(west.totalShiftHours, 4);
  assert.equal(west.days.length, 3);
});

test("sleepLogToCsv neutralizes spreadsheet formula injection", () => {
  const csv = sleepLogToCsv([{ date: "2026-12-26", hours: 7.5, caffeineMg: 140, note: "=HYPERLINK(\"evil\")" }]);
  assert.ok(!csv.includes(",=HYPERLINK"), "Formula prefix must be neutralized");
});

test("Security, Modern Web Guidance & DOM integrity audit across CircaSync public/", () => {
  const html = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
  const css = fs.readFileSync(path.join(ROOT, "public/styles.css"), "utf8");
  const js = fs.readFileSync(path.join(ROOT, "public/app.js"), "utf8");
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), "No inline scripts");
  assert.ok(!/\son[a-z]+=/i.test(html), "No inline event handlers");
  assert.ok(!/\sstyle=/i.test(html), "No inline style attributes");
  assert.ok(!/\.innerHTML\s*=/.test(js), "Zero innerHTML XSS sinks");
  assert.ok(!/\.style\./.test(js), "No inline element.style mutations");
  assert.ok(html.includes('role="tablist"') && html.includes('role="tabpanel"'));
  assert.ok(css.includes("color-scheme") && css.includes("container-type: inline-size"));
  assert.ok(fs.existsSync(path.join(ROOT, "public/logo.svg")));

  const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const jsIds = [...js.matchAll(/getElementById\("([^"]+)"\)/g)].map((m) => m[1]);
  const missing = jsIds.filter((id) => !htmlIds.has(id));
  assert.deepEqual(missing, [], `Missing DOM IDs: ${missing.join(", ")}`);
});
