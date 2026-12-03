import { getTodayISO } from "./dates.js";

export const SCHEMA_VERSION = 2;
export const LEGACY_STORAGE_KEY = "nextlab_habit_balance_mvp_v1";
export const REAL_STORAGE_KEY = "nextlab_habit_balance_v2_real";
export const DEMO_STORAGE_KEY = "nextlab_habit_balance_v2_demo";
export const MODE_STORAGE_KEY = "nextlab_habit_balance_v2_mode";

export const SPHERES = [
  { key: "Навчання", label: "Навчання" },
  { key: "Спорт", label: "Спорт" },
  { key: "Сон", label: "Сон" },
  { key: "Відпочинок", label: "Відпочинок" },
  { key: "Здоров'я", label: "Здоров'я" },
  { key: "Особисте", label: "Особисті проєкти" }
];

export const CATEGORIES = ["Спорт", "Навчання", "Сон", "Відпочинок", "Здоров'я", "Особисте"];

export const RANKS = [
  "Новачок ритму",
  "Спостерігач себе",
  "Практик балансу",
  "Майстер стабільності",
  "Стратег енергії",
  "Архітектор звичок",
  "Хранитель фокусу",
  "Дослідник результатів",
  "Грандмайстер гармонії",
  "Еталон сталого ритму"
];

export const THEME_LABELS = {
  emerald: "Смарагд",
  ocean: "Океан",
  amber: "Бурштин",
  violet: "Аметист",
  rose: "Малина",
  teal: "Бірюза",
  crimson: "Рубін",
  indigo: "Індиго",
  coral: "Корал"
};

export const DAILY_QUOTES = [
  "Стійкий ритм важливіший за разовий ривок.",
  "Твоя продуктивність починається з реалістичного плану на день.",
  "Не переривай ланцюжок двічі поспіль — навіть мінімальний крок рахується.",
  "Баланс не означає робити все одразу; він означає вчасно відновлювати сили.",
  "Кожна звичка — це гіпотеза: перевіряй її вплив на енергію та результат.",
  "Твоя енергія — головний ресурс: бережи сон і короткі паузи відновлення."
];

export const DEFAULT_JOURNAL_TAGS = [
  "#продуктивність",
  "#енергія",
  "#перевантаження",
  "#відновлення",
  "#інсайт"
];

export const HABIT_TEMPLATES = [
  { title: "Читання книги 20 хв", category: "Навчання", weeklyGoal: 6 },
  { title: "Ранкова розминка 15 хв", category: "Спорт", weeklyGoal: 5 },
  { title: "Цифровий детокс за 1 год до сну", category: "Сон", weeklyGoal: 6 },
  { title: "Прогулянка без телефону 30 хв", category: "Відпочинок", weeklyGoal: 5 },
  { title: "Водний баланс або легкий сніданок", category: "Здоров'я", weeklyGoal: 6 },
  { title: "Вечірнє планування завтрашнього дня", category: "Особисте", weeklyGoal: 6 }
];

export const TASK_LOAD_LEVELS = {
  1: { label: "Легка", points: 1, defaultMins: 15 },
  2: { label: "Середня", points: 2, defaultMins: 35 },
  3: { label: "Важка", points: 3, defaultMins: 60 }
};

/**
 * Creates a clean, empty real-user state (no fake demo history).
 */
export function createCleanState(referenceDate = getTodayISO(0)) {
  return {
    schemaVersion: SCHEMA_VERSION,
    mode: "real",
    theme: "emerald",
    activeDate: referenceDate,
    selectedCategory: "Усі",
    searchQuery: "",
    sortBy: "default",
    heatmapDays: 90,
    heatmapCategory: "Усі",
    selectedInspectDate: referenceDate,
    settings: {
      waterTrackingEnabled: true,
      balanceMode: "dynamic", // 'dynamic' | 'manual'
      customCapacityPoints: null // null = auto-calculated realistic capacity
    },
    habits: [],
    history: {
      [referenceDate]: []
    },
    energyLog: {},
    focusSessions: [], // { id, date, durationMin, category, habitId, completedAt }
    waterLog: {},
    plannerTasks: {
      [referenceDate]: []
    },
    journalTags: [...DEFAULT_JOURNAL_TAGS],
    journalNotes: [],
    balance: {
      "Навчання": 6,
      "Спорт": 6,
      "Сон": 6,
      "Відпочинок": 6,
      "Здоров'я": 6,
      "Особисте": 6
    },
    balanceManualOverrides: {},
    balanceWeights: {
      "Навчання": 1,
      "Спорт": 1,
      "Сон": 1,
      "Відпочинок": 1,
      "Здоров'я": 1,
      "Особисте": 1
    },
    rejectedRecommendations: {},
    disruptionHistory: [],
    snapshots: [],
    selectedSnapshotIdx: 0,
    experiments: [],
    profile: {
      nickname: "Користувач",
      username: "@my_rhythm"
    },
    favoriteHabits: []
  };
}

/**
 * Normalizes and migrates any v1 or partial v2 state to the current v2 schema.
 */
