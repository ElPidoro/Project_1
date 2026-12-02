import { addDaysISO } from "../core/dates.js";
import { calculateRealisticCapacity } from "./analytics-engine.js";

const PRIORITY_RANK = { low: 1, medium: 2, high: 3 };

/**
 * Analyzes planned workload for a specific date against realistic personal capacity.
 * Answers Question 4: How should I adjust my schedule to achieve goals without systematic overload?
 */
export function analyzeDayLoad(state, dateISO = state.activeDate) {
  const tasks = state.plannerTasks?.[dateISO] || [];
  const capacity = calculateRealisticCapacity(state);

  const plannedPoints = tasks.reduce((s, t) => s + (Number(t.loadPoints) || 2), 0);
  const completedPoints = tasks.filter(t => t.done).reduce((s, t) => s + (Number(t.loadPoints) || 2), 0);
  const remainingPoints = tasks.filter(t => !t.done).reduce((s, t) => s + (Number(t.loadPoints) || 2), 0);
  const plannedMinutes = tasks.reduce((s, t) => s + (Number(t.estimatedMin) || 30), 0);

  const recommendedCapacity = capacity.recommendedTodayPoints;
  // Overload is triggered if total remaining + completed > recommendedCapacity, or remaining > recommendedCapacity
  const effectiveLoad = completedPoints + remainingPoints;
  const overloadPoints = Math.max(0, effectiveLoad - recommendedCapacity);
  const isOverloaded = overloadPoints > 0;

  // Suggest deferring lowest-priority uncompleted tasks first
  const deferrable = tasks
    .filter(t => !t.done)
    .slice()
    .sort((a, b) => {
      const pDiff = (PRIORITY_RANK[a.priority] || 2) - (PRIORITY_RANK[b.priority] || 2);
      if (pDiff !== 0) return pDiff;
      return (Number(b.loadPoints) || 2) - (Number(a.loadPoints) || 2);
    });

  const suggestedDefers = [];
  let pointsToShed = overloadPoints;
  for (const task of deferrable) {
    if (pointsToShed <= 0) break;
    suggestedDefers.push(task);
    pointsToShed -= Number(task.loadPoints) || 2;
  }

  let statusLabel = "Збалансований план";
  if (effectiveLoad === 0) statusLabel = "План порожній";
  else if (isOverloaded) statusLabel = `Перевантаження (+${overloadPoints} б.)`;
  else if (effectiveLoad >= recommendedCapacity - 1) statusLabel = "Оптимальне навантаження";

  return {
    date: dateISO,
    tasksCount: tasks.length,
    doneCount: tasks.filter(t => t.done).length,
    plannedPoints,
    completedPoints,
    remainingPoints,
    plannedMinutes,
    recommendedCapacity,
    baseCapacity: capacity.baseCapacityPoints,
    isOverloaded,
    overloadPoints,
    statusLabel,
    suggestedDefers
  };
}

/**
 * Moves a single task from dateISO to the next day.
 */
export function deferTaskToNextDay(state, dateISO, taskId) {
  const list = state.plannerTasks?.[dateISO];
  if (!Array.isArray(list)) return false;

  const idx = list.findIndex(t => t.id === taskId);
  if (idx === -1) return false;

  const [task] = list.splice(idx, 1);
  const nextDate = addDaysISO(dateISO, 1);
  if (!Array.isArray(state.plannerTasks[nextDate])) {
    state.plannerTasks[nextDate] = [];
  }
  state.plannerTasks[nextDate].push({
    ...task,
    deferredFrom: task.deferredFrom || dateISO
  });
  return true;
}

/**
 * Automatically adapts today's schedule by deferring suggested low-priority tasks to tomorrow
 * until workload fits within recommended realistic capacity.
 */
export function autoAdaptDaySchedule(state, dateISO = state.activeDate) {
  const analysis = analyzeDayLoad(state, dateISO);
  if (!analysis.isOverloaded || !analysis.suggestedDefers.length) {
    return { movedCount: 0, movedTitles: [] };
  }

  const movedTitles = [];
  for (const task of analysis.suggestedDefers) {
    if (deferTaskToNextDay(state, dateISO, task.id)) {
      movedTitles.push(task.title);
    }
  }

  return {
    movedCount: movedTitles.length,
    movedTitles
  };
}
