import test from "node:test";
import assert from "node:assert/strict";
import { createDemoState } from "../script-js/core/demo-data.js";
import { createCleanState } from "../script-js/core/schema.js";
import { analyzeDayLoad, autoAdaptDaySchedule } from "../script-js/domain/adaptive-planner.js";
import { calculateHarmonyIndex, getDynamicBalanceModel } from "../script-js/domain/balance-engine.js";
import { calculateSustainableGamification } from "../script-js/domain/gamification-engine.js";

test("Adaptive planner detects overload and defers low-priority tasks to tomorrow", () => {
  const demo = createDemoState("2026-12-01");
  const before = analyzeDayLoad(demo, "2026-12-01");
  assert.equal(before.isOverloaded, true);
  assert.ok(before.suggestedDefers.length > 0);

  const adaptResult = autoAdaptDaySchedule(demo, "2026-12-01");
  assert.ok(adaptResult.movedCount > 0);

  const after = analyzeDayLoad(demo, "2026-12-01");
  assert.equal(after.isOverloaded, false);
  assert.ok((demo.plannerTasks["2026-12-02"] || []).length >= adaptResult.movedCount);
});

test("Dynamic balance model computes scores and 7-day trends", () => {
  const demo = createDemoState("2026-12-01");
  const model = getDynamicBalanceModel(demo);

  assert.equal(model.mode, "dynamic");
  assert.ok(model.values["Сон"] >= 1 && model.values["Сон"] <= 10);
  assert.equal(typeof model.trends["Сон"], "number");
});

test("Revised Harmony Index penalizes uneven/neglected spheres vs balanced spheres", () => {
  const balanced = {
    "Навчання": 7, "Спорт": 7, "Сон": 7, "Відпочинок": 7, "Здоров'я": 7, "Особисте": 7
  };
  const skewed = {
    "Навчання": 10, "Спорт": 10, "Сон": 2, "Відпочинок": 2, "Здоров'я": 9, "Особисте": 9
  };

  const hBalanced = calculateHarmonyIndex(balanced);
  const hSkewed = calculateHarmonyIndex(skewed);

  assert.ok(hBalanced.score > hSkewed.score, `Balanced (${hBalanced.score}) should beat skewed (${hSkewed.score})`);
  assert.equal(hBalanced.breakdown.levelScore + hBalanced.breakdown.evennessScore + hBalanced.breakdown.sustainabilityScore >= 0, true);
});

test("Sustainable gamification rewards rhythm, balanced planning, and experiments", () => {
  const clean = createCleanState("2026-12-01");
  const cleanGam = calculateSustainableGamification(clean);
  assert.equal(cleanGam.totalXp, 0);
  assert.equal(cleanGam.unlockedCount, 0);

  const demo = createDemoState("2026-12-01");
  const demoGam = calculateSustainableGamification(demo);
  assert.ok(demoGam.totalXp > 200);
  assert.ok(demoGam.unlockedCount >= 4);
  assert.ok(demoGam.achievements.some(a => a.title === "Дослідник звичок" && a.done));
});