export function migrateState(raw, referenceDate = getTodayISO(0)) {
  const base = createCleanState(referenceDate);
  if (!raw || typeof raw !== "object") return base;

  // Migrate legacy focusLog ({ date: count }) into focusSessions array if needed
  let focusSessions = Array.isArray(raw.focusSessions) ? raw.focusSessions : [];
  if (!focusSessions.length && raw.focusLog && typeof raw.focusLog === "object") {
    Object.entries(raw.focusLog).forEach(([date, count]) => {
      const n = Number(count) || 0;
      for (let i = 0; i < n; i++) {
        focusSessions.push({
          id: `fs_mig_${date}_${i}`,
          date,
          durationMin: 25,
          category: "Навчання",
          habitId: null,
          completedAt: `${date}T12:00:00`
        });
      }
    });
  }

  // Migrate legacy dailyTasks ({ date: [{ id, title, done }] }) into plannerTasks with loadPoints
  const rawTasks = raw.plannerTasks || raw.dailyTasks || {};
  const plannerTasks = {};
  if (rawTasks && typeof rawTasks === "object") {
    Object.entries(rawTasks).forEach(([date, list]) => {
      if (!Array.isArray(list)) return;
      plannerTasks[date] = list.map((t, idx) => ({
        id: t.id || `pt_${date}_${idx}`,
        title: String(t.title || "").trim(),
        done: Boolean(t.done),
        loadPoints: [1, 2, 3].includes(Number(t.loadPoints)) ? Number(t.loadPoints) : 2,
        estimatedMin: Number(t.estimatedMin) || 30,
        actualMin: t.actualMin ? Number(t.actualMin) : null,
        deadline: t.deadline || null,
        trimmed: Boolean(t.trimmed),
        priority: ["high", "medium", "low"].includes(t.priority) ? t.priority : "medium",
        sphere: CATEGORIES.includes(t.sphere) ? t.sphere : "Особисте",
        deferredFrom: t.deferredFrom || null
      })).filter(t => t.title.length > 0);
    });
  }
  if (!Array.isArray(plannerTasks[referenceDate])) {
    plannerTasks[referenceDate] = [];
  }

  // Migrate legacy journalNotes
  const journalNotes = Array.isArray(raw.journalNotes)
    ? raw.journalNotes.map((n, idx) => ({
        id: n.id || `jn_${idx}`,
        date: n.date || referenceDate,
        time: n.time || "12:00",
        text: String(n.text || ""),
        tags: Array.isArray(n.tags) ? n.tags : [],
        moodEnergy: n.moodEnergy ? Number(n.moodEnergy) : null,
        reflection: n.reflection && typeof n.reflection === "object"
          ? {
              helped: String(n.reflection.helped || ""),
              hindered: String(n.reflection.hindered || ""),
              takeaway: String(n.reflection.takeaway || "")
            }
          : { helped: "", hindered: "", takeaway: "" }
      }))
    : [];

  const settings = {
    ...base.settings,
    ...(raw.settings && typeof raw.settings === "object" ? raw.settings : {}),
    waterTrackingEnabled: raw.waterUserToggled
      ? Boolean(raw.settings?.waterTrackingEnabled)
      : true
  };

  return {
    ...base,
    ...raw,
    schemaVersion: SCHEMA_VERSION,
    mode: raw.mode === "demo" ? "demo" : "real",
    activeDate: raw.activeDate || referenceDate,
    selectedInspectDate: raw.selectedInspectDate || referenceDate,
    settings,
    habits: Array.isArray(raw.habits) ? raw.habits : [],
    history: raw.history && typeof raw.history === "object" ? raw.history : { [referenceDate]: [] },
    energyLog: raw.energyLog && typeof raw.energyLog === "object" ? raw.energyLog : {},
    focusSessions,
    waterLog: raw.waterLog && typeof raw.waterLog === "object" ? raw.waterLog : {},
    plannerTasks,
    journalTags: Array.isArray(raw.journalTags) && raw.journalTags.length
      ? raw.journalTags
      : [...DEFAULT_JOURNAL_TAGS],
    journalNotes,
    balance: raw.balance && typeof raw.balance === "object" ? { ...base.balance, ...raw.balance } : base.balance,
    balanceManualOverrides: raw.balanceManualOverrides && typeof raw.balanceManualOverrides === "object"
      ? raw.balanceManualOverrides
      : {},
    balanceWeights: raw.balanceWeights && typeof raw.balanceWeights === "object"
      ? { ...base.balanceWeights, ...raw.balanceWeights }
      : base.balanceWeights,
    rejectedRecommendations: raw.rejectedRecommendations && typeof raw.rejectedRecommendations === "object"
      ? raw.rejectedRecommendations
      : {},
    disruptionHistory: Array.isArray(raw.disruptionHistory) ? raw.disruptionHistory : [],
    snapshots: Array.isArray(raw.snapshots) ? raw.snapshots : [],
    experiments: Array.isArray(raw.experiments) ? raw.experiments : [],
    profile: raw.profile && typeof raw.profile === "object" ? { ...base.profile, ...raw.profile } : base.profile,
    favoriteHabits: Array.isArray(raw.favoriteHabits) ? raw.favoriteHabits : []
  };
}
