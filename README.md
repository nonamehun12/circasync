# CircaSync — Caffeine Half-Life, 90-Min Sleep Cycle & Circadian Energy Optimizer

**Built for GenHacks 2026 (Healthcare & Environmental Track)**
- **Live App (Vercel):** https://circasync-pi.vercel.app
- **Automated Test Suite:** `npm test` (**10 / 10 tests passing**, zero runtime dependencies)

## The Everyday Health Problem
Students and knowledge workers drink coffee or energy drinks to power through late-afternoon fatigue without realizing caffeine's **5.5-hour biological half-life** leaves active adenosine-blocking caffeine in their bloodstream at midnight—quietly destroying deep N3 sleep architecture and compounding chronic sleep debt.

## Core Capabilities
- **24-Hour Caffeine Pharmacokinetic Engine:** Models exact exponential clearance ($C(t) = \sum D_i \cdot 2^{-(t - t_i)/t_{1/2}}$) across Fast (`4.0h`), Average (`5.5h`), and Slow (`7.5h`) CYP1A2 metabolizers, flags bedtime caffeine above the `25 mg` deep-sleep threshold, and calculates your exact **Safe Last-Coffee Cutoff Time**.
- **Borbély Two-Process Circadian Energy Curve:** Combines circadian oscillation (Process C), homeostatic sleep pressure (Process S), chronic sleep debt, and caffeine masking into a live dual-axis SVG chart pinpointing your **Peak Deep-Work Window**, **Afternoon Dip / 20-Min NASA Nap Window**, and **Dim-Light Melatonin Onset (DLMO)**.
- **Clickable 90-Minute Ultradian Sleep-Cycle Planner:** Computes exact 3/4/5/6-cycle bedtimes (including fall-asleep latency) so you wake at light-sleep boundaries instead of groggy deep-sleep inertia.
- **Jet-Lag & Exam-Week Phase-Shift Planner:** Builds day-by-day bright sunlight, blue-light avoidance, caffeine cutoff, and low-dose melatonin cues for Eastward advances (e.g., exam-week 02:30 → 23:00 reset or Budapest → Tokyo/Singapore) and Westward delays.
- **7-Day Sleep Debt Tracker & Privacy-First Design:** 100% client-side (`localStorage`), zero accounts, zero tracking, strict CSP headers, zero `innerHTML` DOM sinks, WCAG Light/Dark mode, and formula-safe CSV export.

## Run Locally & Test
```bash
npm test
```
