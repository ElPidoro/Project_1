import { addDaysISO } from "../core/dates.js";
import { calculateRealisticCapacity } from "./analytics-engine.js";
import { computeUserSpeedProfile, predictTaskDuration } from "./personalization-engine.js";

const PRIORITY_RANK = { low: 1, medium: 2, high: 3 };

function getDeadlineUrgency(deadline, dateISO) {
  if (!deadline) return 0;
  if (deadline <= dateISO) return 3; // due today or overdue
  if (deadline === addDaysISO(dateISO, 1)) return 2; // due tomorrow
  return 1;
}

/**
 * Computes a task's keep-score (higher = more important to keep today).
 */
function scoreTaskImportance(task, dateISO) {
  const prio = PRIORITY_RANK[task.priority] || 2;
  const urgency = getDeadlineUrgency(task.deadline, dateISO);
  return prio * 10 + urgency * 8;
}

/**
 * Analyzes planned workload for a specific date against realistic personal capacity
 * and individual execution speed. Produces explainable keep / trim / defer recommendations.
 */
export function analyzeDayLoad(state, dateISO = state.activeDate) {
  const tasks = state.plannerTasks?.[dateISO] || [];
  const capacity = calculateRealisticCapacity(state);
  const speedProfile = computeUserSpeedProfile(state);
  const rejectedIds = new Set(state.rejectedRecommendations?.[dateISO] || []);

  let plannedPoints = 0;
  let completedPoints = 0;
  let remainingPoints = 0;
  let plannedMinutes = 0;
  let predictedRemainingMinutes = 0;

  const enrichedTasks = tasks.map(t => {
    const pts = Number(t.loadPoints) || 2;
    const pred = predictTaskDuration(t, speedProfile);
    plannedPoints += pts;
    plannedMinutes += pred.estimatedMin;
    if (t.done) {
      completedPoints += pts;
    } else {
      remainingPoints += pts;
      predictedRemainingMinutes += pred.predictedMin;
    }
    return {
      ...t,
      loadPoints: pts,
      predictedMin: pred.predictedMin,
      speedAdapted: pred.adapted,
      speedMultiplier: pred.multiplier,
      speedSource: pred.source,
      importanceScore: scoreTaskImportance(t, dateISO)
    };
  });

  const recommendedCapacity = capacity.recommendedTodayPoints;
  const effectiveLoad = completedPoints + remainingPoints;
  const overloadPoints = Math.max(0, effectiveLoad - recommendedCapacity);
  const isOverloaded = overloadPoints > 0;

  // Build explainable recommendations for uncompleted tasks
  const uncompletedSorted = enrichedTasks
    .filter(t => !t.done && !rejectedIds.has(t.id))
    .slice()
    .sort((a, b) => a.importanceScore - b.importanceScore || b.loadPoints - a.loadPoints);

  const recommendations = [];
  let pointsToShed = overloadPoints;

  for (const task of uncompletedSorted) {
    if (pointsToShed <= 0) {
      recommendations.push({
        taskId: task.id,
        title: task.title,
        action: "keep",
        loadPoints: task.loadPoints,
        predictedMin: task.predictedMin,
        explanation:
          task.deadline && task.deadline <= dateISO
            ? `Залишити: дедлайн сьогодні (${task.deadline}), висока значущість.`
            : `Залишити: вписується в поточну ємність (${recommendedCapacity} б.).`
      });
      continue;
    }

    const urgency = getDeadlineUrgency(task.deadline, dateISO);
    // If task is high-priority/urgent or loadPoints >= 2 and shedding 1 point is enough, suggest TRIM
    if ((urgency >= 2 || task.priority === "high" || pointsToShed === 1) && task.loadPoints >= 2 && !task.trimmed) {
      const reducedMin = Math.max(15, Math.round((task.predictedMin * 0.7) / 5) * 5);
      recommendations.push({
        taskId: task.id,
        title: task.title,
        action: "trim",
        loadPoints: task.loadPoints,
        newLoadPoints: Math.max(1, task.loadPoints - 1),
        predictedMin: task.predictedMin,
        newEstimatedMin: reducedMin,
        explanation: `Скоротити з ${task.predictedMin} до ${reducedMin} хв (−1 б.): задача важлива${urgency >= 2 ? " (близький дедлайн)" : ""}, але повний обсяг перевищує ємність дня (${effectiveLoad}/${recommendedCapacity} б.).`
      });
      pointsToShed -= 1;
    } else {
      const reasonParts = [];
      if (task.priority === "low") reasonParts.push("низький пріоритет");
      else if (task.priority === "medium") reasonParts.push("середній пріоритет");
      if (!task.deadline) reasonParts.push("без жорсткого дедлайна");
      if (task.speedAdapted && task.speedMultiplier > 1.05) {
        reasonParts.push(`твій темп у «${task.sphere}» потребує ~${task.predictedMin} хв`);
      }

      recommendations.push({
        taskId: task.id,
        title: task.title,
        action: "defer",
        loadPoints: task.loadPoints,
        predictedMin: task.predictedMin,
        explanation: `Перенести на завтра (−${task.loadPoints} б.): ${reasonParts.join(", ") || "перевищення ємності дня"}.`
      });
      pointsToShed -= task.loadPoints;
    }
  }

  const actionableRecommendations = recommendations.filter(r => r.action !== "keep");
  const suggestedDefers = actionableRecommendations
    .filter(r => r.action === "defer")
    .map(r => tasks.find(t => t.id === r.taskId))
    .filter(Boolean);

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
    predictedRemainingMinutes,
    recommendedCapacity,
    baseCapacity: capacity.baseCapacityPoints,
    isOverloaded,
    overloadPoints,
    statusLabel,
    speedProfile,
    enrichedTasks,
    recommendations,
    actionableRecommendations,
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
 * Applies a single recommendation ('trim' or 'defer').
 */
export function applyScheduleRecommendation(state, dateISO, rec) {
  if (!rec || !rec.taskId) return false;
  if (rec.action === "defer") {
    return deferTaskToNextDay(state, dateISO, rec.taskId);
  }
  if (rec.action === "trim") {
    const task = (state.plannerTasks?.[dateISO] || []).find(t => t.id === rec.taskId);
    if (!task) return false;
    task.loadPoints = rec.newLoadPoints || Math.max(1, (Number(task.loadPoints) || 2) - 1);
    task.estimatedMin = rec.newEstimatedMin || Math.max(15, Math.round((Number(task.estimatedMin) || 30) * 0.7));
    task.trimmed = true;
    return true;
  }
  return false;
}

/**
 * Records that the user explicitly rejected a recommendation for a task today.
 */
export function rejectScheduleRecommendation(state, dateISO, taskId) {
  if (!state.rejectedRecommendations || typeof state.rejectedRecommendations !== "object") {
    state.rejectedRecommendations = {};
  }
  if (!Array.isArray(state.rejectedRecommendations[dateISO])) {
    state.rejectedRecommendations[dateISO] = [];
  }
  if (!state.rejectedRecommendations[dateISO].includes(taskId)) {
    state.rejectedRecommendations[dateISO].push(taskId);
  }
}

/**
 * Automatically adapts today's schedule by applying all actionable recommendations (trim/defer).
 */
export function autoAdaptDaySchedule(state, dateISO = state.activeDate) {
  const analysis = analyzeDayLoad(state, dateISO);
  if (!analysis.isOverloaded || !analysis.actionableRecommendations.length) {
    return { movedCount: 0, trimmedCount: 0, movedTitles: [] };
  }

  let movedCount = 0;
  let trimmedCount = 0;
  const movedTitles = [];

  for (const rec of analysis.actionableRecommendations) {
    if (applyScheduleRecommendation(state, dateISO, rec)) {
      if (rec.action === "defer") {
        movedCount++;
        movedTitles.push(rec.title);
      } else if (rec.action === "trim") {
        trimmedCount++;
      }
    }
  }

  return { movedCount, trimmedCount, movedTitles };
}
