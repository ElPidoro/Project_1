import { addDaysISO, getTodayISO } from "./dates.js";
import { DEFAULT_JOURNAL_TAGS, SCHEMA_VERSION } from "./schema.js";

/**
 * Generates an isolated, rich 45-day dataset for Demo Mode.
 * Designed with realistic correlations so decision-support analytics,
 * adaptive capacity, and habit experiments produce meaningful insights.
 */
export function createDemoState(referenceDate = getTodayISO(0)) {
  const habits = [
    { id: "h1", title: "Ранкова розминка та турнік (20 хв)", category: "Спорт", weeklyGoal: 5, archived: false },
    { id: "h2", title: "Глибоке навчання / код без відволікань", category: "Навчання", weeklyGoal: 6, archived: false },
    { id: "h3", title: "Лягти спати до 23:30 без телефону", category: "Сон", weeklyGoal: 6, archived: false },
    { id: "h4", title: "Прогулянка без екранів 30 хв", category: "Відпочинок", weeklyGoal: 5, archived: false },
    { id: "h5", title: "Повноцінний сніданок і вода", category: "Здоров'я", weeklyGoal: 6, archived: false }
  ];

  const history = {};
  const energyLog = {};
  const focusSessions = [];
  const waterLog = {};
  const plannerTasks = {};

  for (let offset = -44; offset <= -1; offset++) {
    const date = addDaysISO(referenceDate, offset);
    const dayNum = Math.abs(offset);
    const done = [];

    // Recent 14 days: user started doing sleep habit (h3) & walk (h4) much more consistently
    const inExperimentPhase = offset >= -14;
    const sleptWell = inExperimentPhase ? (dayNum % 5 !== 0) : (dayNum % 3 === 0);
    const exercised = dayNum % 2 === 0 || (inExperimentPhase && dayNum % 3 === 0);
    const studied = dayNum % 4 !== 1;
    const walked = inExperimentPhase ? (dayNum % 3 !== 0) : (dayNum % 4 === 0);
    const ateWell = dayNum % 3 !== 1;

    if (exercised) done.push("h1");
    if (studied) done.push("h2");
    if (sleptWell) done.push("h3");
    if (walked) done.push("h4");
    if (ateWell) done.push("h5");
    history[date] = done;

    // Energy correlates positively with sleep (h3), exercise (h1), and walk (h4)
    let energy = 2;
    if (sleptWell) energy += 1.4;
    if (exercised) energy += 0.8;
    if (walked) energy += 0.6;
    // Occasional overload day drops energy
    const isOverloadDay = offset === -18 || offset === -11 || offset === -5;
    if (isOverloadDay) energy -= 1;
    energyLog[date] = Math.max(1, Math.min(5, Math.round(energy)));

    // Focus sessions correlate with study + good energy
    const sessionCount = studied ? (energyLog[date] >= 4 ? 2 : 1) : 0;
    for (let s = 0; s < sessionCount; s++) {
      focusSessions.push({
        id: `demo_fs_${date}_${s}`,
        date,
        durationMin: s === 0 ? 25 : 45,
        category: s === 0 ? "Навчання" : "Особисте",
        habitId: "h2",
        completedAt: `${date}T${10 + s * 4}:00:00`
      });
    }

    waterLog[date] = 4 + (dayNum % 5);

    // Planner tasks history to establish realistic daily capacity (~6-7 load points)
    if (isOverloadDay) {
      plannerTasks[date] = [
        { id: `dt_${date}_1`, title: "Великий модуль проєкту", loadPoints: 3, estimatedMin: 60, priority: "high", sphere: "Навчання", done: true },
        { id: `dt_${date}_2`, title: "Додаткове завдання", loadPoints: 3, estimatedMin: 60, priority: "medium", sphere: "Особисте", done: false },
        { id: `dt_${date}_3`, title: "Звіт і аналіз", loadPoints: 3, estimatedMin: 50, priority: "low", sphere: "Навчання", done: false },
        { id: `dt_${date}_4`, title: "Дрібні правки", loadPoints: 2, estimatedMin: 30, priority: "low", sphere: "Особисте", done: false }
      ];
    } else {
      plannerTasks[date] = [
        { id: `dt_${date}_1`, title: "Ключова задача дня", loadPoints: 3, estimatedMin: 50, priority: "high", sphere: "Навчання", done: true },
        { id: `dt_${date}_2`, title: "Поточні справи", loadPoints: 2, estimatedMin: 30, priority: "medium", sphere: "Особисте", done: done.length >= 3 },
        { id: `dt_${date}_3`, title: "Короткий огляд плану", loadPoints: 1, estimatedMin: 15, priority: "low", sphere: "Відпочинок", done: true }
      ];
    }
  }

  // Today's state (with a slight intentional overload so Adaptive Planner demonstrates its value)
  history[referenceDate] = ["h1", "h5"];
  energyLog[referenceDate] = 4;
  waterLog[referenceDate] = 3;
  focusSessions.push({
    id: `demo_fs_${referenceDate}_0`,
    date: referenceDate,
    durationMin: 25,
    category: "Навчання",
    habitId: "h2",
    completedAt: `${referenceDate}T09:30:00`
  });

  plannerTasks[referenceDate] = [
    { id: "dt_today_1", title: "Закрити ключовий етап проєкту", loadPoints: 3, estimatedMin: 60, priority: "high", sphere: "Навчання", done: false },
    { id: "dt_today_2", title: "Провести 25-хв фокус-сесію читання", loadPoints: 2, estimatedMin: 25, priority: "high", sphere: "Навчання", done: true },
    { id: "dt_today_3", title: "Оновити резюме / портфоліо", loadPoints: 2, estimatedMin: 40, priority: "medium", sphere: "Особисте", done: false },
    { id: "dt_today_4", title: "Прибрати робочий стіл та пошту", loadPoints: 2, estimatedMin: 30, priority: "low", sphere: "Особисте", done: false },
    { id: "dt_today_5", title: "Додатковий розбір конспектів", loadPoints: 2, estimatedMin: 35, priority: "low", sphere: "Навчання", done: false }
  ];

  const journalNotes = [
    {
      id: "demo_jn_1",
      date: referenceDate,
      time: "09:45",
      text: "Після ранкової розминки та нормального сну фокус тримається значно легше.",
      tags: ["#енергія", "#продуктивність"],
      moodEnergy: 4,
      reflection: {
        helped: "Сон до 23:30 та 20 хв розминки",
        hindered: "Занадто багато задач у плані на вечір",
        takeaway: "Перенести низькопріоритетні справи на завтра"
      }
    },
    {
      id: "demo_jn_2",
      date: addDaysISO(referenceDate, -5),
      time: "21:10",
      text: "Запланував 11 балів навантаження — під кінець дня впала енергія і лишилися хвости.",
      tags: ["#перевантаження", "#інсайт"],
      moodEnergy: 2,
      reflection: {
        helped: "Коротка пауза ввечері",
        hindered: "Нереалістичний обсяг задач без буферу",
        takeaway: "Тримати план у межах 6–7 балів навантаження"
      }
    },
    {
      id: "demo_jn_3",
      date: addDaysISO(referenceDate, -10),
      time: "20:00",
      text: "Прогулянка без телефону 30 хв реально знімає втому після коду.",
      tags: ["#відновлення", "#енергія"],
      moodEnergy: 4,
      reflection: {
        helped: "Прогулянка без екранів",
        hindered: "Довга безперервна сесія за монітором",
        takeaway: "Робити прогулянку обов'язковою після 2 фокус-сесій"
      }
    }
  ];

  const experiments = [
    {
      id: "exp_demo_1",
      title: "Сон до 23:30 без телефону → Енергія",
      habitId: "h3",
      metric: "energy",
      startDate: addDaysISO(referenceDate, -14),
      baselineDays: 14,
      testDays: 14,
      status: "active",
      hypothesis: "Якщо лягати до 23:30 без телефону, середня енергія зросте на 0.8+ бала."
    }
  ];

  return {
    schemaVersion: SCHEMA_VERSION,
    mode: "demo",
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
      balanceMode: "dynamic",
      customCapacityPoints: null
    },
    habits,
    history,
    energyLog,
    focusSessions,
    waterLog,
    plannerTasks,
    journalTags: [...DEFAULT_JOURNAL_TAGS],
    journalNotes,
    balance: {
      "Навчання": 8,
      "Спорт": 7,
      "Сон": 7,
      "Відпочинок": 6,
      "Здоров'я": 7,
      "Особисте": 7
    },
    balanceManualOverrides: {},
    snapshots: [
      {
        label: "2 тижні тому (до експерименту)",
        values: {
          "Навчання": 7,
          "Спорт": 6,
          "Сон": 4,
          "Відпочинок": 4,
          "Здоров'я": 6,
          "Особисте": 7
        }
      }
    ],
    selectedSnapshotIdx: 0,
    experiments,
    profile: {
      nickname: "Даниїл (Демо)",
      username: "@demo_rhythm"
    },
    favoriteHabits: ["h1", "h2", "h3"]
  };
}
