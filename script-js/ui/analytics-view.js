import { addDaysISO, DAY_NAMES_UK, formatShortDate, HEATMAP_MONTH_NAMES_UK } from "../core/dates.js";
import { CATEGORIES } from "../core/schema.js";
import {
  analyzeHabitCorrelations,
  analyzeProductivityDrivers,
  analyzeTemporalPatterns,
  analyzeWeekdayVsWeekend,
  calculateRealisticCapacity,
  generateExplainableInsights,
  getDaySummary
} from "../domain/analytics-engine.js";
import {
  downloadExperimentCSV,
  generateExperimentReport,
  openExperimentPDFReport
} from "../domain/habitlab-engine.js";
import { calculateStreak, getActiveHabits, getFocusMinutesForDate, getWeeklyProgress } from "../domain/habits-helpers.js";
import { escapeHtml } from "./dom-utils.js";

export function renderAnalyticsView(ctx) {
  const { state, save, onRenderAll } = ctx;
  const activeHabits = getActiveHabits(state);
  const totalActive = activeHabits.length;
  const periodDays = state.heatmapDays || 90;

  // Sync period switch active pill
  document.querySelectorAll(".period-switch .pill").forEach(btn => {
    btn.classList.toggle("active", Number(btn.dataset.days) === periodDays);
  });

  // KPI cards
  const capacity = calculateRealisticCapacity(state, periodDays);
  document.getElementById("analytics-capacity-val").textContent =
    `${capacity.recommendedTodayPoints} б. (база: ${capacity.baseCapacityPoints})`;

  let totalDoneWeek = 0;
  let totalPossibleWeek = 0;
  let focusWeekMin = 0;
  let energySum = 0;
  let energyDays = 0;

  const chartEl = document.getElementById("weekly-chart");
  const energyChartEl = document.getElementById("analytics-energy-chart");
  chartEl.innerHTML = "";
  energyChartEl.innerHTML = "";

  for (let i = 6; i >= 0; i--) {
    const key = addDaysISO(state.activeDate, -i);
    const [y, m, d] = key.split("-").map(Number);
    const dt = new Date(y, m - 1, d, 12, 0, 0);

    const doneIds = (state.history[key] || []).filter(id => activeHabits.some(h => h.id === id));
    const pct = totalActive ? Math.round((doneIds.length / totalActive) * 100) : 0;
    const energy = Number(state.energyLog[key]) || 0;
    const focusMin = getFocusMinutesForDate(state, key);

    totalDoneWeek += doneIds.length;
    totalPossibleWeek += totalActive;
    focusWeekMin += focusMin;
    if (energy > 0) {
      energySum += energy;
      energyDays++;
    }

    const col = document.createElement("div");
    col.className = `weekly-bar-col ${i === 0 ? "is-today" : ""}`;
    col.title = `${key}: ${doneIds.length}/${totalActive} (${pct}%)`;
    col.innerHTML = `
      <span class="weekly-bar-pct">${pct}%</span>
      <div class="weekly-bar-track"><div class="weekly-bar-fill" style="height: ${Math.max(4, pct)}%"></div></div>
      <span class="weekly-bar-day">${DAY_NAMES_UK[dt.getDay()]}</span>
    `;
    chartEl.appendChild(col);

    const eCol = document.createElement("div");
    eCol.className = `weekly-bar-col ${i === 0 ? "is-today" : ""}`;
    eCol.title = `${key}: Енергія ${energy || "—"}/5, Фокус: ${focusMin} хв`;
    eCol.innerHTML = `
      <span class="weekly-bar-pct">${energy ? `${energy}/5` : "—"}</span>
      <div class="weekly-bar-track"><div class="weekly-bar-fill energy-fill" style="height: ${Math.max(4, Math.round((energy / 5) * 100))}%"></div></div>
      <span class="weekly-bar-day">${DAY_NAMES_UK[dt.getDay()]}</span>
    `;
    energyChartEl.appendChild(eCol);
  }

  const weekRate = totalPossibleWeek ? Math.round((totalDoneWeek / totalPossibleWeek) * 100) : 0;
  document.getElementById("analytics-week-rate").textContent = `${weekRate}%`;
  document.getElementById("analytics-week-focus").textContent = `${focusWeekMin} хв`;
  document.getElementById("analytics-week-energy").textContent =
    energyDays ? `${(energySum / energyDays).toFixed(1)} / 5` : "— / 5";

  // 1. Productivity Drivers ("Why am I more productive on some days?")
  const driversSub = document.getElementById("analytics-drivers-subtitle");
  if (driversSub) driversSub.textContent = `Порівняння пікових та спадних днів за ${periodDays} днів`;
  const driversAnalysis = analyzeProductivityDrivers(state, periodDays);
  const insightTextEl = document.getElementById("analytics-insight-text");
  if (insightTextEl) {
    insightTextEl.innerHTML = driversAnalysis.hasEnoughData
      ? `${escapeHtml(driversAnalysis.summaryText)} <br><small>📊 Період: ${driversAnalysis.periodDays} дн. · Вибірка: ${driversAnalysis.sampleSize} дн. · Надійність: ${driversAnalysis.confidence}. <em>${escapeHtml(driversAnalysis.causationNote)}</em></small>`
      : escapeHtml(driversAnalysis.summaryText);
  }
  const driversListEl = document.getElementById("analytics-drivers-list");
  driversListEl.innerHTML = "";
  if (!driversAnalysis.drivers.length) {
    driversListEl.innerHTML = `<p class="muted-text">Недостатньо даних для порівняння днів. Увімкни «Демо-режим» або заповнюй трекер 4+ дні.</p>`;
  } else {
    driversAnalysis.drivers.forEach(drv => {
      const div = document.createElement("div");
      div.className = `driver-item ${drv.impact === "positive" ? "is-positive" : "is-negative"}`;
      div.innerHTML = `
        <strong>${drv.impact === "positive" ? "📈" : "⚠️"} ${escapeHtml(drv.factor)}</strong>
        <span class="muted-text">${escapeHtml(drv.detail)}</span>
      `;
      driversListEl.appendChild(div);
    });
  }

  // 2. Habit Correlations ("Which habits correlate with energy & performance?")
  const correlations = analyzeHabitCorrelations(state, periodDays);
  const corrEl = document.getElementById("analytics-correlations-list");
  corrEl.innerHTML = "";
  if (!correlations.length) {
    corrEl.innerHTML = `<p class="muted-text">Додай звички та оцінюй енергію, щоб побачити кореляції.</p>`;
  } else {
    correlations.forEach(c => {
      const liftLabel =
        c.energyLift === null
          ? "мало даних"
          : `${c.energyLift >= 0 ? "+" : ""}${c.energyLift} енергії`;
      const focusLabel =
        c.focusLiftMin !== null ? ` · ${c.focusLiftMin >= 0 ? "+" : ""}${c.focusLiftMin} хв фокусу` : "";
      const barPct = c.energyLift !== null ? Math.min(100, Math.max(8, Math.round(((c.energyLift + 2) / 4) * 100))) : 15;

      const row = document.createElement("div");
      row.className = "cat-row";
      row.innerHTML = `
        <div class="cat-row-top">
          <span>${escapeHtml(c.title)}</span>
          <strong>${liftLabel}${focusLabel}</strong>
        </div>
        <div class="cat-bar-track"><div class="cat-bar-fill" style="width: ${barPct}%"></div></div>
      `;
      corrEl.appendChild(row);
    });
  }

  // 2b. Explainable Insights & Workdays vs Weekends / Temporal patterns
  renderExplainableInsights(state, periodDays);
  renderPatternsBox(state, periodDays);

  // 3. HabitLab Experiments ("Did changing a habit improve my results?")
  renderExperiments(state, save, onRenderAll);

  // 4. Categories & Ranking
  renderCategoryAndRanking(state);

  // 5. Integrated Heatmap
  renderIntegratedHeatmap(state, save, onRenderAll);
}

