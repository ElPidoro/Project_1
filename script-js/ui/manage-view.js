import { HABIT_TEMPLATES } from "../core/schema.js";
import { calculateStreak, getActiveHabits } from "../domain/habits-helpers.js";
import { calculateSustainableGamification } from "../domain/gamification-engine.js";
import { escapeHtml } from "./dom-utils.js";

export function renderManageView(ctx) {
  const { state, save, onRenderAll } = ctx;

  // Settings controls
  const waterToggle = document.getElementById("setting-water-toggle");
  if (waterToggle) waterToggle.checked = Boolean(state.settings?.waterTrackingEnabled);

  const capInput = document.getElementById("setting-capacity-input");
  if (capInput) capInput.value = state.settings?.customCapacityPoints || "";

  const manageDemoBtn = document.getElementById("manage-demo-toggle-btn");
  if (manageDemoBtn) {
    manageDemoBtn.textContent = state.mode === "demo" ? "Вийти з демо-режиму" : "Увімкнути демо-режим";
  }

  // Experiment habit selector
  const expSelect = document.getElementById("exp-habit-select");
  if (expSelect) {
    const activeHabits = getActiveHabits(state);
    const prevVal = expSelect.value;
    expSelect.innerHTML = activeHabits.length
      ? activeHabits.map(h => `<option value="${escapeHtml(h.id)}">${escapeHtml(h.title)}</option>`).join("")
      : `<option value="">Спочатку додай звичку</option>`;
    if (prevVal && activeHabits.some(h => h.id === prevVal)) expSelect.value = prevVal;
  }

  // Habits list
  const listEl = document.getElementById("manage-habits-list");
  listEl.innerHTML = "";
  if (!state.habits.length) {
    listEl.innerHTML = `<p class="muted-text">Звичок ще немає. Додай зі списку шаблонів нижче або на вкладці «Сьогодні».</p>`;
  } else {
    state.habits.forEach((h, index) => {
      const item = document.createElement("div");
      item.className = "manage-item";
      item.innerHTML = `
        <div class="manage-info">
          <strong>${escapeHtml(h.title)} ${h.archived ? "(в архіві)" : ""}</strong>
          <span class="muted-text">${escapeHtml(h.category)} · Ціль: ${h.weeklyGoal || 7} дн./тиж</span>
        </div>
        <div class="manage-actions">
          <button class="btn btn-secondary btn-sm up-btn" ${index === 0 ? "disabled" : ""} title="Вгору">↑</button>
          <button class="btn btn-secondary btn-sm down-btn" ${index === state.habits.length - 1 ? "disabled" : ""} title="Вниз">↓</button>
          <input type="number" class="goal-input" min="1" max="7" value="${h.weeklyGoal || 7}" title="Ціль на тиждень" />
          <button class="btn btn-secondary btn-sm archive-btn">${h.archived ? "Відновити" : "Архів"}</button>
          <button class="btn btn-secondary btn-sm del-btn">Видалити</button>
        </div>
      `;

      item.querySelector(".up-btn").addEventListener("click", () => {
        [state.habits[index - 1], state.habits[index]] = [state.habits[index], state.habits[index - 1]];
        save();
        onRenderAll();
      });

      item.querySelector(".down-btn").addEventListener("click", () => {
        [state.habits[index + 1], state.habits[index]] = [state.habits[index], state.habits[index + 1]];
        save();
        onRenderAll();
      });

      item.querySelector(".goal-input").addEventListener("change", e => {
        const val = Math.max(1, Math.min(7, Number(e.target.value) || 7));
        h.weeklyGoal = val;
        save();
        onRenderAll();
      });

      item.querySelector(".archive-btn").addEventListener("click", () => {
        h.archived = !h.archived;
        save();
        onRenderAll();
      });

      item.querySelector(".del-btn").addEventListener("click", () => {
        state.habits = state.habits.filter(x => x.id !== h.id);
        save();
        onRenderAll();
      });

      listEl.appendChild(item);
    });
  }

  // Templates
  const tplEl = document.getElementById("habit-templates-grid");
  if (tplEl) {
    tplEl.innerHTML = "";
    HABIT_TEMPLATES.forEach(tpl => {
      const exists = state.habits.some(h => h.title.toLowerCase() === tpl.title.toLowerCase());
      const card = document.createElement("div");
      card.className = "template-card";
      card.innerHTML = `
        <div class="template-info">
          <span class="template-title">${escapeHtml(tpl.title)}</span>
          <span class="muted-text">${escapeHtml(tpl.category)} · ${tpl.weeklyGoal}/7 дн.</span>
        </div>
        <button type="button" class="btn ${exists ? "btn-secondary" : "btn-primary"} btn-sm" ${exists ? "disabled" : ""}>
          ${exists ? "Додано" : "+ Додати"}
        </button>
      `;

      card.querySelector("button").addEventListener("click", () => {
        if (exists) return;
        state.habits.push({
          id: "h_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
          title: tpl.title,
          category: tpl.category,
          weeklyGoal: tpl.weeklyGoal,
          archived: false
        });
        save();
        onRenderAll();
      });

      tplEl.appendChild(card);
    });
  }
}

