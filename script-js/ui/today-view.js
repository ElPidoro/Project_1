import { addDaysISO, DAY_NAMES_UK, formatShortDate } from "../core/dates.js";
import { TASK_LOAD_LEVELS } from "../core/schema.js";
import {
  analyzeDayLoad,
  applyScheduleRecommendation,
  deferTaskToNextDay,
  rejectScheduleRecommendation
} from "../domain/adaptive-planner.js";
import { calculateHarmonyIndex, getDynamicBalanceModel } from "../domain/balance-engine.js";
import { calculateStreak, getActiveHabits, getFocusMinutesForDate, getFocusSessionsForDate, getWeeklyProgress } from "../domain/habits-helpers.js";
import { escapeHtml, spawnConfettiBurst } from "./dom-utils.js";
import { playAllCompleteSound, playCheckSound, playWaterCompleteSound, playWaterSound } from "./sound.js";

let lastTodayPct = null;
let lastWaterCount = null;

export function renderTodayView(ctx) {
  const { state, save, onRenderAll, onSwitchTab } = ctx;

  // Date label
  const dateLabelEl = document.getElementById("current-date-label");
  if (dateLabelEl) {
    const [y, m, d] = state.activeDate.split("-").map(Number);
    const dt = new Date(y, m - 1, d, 12, 0, 0);
    dateLabelEl.textContent = dt.toLocaleDateString("uk-UA", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    });
  }

  const activeHabits = getActiveHabits(state);
  const doneToday = state.history[state.activeDate] || [];
  const doneActiveCount = activeHabits.filter(h => doneToday.includes(h.id)).length;
  const totalActive = activeHabits.length;
  const pct = totalActive ? Math.round((doneActiveCount / totalActive) * 100) : 0;

  const pctBadgeEl = document.getElementById("today-percent-badge");
  const pctBarEl = document.getElementById("today-progress-bar");
  pctBadgeEl.textContent = `${pct}%`;
  pctBarEl.style.width = `${pct}%`;

  const isComplete = pct === 100 && totalActive > 0;
  pctBadgeEl.classList.toggle("is-complete", isComplete);
  pctBarEl.classList.toggle("is-complete", isComplete);
  pctBarEl.closest(".card")?.classList.toggle("is-complete-card", isComplete);

  if (isComplete && lastTodayPct !== null && lastTodayPct < 100) {
    spawnConfettiBurst(pctBadgeEl, 22);
    setTimeout(() => spawnConfettiBurst(pctBarEl, 16), 120);
  }
  lastTodayPct = pct;
  document.getElementById("today-summary-text").textContent =
    totalActive > 0
      ? `Виконано ${doneActiveCount} із ${totalActive} активних звичок`
      : "Додай першу звичку нижче або обери шаблон у «Керуванні»";
  document.getElementById("nav-badge-today").textContent = `${doneActiveCount}/${totalActive}`;

  // Dynamic Balance & Revised Harmony Index
  const balanceModel = getDynamicBalanceModel(state);
  const harmony = calculateHarmonyIndex(balanceModel.values, state);
  document.getElementById("balance-avg-badge").textContent = `${harmony.score}%`;
  document.getElementById("weakest-sphere-hint").textContent =
    `Найбільше просідає: ${harmony.weakestSphere.sphere.label} (${harmony.weakestSphere.value}/10)`;

  // Focus badge
  const todaySessions = getFocusSessionsForDate(state, state.activeDate);
  const todayFocusMin = getFocusMinutesForDate(state, state.activeDate);
  document.getElementById("focus-sessions-badge").textContent =
    `Сесій: ${todaySessions.length} (${todayFocusMin} хв)`;

  // Energy state
  const currentEnergy = state.energyLog[state.activeDate] || 0;
  const energyLabels = {
    1: "1/5 — Виснажений: краще зменшити навантаження",
    2: "2/5 — Низька енергія: фокус на базових задачах",
    3: "3/5 — Нормальний стан: стабільний темп",
    4: "4/5 — Добра енергія: оптимально для ключових цілей",
    5: "5/5 — Пікова енергія: висока продуктивність"
  };
  document.getElementById("energy-status-text").textContent =
    energyLabels[currentEnergy] || "Оціни свій стан — це впливає на рекомендоване навантаження дня";
  document.querySelectorAll("#energy-pills .energy-btn").forEach(btn => {
    btn.classList.toggle("active", Number(btn.dataset.energy) === currentEnergy);
  });

  // Habit list filtering & sorting
  let visible = activeHabits.filter(h => {
    const matchCat = state.selectedCategory === "Усі" || h.category === state.selectedCategory;
    const matchSearch = !state.searchQuery || h.title.toLowerCase().includes(state.searchQuery.toLowerCase());
    return matchCat && matchSearch;
  });

  if (state.sortBy === "undone") {
    visible.sort((a, b) => Number(doneToday.includes(a.id)) - Number(doneToday.includes(b.id)));
  } else if (state.sortBy === "streak") {
    visible.sort((a, b) => calculateStreak(state, b.id) - calculateStreak(state, a.id));
  }

  const listEl = document.getElementById("today-habit-list");
  listEl.innerHTML = "";

  if (!visible.length) {
    listEl.innerHTML = `<li class="muted-text" style="padding:12px 4px">Немає звичок за обраним фільтром. Додай нову вище або увімкни «Демо-режим» у шапці!</li>`;
  } else {
    visible.forEach(habit => {
      const isDone = doneToday.includes(habit.id);
      const streak = calculateStreak(state, habit.id);
      const weeklyDone = getWeeklyProgress(state, habit.id);
      const goal = habit.weeklyGoal || 7;

      const li = document.createElement("li");
      li.className = `habit-item ${isDone ? "done" : ""}`;
      li.innerHTML = `
        <button class="habit-check" aria-label="Відмітити звичку">${isDone ? "✓" : ""}</button>
        <div class="habit-main">
          <span class="habit-title">${escapeHtml(habit.title)}</span>
          <div class="habit-meta">
            <span class="cat-tag">${escapeHtml(habit.category)}</span>
            <span>Тиждень: ${weeklyDone}/${goal}</span>
          </div>
        </div>
        <span class="streak-pill">🔥 ${streak} дн.</span>
        <button class="btn-icon delete-habit-btn" title="Видалити звичку">✕</button>
      `;

      li.querySelector(".habit-check").addEventListener("click", e => {
        const list = state.history[state.activeDate] || [];
        const idx = list.indexOf(habit.id);
        if (idx === -1) {
          list.push(habit.id);
          state.history[state.activeDate] = list;
          spawnConfettiBurst(e.currentTarget, 12);
          const allDoneNow = activeHabits.length > 0 && activeHabits.every(h => list.includes(h.id));
          if (allDoneNow) playAllCompleteSound();
          else playCheckSound();
        } else {
          list.splice(idx, 1);
          state.history[state.activeDate] = list;
        }
        save();
        onRenderAll();
      });

      li.querySelector(".delete-habit-btn").addEventListener("click", () => {
        state.habits = state.habits.filter(h => h.id !== habit.id);
        save();
        onRenderAll();
      });

      listEl.appendChild(li);
    });
  }

  renderAdaptivePlanner(ctx);
  renderOptionalWaterTracker(ctx);
  renderWeekRhythm(state, save, onRenderAll, onSwitchTab);
}