function renderExplainableInsights(state, periodDays) {
  const el = document.getElementById("analytics-explainable-insights");
  if (!el) return;
  const insights = generateExplainableInsights(state, periodDays);
  el.innerHTML = "";
  if (!insights.length) {
    el.innerHTML = `<p class="muted-text">Недостатньо накопичених даних для персональних висновків. Продовжуй відмічати звички, задачі та енергію.</p>`;
    return;
  }
  insights.forEach(item => {
    const div = document.createElement("div");
    div.className = "driver-item is-positive";
    div.innerHTML = `
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap">
        <strong>🔍 ${escapeHtml(item.title)}</strong>
        <span class="badge">Надійність: ${escapeHtml(item.confidence)}</span>
      </div>
      <span class="muted-text"><strong>Дані:</strong> ${escapeHtml(item.dataUsed)}</span>
      <span class="muted-text"><strong>Закономірність:</strong> ${escapeHtml(item.patternFound)}</span>
      <span><strong>Рекомендація:</strong> ${escapeHtml(item.recommendation)}</span>
    `;
    el.appendChild(div);
  });
}

function renderPatternsBox(state, periodDays) {
  const el = document.getElementById("analytics-patterns-box");
  if (!el) return;
  const wdWe = analyzeWeekdayVsWeekend(state, periodDays);
  const temp = analyzeTemporalPatterns(state, periodDays);

  let waterSum = 0;
  let waterDays = 0;
  for (let i = 0; i < periodDays; i++) {
    const key = addDaysISO(state.activeDate, -i);
    if (state.waterLog?.[key] !== undefined) {
      waterSum += Number(state.waterLog[key]) || 0;
      waterDays++;
    }
  }
  const avgGlasses = waterDays ? (waterSum / waterDays).toFixed(1) : "0.0";
  const avgLiters = waterDays ? ((waterSum / waterDays) * 0.25).toFixed(2) : "0.00";

  el.innerHTML = `
    <div class="driver-item">
      <strong>📅 Будні vs Вихідні (${escapeHtml(wdWe.method)})</strong>
      <span class="muted-text">Будні: <strong>${wdWe.workdays.habitRate}%</strong> звичок · Енергія: <strong>${wdWe.workdays.energy ?? "—"}/5</strong> · Фокус: <strong>${wdWe.workdays.focusMin} хв/д</strong></span>
      <span class="muted-text">Вихідні: <strong>${wdWe.weekends.habitRate}%</strong> звичок · Енергія: <strong>${wdWe.weekends.energy ?? "—"}/5</strong> · Фокус: <strong>${wdWe.weekends.focusMin} хв/д</strong></span>
    </div>
    <div class="driver-item">
      <strong>🕒 Часові патерни фокусу (${escapeHtml(temp.method)})</strong>
      <span class="muted-text">Ранок: ${temp.buckets.morning.minutes} хв · День: ${temp.buckets.afternoon.minutes} хв · Вечір: ${temp.buckets.evening.minutes} хв</span>
      <span class="muted-text">${temp.peakWindow ? `Найпродуктивніше вікно: <strong>${escapeHtml(temp.peakWindow.label)}</strong> (${temp.peakWindow.minutes} хв)` : "Заверши фокус-сесії, щоб визначити піковий час доби."}</span>
    </div>
    <div class="driver-item">
      <strong>💧 Гідратація за ${periodDays} днів (${waterDays} дн. із записами)</strong>
      <span class="muted-text">У середньому: <strong>${avgGlasses} склянок/день</strong> (${avgLiters} л/день) · Сьогодні: <strong>${Number(state.waterLog?.[state.activeDate]) || 0}/8 скл.</strong></span>
    </div>
  `;
}

