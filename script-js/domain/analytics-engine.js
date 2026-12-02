import { addDaysISO, getDateRange } from "../core/dates.js";
import { getActiveHabits, getFocusMinutesForDate, getFocusSessionsForDate } from "./habits-helpers.js";

/**
 * Returns a complete analytical summary for a single date.
 */
export function getDaySummary(state, dateISO) {
  const activeHabits = getActiveHabits(state);
  const doneIds = (state.history?.[dateISO] || []).filter(id => activeHabits.some(h => h.id === id));
  const habitRate = activeHabits.length ? Math.round((doneIds.length / activeHabits.length) * 100) : 0;

  const energy = state.energyLog?.[dateISO] ? Number(state.energyLog[dateISO]) : null;
  const focusSessions = getFocusSessionsForDate(state, dateISO);
  const focusMinutes = focusSessions.reduce((s, x) => s + (Number(x.durationMin) || 0), 0);

  const tasks = state.plannerTasks?.[dateISO] || [];
  const plannedLoad = tasks.reduce((s, t) => s + (Number(t.loadPoints) || 2), 0);
  const completedLoad = tasks.filter(t => t.done).reduce((s, t) => s + (Number(t.loadPoints) || 2), 0);
  const tasksDoneCount = tasks.filter(t => t.done).length;

  const notes = (state.journalNotes || []).filter(n => n.date === dateISO);

  return {
    date: dateISO,
    habitsDone: doneIds.length,
    habitsTotal: activeHabits.length,
    habitRate,
    energy,
    focusCount: focusSessions.length,
    focusMinutes,
    plannedLoad,
    completedLoad,
    tasksTotal: tasks.length,
    tasksDone: tasksDoneCount,
    notesCount: notes.length,
    notes
  };
}

/**
 * Question 3: What workload volume is realistic specifically for me?
 * Computes sustainable daily load points & focus minutes from historical days
 * where task completion >= 70% and next-day energy didn't drop below 3.
 */
export function calculateRealisticCapacity(state, days = 30) {
  if (state.settings?.customCapacityPoints) {
    const custom = Number(state.settings.customCapacityPoints);
    const todayEnergy = state.energyLog?.[state.activeDate];
    const modifier = todayEnergy ? (todayEnergy <= 2 ? -1 : todayEnergy === 5 ? 1 : 0) : 0;
    return {
      baseCapacityPoints: custom,
      recommendedTodayPoints: Math.max(3, custom + modifier),
      sustainableFocusMin: custom * 15,
      sampleDays: 0,
      isCustom: true
    };
  }

  const dates = getDateRange(state.activeDate, days);
  const sustainableLoads = [];
  const sustainableFocus = [];

  for (const date of dates) {
    if (date === state.activeDate) continue;
    const tasks = state.plannerTasks?.[date] || [];
    const nextDate = addDaysISO(date, 1);
    const nextEnergy = state.energyLog?.[nextDate];
    const focusMin = getFocusMinutesForDate(state, date);

    if (tasks.length > 0) {
      const planned = tasks.reduce((s, t) => s + (Number(t.loadPoints) || 2), 0);
      const completed = tasks.filter(t => t.done).reduce((s, t) => s + (Number(t.loadPoints) || 2), 0);
      const rate = planned > 0 ? completed / planned : 0;
      const energyOk = nextEnergy === undefined || Number(nextEnergy) >= 3;

      if (rate >= 0.7 && energyOk && completed > 0) {
        sustainableLoads.push(completed);
      }
    }

    if (focusMin > 0 && (nextEnergy === undefined || Number(nextEnergy) >= 3)) {
      sustainableFocus.push(focusMin);
    }
  }

  let baseCapacityPoints = 6; // sensible default for new users
  if (sustainableLoads.length >= 3) {
    sustainableLoads.sort((a, b) => a - b);
    const idx = Math.floor(sustainableLoads.length * 0.65);
    baseCapacityPoints = Math.max(4, Math.min(12, sustainableLoads[idx]));
  }

  let sustainableFocusMin = 75;
  if (sustainableFocus.length >= 3) {
    const avgFocus = sustainableFocus.reduce((a, b) => a + b, 0) / sustainableFocus.length;
    sustainableFocusMin = Math.round(avgFocus / 5) * 5;
  }

  const todayEnergy = state.energyLog?.[state.activeDate] ? Number(state.energyLog[state.activeDate]) : null;
  let energyAdjustment = 0;
  if (todayEnergy !== null) {
    if (todayEnergy <= 2) energyAdjustment = -2;
    else if (todayEnergy === 3) energyAdjustment = -1;
    else if (todayEnergy === 5) energyAdjustment = 1;
  }

  return {
    baseCapacityPoints,
    recommendedTodayPoints: Math.max(3, baseCapacityPoints + energyAdjustment),
    energyAdjustment,
    sustainableFocusMin,
    sampleDays: sustainableLoads.length,
    isCustom: false
  };
}