function renderAdaptivePlanner(ctx) {
  const { state, save, onRenderAll } = ctx;
  const loadInfo = analyzeDayLoad(state, state.activeDate);

  const subtitleEl = document.getElementById("planner-capacity-subtitle");
  const badgeEl = document.getElementById("daily-tasks-badge");
  const barEl = document.getElementById("planner-load-bar");
  const alertEl = document.getElementById("planner-overload-alert");
  const alertTextEl = document.getElementById("planner-overload-text");
  const listEl = document.getElementById("daily-task-list");

  const activeLoad = loadInfo.completedPoints + loadInfo.remainingPoints;
  const cap = loadInfo.recommendedCapacity;
  const loadPct = Math.min(100, Math.round((activeLoad / Math.max(1, cap)) * 100));

  if (subtitleEl) {
    subtitleEl.textContent = `Реалістична ємність на сьогодні: ${cap} б. (базова: ${loadInfo.baseCapacity} б.) · ${loadInfo.statusLabel}`;
  }
  const speedHintEl = document.getElementById("planner-speed-hint");
  if (speedHintEl) {
    speedHintEl.textContent = `⏱ ${loadInfo.speedProfile.explanation}`;
  }
  if (badgeEl) {
    badgeEl.textContent = `${activeLoad} / ${cap} б.`;
  }
  if (barEl) {
    barEl.style.width = `${loadPct}%`;
    barEl.classList.toggle("is-overloaded", loadInfo.isOverloaded);
  }

  if (alertEl && alertTextEl) {
    if (loadInfo.isOverloaded && loadInfo.actionableRecommendations.length > 0) {
      alertTextEl.innerHTML = `⚠️ <strong>Перевантаження (+${loadInfo.overloadPoints} б.):</strong> система сформувала ${loadInfo.actionableRecommendations.length} пояснюваних рекомендацій нижче.`;
      alertEl.style.display = "flex";
    } else if (loadInfo.isOverloaded) {
      alertTextEl.innerHTML = `⚠️ <strong>Ризик перевантаження (+${loadInfo.overloadPoints} б.):</strong> план перевищує твою ємність.`;
      alertEl.style.display = "flex";
    } else {
      alertEl.style.display = "none";
    }
  }

  const recsEl = document.getElementById("planner-recommendations-list");
  if (recsEl) {
    recsEl.innerHTML = "";
    const recs = loadInfo.actionableRecommendations || [];
    if (!recs.length) {
      recsEl.style.display = "none";
    } else {
      recsEl.style.display = "flex";
      recs.forEach(rec => {
        const div = document.createElement("div");
        div.className = "rec-item";
        div.innerHTML = `
          <div class="rec-item-text">
            <strong>${rec.action === "trim" ? "✂️ Скоротити" : "↪ Перенести"}: ${escapeHtml(rec.title)}</strong>
            <span class="muted-text">${escapeHtml(rec.explanation)}</span>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-primary btn-sm accept-rec-btn">Прийняти</button>
            <button type="button" class="btn btn-secondary btn-sm reject-rec-btn">Відхилити</button>
          </div>
        `;
        div.querySelector(".accept-rec-btn").addEventListener("click", () => {
          applyScheduleRecommendation(state, state.activeDate, rec);
          save();
          onRenderAll();
        });
        div.querySelector(".reject-rec-btn").addEventListener("click", () => {
          rejectScheduleRecommendation(state, state.activeDate, rec.taskId);
          save();
          onRenderAll();
        });
        recsEl.appendChild(div);
      });
    }
  }

  const tasks = state.plannerTasks?.[state.activeDate] || [];
  listEl.innerHTML = "";
  if (!tasks.length) {
    listEl.innerHTML = `<li class="muted-text" style="padding:8px 4px">План на сьогодні порожній. Додай задачу з оцінкою важкості!</li>`;
    return;
  }

  const priorityLabels = { high: "Високий", medium: "Середній", low: "Низький" };
  loadInfo.enrichedTasks.forEach(enriched => {
    const task = tasks.find(t => t.id === enriched.id) || enriched;
    const loadMeta = TASK_LOAD_LEVELS[task.loadPoints] || TASK_LOAD_LEVELS[2];
    const li = document.createElement("li");
    li.className = `daily-task-item task-priority-${task.priority || "medium"} ${task.done ? "done" : ""}`;
    li.innerHTML = `
      <button type="button" class="daily-task-check" aria-label="Виконати задачу">${task.done ? "✓" : ""}</button>
      <div class="habit-main">
        <span class="daily-task-title">${escapeHtml(task.title)}</span>
        <div class="habit-meta">
          <span class="task-load-badge">${loadMeta.label} (${task.loadPoints} б. · ~${enriched.predictedMin} хв${enriched.speedAdapted ? " ⚡" : ""})</span>
          <span>${escapeHtml(task.sphere || "Особисте")} · ${priorityLabels[task.priority] || "Середній"}</span>
          ${task.deadline ? `<span>Дедлайн: ${formatShortDate(task.deadline)}</span>` : ""}
          ${task.deferredFrom ? `<span class="muted-text">перенесено з ${formatShortDate(task.deferredFrom)}</span>` : ""}
          ${task.done ? `<label class="muted-text" style="font-size:0.74rem">Факт хв: <input type="number" class="actual-min-input" min="5" max="360" value="${task.actualMin || enriched.predictedMin}" style="width:52px;padding:1px 4px;font-size:0.74rem" /></label>` : ""}
        </div>
      </div>
      ${!task.done ? `<button type="button" class="btn-icon defer-task-btn" title="Перенести на завтра">↪</button>` : ""}
      <button type="button" class="btn-icon delete-task-btn" title="Видалити задачу">✕</button>
    `;

    const actualInput = li.querySelector(".actual-min-input");
    if (actualInput) {
      actualInput.addEventListener("change", e => {
        const val = Math.max(5, Math.min(360, Number(e.target.value) || enriched.predictedMin));
        task.actualMin = val;
        save();
        onRenderAll();
      });
    }

    li.querySelector(".daily-task-check").addEventListener("click", e => {
      task.done = !task.done;
      if (task.done) {
        playCheckSound();
        spawnConfettiBurst(e.currentTarget, 8);
      }
      save();
      onRenderAll();
    });

    const deferBtn = li.querySelector(".defer-task-btn");
    if (deferBtn) {
      deferBtn.addEventListener("click", () => {
        deferTaskToNextDay(state, state.activeDate, task.id);
        save();
        onRenderAll();
      });
    }

    li.querySelector(".delete-task-btn").addEventListener("click", () => {
      state.plannerTasks[state.activeDate] = tasks.filter(t => t.id !== task.id);
      save();
      onRenderAll();
    });

    listEl.appendChild(li);
  });
}