function renderExperiments(state, save, onRenderAll) {
  const listEl = document.getElementById("experiments-list");
  if (!listEl) return;

  const experiments = state.experiments || [];
  listEl.innerHTML = "";
  if (!experiments.length) {
    listEl.innerHTML = `<p class="muted-text">Ще немає експериментів. Створи перший у вкладці «Керування».</p>`;
    return;
  }

  const metricUnits = { energy: "/5", focus: " хв", completion: "%" };

  experiments.forEach(exp => {
    const rep = generateExperimentReport(state, exp);
    const unit = metricUnits[exp.metric] || "";
    const confoundersHtml = rep.confounders.length
      ? `<div class="muted-text" style="font-size:0.8rem;color:#f59e0b">${rep.confounders.map(c => escapeHtml(c)).join("<br>")}</div>`
      : "";

    const card = document.createElement("div");
    card.className = "experiment-card";
    card.innerHTML = `
      <div class="experiment-header">
        <div>
          <strong>🧪 ${escapeHtml(rep.title)}</strong>
          ${rep.hypothesis ? `<div class="muted-text" style="font-size:0.84rem">${escapeHtml(rep.hypothesis)}</div>` : ""}
        </div>
        <div class="btn-row">
          <span class="badge">${escapeHtml(rep.verdict)}</span>
          <button type="button" class="btn btn-secondary btn-sm exp-csv-btn" title="Експорт у CSV">CSV</button>
          <button type="button" class="btn btn-secondary btn-sm exp-pdf-btn" title="Звіт PDF">PDF</button>
          <button type="button" class="btn-icon delete-exp-btn" title="Видалити експеримент">✕</button>
        </div>
      </div>
      <div class="experiment-metrics">
        <span>До (${rep.baselineSampleSize} спост., ${rep.baselineCompletenessPct}%): <strong>${rep.baselineAvg !== null ? `${rep.baselineAvg}${unit}` : "—"}</strong> (звич. ${rep.baselineAdherence}%)</span>
        <span>Після (${rep.testSampleSize} спост., ${rep.testCompletenessPct}%): <strong>${rep.testAvg !== null ? `${rep.testAvg}${unit}` : "—"}</strong> (звич. ${rep.testAdherence}%)</span>
        ${rep.delta !== null ? `<span>Різниця: <strong>${rep.delta >= 0 ? "+" : ""}${rep.delta}${unit} (${rep.percentChange >= 0 ? "+" : ""}${rep.percentChange}%)</strong></span>` : ""}
      </div>
      <div class="muted-text" style="font-size:0.82rem"><strong>Надійність:</strong> ${escapeHtml(rep.reliabilityLabel)} · ${escapeHtml(rep.conclusionText)}</div>
      ${confoundersHtml}
    `;

    card.querySelector(".exp-csv-btn").addEventListener("click", () => downloadExperimentCSV(rep));
    card.querySelector(".exp-pdf-btn").addEventListener("click", () => openExperimentPDFReport(rep));
    card.querySelector(".delete-exp-btn").addEventListener("click", () => {
      state.experiments = state.experiments.filter(e => e.id !== exp.id);
      save();
      onRenderAll();
    });

    listEl.appendChild(card);
  });
}

