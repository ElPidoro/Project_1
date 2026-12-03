import { addDaysISO } from "../core/dates.js";

export function getActiveHabits(state) {
  return (state.habits || []).filter(h => !h.archived);
}

export function getFocusSessionsForDate(state, dateISO) {
  return (state.focusSessions || []).filter(s => s.date === dateISO);
}

export function getFocusMinutesForDate(state, dateISO) {
  return getFocusSessionsForDate(state, dateISO).reduce((sum, s) => sum + (Number(s.durationMin) || 0), 0);
}

export function calculateStreak(state, habitId, referenceDate = state.activeDate) {
  let streak = 0;
  let offset = 0;
  const todayList = state.history?.[referenceDate] || [];
  if (!todayList.includes(habitId)) offset = -1;

  while (offset > -365) {
    const key = addDaysISO(referenceDate, offset);
    if ((state.history?.[key] || []).includes(habitId)) {
      streak++;
      offset--;
    } else {
      break;
    }
  }
  return streak;
}

export function getWeeklyProgress(state, habitId, referenceDate = state.activeDate) {
  let count = 0;
  for (let i = 0; i < 7; i++) {
    const key = addDaysISO(referenceDate, -i);
    if ((state.history?.[key] || []).includes(habitId)) count++;
  }
  return count;
}
