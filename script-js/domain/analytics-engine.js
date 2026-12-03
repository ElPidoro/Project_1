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
  const waterGlasses = Number(state.waterLog?.[dateISO]) || 0;
  const waterLiters = Number((waterGlasses * 0.25).toFixed(2));

  return {
    date: dateISO,
    habitsDone: doneIds.length,
    habitsTotal: activeHabits.length,
    habitRate,
    energy,
    waterGlasses,
    waterLiters,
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

  const confidence = summaries.length >= 20 ? "висока" : summaries.length >= 10 ? "середня" : "низька";
  return {
    hasEnoughData: true,
    periodDays: days,
    sampleSize: summaries.length,
    method: "порівняння середніх показників між піковими (≥70% звичок або ≥45 хв фокусу) та спадними днями (<50% і <25 хв)",
    confidence,
    causationNote: "Статистична кореляція показує зв'язок, а не доведену причину. Перевірте гіпотезу в HabitLab.",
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

/**
 * Compares workdays (Mon-Fri) vs weekends (Sat-Sun) over the period.
 */
export function analyzeWeekdayVsWeekend(state, days = 30) {
  const dates = getDateRange(state.activeDate, days);
  const workdays = [];
  const weekends = [];

  for (const d of dates) {
    const summary = getDaySummary(state, d);
    if (summary.habitsTotal === 0 && summary.energy === null && summary.focusMinutes === 0) continue;
    const [y, m, day] = d.split("-").map(Number);
    const wd = new Date(y, m - 1, day, 12, 0, 0).getDay();
    if (wd === 0 || wd === 6) weekends.push(summary);
    else workdays.push(summary);
  }

  const avg = (arr, fn) => {
    const vals = arr.map(fn).filter(v => v !== null && v !== undefined);
    return vals.length ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)) : null;
  };

  return {
    periodDays: days,
    workdayCount: workdays.length,
    weekendCount: weekends.length,
    workdays: {
      habitRate: avg(workdays, x => x.habitRate) ?? 0,
      energy: avg(workdays, x => x.energy),
      focusMin: avg(workdays, x => x.focusMinutes) ?? 0
    },
    weekends: {
      habitRate: avg(weekends, x => x.habitRate) ?? 0,
      energy: avg(weekends, x => x.energy),
      focusMin: avg(weekends, x => x.focusMinutes) ?? 0
    },
    method: `порівняння середніх за ${workdays.length} робочих та ${weekends.length} вихідних днів`
  };
}

/**
 * Detects temporal patterns in focus sessions (Morning / Afternoon / Evening) and peak weekday.
 */
export function analyzeTemporalPatterns(state, days = 30) {
  const dates = new Set(getDateRange(state.activeDate, days));
  const sessions = (state.focusSessions || []).filter(s => dates.has(s.date));

  const buckets = {
    morning: { label: "Ранок (06:00–12:00)", count: 0, minutes: 0 },
    afternoon: { label: "День (12:00–18:00)", count: 0, minutes: 0 },
    evening: { label: "Вечір (18:00–24:00)", count: 0, minutes: 0 }
  };

  for (const s of sessions) {
    const hourStr = (s.completedAt || "").slice(11, 13);
    const hour = hourStr ? Number(hourStr) : 12;
    const mins = Number(s.durationMin) || 25;
    if (hour < 12) {
      buckets.morning.count++;
      buckets.morning.minutes += mins;
    } else if (hour < 18) {
      buckets.afternoon.count++;
      buckets.afternoon.minutes += mins;
    } else {
      buckets.evening.count++;
      buckets.evening.minutes += mins;
    }
  }

  const peakBucket = Object.values(buckets).sort((a, b) => b.minutes - a.minutes)[0];

  return {
    periodDays: days,
    totalSessions: sessions.length,
    buckets,
    peakWindow: sessions.length > 0 ? peakBucket : null,
    method: `розподіл ${sessions.length} фокус-сесій за часом доби`
  };
}

/**
 * Compares current N-day period against the preceding N-day period.
 */
export function comparePeriods(state, days = 14) {
  const currentDates = getDateRange(state.activeDate, days);
  const prevEnd = addDaysISO(state.activeDate, -days);
  const prevDates = getDateRange(prevEnd, days);

  const summarize = dateList => {
    const sums = dateList.map(d => getDaySummary(state, d));
    const withHabits = sums.filter(s => s.habitsTotal > 0);
    const withEnergy = sums.filter(s => s.energy !== null);
    const avgHabitRate = withHabits.length
      ? Math.round(withHabits.reduce((a, b) => a + b.habitRate, 0) / withHabits.length)
      : null;
    const avgEnergy = withEnergy.length
      ? Number((withEnergy.reduce((a, b) => a + b.energy, 0) / withEnergy.length).toFixed(2))
      : null;
    const totalFocusMin = sums.reduce((a, b) => a + b.focusMinutes, 0);
    return { avgHabitRate, avgEnergy, totalFocusMin, activeDays: withHabits.length };
  };

  const current = summarize(currentDates);
  const previous = summarize(prevDates);

  return {
    periodDays: days,
    current,
    previous,
    habitRateDelta:
      current.avgHabitRate !== null && previous.avgHabitRate !== null
        ? current.avgHabitRate - previous.avgHabitRate
        : null,
    energyDelta:
      current.avgEnergy !== null && previous.avgEnergy !== null
        ? Number((current.avgEnergy - previous.avgEnergy).toFixed(2))
        : null,
    focusDeltaMin: current.totalFocusMin - previous.totalFocusMin
  };
}