function renderCategoryAndRanking(state) {
  const activeHabits = getActiveHabits(state);
  const catEl = document.getElementById("category-breakdown");
  catEl.innerHTML = "";

  CATEGORIES.forEach(cat => {
    const catHabits = activeHabits.filter(h => h.category === cat);
    if (!catHabits.length) return;
    let doneCount = 0;
    for (let i = 0; i < 7; i++) {
      const key = addDaysISO(state.activeDate, -i);
      const list = state.history[key] || [];
      doneCount += catHabits.filter(h => list.includes(h.id)).length;
    }
    const pct = Math.round((doneCount / (catHabits.length * 7)) * 100);
    const row = document.createElement("div");
    row.className = "cat-row";
    row.innerHTML = `
      <div class="cat-row-top">
        <span>${escapeHtml(cat)} <span class="muted-text">(${catHabits.length})</span></span>
        <strong>${pct}%</strong>
      </div>
      <div class="cat-bar-track"><div class="cat-bar-fill" style="width: ${pct}%"></div></div>
    `;
    catEl.appendChild(row);
  });
  if (!catEl.children.length) {
    catEl.innerHTML = `<p class="muted-text">Додай активні звички для статистики за категоріями.</p>`;
  }

  const rankEl = document.getElementById("analytics-habit-ranking");
  rankEl.innerHTML = "";
  if (!activeHabits.length) {
    rankEl.innerHTML = `<p class="muted-text">Немає активних звичок.</p>`;
    return;
  }

  activeHabits
    .map(h => {
      const count = getWeeklyProgress(state, h.id);
      const pct = Math.round((count / 7) * 100);
      return { habit: h, count, pct, streak: calculateStreak(state, h.id) };
    })
    .sort((a, b) => b.pct - a.pct || b.streak - a.streak)
    .forEach(({ habit, count, pct, streak }) => {
      const row = document.createElement("div");
      row.className = "habit-rank-row";
      row.innerHTML = `
        <div class="habit-rank-top">
          <span>${escapeHtml(habit.title)}</span>
          <span class="habit-rank-meta"><span class="muted-text">${count}/7</span> <span>🔥${streak}</span> <strong>${pct}%</strong></span>
        </div>
        <div class="cat-bar-track"><div class="cat-bar-fill" style="width: ${pct}%"></div></div>
      `;
      rankEl.appendChild(row);
    });
}

