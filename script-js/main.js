import { getTodayISO } from "./core/dates.js";
import { DAILY_QUOTES, DEFAULT_JOURNAL_TAGS, TASK_LOAD_LEVELS, THEME_LABELS } from "./core/schema.js";
import {
  exportStateJSON,
  hydrateFromIndexedDB,
  importStateJSON,
  loadState,
  resetDemoState,
  saveState,
  switchMode
} from "./core/storage.js";
import { autoAdaptDaySchedule } from "./domain/adaptive-planner.js";
import { applyDisruptionRecovery, DISRUPTION_PRESETS, planDisruptionRecovery } from "./domain/disruption-recovery.js";
import { getDynamicBalanceModel, calculateHarmonyIndex } from "./domain/balance-engine.js";
import { calculateSustainableGamification } from "./domain/gamification-engine.js";
import { calculateStreak, getActiveHabits } from "./domain/habits-helpers.js";
import { renderAchievementsView } from "./ui/achievements-view.js";
import { renderAnalyticsView } from "./ui/analytics-view.js";
import { renderBalanceView } from "./ui/balance-view.js";
import { applyTheme, escapeHtml, spawnConfettiBurst, updateNavIndicator } from "./ui/dom-utils.js";
import { renderJournalView } from "./ui/journal-view.js";
import { renderManageView, renderProfileView } from "./ui/manage-view.js";
import { playAllCompleteSound, playFocusCompleteSound, playWaterCompleteSound, playWaterSound } from "./ui/sound.js";
import { renderTodayView } from "./ui/today-view.js";

let state = loadState();
let currentQuoteIdx = 0;
const activeJournalTags = new Set();

// Focus Timer runtime state
let focusDurationSec = 25 * 60;
let focusRemainingSec = focusDurationSec;
let focusInterval = null;

function save() {
  saveState(state);
}

function syncRealCalendarDate() {
  if (state.mode === "demo") return; // keep demo dates anchored if needed
  const realToday = getTodayISO(0);
  if (state.activeDate !== realToday) {
    state.activeDate = realToday;
    if (!Array.isArray(state.history[realToday])) state.history[realToday] = [];
    if (!Array.isArray(state.plannerTasks[realToday])) state.plannerTasks[realToday] = [];
    state.selectedInspectDate = realToday;
    save();
  }
}

function switchTab(tabName) {
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tabName));
  document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("active", p.id === `tab-${tabName}`));
  document.getElementById("profile-header-btn")?.classList.toggle("active", tabName === "profile");

  updateNavIndicator();

  if (tabName === "balance") {
    renderBalanceView(getCtx());
  }
}

function renderDemoBanner() {
  const isDemo = state.mode === "demo";
  const banner = document.getElementById("demo-mode-banner");
  const toggleBtn = document.getElementById("demo-mode-toggle-btn");
  if (banner) banner.style.display = isDemo ? "flex" : "none";
  if (toggleBtn) {
    toggleBtn.textContent = isDemo ? "🧪 Демо-режим: Увімк" : "🧪 Демо-режим: Вимк";
    toggleBtn.classList.toggle("is-active", isDemo);
  }
}

function renderFooter() {
  const g = calculateSustainableGamification(state);
  const activeHabits = getActiveHabits(state);
  const bestStreak = activeHabits.length ? Math.max(0, ...activeHabits.map(h => calculateStreak(state, h.id))) : 0;

  const quoteEl = document.getElementById("footer-quote-text");
  const lvlEl = document.getElementById("footer-level-pill");
  const streakEl = document.getElementById("footer-streak-pill");
  const themeEl = document.getElementById("footer-theme-pill");

  if (quoteEl) quoteEl.textContent = DAILY_QUOTES[currentQuoteIdx % DAILY_QUOTES.length];
  if (lvlEl) lvlEl.textContent = `Рівень ${g.level} · ${g.totalXp} XP`;
  if (streakEl) streakEl.textContent = `🔥 Серія: ${bestStreak} дн.`;
  if (themeEl) themeEl.textContent = `Тема: ${THEME_LABELS[state.theme] || "Смарагд"}`;
}

function getCtx() {
  return {
    state,
    save,
    activeJournalTags,
    onRenderAll: renderAll,
    onSwitchTab: switchTab
  };
}

function renderAll() {
  syncRealCalendarDate();
  applyTheme(state.theme);
  renderDemoBanner();

  const ctx = getCtx();
  renderTodayView(ctx);
  renderAnalyticsView(ctx);
  renderBalanceView(ctx);
  renderJournalView(ctx);
  renderAchievementsView(ctx);
  renderManageView(ctx);
  renderProfileView(ctx);
  renderFooter();
}

