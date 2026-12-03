import test from "node:test";
import assert from "node:assert/strict";
import { createDemoState } from "../script-js/core/demo-data.js";
import {
  analyzeHabitCorrelations,
  analyzeProductivityDrivers,
  calculateRealisticCapacity,
  evaluateExperiment
} from "../script-js/domain/analytics-engine.js";

test("analyzeHabitCorrelations identifies positive energy lift from sleep habit in demo data", () => {
  const demo = createDemoState("2026-12-01");
  const correlations = analyzeHabitCorrelations(demo, 30);

  assert.ok(correlations.length > 0);
  const sleepCorr = correlations.find(c => c.habitId === "h3");
  assert.ok(sleepCorr, "Sleep habit correlation should exist");
  assert.ok(sleepCorr.energyLift > 0.5, `Expected positive energy lift, got ${sleepCorr.energyLift}`);
});

test("analyzeProductivityDrivers returns meaningful drivers for 30-day demo window", () => {
  const demo = createDemoState("2026-12-01");
  const result = analyzeProductivityDrivers(demo, 30);

  assert.equal(result.hasEnoughData, true);
  assert.ok(result.highDaysCount > 0);
  assert.ok(result.drivers.length >= 1);
});

test("calculateRealisticCapacity computes sustainable capacity and adjusts for low energy", () => {
  const demo = createDemoState("2026-12-01");
  const capNormal = calculateRealisticCapacity(demo, 30);
  assert.ok(capNormal.baseCapacityPoints >= 4 && capNormal.baseCapacityPoints <= 12);

  // Lower today's energy to 1 -> recommendedTodayPoints should decrease
  demo.energyLog[demo.activeDate] = 1;
  const capTired = calculateRealisticCapacity(demo, 30);
  assert.ok(capTired.recommendedTodayPoints < capNormal.recommendedTodayPoints);
});

test("evaluateExperiment detects improvement in demo sleep experiment", () => {
  const demo = createDemoState("2026-12-01");
  const exp = demo.experiments[0];
  const evaluation = evaluateExperiment(demo, exp);

  assert.equal(evaluation.hasEnoughData, true);
  assert.ok(evaluation.testAvg > evaluation.baselineAvg, "Test avg energy should exceed baseline avg");
  assert.equal(evaluation.verdict, "Підтверджене покращення");
});