function renderIntegratedHeatmap(state, save, onRenderAll) {
  const days = state.heatmapDays || 90;
  const cat = state.heatmapCategory || "Усі";
  const activeHabits = getActiveHabits(state);
  const relevantHabits = cat === "Усі" ? activeHabits : activeHabits.filter(h => h.category === cat);

  const gridEl = document.getElementById("heatmap-grid");
  gridEl.innerHTML = "";

  const startDateISO = addDaysISO(state.activeDate, -(days - 1));
  let bestStreak = 0;
  let runningStreak = 0;
  let sumRates = 0;
  const weekdayTotals = [0, 0, 0, 0, 0, 0, 0];
  const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];

  const monthsMap = new Map();

  for (let i = 0; i < days; i++) {
    const key = addDaysISO(startDateISO, i);
    const [cy, cm, cd] = key.split("-").map(Number);
    const dt = new Date(cy, cm - 1, cd, 12, 0, 0);

    const doneIds = state.history[key] || [];
    const doneRelevant = relevantHabits.filter(h => doneIds.includes(h.id)).length;
    const rate = relevantHabits.length ? doneRelevant / relevantHabits.length : 0;

    let lv = 0;
    if (rate > 0 && rate <= 0.25) lv = 1;
    else if (rate > 0.25 && rate <= 0.5) lv = 2;
    else if (rate > 0.5 && rate <= 0.8) lv = 3;
    else if (rate > 0.8) lv = 4;

    if (rate > 0) {
      runningStreak++;
      bestStreak = Math.max(bestStreak, runningStreak);
    } else {
      runningStreak = 0;
    }

    sumRates += rate;
    const wd = dt.getDay();
    weekdayTotals[wd] += rate * 100;
    weekdayCounts[wd] += 1;

    const monthKey = key.slice(0, 7);
    if (!monthsMap.has(monthKey)) {
      monthsMap.set(monthKey, {
        title: `${HEATMAP_MONTH_NAMES_UK[cm - 1]} ${cy}`,
        activeDays: 0,
        items: []
      });
    }
    const bucket = monthsMap.get(monthKey);
    if (doneRelevant > 0) bucket.activeDays++;
    bucket.items.push({ key, lv, doneRelevant, totalRelevant: relevantHabits.length, rate });
  }

  monthsMap.forEach(bucket => {
    const monthBox = document.createElement("div");
    monthBox.className = "heatmap-month";
    monthBox.innerHTML = `
      <div class="heatmap-month-header">
        <span class="heatmap-month-title">${escapeHtml(bucket.title)}</span>
        <span class="heatmap-month-count">${bucket.activeDays} акт. дн.</span>
      </div>
      <div class="heatmap-month-cells"></div>
    `;
    const cellsWrap = monthBox.querySelector(".heatmap-month-cells");

    bucket.items.forEach(item => {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = `cell lv-${item.lv} ${state.selectedInspectDate === item.key ? "selected" : ""}`;
      cell.title = `${item.key}: ${item.doneRelevant}/${item.totalRelevant} (${Math.round(item.rate * 100)}%)`;
      cell.addEventListener("click", () => {
        state.selectedInspectDate = item.key;
        save();
        renderDayInspector(state);
        gridEl.querySelectorAll(".cell").forEach(c => c.classList.remove("selected"));
        cell.classList.add("selected");
      });
      cellsWrap.appendChild(cell);
    });

    gridEl.appendChild(monthBox);
  });

  const currentStreak = activeHabits.length ? Math.max(0, ...activeHabits.map(h => calculateStreak(state, h.id))) : 0;
  document.getElementById("stat-best-streak").textContent = `${bestStreak} дн.`;
  document.getElementById("stat-current-streak").textContent = `${currentStreak} дн.`;
  document.getElementById("stat-avg-rate").textContent = `${Math.round((sumRates / days) * 100)}%`;
  document.getElementById("nav-badge-streak").textContent = `🔥${currentStreak}`;

  const wdBarsEl = document.getElementById("weekday-bars");
  wdBarsEl.innerHTML = "";
  [1, 2, 3, 4, 5, 6, 0].forEach(idx => {
    const avg = weekdayCounts[idx] ? Math.round(weekdayTotals[idx] / weekdayCounts[idx]) : 0;
    const row = document.createElement("div");
    row.className = "wday-row";
    row.innerHTML = `
      <span>${DAY_NAMES_UK[idx]}</span>
      <div class="wday-track"><div class="wday-fill" style="width:${avg}%"></div></div>
      <strong>${avg}%</strong>
    `;
    wdBarsEl.appendChild(row);
  });

  renderDayInspector(state);
}