/**
 * Question 1: Why am I more productive on some days than others?
 * Compares high-productivity days vs low-productivity days over the window.
 */
export function analyzeProductivityDrivers(state, days = 30) {
  const dates = getDateRange(state.activeDate, days);
  const summaries = dates
    .map(d => getDaySummary(state, d))
    .filter(s => s.habitsTotal > 0 || s.focusMinutes > 0 || s.energy !== null);

  if (summaries.length < 4) {
    return {
      hasEnoughData: false,
      highDaysCount: 0,
      lowDaysCount: 0,
      drivers: [],
      summaryText: "Потрібно щонайменше 4 дні із записами звичок або енергії для виявлення факторів продуктивності."
    };
  }

  const capacity = calculateRealisticCapacity(state, days).baseCapacityPoints;
  const highDays = summaries.filter(s => s.habitRate >= 70 || s.focusMinutes >= 45);
  const lowDays = summaries.filter(s => s.habitRate < 50 && s.focusMinutes < 25);

  const avg = arr => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);

  const highEnergy = avg(highDays.filter(d => d.energy !== null).map(d => d.energy));
  const lowEnergy = avg(lowDays.filter(d => d.energy !== null).map(d => d.energy));

  const highFocus = avg(highDays.map(d => d.focusMinutes)) || 0;
  const lowFocus = avg(lowDays.map(d => d.focusMinutes)) || 0;

  const overloadHigh = highDays.filter(d => d.plannedLoad > capacity).length;
  const overloadLow = lowDays.filter(d => d.plannedLoad > capacity).length;

  const drivers = [];

  if (highEnergy !== null && lowEnergy !== null) {
    const diff = Number((highEnergy - lowEnergy).toFixed(1));
    if (Math.abs(diff) >= 0.4) {
      drivers.push({
        factor: "Рівень енергії",
        impact: diff > 0 ? "positive" : "negative",
        detail: `У продуктивні дні середня енергія ${highEnergy.toFixed(1)}/5 проти ${lowEnergy.toFixed(1)}/5 у спадні дні (+${diff}).`
      });
    }
  }

  if (highFocus - lowFocus >= 15) {
    drivers.push({
      factor: "Глибокий фокус",
      impact: "positive",
      detail: `У пікові дні ти проводиш у середньому ${Math.round(highFocus)} хв у фокусі проти ${Math.round(lowFocus)} хв у слабкі дні.`
    });
  }

  const lowOverloadShare = lowDays.length ? overloadLow / lowDays.length : 0;
  const highOverloadShare = highDays.length ? overloadHigh / highDays.length : 0;
  if (lowOverloadShare > highOverloadShare && overloadLow > 0) {
    drivers.push({
      factor: "Перевантаження плану",
      impact: "negative",
      detail: `${Math.round(lowOverloadShare * 100)}% менш продуктивних днів мали план вище твоєї реалістичної ємності (${capacity} балів).`
    });
  }

  // Check Sleep / Rest habit presence
  const recoveryHabits = getActiveHabits(state).filter(h => h.category === "Сон" || h.category === "Відпочинок");
  for (const rh of recoveryHabits.slice(0, 2)) {
    const inHigh = highDays.filter(d => (state.history?.[d.date] || []).includes(rh.id)).length;
    const inLow = lowDays.filter(d => (state.history?.[d.date] || []).includes(rh.id)).length;
    const highRate = highDays.length ? inHigh / highDays.length : 0;
    const lowRate = lowDays.length ? inLow / lowDays.length : 0;
    if (highRate - lowRate >= 0.2) {
      drivers.push({
        factor: rh.title,
        impact: "positive",
        detail: `Виконується у ${Math.round(highRate * 100)}% продуктивних днів проти ${Math.round(lowRate * 100)}% у дні спаду.`
      });
    }
  }

  const summaryText = drivers.length
    ? drivers[0].detail
    : `За останні ${days} днів зафіксовано ${highDays.length} високопродуктивних днів. Продовжуй відмічати енергію та фокус для точніших патернів.`;

  return {
    hasEnoughData: true,
    highDaysCount: highDays.length,
    lowDaysCount: lowDays.length,
    drivers,
    summaryText
  };
}

/**
 * Question 2: Which habits are correlated with my energy and performance?
 * Computes energy lift and focus lift when each habit is completed vs skipped.
 */
