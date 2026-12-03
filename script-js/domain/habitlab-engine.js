import { addDaysISO } from "../core/dates.js";
import { calculateRealisticCapacity } from "./analytics-engine.js";
import { getActiveHabits, getFocusMinutesForDate } from "./habits-helpers.js";

/**
 * HabitLab Engine:
 * Rigorous personal experiment evaluation with sample sufficiency checks,
 * data completeness metrics, confounding factor detection, and CSV/PDF reporting.
 */

function extractDailyMetric(state, date, metric) {
  if (metric === "energy") {
    return state.energyLog?.[date] !== undefined ? Number(state.energyLog[date]) : null;
  }
  if (metric === "focus") {
    return getFocusMinutesForDate(state, date);
  }
  const active = getActiveHabits(state);
  if (!active.length) return null;
  const done = (state.history?.[date] || []).filter(id => active.some(h => h.id === id)).length;
  return Math.round((done / active.length) * 100);
}

function detectConfounders(state, baselineDates, testDates) {
  const cap = calculateRealisticCapacity(state, 30).baseCapacityPoints;
  const statsFor = dates => {
    let overloadDays = 0;
    let weekendDays = 0;
    for (const d of dates) {
      const tasks = state.plannerTasks?.[d] || [];
      const load = tasks.reduce((s, t) => s + (Number(t.loadPoints) || 2), 0);
      if (load > cap) overloadDays++;
      const [y, m, day] = d.split("-").map(Number);
      const wd = new Date(y, m - 1, day, 12, 0, 0).getDay();
      if (wd === 0 || wd === 6) weekendDays++;
    }
    const len = Math.max(1, dates.length);
    return {
      overloadRate: overloadDays / len,
      weekendRate: weekendDays / len
    };
  };

  const base = statsFor(baselineDates);
  const test = statsFor(testDates);
  const warnings = [];

  if (Math.abs(test.overloadRate - base.overloadRate) >= 0.15) {
    const dir = test.overloadRate > base.overloadRate ? "вищий" : "нижчий";
    warnings.push(
      `Сторонній чинник: у тестовому періоді рівень перевантаження був ${dir} (${Math.round(test.overloadRate * 100)}% днів проти ${Math.round(base.overloadRate * 100)}% у базовому).`
    );
  }

  if (Math.abs(test.weekendRate - base.weekendRate) >= 0.2) {
    warnings.push(
      `Сторонній чинник: частка вихідних днів відрізняється (${Math.round(test.weekendRate * 100)}% у тесті проти ${Math.round(base.weekendRate * 100)}% у базі).`
    );
  }

  return warnings;
}

export function generateExperimentReport(state, experiment) {
  const {
    id,
    title,
    habitId,
    metric = "energy",
    startDate,
    baselineDays = 14,
    testDays = 14,
    hypothesis = ""
  } = experiment;

  const habit = (state.habits || []).find(h => h.id === habitId);
  const baselineDates = [];
  for (let i = baselineDays; i >= 1; i--) {
    baselineDates.push(addDaysISO(startDate, -i));
  }

  const testDates = [];
  for (let i = 0; i < testDays; i++) {
    const d = addDaysISO(startDate, i);
    if (d <= state.activeDate) testDates.push(d);
  }

  const buildRows = (dates, phase) =>
    dates.map(date => ({
      phase,
      date,
      habitDone: habitId ? (state.history?.[date] || []).includes(habitId) : false,
      value: extractDailyMetric(state, date, metric)
    }));

  const baselineRows = buildRows(baselineDates, "baseline");
  const testRows = buildRows(testDates, "test");

  const baseVals = baselineRows.map(r => r.value).filter(v => v !== null);
  const testVals = testRows.map(r => r.value).filter(v => v !== null);

  const avg = arr => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  const baseAvg = avg(baseVals);
  const testAvg = avg(testVals);

  const baselineCompletenessPct = baselineDates.length
    ? Math.round((baseVals.length / baselineDates.length) * 100)
    : 0;
  const testCompletenessPct = testDates.length
    ? Math.round((testVals.length / testDates.length) * 100)
    : 0;

  const adherence = rows =>
    rows.length ? Math.round((rows.filter(r => r.habitDone).length / rows.length) * 100) : 0;

  const baselineAdherence = adherence(baselineRows);
  const testAdherence = adherence(testRows);

  // Sample sufficiency: require at least 5 observations in both baseline and test
  const isSampleSufficient = baseVals.length >= 5 && testVals.length >= 5;
  const confounders = detectConfounders(state, baselineDates, testDates);

  let delta = null;
  let percentChange = null;
  let verdict = "Недостатньо даних для висновку";
  let reliabilityLabel = "Недостатня вибірка";

  if (baseAvg !== null && testAvg !== null) {
    delta = Number((testAvg - baseAvg).toFixed(2));
    percentChange = baseAvg !== 0 ? Math.round((delta / baseAvg) * 100) : 0;

    if (!isSampleSufficient) {
      verdict = `Попередній тренд (мала вибірка: ${baseVals.length} / ${testVals.length} спост., потрібно ≥ 5)`;
      reliabilityLabel = "Попередній орієнтир (некатегорично)";
    } else {
      const threshold = metric === "energy" ? 0.25 : metric === "focus" ? 5 : 5;
      if (delta >= threshold) verdict = "Імовірне покращення";
      else if (delta <= -threshold) verdict = "Імовірне зниження";
      else verdict = "Без суттєвих змін";

      reliabilityLabel =
        confounders.length === 0 && baselineCompletenessPct >= 70 && testCompletenessPct >= 70
          ? "Висока повнота даних"
          : "Середня (є сторонні чинники або пропуски)";
    }
  }

  const metricLabel =
    metric === "energy" ? "Енергія (1–5)" : metric === "focus" ? "Фокус-хвилини" : "Виконання звичок (%)";

  const conclusionText = !isSampleSufficient
    ? `Накопичено ${baseVals.length} базових та ${testVals.length} тестових спостережень. Для обґрунтованого висновку потрібно щонайменше 5 спостережень у кожному періоді.`
    : `Середній показник «${metricLabel}» змінився з ${baseAvg.toFixed(2)} до ${testAvg.toFixed(2)} (${delta >= 0 ? "+" : ""}${delta}). ` +
      `Дотримання звички: ${baselineAdherence}% → ${testAdherence}%.` +
      (confounders.length ? ` Увага: виявлено сторонні чинники (${confounders.length}), тому результат слід інтерпретувати обережно.` : "");

  return {
    id,
    title,
    habitTitle: habit?.title || "Звичка",
    metric,
    metricLabel,
    hypothesis,
    startDate,
    baselineDays,
    testDays,
    testDaysElapsed: testDates.length,
    baselineSampleSize: baseVals.length,
    testSampleSize: testVals.length,
    baselineCompletenessPct,
    testCompletenessPct,
    baselineAdherence,
    testAdherence,
    baselineAvg: baseAvg !== null ? Number(baseAvg.toFixed(2)) : null,
    testAvg: testAvg !== null ? Number(testAvg.toFixed(2)) : null,
    delta,
    percentChange,
    isSampleSufficient,
    reliabilityLabel,
    confounders,
    verdict,
    conclusionText,
    rows: [...baselineRows, ...testRows]
  };
}

