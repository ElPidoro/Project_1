import test from "node:test";
import assert from "node:assert/strict";
import { createDemoState } from "../script-js/core/demo-data.js";
import { createCleanState } from "../script-js/core/schema.js";
import { exportStateJSON, importStateJSON } from "../script-js/core/storage.js";
import { computeUserSpeedProfile, predictTaskDuration } from "../script-js/domain/personalization-engine.js";
import {
  analyzeDayLoad,
  applyScheduleRecommendation,
  rejectScheduleRecommendation
} from "../script-js/domain/adaptive-planner.js";
import { applyDisruptionRecovery, planDisruptionRecovery } from "../script-js/domain/disruption-recovery.js";
import { buildExperimentCSV, generateExperimentReport } from "../script-js/domain/habitlab-engine.js";
import {
  analyzeTemporalPatterns,
  analyzeWeekdayVsWeekend,
  comparePeriods,
  generateExplainableInsights
} from "../script-js/domain/analytics-engine.js";
import { calculateHarmonyIndex } from "../script-js/domain/balance-engine.js";

test("Personalization engine learns individual execution pace per sphere", () => {
  const state = createCleanState("2026-12-03");
  state.plannerTasks["2026-12-01"] = [
    { id: "t1", title: "Англійська", done: true, estimatedMin: 30, actualMin: 45, sphere: "Навчання", loadPoints: 2 },
    { id: "t2", title: "Математика", done: true, estimatedMin: 40, actualMin: 60, sphere: "Навчання", loadPoints: 2 },
    { id: "t3", title: "Читання", done: true, estimatedMin: 20, actualMin: 30, sphere: "Навчання", loadPoints: 1 }
  ];

  const profile = computeUserSpeedProfile(state);
  assert.equal(profile.sampleCount, 3);
  assert.equal(profile.sphereMultipliers["Навчання"], 1.5);

  const pred = predictTaskDuration({ estimatedMin: 40, sphere: "Навчання" }, profile);
  assert.equal(pred.predictedMin, 60);
  assert.equal(pred.adapted, true);
});

test("Adaptive planner produces explainable recommendations and respects user rejection", () => {
  const demo = createDemoState("2026-12-03");
  const analysis = analyzeDayLoad(demo, "2026-12-03");
  assert.ok(analysis.actionableRecommendations.length > 0);

  const firstRec = analysis.actionableRecommendations[0];
  assert.ok(firstRec.explanation.length > 10);

  // Reject recommendation -> should not reappear for that task
  rejectScheduleRecommendation(demo, "2026-12-03", firstRec.taskId);
  const afterReject = analyzeDayLoad(demo, "2026-12-03");
  assert.equal(afterReject.actionableRecommendations.some(r => r.taskId === firstRec.taskId), false);

  // Apply another recommendation if available
  if (afterReject.actionableRecommendations.length > 0) {
    const applied = applyScheduleRecommendation(demo, "2026-12-03", afterReject.actionableRecommendations[0]);
    assert.equal(applied, true);
  }
});

test("Disruption Recovery handles air-raid alert (−90 min) while preserving rest and urgent deadlines", () => {
  const state = createCleanState("2026-12-03");
  state.plannerTasks["2026-12-03"] = [
    { id: "u1", title: "Підготовка до контрольної", done: false, loadPoints: 3, estimatedMin: 60, priority: "high", deadline: "2026-12-03", sphere: "Навчання" },
    { id: "u2", title: "Домашнє завдання", done: false, loadPoints: 2, estimatedMin: 45, priority: "medium", deadline: null, sphere: "Навчання" },
    { id: "u3", title: "Прибирання", done: false, loadPoints: 2, estimatedMin: 40, priority: "low", deadline: null, sphere: "Особисте" }
  ];

  const plan = planDisruptionRecovery(state, "2026-12-03", {
    lostMinutes: 90,
    reason: "Повітряна тривога",
    preserveRestMin: 25,
    availableDayMinutes: 180
  });

  // Remaining budget = 180 - 90 - 25 = 65 min -> u1 (60m) kept, u2 & u3 deferred
  assert.equal(plan.preserveRestMin, 25);
  assert.equal(plan.remainingBudgetMin, 65);
  assert.equal(plan.kept.length, 1);
  assert.equal(plan.kept[0].taskId, "u1");
  assert.ok(plan.deferred.length >= 1);

  applyDisruptionRecovery(state, "2026-12-03", plan);
  assert.equal(state.disruptionHistory.length, 1);
  assert.ok((state.plannerTasks["2026-12-04"] || []).length >= 1);
});

test("HabitLab enforces sample sufficiency on small samples and exports CSV", () => {
  const clean = createCleanState("2026-12-03");
  clean.habits.push({ id: "h1", title: "Сон", category: "Сон", weeklyGoal: 7, archived: false });
  clean.energyLog["2026-12-01"] = 3;
  clean.energyLog["2026-12-03"] = 5;

  const smallExp = {
    id: "exp_small",
    title: "Сон → Енергія",
    habitId: "h1",
    metric: "energy",
    startDate: "2026-12-02",
    baselineDays: 7,
    testDays: 7
  };

  const smallReport = generateExperimentReport(clean, smallExp);
  assert.equal(smallReport.isSampleSufficient, false);
  assert.ok(smallReport.verdict.includes("мала вибірка"));

  const demo = createDemoState("2026-12-03");
  const demoReport = generateExperimentReport(demo, demo.experiments[0]);
  assert.equal(demoReport.isSampleSufficient, true);
  const csv = buildExperimentCSV(demoReport);
  assert.ok(csv.includes("Експеримент") && csv.includes("Фаза"));
});

test("Analytics computes workday vs weekend, temporal patterns, period comparison, and explainable insights", () => {
  const demo = createDemoState("2026-12-03");
  const wdWe = analyzeWeekdayVsWeekend(demo, 30);
  assert.ok(wdWe.workdayCount > 0 && wdWe.weekendCount > 0);

  const temp = analyzeTemporalPatterns(demo, 30);
  assert.ok(temp.totalSessions > 0);
  assert.ok(temp.peakWindow !== null);

  const comp = comparePeriods(demo, 14);
  assert.equal(typeof comp.focusDeltaMin, "number");

  const insights = generateExplainableInsights(demo, 30);
  assert.ok(insights.length >= 2);
  assert.ok(insights[0].dataUsed && insights[0].patternFound && insights[0].recommendation);
});

test("Weighted Harmony Index reflects user-defined sphere importance", () => {
  const values = {
    "Навчання": 3,
    "Спорт": 8,
    "Сон": 8,
    "Відпочинок": 8,
    "Здоров'я": 8,
    "Особисте": 8
  };

  const equalState = createCleanState("2026-12-03");
  const highStudyWeightState = createCleanState("2026-12-03");
  highStudyWeightState.balanceWeights["Навчання"] = 5;

  const hEqual = calculateHarmonyIndex(values, equalState);
  const hWeighted = calculateHarmonyIndex(values, highStudyWeightState);

  assert.ok(hWeighted.score < hEqual.score, "Low score on high-weight sphere should lower Harmony Index");
});

test("JSON Export and Import validate structure and reject corrupted input", () => {
  const demo = createDemoState("2026-12-03");
  const json = exportStateJSON(demo);
  const imported = importStateJSON(json, null, "2026-12-03");
  assert.equal(imported.ok, true);
  assert.equal(imported.state.habits.length, demo.habits.length);

  const bad = importStateJSON("{not-valid-json", null, "2026-12-03");
  assert.equal(bad.ok, false);
});