export function analyzeHabitCorrelations(state, days = 30) {
  const activeHabits = getActiveHabits(state);
  const dates = getDateRange(state.activeDate, days);

  const results = activeHabits.map(habit => {
    const withEnergy = [];
    const withoutEnergy = [];
    const withFocus = [];
    const withoutFocus = [];
    let doneDays = 0;

    for (const date of dates) {
      const done = (state.history?.[date] || []).includes(habit.id);
      if (done) doneDays++;
      const energy = state.energyLog?.[date] ? Number(state.energyLog[date]) : null;
      const focusMin = getFocusMinutesForDate(state, date);

      if (energy !== null) {
        if (done) withEnergy.push(energy);
        else withoutEnergy.push(energy);
      }
      if (done) withFocus.push(focusMin);
      else withoutFocus.push(focusMin);
    }

    const avg = arr => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
    const avgEnergyWith = avg(withEnergy);
    const avgEnergyWithout = avg(withoutEnergy);
    const energyLift =
      avgEnergyWith !== null && avgEnergyWithout !== null
        ? Number((avgEnergyWith - avgEnergyWithout).toFixed(2))
        : null;

    const avgFocusWith = avg(withFocus) || 0;
    const avgFocusWithout = avg(withoutFocus) || 0;
    const focusLiftMin =
      withFocus.length >= 2 && withoutFocus.length >= 2
        ? Math.round(avgFocusWith - avgFocusWithout)
        : null;

    return {
      habitId: habit.id,
      title: habit.title,
      category: habit.category,
      doneDays,
      sampleSizeWith: withEnergy.length,
      sampleSizeWithout: withoutEnergy.length,
      energyLift,
      focusLiftMin,
      avgEnergyWith: avgEnergyWith !== null ? Number(avgEnergyWith.toFixed(1)) : null
    };
  });

  return results.sort((a, b) => (b.energyLift ?? -99) - (a.energyLift ?? -99));
}

/**
 * Question 5: Did changing a specific habit actually improve my results?
 * Compares baseline window vs test window on the target metric.
 */
export function evaluateExperiment(state, experiment) {
  const { startDate, baselineDays = 14, testDays = 14, metric = "energy", habitId } = experiment;
  const baselineDates = [];
  for (let i = baselineDays; i >= 1; i--) {
    baselineDates.push(addDaysISO(startDate, -i));
  }

  const testDates = [];
  for (let i = 0; i < testDays; i++) {
    const d = addDaysISO(startDate, i);
    if (d <= state.activeDate) testDates.push(d);
  }

  const extractMetric = date => {
    if (metric === "energy") {
      return state.energyLog?.[date] !== undefined ? Number(state.energyLog[date]) : null;
    }
    if (metric === "focus") {
      return getFocusMinutesForDate(state, date);
    }
    // completion
    const active = getActiveHabits(state);
    if (!active.length) return null;
    const done = (state.history?.[date] || []).filter(id => active.some(h => h.id === id)).length;
    return Math.round((done / active.length) * 100);
  };

  const baseVals = baselineDates.map(extractMetric).filter(v => v !== null);
  const testVals = testDates.map(extractMetric).filter(v => v !== null);

  const avg = arr => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  const baseAvg = avg(baseVals);
  const testAvg = avg(testVals);

  // Also track adherence to the target habit during test vs baseline
  const adherence = dates => {
    if (!dates.length || !habitId) return 0;
    const done = dates.filter(d => (state.history?.[d] || []).includes(habitId)).length;
    return Math.round((done / dates.length) * 100);
  };

  const baselineAdherence = adherence(baselineDates);
  const testAdherence = adherence(testDates);

  if (baseAvg === null || testAvg === null || testVals.length < 3) {
    return {
      hasEnoughData: false,
      baselineAvg: baseAvg !== null ? Number(baseAvg.toFixed(2)) : null,
      testAvg: testAvg !== null ? Number(testAvg.toFixed(2)) : null,
      delta: null,
      percentChange: null,
      baselineAdherence,
      testAdherence,
      testDaysElapsed: testDates.length,
      verdict: "Недостатньо даних (потрібно 3+ дні тесту)"
    };
  }

  const delta = Number((testAvg - baseAvg).toFixed(2));
  const percentChange = baseAvg !== 0 ? Math.round((delta / baseAvg) * 100) : 0;

  let verdict = "Без суттєвих змін";
  const threshold = metric === "energy" ? 0.25 : metric === "focus" ? 5 : 5;
  if (delta >= threshold) verdict = "Підтверджене покращення";
  else if (delta <= -threshold) verdict = "Зниження показника";

  return {
    hasEnoughData: true,
    baselineAvg: Number(baseAvg.toFixed(2)),
    testAvg: Number(testAvg.toFixed(2)),
    delta,
    percentChange,
    baselineAdherence,
    testAdherence,
    testDaysElapsed: testDates.length,
    verdict
  };
}