export function renderProfileView(ctx) {
  const { state, save, onRenderAll } = ctx;
  const nickname = state.profile?.nickname || "Користувач";
  const username = state.profile?.username || "@my_rhythm";

  document.getElementById("header-profile-name").textContent = nickname;
  document.getElementById("profile-nickname-display").textContent = nickname;
  document.getElementById("profile-username-display").textContent = username.startsWith("@") ? username : `@${username}`;

  const g = calculateSustainableGamification(state);
  document.getElementById("profile-rank-badge").textContent = g.rankTitle;
  document.getElementById("profile-rank-stat").textContent = g.rankTitle;

  const activeHabits = getActiveHabits(state);
  const currentStreak = activeHabits.length ? Math.max(0, ...activeHabits.map(h => calculateStreak(state, h.id))) : 0;
  const longestStreak = Math.max(currentStreak, ...activeHabits.map(h => calculateStreak(state, h.id)));

  document.getElementById("profile-longest-streak").textContent = `${longestStreak} дн.`;
  document.getElementById("profile-current-streak").textContent = `${currentStreak} дн.`;

  const favGrid = document.getElementById("profile-fav-habits");
  const favCountEl = document.getElementById("profile-fav-count");
  const favIds = Array.isArray(state.favoriteHabits) ? state.favoriteHabits : [];
  if (favCountEl) favCountEl.textContent = `${favIds.length} обраних`;

  if (favGrid) {
    favGrid.innerHTML = "";
    if (!activeHabits.length) {
      favGrid.innerHTML = `<p class="muted-text">Немає активних звичок.</p>`;
    } else {
      activeHabits.forEach(h => {
        const isFav = favIds.includes(h.id);
        const streak = calculateStreak(state, h.id);
        const card = document.createElement("div");
        card.className = `fav-habit-card ${isFav ? "is-fav" : ""}`;
        card.innerHTML = `
          <div>
            <strong>${escapeHtml(h.title)}</strong>
            <div class="muted-text" style="font-size:0.8rem">${escapeHtml(h.category)} · 🔥 ${streak} дн.</div>
          </div>
          <button type="button" class="fav-star-btn ${isFav ? "active" : ""}" title="Додати в улюблені">
            ${isFav ? "★" : "☆"}
          </button>
        `;
        card.querySelector(".fav-star-btn").addEventListener("click", () => {
          const idx = state.favoriteHabits.indexOf(h.id);
          if (idx === -1) state.favoriteHabits.push(h.id);
          else state.favoriteHabits.splice(idx, 1);
          save();
          onRenderAll();
        });
        favGrid.appendChild(card);
      });
    }
  }
}