function renderFocusTimer() {
  const mins = String(Math.floor(focusRemainingSec / 60)).padStart(2, "0");
  const secs = String(focusRemainingSec % 60).padStart(2, "0");
  const display = document.getElementById("focus-timer-display");
  if (display) display.textContent = `${mins}:${secs}`;
}

function bindEvents() {
  // Navigation
  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll(".clickable-top-card[data-goto]").forEach(card => {
    card.addEventListener("click", () => switchTab(card.dataset.goto));
  });

  document.getElementById("profile-header-btn")?.addEventListener("click", () => switchTab("profile"));

  // Demo Mode toggles
  const toggleDemo = () => {
    const nextMode = state.mode === "demo" ? "real" : "demo";
    state = switchMode(nextMode);
    renderAll();
  };
  document.getElementById("demo-mode-toggle-btn")?.addEventListener("click", toggleDemo);
  document.getElementById("demo-exit-btn")?.addEventListener("click", () => {
    state = switchMode("real");
    renderAll();
  });
  document.getElementById("manage-demo-toggle-btn")?.addEventListener("click", toggleDemo);
  document.getElementById("manage-demo-reset-btn")?.addEventListener("click", () => {
    state = resetDemoState();
    renderAll();
  });

  // Themes
  document.querySelectorAll(".theme-dot").forEach(dot => {
    dot.addEventListener("click", () => {
      state.theme = dot.dataset.setTheme;
      save();
      applyTheme(state.theme);
      renderBalanceView(getCtx());
      renderFooter();
    });
  });

  // Focus Timer
  document.querySelectorAll(".focus-presets .pill").forEach(pill => {
    pill.addEventListener("click", () => {
      clearInterval(focusInterval);
      focusInterval = null;
      document.getElementById("focus-start-btn").textContent = "Старт";
      document.querySelectorAll(".focus-presets .pill").forEach(p => p.classList.remove("active"));
      pill.classList.add("active");
      focusDurationSec = Number(pill.dataset.mins) * 60;
      focusRemainingSec = focusDurationSec;
      renderFocusTimer();
    });
  });

  document.getElementById("focus-start-btn")?.addEventListener("click", () => {
    const btn = document.getElementById("focus-start-btn");
    if (focusInterval) {
      clearInterval(focusInterval);
      focusInterval = null;
      btn.textContent = "Продовжити";
      return;
    }

    btn.textContent = "Пауза";
    focusInterval = setInterval(() => {
      focusRemainingSec--;
      renderFocusTimer();
      if (focusRemainingSec <= 0) {
        clearInterval(focusInterval);
        focusInterval = null;
        btn.textContent = "Старт";
        focusRemainingSec = focusDurationSec;
        renderFocusTimer();

        const category = document.getElementById("focus-category-select")?.value || "Навчання";
        state.focusSessions.push({
          id: "fs_" + Date.now(),
          date: state.activeDate,
          durationMin: Math.round(focusDurationSec / 60),
          category,
          habitId: null,
          completedAt: new Date().toISOString()
        });
        save();
        playFocusCompleteSound();
        spawnConfettiBurst(btn, 18);
        renderAll();
      }
    }, 1000);
  });

  document.getElementById("focus-reset-btn")?.addEventListener("click", () => {
    clearInterval(focusInterval);
    focusInterval = null;
    document.getElementById("focus-start-btn").textContent = "Старт";
    focusRemainingSec = focusDurationSec;
    renderFocusTimer();
  });

  // Energy buttons
  document.querySelectorAll("#energy-pills .energy-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const val = Number(btn.dataset.energy);
      state.energyLog[state.activeDate] = val;
      save();
      renderAll();
    });
  });

  // Habit quick add & filters
  document.getElementById("quick-add-form")?.addEventListener("submit", e => {
    e.preventDefault();
    const titleEl = document.getElementById("habit-title-input");
    const catEl = document.getElementById("habit-cat-select");
    const title = titleEl.value.trim();
    if (!title) return;

    state.habits.unshift({
      id: "h_" + Date.now(),
      title,
      category: catEl.value,
      weeklyGoal: 6,
      archived: false
    });
    titleEl.value = "";
    save();
    renderAll();
  });

  document.querySelectorAll("#category-filters .pill").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#category-filters .pill").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.selectedCategory = btn.dataset.cat;
      save();
      renderTodayView(getCtx());
    });
  });

  document.getElementById("habit-search-input")?.addEventListener("input", e => {
    state.searchQuery = e.target.value;
    renderTodayView(getCtx());
  });

  document.getElementById("habit-sort-select")?.addEventListener("change", e => {
    state.sortBy = e.target.value;
    save();
    renderTodayView(getCtx());
  });

  document.getElementById("complete-all-btn")?.addEventListener("click", e => {
    const activeIds = getActiveHabits(state).map(h => h.id);
    state.history[state.activeDate] = activeIds;
    save();
    playAllCompleteSound();
    spawnConfettiBurst(e.currentTarget, 22);
    renderAll();
  });

  document.getElementById("clear-today-btn")?.addEventListener("click", () => {
    state.history[state.activeDate] = [];
    save();
    renderAll();
  });

  // Adaptive Planner form & auto-adapt
  document.getElementById("daily-task-form")?.addEventListener("submit", e => {
    e.preventDefault();
    const input = document.getElementById("daily-task-input");
    const loadSel = document.getElementById("daily-task-load");
    const prioSel = document.getElementById("daily-task-priority");
    const sphereSel = document.getElementById("daily-task-sphere");
    const deadlineInput = document.getElementById("daily-task-deadline");
    const title = input.value.trim();
    if (!title) return;

    const loadPoints = Number(loadSel.value) || 2;
    const loadMeta = TASK_LOAD_LEVELS[loadPoints] || TASK_LOAD_LEVELS[2];

    if (!Array.isArray(state.plannerTasks[state.activeDate])) {
      state.plannerTasks[state.activeDate] = [];
    }
    state.plannerTasks[state.activeDate].push({
      id: "dt_" + Date.now(),
      title,
      done: false,
      loadPoints,
      estimatedMin: loadMeta.defaultMins,
      actualMin: null,
      deadline: deadlineInput?.value || null,
      trimmed: false,
      priority: prioSel.value || "medium",
      sphere: sphereSel?.value || "Особисте"
    });
    input.value = "";
    if (deadlineInput) deadlineInput.value = "";
    save();
    renderAll();
  });

  document.getElementById("auto-adapt-schedule-btn")?.addEventListener("click", () => {
    const res = autoAdaptDaySchedule(state, state.activeDate);
    if (res.movedCount > 0 || res.trimmedCount > 0) {
      save();
      renderAll();
    }
  });

  // Disruption Recovery
  document.getElementById("disruption-preset-select")?.addEventListener("change", e => {
    const preset = DISRUPTION_PRESETS.find(p => p.id === e.target.value);
    const minsInput = document.getElementById("disruption-lost-mins");
    if (preset && minsInput) {
      minsInput.value = preset.lostMinutes;
    }
  });

  document.getElementById("disruption-plan-btn")?.addEventListener("click", () => {
    const presetSel = document.getElementById("disruption-preset-select");
    const minsInput = document.getElementById("disruption-lost-mins");
    const previewEl = document.getElementById("disruption-preview");
    if (!previewEl) return;

    const preset = DISRUPTION_PRESETS.find(p => p.id === presetSel?.value);
    const lostMinutes = Math.max(15, Number(minsInput?.value) || 90);
    const reason = preset ? preset.label : `Втрата ${lostMinutes} хв`;
    const preserveRestMin = preset ? preset.preserveRestMin : 20;

    const plan = planDisruptionRecovery(state, state.activeDate, {
      lostMinutes,
      reason,
      preserveRestMin
    });

    const itemsHtml = [
      ...plan.kept.map(k => `<div>✅ <strong>${escapeHtml(k.title)}</strong> — ${escapeHtml(k.why)}</div>`),
      ...plan.trimmed.map(t => `<div>✂️ <strong>${escapeHtml(t.title)}</strong> — ${escapeHtml(t.why)}</div>`),
      ...plan.deferred.map(d => `<div>↪ <strong>${escapeHtml(d.title)}</strong> — ${escapeHtml(d.why)}</div>`)
    ].join("");

    previewEl.innerHTML = `
      <div><strong>${escapeHtml(plan.summaryText)}</strong></div>
      <div style="display:flex;flex-direction:column;gap:4px">${itemsHtml || "<span class='muted-text'>Усі завдання вже виконано.</span>"}</div>
      <div class="btn-row">
        ${plan.hasChanges ? `<button type="button" id="apply-disruption-btn" class="btn btn-primary btn-sm">Застосувати план</button>` : ""}
        <button type="button" id="cancel-disruption-btn" class="btn btn-secondary btn-sm">Закрити</button>
      </div>
    `;
    previewEl.style.display = "flex";

    document.getElementById("apply-disruption-btn")?.addEventListener("click", () => {
      applyDisruptionRecovery(state, state.activeDate, plan);
      previewEl.style.display = "none";
      save();
      renderAll();
    });
    document.getElementById("cancel-disruption-btn")?.addEventListener("click", () => {
      previewEl.style.display = "none";
    });
  });

  // Optional Water buttons
  document.getElementById("water-plus-btn")?.addEventListener("click", () => {
    const cur = Number(state.waterLog[state.activeDate]) || 0;
    const next = Math.min(12, cur + 1);
    state.waterLog[state.activeDate] = next;
    if (next === 8 && cur < 8) playWaterCompleteSound();
    else playWaterSound();
    save();
    renderAll();
  });

  document.getElementById("water-minus-btn")?.addEventListener("click", () => {
    const cur = Number(state.waterLog[state.activeDate]) || 0;
    state.waterLog[state.activeDate] = Math.max(0, cur - 1);
    save();
    renderAll();
  });

  // Experiments form (HabitLab)
  document.getElementById("experiment-form")?.addEventListener("submit", e => {
    e.preventDefault();
    const habitSel = document.getElementById("exp-habit-select");
    const metricSel = document.getElementById("exp-metric-select");
    const daysSel = document.getElementById("exp-days-select");
    const hypInput = document.getElementById("exp-hypothesis-input");
    const habitId = habitSel.value;
    if (!habitId) return;

    const habit = state.habits.find(h => h.id === habitId);
    const metricLabels = { energy: "Енергія", focus: "Фокус", completion: "Виконання" };
    const obsDays = Number(daysSel?.value) || 14;

    state.experiments.unshift({
      id: "exp_" + Date.now(),
      title: `${habit?.title || "Звичка"} → ${metricLabels[metricSel.value] || metricSel.value}`,
      habitId,
      metric: metricSel.value,
      startDate: state.activeDate,
      baselineDays: obsDays,
      testDays: obsDays,
      status: "active",
      hypothesis: hypInput.value.trim()
    });
    hypInput.value = "";
    save();
    renderAll();
  });

  // JSON Export / Import
  document.getElementById("export-json-btn")?.addEventListener("click", () => {
    const json = exportStateJSON(state);
    const blob = new Blob([json], { type: "application/json;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rhythm-backup-${state.activeDate}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  document.getElementById("import-json-input")?.addEventListener("change", async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = importStateJSON(text);
      if (!res.ok) {
        alert(res.error);
      } else {
        state = res.state;
        renderAll();
        alert("Дані успішно імпортовано!");
      }
    } catch {
      alert("Не вдалося прочитати файл резервної копії.");
    } finally {
      e.target.value = "";
    }
  });

  // Heatmap controls (integrated in Analytics)
  document.querySelectorAll(".period-switch .pill").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".period-switch .pill").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.heatmapDays = Number(btn.dataset.days);
      save();
      renderAnalyticsView(getCtx());
    });
  });

  document.getElementById("heatmap-cat-filter")?.addEventListener("change", e => {
    state.heatmapCategory = e.target.value;
    save();
    renderAnalyticsView(getCtx());
  });

  // Balance Wheel controls
  document.getElementById("balance-mode-toggle-btn")?.addEventListener("click", () => {
    state.settings.balanceMode = state.settings.balanceMode === "dynamic" ? "manual" : "dynamic";
    if (state.settings.balanceMode === "dynamic") {
      state.balanceManualOverrides = {};
    }
    save();
    renderAll();
  });

  document.getElementById("save-week-snapshot-btn")?.addEventListener("click", () => {
    const model = getDynamicBalanceModel(state);
    const count = state.snapshots.length + 1;
    state.snapshots.push({
      label: `Зріз #${count} (${state.activeDate})`,
      values: { ...model.values }
    });
    state.selectedSnapshotIdx = state.snapshots.length - 1;
    save();
    renderBalanceView(getCtx());
  });

  document.getElementById("snapshot-select")?.addEventListener("change", e => {
    state.selectedSnapshotIdx = Number(e.target.value);
    save();
    renderBalanceView(getCtx());
  });

  document.getElementById("add-weak-habit-btn")?.addEventListener("click", () => {
    const model = getDynamicBalanceModel(state);
    const harmony = calculateHarmonyIndex(model.values, state);
    const cat = harmony.weakestSphere.sphere.key;
    document.getElementById("habit-cat-select").value = cat;
    switchTab("today");
    document.getElementById("habit-title-input").focus();
  });

  // Reflection Journal
  document.getElementById("journal-form")?.addEventListener("submit", e => {
    e.preventDefault();
    const textEl = document.getElementById("journal-textarea");
    const helpedEl = document.getElementById("reflection-helped-input");
    const hinderedEl = document.getElementById("reflection-hindered-input");
    const takeawayEl = document.getElementById("reflection-takeaway-input");

    const text = textEl.value.trim();
    const helped = helpedEl.value.trim();
    const hindered = hinderedEl.value.trim();
    const takeaway = takeawayEl.value.trim();

    if (!text && !helped && !hindered && !takeaway && activeJournalTags.size === 0) return;

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");

    state.journalNotes.unshift({
      id: "jn_" + Date.now(),
      date: state.activeDate,
      time: `${hh}:${mm}`,
      text,
      tags: Array.from(activeJournalTags),
      moodEnergy: state.energyLog[state.activeDate] || null,
      reflection: { helped, hindered, takeaway }
    });

    textEl.value = "";
    helpedEl.value = "";
    hinderedEl.value = "";
    takeawayEl.value = "";
    activeJournalTags.clear();
    save();
    renderAll();

    const badge = document.getElementById("journal-saved-badge");
    if (badge) {
      badge.style.opacity = "1";
      setTimeout(() => { badge.style.opacity = "0"; }, 1400);
    }
  });

  document.getElementById("journal-clear-btn")?.addEventListener("click", () => {
    document.getElementById("journal-textarea").value = "";
    document.getElementById("reflection-helped-input").value = "";
    document.getElementById("reflection-hindered-input").value = "";
    document.getElementById("reflection-takeaway-input").value = "";
    activeJournalTags.clear();
    renderJournalView(getCtx());
  });

  document.getElementById("add-tag-btn")?.addEventListener("click", () => {
    const input = document.getElementById("new-tag-input");
    let tag = input.value.trim().replace(/\s+/g, "_");
    if (!tag) return;
    if (!tag.startsWith("#")) tag = "#" + tag;
    if (!state.journalTags.includes(tag)) state.journalTags.push(tag);
    activeJournalTags.add(tag);
    input.value = "";
    save();
    renderJournalView(getCtx());
  });

  document.getElementById("journal-search-input")?.addEventListener("input", () => renderJournalView(getCtx()));
  document.getElementById("journal-filter-tag")?.addEventListener("change", () => renderJournalView(getCtx()));

  // Manage Settings
  document.getElementById("setting-water-toggle")?.addEventListener("change", e => {
    state.waterUserToggled = true;
    state.settings.waterTrackingEnabled = Boolean(e.target.checked);
    save();
    renderAll();
  });

  document.getElementById("setting-capacity-save-btn")?.addEventListener("click", () => {
    const val = document.getElementById("setting-capacity-input").value.trim();
    state.settings.customCapacityPoints = val ? Math.max(3, Math.min(15, Number(val))) : null;
    save();
    renderAll();
  });

  // Profile Edit
  document.getElementById("profile-edit-toggle-btn")?.addEventListener("click", () => {
    const form = document.getElementById("profile-edit-form");
    const isHidden = form.style.display === "none";
    form.style.display = isHidden ? "block" : "none";
    if (isHidden) {
      document.getElementById("profile-nickname-input").value = state.profile.nickname;
      document.getElementById("profile-username-input").value = state.profile.username;
    }
  });

  document.getElementById("profile-edit-form")?.addEventListener("submit", e => {
    e.preventDefault();
    const nick = document.getElementById("profile-nickname-input").value.trim();
    let user = document.getElementById("profile-username-input").value.trim();
    if (!nick || !user) return;
    if (!user.startsWith("@")) user = "@" + user;
    state.profile.nickname = nick;
    state.profile.username = user;
    document.getElementById("profile-edit-form").style.display = "none";
    save();
    renderAll();
  });

  // Rank ladder scroll
  document.getElementById("rank-card-trigger")?.addEventListener("click", () => {
    const ladderCard = document.getElementById("rank-ladder-card");
    ladderCard?.scrollIntoView({ behavior: "smooth", block: "center" });
  });

  // Footer quote
  document.getElementById("footer-next-quote-btn")?.addEventListener("click", () => {
    currentQuoteIdx = (currentQuoteIdx + 1) % DAILY_QUOTES.length;
    renderFooter();
  });

  window.addEventListener("resize", updateNavIndicator);
}

// Initialize
bindEvents();
renderFocusTimer();
renderAll();
requestAnimationFrame(updateNavIndicator);

// Hydrate from IndexedDB if localStorage was empty for real mode
if (state.mode === "real" && state.habits.length === 0 && Object.keys(state.energyLog).length === 0) {
  hydrateFromIndexedDB("real").then(restored => {
    if (restored && (restored.habits.length > 0 || Object.keys(restored.energyLog).length > 0)) {
      state = restored;
      save();
      renderAll();
    }
  }).catch(() => {});
}

// Register offline Service Worker
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
