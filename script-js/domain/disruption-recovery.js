import { addDaysISO } from "../core/dates.js";
import { calculateRealisticCapacity } from "./analytics-engine.js";
import { deferTaskToNextDay } from "./adaptive-planner.js";
import { computeUserSpeedProfile, predictTaskDuration } from "./personalization-engine.js";

export const DISRUPTION_PRESETS = [
  { id: "air_alert", label: "🚨 Повітряна тривога / укриття (−90 хв)", lostMinutes: 90, preserveRestMin: 25 },
  { id: "schedule_shift", label: "🏫 Зміна навчального графіка (−60 хв)", lostMinutes: 60, preserveRestMin: 20 },
  { id: "lost_two_hours", label: "⏳ Втрачено 2 години дня (−120 хв)", lostMinutes: 120, preserveRestMin: 25 }
];

const PRIORITY_WEIGHT = { high: 3, medium: 2, low: 1 };

function urgencyScore(task, dateISO) {
  let deadlineScore = 0;
  if (task.deadline) {
    if (task.deadline <= dateISO) deadlineScore = 30;
    else if (task.deadline === addDaysISO(dateISO, 1)) deadlineScore = 18;
    else deadlineScore = 6;
  }
  const prioScore = (PRIORITY_WEIGHT[task.priority] || 2) * 10;
  return deadlineScore + prioScore;
}

/**
 * Generates an explainable Disruption Recovery plan after unexpected time loss
 * (e.g., air-raid alert, power/internet outage, schedule shift),
 * always preserving recovery/rest time.
 */
export function planDisruptionRecovery(state, dateISO = state.activeDate, options = {}) {
  const lostMinutes = Math.max(15, Number(options.lostMinutes) || 90);
  const preserveRestMin = Math.max(15, Number(options.preserveRestMin) || 20);
  const reason = String(options.reason || "Непередбачувана подія").trim();

  const tasks = (state.plannerTasks?.[dateISO] || []).filter(t => !t.done);
  const speedProfile = computeUserSpeedProfile(state);
  const capacity = calculateRealisticCapacity(state);

  // Baseline realistic remaining active time today (e.g. from capacity or planned tasks, at least 150 min)
  const totalPlannedMin = tasks.reduce((sum, t) => sum + predictTaskDuration(t, speedProfile).predictedMin, 0);
  const baseDayMinutes = Number(options.availableDayMinutes) || Math.max(150, capacity.sustainableFocusMin + 60, totalPlannedMin);
  const remainingBudgetMin = Math.max(0, baseDayMinutes - lostMinutes - preserveRestMin);

  if (tasks.length === 0) {
    return {
      date: dateISO,
      reason,
      lostMinutes,
      preserveRestMin,
      remainingBudgetMin,
      kept: [],
      trimmed: [],
      deferred: [],
      hasChanges: false,
      summaryText: `Немає невиконаних завдань на сьогодні. Час відновлення (${preserveRestMin} хв) збережено.`
    };
  }

  const ranked = tasks
    .map(t => {
      const pred = predictTaskDuration(t, speedProfile);
      return {
        task: t,
        predictedMin: pred.predictedMin,
        score: urgencyScore(t, dateISO)
      };
    })
    .sort((a, b) => b.score - a.score || a.predictedMin - b.predictedMin);

  let usedMin = 0;
  const kept = [];
  const trimmed = [];
  const deferred = [];

  for (const item of ranked) {
    const freeMin = remainingBudgetMin - usedMin;

    if (freeMin >= item.predictedMin) {
      usedMin += item.predictedMin;
      kept.push({
        taskId: item.task.id,
        title: item.task.title,
        minutes: item.predictedMin,
        why: item.task.deadline && item.task.deadline <= dateISO
          ? `Залишено: терміновий дедлайн (${item.task.deadline}) та вміщується в бюджет часу.`
          : `Залишено: високий пріоритет і достатньо часу (${item.predictedMin} хв).`
      });
    } else if (freeMin >= Math.max(15, Math.round(item.predictedMin * 0.6)) && item.score >= 20) {
      const newMin = Math.max(15, Math.floor(freeMin / 5) * 5);
      usedMin += newMin;
      trimmed.push({
        taskId: item.task.id,
        title: item.task.title,
        oldMinutes: item.predictedMin,
        newMinutes: newMin,
        newLoadPoints: Math.max(1, (Number(item.task.loadPoints) || 2) - 1),
        why: `Скорочено з ${item.predictedMin} до ${newMin} хв: важливе завдання адаптовано під залишок часу після втрати ${lostMinutes} хв.`
      });
    } else {
      deferred.push({
        taskId: item.task.id,
        title: item.task.title,
        minutes: item.predictedMin,
        why: `Перенесено на завтра: не вміщується у реалістичний залишок (${remainingBudgetMin} хв) без жертви відпочинком.`
      });
    }
  }

  const summaryText =
    `Через «${reason}» втрачено ${lostMinutes} хв. Збережено ${preserveRestMin} хв на відновлення. ` +
    `Залишено: ${kept.length}, скорочено: ${trimmed.length}, перенесено на завтра: ${deferred.length}.`;

  return {
    date: dateISO,
    reason,
    lostMinutes,
    preserveRestMin,
    remainingBudgetMin,
    usedMin,
    kept,
    trimmed,
    deferred,
    hasChanges: trimmed.length > 0 || deferred.length > 0,
    summaryText
  };
}

/**
 * Applies a generated Disruption Recovery plan to state.
 */
export function applyDisruptionRecovery(state, dateISO, plan) {
  if (!plan) return false;
  const list = state.plannerTasks?.[dateISO];
  if (!Array.isArray(list)) return false;

  for (const tr of plan.trimmed || []) {
    const t = list.find(x => x.id === tr.taskId);
    if (t) {
      t.estimatedMin = tr.newMinutes;
      t.loadPoints = tr.newLoadPoints;
      t.trimmed = true;
    }
  }

  for (const df of plan.deferred || []) {
    deferTaskToNextDay(state, dateISO, df.taskId);
  }

  if (!Array.isArray(state.disruptionHistory)) {
    state.disruptionHistory = [];
  }
  state.disruptionHistory.unshift({
    id: "dis_" + Date.now(),
    date: dateISO,
    reason: plan.reason,
    lostMinutes: plan.lostMinutes,
    preservedRestMin: plan.preserveRestMin,
    keptCount: (plan.kept || []).length,
    trimmedCount: (plan.trimmed || []).length,
    deferredCount: (plan.deferred || []).length
  });

  return true;
}
