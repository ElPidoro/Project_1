import { getDateRange } from "../core/dates.js";
import { RANKS } from "../core/schema.js";
import { calculateStreak, getActiveHabits } from "./habits-helpers.js";
import { calculateRealisticCapacity } from "./analytics-engine.js";
import { calculateHarmonyIndex, getDynamicBalanceModel } from "./balance-engine.js";

/**
 * Sustainable Gamification Engine:
 * Rewards consistent rhythm, realistic planning (no overload), recovery/energy tracking,
 * reflection, and running habit experiments — rather than raw task/habit grinding.
 */
export function calculateSustainableGamification(state) {
  const activeHabits = getActiveHabits(state);
  const allDates = Object.keys(state.history || {});

  // 1. Consistent rhythm days (days with >= 60% habits done, capped at 25 XP/day so grinding doesn't inflate)
  let rhythmDays = 0;
  let totalCheckins = 0;
  for (const date of allDates) {
    const done = (state.history[date] || []).length;
    totalCheckins += done;
    if (activeHabits.length > 0 && done / activeHabits.length >= 0.6) {
      rhythmDays++;
    }
  }

  // 2. Realistic planning days (days with tasks where planned load <= capacity & >= 70% done)
  const cap = calculateRealisticCapacity(state, 30).baseCapacityPoints;
  let balancedPlanDays = 0;
  for (const [date, tasks] of Object.entries(state.plannerTasks || {})) {
    if (!Array.isArray(tasks) || tasks.length === 0) continue;
    const planned = tasks.reduce((s, t) => s + (Number(t.loadPoints) || 2), 0);
    const done = tasks.filter(t => t.done).reduce((s, t) => s + (Number(t.loadPoints) || 2), 0);
    if (planned <= cap && planned > 0 && done / planned >= 0.7) {
      balancedPlanDays++;
    }
  }

  // 3. Recovery & Reflection
  const energyDays = Object.keys(state.energyLog || {}).length;
  const reflectionNotesCount = (state.journalNotes || []).filter(
    n => n.reflection && (n.reflection.helped || n.reflection.hindered || n.reflection.takeaway)
  ).length;
  const totalNotes = (state.journalNotes || []).length;

  // 4. Focus & Experiments
  const totalFocus = (state.focusSessions || []).length;
  const experimentsCount = (state.experiments || []).length;

  const bestStreak = Math.max(0, ...activeHabits.map(h => calculateStreak(state, h.id)));
  const balanceModel = getDynamicBalanceModel(state);
  const harmony = calculateHarmonyIndex(balanceModel.values, state);

  // Recent 7 days without overload
  const recent7 = getDateRange(state.activeDate, 7);
  const nonOverload7 = recent7.filter(d => {
    const tasks = state.plannerTasks?.[d] || [];
    const load = tasks.reduce((s, t) => s + (Number(t.loadPoints) || 2), 0);
    return tasks.length > 0 && load <= cap;
  }).length;

  const achievements = [
    {
      icon: "🌱",
      title: "Перший крок",
      desc: "Зафіксуй хоча б 1 виконану звичку",
      xp: 40,
      done: totalCheckins >= 1
    },
    {
      icon: "🧭",
      title: "Реалістичний план",
      desc: "Заплануй і виконай день у межах своєї ємності",
      xp: 100,
      done: balancedPlanDays >= 1
    },
    {
      icon: "🛡️",
      title: "Без перевантаження",
      desc: "Проведи 3+ дні зі збалансованим навантаженням",
      xp: 140,
      done: nonOverload7 >= 3 || balancedPlanDays >= 3
    },
    {
      icon: "🔥",
      title: "Стійкий ритм",
      desc: "Досягни серії 7 днів без пропусків",
      xp: 150,
      done: bestStreak >= 7
    },
    {
      icon: "🧪",
      title: "Дослідник звичок",
      desc: "Запусти власний експеримент для перевірки гіпотези",
      xp: 120,
      done: experimentsCount >= 1
    },
    {
      icon: "🎯",
      title: "Глибокий фокус",
      desc: "Заверши 3+ фокус-сесії як джерело даних",
      xp: 100,
      done: totalFocus >= 3
    },
    {
      icon: "🪞",
      title: "Усвідомлена рефлексія",
      desc: "Зроби 3+ структуровані записи рефлексії",
      xp: 110,
      done: reflectionNotesCount >= 3 || totalNotes >= 5
    },
    {
      icon: "⚖️",
      title: "Майстер гармонії",
      desc: "Досягни Індексу гармонії ≥ 75% (при 5+ відмітках)",
      xp: 160,
      done: totalCheckins >= 5 && harmony.score >= 75
    }
  ];

  const unlocked = achievements.filter(a => a.done);

  const rhythmXp = rhythmDays * 20;
  const planningXp = balancedPlanDays * 25;
  const reflectionXp = energyDays * 8 + reflectionNotesCount * 15;
  const focusXp = totalFocus * 20;
  const achXp = unlocked.reduce((s, a) => s + a.xp, 0);

  const totalXp = rhythmXp + planningXp + reflectionXp + focusXp + achXp;
  const level = Math.floor(totalXp / 200) + 1;
  const xpInLevel = totalXp % 200;
  const currentRankIdx = Math.min(level - 1, RANKS.length - 1);

  return {
    totalXp,
    level,
    xpInLevel,
    xpToNext: 200 - xpInLevel,
    rankIdx: currentRankIdx,
    rankTitle: RANKS[currentRankIdx],
    nextRankTitle: RANKS[currentRankIdx + 1] || null,
    totalCheckins,
    totalFocus,
    balancedPlanDays,
    rhythmDays,
    achievements,
    unlockedCount: unlocked.length,
    sources: [
      { label: `Дні стійкого ритму (${rhythmDays} × 20 XP)`, val: rhythmXp },
      { label: `Реалістичне планування (${balancedPlanDays} × 25 XP)`, val: planningXp },
      { label: `Енергія та рефлексія`, val: reflectionXp },
      { label: `Фокус-сесії (${totalFocus} × 20 XP)`, val: focusXp },
      { label: `Відкриті нагороди (${unlocked.length}/${achievements.length})`, val: achXp }
    ]
  };
}