function renderDayInspector(state) {
  const key = state.selectedInspectDate || state.activeDate;
  const summary = getDaySummary(state, key);
  const doneIds = state.history[key] || [];
  const doneHabits = (state.habits || []).filter(h => doneIds.includes(h.id));

  document.getElementById("inspector-date-title").textContent = `Аналітика дня: ${formatShortDate(key)} (${key})`;
  const bodyEl = document.getElementById("inspector-date-body");

  const habitsHtml = doneHabits.length
    ? `<ul class="inspector-list">${doneHabits.map(h => `<li>✓ ${escapeHtml(h.title)} <span class="cat-tag">${escapeHtml(h.category)}</span></li>`).join("")}</ul>`
    : `<p class="muted-text">Немає виконаних звичок за цей день.</p>`;

  bodyEl.innerHTML = `
    <p><strong>Звички:</strong> ${summary.habitsDone}/${summary.habitsTotal} (${summary.habitRate}%) · <strong>Енергія:</strong> ${summary.energy ? `${summary.energy}/5` : "—"}</p>
    <p><strong>Фокус:</strong> ${summary.focusCount} сесій (${summary.focusMinutes} хв) · <strong>Вода:</strong> ${summary.waterGlasses}/8 скл. (${summary.waterLiters} л) · <strong>План:</strong> ${summary.completedLoad}/${summary.plannedLoad} б.</p>
    ${habitsHtml}
  `;
}