export function buildExperimentCSV(report) {
  const esc = v => `"${String(v ?? "").replaceAll('"', '""')}"`;
  const lines = [
    ["Експеримент", report.title].map(esc).join(","),
    ["Звичка", report.habitTitle].map(esc).join(","),
    ["Гіпотеза", report.hypothesis || "—"].map(esc).join(","),
    ["Метрика", report.metricLabel].map(esc).join(","),
    ["Висновок", report.verdict].map(esc).join(","),
    ["Надійність", report.reliabilityLabel].map(esc).join(","),
    ["Базове середнє", report.baselineAvg ?? "—"].map(esc).join(","),
    ["Тестове середнє", report.testAvg ?? "—"].map(esc).join(","),
    ["Різниця", report.delta ?? "—"].map(esc).join(","),
    "",
    ["Фаза", "Дата", "Звичку виконано", "Значення метрики"].map(esc).join(",")
  ];

  for (const r of report.rows || []) {
    lines.push([
      r.phase === "baseline" ? "До (база)" : "Після (тест)",
      r.date,
      r.habitDone ? "Так" : "Ні",
      r.value ?? ""
    ].map(esc).join(","));
  }

  return lines.join("\n");
}

export function downloadExperimentCSV(report) {
  if (typeof document === "undefined") return;
  const csv = "\uFEFF" + buildExperimentCSV(report);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `habitlab-${report.id || "experiment"}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function openExperimentPDFReport(report) {
  if (typeof window === "undefined") return;
  const win = window.open("", "_blank", "width=820,height=700");
  if (!win) return;

  const esc = s => String(s ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const confoundersHtml = report.confounders.length
    ? `<ul>${report.confounders.map(c => `<li>${esc(c)}</li>`).join("")}</ul>`
    : `<p>Суттєвих сторонніх чинників не виявлено.</p>`;

  win.document.write(`<!DOCTYPE html>
<html lang="uk">
<head>
  <meta charset="UTF-8" />
  <title>HabitLab Звіт — ${esc(report.title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #111827; padding: 32px; line-height: 1.5; max-width: 780px; margin: 0 auto; }
    h1 { font-size: 20px; margin-bottom: 4px; }
    .meta { color: #4b5563; font-size: 13px; margin-bottom: 18px; }
    .box { border: 1px solid #d1d5db; border-radius: 8px; padding: 14px; margin-bottom: 14px; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 14px; }
    .kpi { border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px; }
    .kpi span { display: block; font-size: 12px; color: #6b7280; }
    .kpi strong { font-size: 16px; }
    @media print { button { display: none; } }
  </style>
</head>
<body>
  <h1>HabitLab: Аналітичний звіт експерименту</h1>
  <div class="meta">«${esc(report.title)}» · Початок тесту: ${esc(report.startDate)} · Надійність: ${esc(report.reliabilityLabel)}</div>

  <div class="box">
    <strong>Гіпотеза:</strong> ${esc(report.hypothesis || "Не вказана")}<br/>
    <strong>Звичка:</strong> ${esc(report.habitTitle)} · <strong>Метрика:</strong> ${esc(report.metricLabel)}
  </div>

  <div class="grid">
    <div class="kpi"><span>До (база: ${report.baselineSampleSize} спост., ${report.baselineCompletenessPct}%)</span><strong>${report.baselineAvg ?? "—"}</strong></div>
    <div class="kpi"><span>Після (тест: ${report.testSampleSize} спост., ${report.testCompletenessPct}%)</span><strong>${report.testAvg ?? "—"}</strong></div>
    <div class="kpi"><span>Вердикт</span><strong>${esc(report.verdict)}</strong></div>
  </div>

  <div class="box">
    <strong>Висновок:</strong>
    <p>${esc(report.conclusionText)}</p>
  </div>

  <div class="box">
    <strong>Перевірка сторонніх чинників:</strong>
    ${confoundersHtml}
  </div>

  <button onclick="window.print()" style="padding: 8px 16px; cursor: pointer;">Друкувати / Зберегти як PDF</button>
</body>
</html>`);
  win.document.close();
}
