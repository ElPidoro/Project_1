import { RANKS } from "../core/schema.js";
import { calculateSustainableGamification } from "../domain/gamification-engine.js";
import { escapeHtml } from "./dom-utils.js";

export function renderAchievementsView(ctx) {
  const { state } = ctx;
  const g = calculateSustainableGamification(state);

  document.getElementById("user-level-badge").textContent = `Рівень ${g.level}`;
  document.getElementById("user-rank-title").textContent = g.rankTitle;
  document.getElementById("user-xp-label").textContent = `${g.totalXp} XP`;
  document.getElementById("xp-progress-bar").style.width = `${Math.round((g.xpInLevel / 200) * 100)}%`;
  document.getElementById("xp-next-hint").textContent = `До рівня ${g.level + 1}: залишилось ${g.xpToNext} XP`;

  const previewEl = document.getElementById("rank-next-preview");
  if (previewEl) {
    previewEl.textContent = g.nextRankTitle
      ? `Наступний: ${g.nextRankTitle} · усього ${RANKS.length} рангів ▾`
      : `Максимальний ранг (${RANKS.length}/${RANKS.length}) ▾`;
  }

  document.getElementById("ach-rhythm-days").textContent = g.rhythmDays;
  document.getElementById("ach-balanced-days").textContent = g.balancedPlanDays;
  document.getElementById("ach-unlocked-count").textContent = `${g.unlockedCount} / ${g.achievements.length}`;
  document.getElementById("nav-badge-ach").textContent = `${g.unlockedCount}/${g.achievements.length}`;

  const gridEl = document.getElementById("achievements-grid");
  gridEl.innerHTML = g.achievements.map(a => `
    <div class="ach-card ${a.done ? "unlocked" : ""}">
      <div class="ach-top">
        <span class="ach-icon">${a.icon}</span>
        <span class="ach-xp">+${a.xp} XP</span>
      </div>
      <h3>${escapeHtml(a.title)}</h3>
      <p class="muted-text">${escapeHtml(a.desc)}</p>
      <span class="cat-tag" style="align-self:flex-start">${a.done ? "Відкрито" : "У процесі"}</span>
    </div>
  `).join("");

  const xpBreakdownEl = document.getElementById("xp-breakdown-list");
  if (xpBreakdownEl) {
    const safeTotal = Math.max(1, g.totalXp);
    xpBreakdownEl.innerHTML = g.sources.map(s => {
      const pct = Math.round((s.val / safeTotal) * 100);
      return `
        <div class="cat-row">
          <div class="cat-row-top">
            <span>${escapeHtml(s.label)}</span>
            <strong>${s.val} XP (${pct}%)</strong>
          </div>
          <div class="cat-bar-track"><div class="cat-bar-fill" style="width: ${pct}%"></div></div>
        </div>
      `;
    }).join("");
  }

  const ladderEl = document.getElementById("rank-ladder-list");
  const ladderBadge = document.getElementById("rank-ladder-badge");
  if (ladderBadge) ladderBadge.textContent = `${g.rankIdx + 1} / ${RANKS.length}`;
  if (ladderEl) {
    ladderEl.innerHTML = RANKS.map((name, idx) => {
      const reqXp = idx * 200;
      const isCurrent = idx === g.rankIdx;
      const isUnlocked = idx < g.rankIdx;
      const isNext = idx === g.rankIdx + 1;
      const cls = isCurrent ? "current" : isUnlocked ? "unlocked" : isNext ? "next-rank" : "";
      const tag = isCurrent ? "Поточний" : isNext ? "Наступний" : isUnlocked ? "Пройдено" : `${reqXp} XP`;
      return `
        <div class="rank-ladder-item ${cls}" data-rank-idx="${idx}">
          <div class="rank-ladder-left">
            <span class="rank-num">${idx + 1}</span>
            <span>${escapeHtml(name)}</span>
          </div>
          <span class="rank-xp-req">${tag} · ${reqXp} XP</span>
        </div>
      `;
    }).join("");
  }
}