function renderOptionalWaterTracker(ctx) {
  const { state, save, onRenderAll } = ctx;
  const card = document.getElementById("water-tracker-card");
  if (!card) return;

  const enabled = Boolean(state.settings?.waterTrackingEnabled);
  card.style.display = enabled ? "" : "none";
  if (!enabled) return;

  const goal = 8;
  const count = Math.max(0, Math.min(12, Number(state.waterLog[state.activeDate]) || 0));
  const liters = (count * 0.25).toFixed(2).replace(/\.00$/, ".0");

  const waterBadgeEl = document.getElementById("water-badge");
  waterBadgeEl.textContent = `${count} / ${goal} 💧`;
  document.getElementById("water-status-text").textContent = `Випито ${liters} з 2.0 л (ціль: ${goal} склянок)`;

  const pct = Math.min(100, Math.round((count / goal) * 100));
  const pctLabel = document.getElementById("water-pct-label");
  const barEl = document.getElementById("water-progress-bar");
  if (pctLabel) pctLabel.textContent = `${pct}%`;
  if (barEl) {
    barEl.style.width = `${pct}%`;
    barEl.classList.toggle("is-complete", count >= goal);
  }
  waterBadgeEl.classList.toggle("is-complete", count >= goal);

  if (count >= goal && lastWaterCount !== null && lastWaterCount < goal) {
    spawnConfettiBurst(waterBadgeEl, 22);
    if (barEl) setTimeout(() => spawnConfettiBurst(barEl, 16), 120);
  }
  lastWaterCount = count;

  const miniStatsEl = document.getElementById("water-mini-stats");
  if (miniStatsEl) {
    let sum7 = 0;
    let days7 = 0;
    for (let i = 0; i < 7; i++) {
      const k = addDaysISO(state.activeDate, -i);
      if (state.waterLog?.[k] !== undefined) {
        sum7 += Number(state.waterLog[k]) || 0;
        days7++;
      }
    }
    const avg7 = days7 ? (sum7 / days7).toFixed(1) : "0.0";
    const remainingMl = Math.max(0, (goal - count) * 250);
    miniStatsEl.innerHTML = `
      <div><span>Середнє за 7 дн.</span><strong>${avg7} скл./д</strong></div>
      <div><span>Залишилось до цілі</span><strong>${remainingMl} мл</strong></div>
    `;
  }

  const tipEl = document.getElementById("today-next-step-tip");
  if (tipEl) {
    const energy = Number(state.energyLog?.[state.activeDate]) || 0;
    const activeHabits = getActiveHabits(state);
    const doneToday = state.history?.[state.activeDate] || [];
    const undoneCount = activeHabits.filter(h => !doneToday.includes(h.id)).length;
    const loadInfo = analyzeDayLoad(state, state.activeDate);

    let tipText = "💧 Підтримуй водний баланс протягом дня — це допомагає зберігати концентрацію.";
    if (loadInfo.isOverloaded) {
      tipText = `⚠️ План перевантажений (+${loadInfo.overloadPoints} б.) — скористайся рекомендаціями ліворуч, щоб зберегти енергію.`;
    } else if (energy > 0 && energy <= 2) {
      tipText = "🔋 Енергія знижена: випий склянку води, зроби коротку перерву та залиш лише пріоритетні справи.";
    } else if (undoneCount > 0) {
      tipText = `🎯 Наступний крок: закрий ще ${undoneCount} ${undoneCount === 1 ? "звичку" : "звички"} або запусти 25-хв фокус-сесію.`;
    } else if (count >= goal) {
      tipText = "✅ Денна норма води виконана! Чудовий ритм гідратації.";
    }
    tipEl.textContent = tipText;
  }

  const glassesEl = document.getElementById("water-glasses");
  glassesEl.innerHTML = "";
  for (let i = 1; i <= goal; i++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `water-glass-btn ${i <= count ? "filled" : ""}`;
    btn.title = `${i} склянка (${(i * 0.25).toFixed(2)} л)`;
    btn.innerHTML = "<span>💧</span>";
    btn.addEventListener("click", () => {
      const next = i === count ? i - 1 : i;
      state.waterLog[state.activeDate] = Math.max(0, Math.min(12, next));
      if (next >= goal && count < goal) playWaterCompleteSound();
      else if (next > count) playWaterSound();
      save();
      onRenderAll();
    });
    glassesEl.appendChild(btn);
  }
}

