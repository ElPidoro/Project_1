import { addDaysISO, getDateRange } from "../core/dates.js";
import { SPHERES } from "../core/schema.js";
import { getActiveHabits, getFocusSessionsForDate } from "./habits-helpers.js";
import { calculateRealisticCapacity } from "./analytics-engine.js";

/**
 * Computes a dynamic 1..10 score for each sphere over a date window
 * based on actual habit completion, focus sessions, and planner tasks.
 */
export function computeDynamicBalanceForWindow(state, endDateISO, days = 7) {
  const dates = getDateRange(endDateISO, days);
  const activeHabits = getActiveHabits(state);
  const scores = {};

  for (const sphere of SPHERES) {
    const key = sphere.key;
    const sphereHabits = activeHabits.filter(h => h.category === key);

    let habitScore = null;
    if (sphereHabits.length > 0) {
      let done = 0;
      const possible = sphereHabits.length * days;
      for (const d of dates) {
        const list = state.history?.[d] || [];
        done += sphereHabits.filter(h => list.includes(h.id)).length;
      }
      habitScore = 1 + (done / possible) * 9;
    }

    let focusMins = 0;
    let taskDone = 0;
    let taskTotal = 0;
    for (const d of dates) {
      const sessions = getFocusSessionsForDate(state, d).filter(s => s.category === key);
      focusMins += sessions.reduce((sum, s) => sum + (Number(s.durationMin) || 0), 0);

      const tasks = (state.plannerTasks?.[d] || []).filter(t => t.sphere === key);
      taskTotal += tasks.length;
      taskDone += tasks.filter(t => t.done).length;
    }

    const focusBonus = Math.min(2, focusMins / 60); // up to +2 for 2h+ focus in sphere
    const taskScore = taskTotal > 0 ? 1 + (taskDone / taskTotal) * 9 : null;

    let computed;
    if (habitScore !== null && taskScore !== null) {
      computed = habitScore * 0.65 + taskScore * 0.35 + focusBonus * 0.4;
    } else if (habitScore !== null) {
      computed = habitScore + focusBonus * 0.5;
    } else if (taskScore !== null) {
      computed = taskScore + focusBonus * 0.5;
    } else if (focusMins > 0) {
      computed = 4 + Math.min(5, focusMins / 30);
    } else {
      // Fallback to stored manual value if no behavioral data exists for this sphere
      computed = Number(state.balance?.[key] ?? 5);
    }

    scores[key] = Math.max(1, Math.min(10, Math.round(computed)));
  }

  return scores;
}

/**
 * Returns effective balance values + 7-day trends vs previous 7 days.
 */
export function getDynamicBalanceModel(state) {
  const currentDynamic = computeDynamicBalanceForWindow(state, state.activeDate, 7);
  const prevEnd = addDaysISO(state.activeDate, -7);
  const prevDynamic = computeDynamicBalanceForWindow(state, prevEnd, 7);

  const isManual = state.settings?.balanceMode === "manual";
  const effective = {};
  const trends = {};

  for (const s of SPHERES) {
    const manualVal = state.balance?.[s.key];
    const overrideVal = state.balanceManualOverrides?.[s.key];
    if (isManual && manualVal !== undefined) {
      effective[s.key] = Number(manualVal);
    } else if (overrideVal !== undefined && overrideVal !== null) {
      effective[s.key] = Number(overrideVal);
    } else {
      effective[s.key] = currentDynamic[s.key];
    }
    trends[s.key] = effective[s.key] - prevDynamic[s.key];
  }

  return {
    mode: isManual ? "manual" : "dynamic",
    values: effective,
    dynamicValues: currentDynamic,
    trends
  };
}

/**
 * Revised Harmony Index Methodology:
 * 1. Level (50 pts): Average sphere score / 10 * 50
 * 2. Evenness (35 pts): Penalizes variance (stdDev) across spheres and neglected spheres (<4)
 * 3. Sustainability (15 pts): Rewards adequate Sleep & Rest (>=5) and low recent overload days
 */
export function calculateHarmonyIndex(balanceValues, state = null) {
  const weightsMap = state?.balanceWeights || {};
  const vals = SPHERES.map(s => Number(balanceValues?.[s.key] ?? 5));
  const weights = SPHERES.map(s => Math.max(1, Math.min(5, Number(weightsMap[s.key]) || 1)));
  const weightSum = weights.reduce((a, b) => a + b, 0);

  const weightedAvg = vals.reduce((sum, v, idx) => sum + v * weights[idx], 0) / weightSum;
  const weightedVariance = vals.reduce((sum, v, idx) => sum + weights[idx] * Math.pow(v - weightedAvg, 2), 0) / weightSum;
  const stdDev = Math.sqrt(weightedVariance);
  const neglectedCount = vals.filter(v => v < 4).length;

  const levelScore = (weightedAvg / 10) * 50;
  const evennessRaw = Math.max(0, 1 - stdDev / 4.0) * 35 - neglectedCount * 4;
  const evennessScore = Math.max(0, evennessRaw);

  // Sustainability component
  const sleepVal = Number(balanceValues?.["Сон"] ?? 5);
  const restVal = Number(balanceValues?.["Відпочинок"] ?? 5);
  const recoveryFactor = Math.min(1, ((sleepVal + restVal) / 2) / 7);

  let overloadPenalty = 0;
  if (state) {
    const cap = calculateRealisticCapacity(state, 14).baseCapacityPoints;
    const recentDates = getDateRange(state.activeDate, 7);
    const overloadedDays = recentDates.filter(d => {
      const tasks = state.plannerTasks?.[d] || [];
      const load = tasks.reduce((s, t) => s + (Number(t.loadPoints) || 2), 0);
      return load > cap;
    }).length;
    overloadPenalty = Math.min(6, overloadedDays * 1.5);
  }

  const sustainabilityScore = Math.max(0, Math.round(recoveryFactor * 15 - overloadPenalty));
  const totalScore = Math.max(0, Math.min(100, Math.round(levelScore + evennessScore + sustainabilityScore)));

  // Weakest sphere
  let weakestSphere = SPHERES[0];
  let weakestVal = vals[0];
  SPHERES.forEach((s, idx) => {
    if (vals[idx] < weakestVal) {
      weakestVal = vals[idx];
      weakestSphere = s;
    }
  });

  let advice = `Усі сфери тримаються рівно! Підтримуй поточний ритм без перевантаження.`;
  if (weakestVal <= 5) {
    advice = `Сфера «${weakestSphere.label}» зараз просідає (${weakestVal}/10). Варто додати легку підтримуючу звичку або зменшити навантаження в інших сферах.`;
  } else if (stdDev > 2.2) {
    advice = `Є перекіс між сферами: підтягни «${weakestSphere.label}» (${weakestVal}/10), щоб вирівняти гармонію.`;
  }

  return {
    score: totalScore,
    breakdown: {
      levelScore: Math.round(levelScore),
      evennessScore: Math.round(evennessScore),
      sustainabilityScore: Math.round(sustainabilityScore)
    },
    weightsUsed: Object.fromEntries(SPHERES.map((s, idx) => [s.key, weights[idx]])),
    methodologyNote: "Умовний індикатор балансу звичок та активності (50% рівень з урахуванням важливості сфер, 35% рівномірність, 15% стійкість). Не є оцінкою якості життя.",
    weakestSphere: { sphere: weakestSphere, value: weakestVal },
    advice
  };
}