/**
 * Generates explainable personal recommendations with full provenance:
 * dataUsed, patternFound, recommendation, confidence.
 */
export function generateExplainableInsights(state, days = 30) {
  const insights = [];
  const cap = calculateRealisticCapacity(state, days);
  const correlations = analyzeHabitCorrelations(state, days);
  const wdVsWe = analyzeWeekdayVsWeekend(state, days);
  const periodComp = comparePeriods(state, Math.min(14, days));

  if (cap.sampleDays >= 3) {
    insights.push({
      title: "Реалістична ємність навантаження",
      dataUsed: `${cap.sampleDays} днів із завершеними задачами та контролем енергії наступного дня (за ${days} дн.)`,
      patternFound: `Стійке навантаження без просідання енергії становить ~${cap.baseCapacityPoints} балів/день (≈${cap.sustainableFocusMin} хв фокусу).`,
      recommendation: `Тримай сьогоднішній план у межах ${cap.recommendedTodayPoints} балів з урахуванням поточного самопочуття.`,
      confidence: cap.sampleDays >= 10 ? "висока" : "середня"
    });
  }

  const topHabit = correlations.find(c => c.energyLift !== null && c.sampleSizeWith >= 3 && c.sampleSizeWithout >= 3);
  if (topHabit) {
    const dir = topHabit.energyLift >= 0 ? "вища" : "нижча";
    insights.push({
      title: `Зв'язок звички «${topHabit.title}» з енергією`,
      dataUsed: `${topHabit.sampleSizeWith} днів із виконанням та ${topHabit.sampleSizeWithout} днів без нього (за ${days} дн.)`,
      patternFound: `У дні виконання середня енергія ${dir} на ${Math.abs(topHabit.energyLift)} б. (кореляція, не доведена причина).`,
      recommendation: topHabit.energyLift > 0.3
        ? `Перевір у HabitLab, чи дійсно закріплення цієї звички стабільно підвищує твою енергію.`
        : `Спостерігай за цією звичкою далі або скоригуй час її виконання.`,
      confidence: topHabit.sampleSizeWith >= 7 && topHabit.sampleSizeWithout >= 5 ? "середня" : "низька"
    });
  }

  if (wdVsWe.workdayCount >= 4 && wdVsWe.weekendCount >= 2) {
    const diff = Math.round(wdVsWe.workdays.habitRate - wdVsWe.weekends.habitRate);
    if (Math.abs(diff) >= 12) {
      insights.push({
        title: "Різниця між робочими та вихідними днями",
        dataUsed: `${wdVsWe.workdayCount} буднів та ${wdVsWe.weekendCount} вихідних за ${days} днів`,
        patternFound: diff > 0
          ? `У будні виконання звичок на ${diff}% вище (${wdVsWe.workdays.habitRate}% проти ${wdVsWe.weekends.habitRate}% у вихідні).`
          : `У вихідні ритм звичок на ${Math.abs(diff)}% стабільніший, ніж у будні.`,
        recommendation: diff > 0
          ? `На вихідні варто залишати полегшений «мінімальний ритм» без перевантаження.`
          : `Зменши навантаження у будні за допомогою Адаптивного планувальника.`,
        confidence: "середня"
      });
    }
  }

  if (periodComp.habitRateDelta !== null) {
    insights.push({
      title: `Динаміка за останні ${periodComp.periodDays} днів проти попередніх`,
      dataUsed: `${periodComp.current.activeDays} активних днів поточного періоду проти ${periodComp.previous.activeDays} попереднього`,
      patternFound: `Виконання звичок змінилося на ${periodComp.habitRateDelta >= 0 ? "+" : ""}${periodComp.habitRateDelta}%, фокус-час на ${periodComp.focusDeltaMin >= 0 ? "+" : ""}${periodComp.focusDeltaMin} хв.`,
      recommendation: periodComp.habitRateDelta < -10
        ? `Темп знизився — перевір, чи не перевищена тижнева ємність, та використай HabitLab для перевірки змін.`
        : `Зберігай поточний темп без різкого збільшення навантаження.`,
      confidence: periodComp.current.activeDays >= 7 && periodComp.previous.activeDays >= 7 ? "середня" : "низька"
    });
  }

  return insights;
}