function renderWeekRhythm(state, save, onRenderAll, onSwitchTab) {
  const stripEl = document.getElementById("week-rhythm-strip");
  const avgBadge = document.getElementById("week-rhythm-avg-badge");
  if (!stripEl || !avgBadge) return;

  const activeHabits = getActiveHabits(state);
  const totalActive = activeHabits.length;
  stripEl.innerHTML = "";
  let sumPct = 0;

  for (let i = 6; i >= 0; i--) {
    const key = addDaysISO(state.activeDate, -i);
    const [y, m, d] = key.split("-").map(Number);
    const dt = new Date(y, m - 1, d, 12, 0, 0);
    const doneCount = (state.history[key] || []).filter(id => activeHabits.some(h => h.id === id)).length;
    const pct = totalActive ? Math.round((doneCount / totalActive) * 100) : 0;
    sumPct += pct;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `rhythm-day-card ${i === 0 ? "is-today" : ""}`;
    btn.innerHTML = `
      <div class="rhythm-day-top">
        <span>${DAY_NAMES_UK[dt.getDay()]}</span>
        <span>${formatShortDate(key)}</span>
      </div>
      <div class="rhythm-day-pct">${pct}%</div>
      <div class="rhythm-mini-bar"><div class="rhythm-mini-fill" style="width: ${Math.max(4, pct)}%"></div></div>
      <div class="rhythm-day-meta"><span>${doneCount}/${totalActive}</span><span>${i === 0 ? "Сьогодні" : ""}</span></div>
    `;
    btn.addEventListener("click", () => {
      state.selectedInspectDate = key;
      save();
      onRenderAll();
      onSwitchTab("analytics");
    });
    stripEl.appendChild(btn);
  }

  avgBadge.textContent = `Середнє: ${Math.round(sumPct / 7)}%`;
}
