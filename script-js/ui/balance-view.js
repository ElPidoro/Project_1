import { SPHERES } from "../core/schema.js";
import { calculateHarmonyIndex, getDynamicBalanceModel } from "../domain/balance-engine.js";
import { escapeHtml } from "./dom-utils.js";

let animatedBalance = null;
let animFrameId = null;

export function renderBalanceView(ctx) {
  const { state, save, onRenderAll } = ctx;
  const model = getDynamicBalanceModel(state);
  const harmony = calculateHarmonyIndex(model.values, state);

  if (!animatedBalance) animatedBalance = { ...model.values };

  const modeBtn = document.getElementById("balance-mode-toggle-btn");
  if (modeBtn) {
    modeBtn.textContent = model.mode === "dynamic" ? "Режим: Динамічний" : "Режим: Ручний";
  }

  document.getElementById("harmony-score-text").textContent = `Індекс гармонії: ${harmony.score}%`;
  document.getElementById("balance-advice-text").textContent = harmony.advice;

  const breakdownBox = document.getElementById("harmony-breakdown-box");
  if (breakdownBox) {
    breakdownBox.innerHTML = `
      <div><span>Рівень (50)</span><strong>${harmony.breakdown.levelScore}</strong></div>
      <div><span>Рівномірність (35)</span><strong>${harmony.breakdown.evennessScore}</strong></div>
      <div><span>Стійкість (15)</span><strong>${harmony.breakdown.sustainabilityScore}</strong></div>
    `;
  }
  const noteEl = document.getElementById("harmony-methodology-note");
  if (noteEl) noteEl.textContent = harmony.methodologyNote;

  const slidersEl = document.getElementById("sliders-container");
  slidersEl.innerHTML = "";

  SPHERES.forEach(s => {
    const val = model.values[s.key] ?? 6;
    const weight = state.balanceWeights?.[s.key] || 1;
    const trend = model.trends[s.key] || 0;
    const trendHtml =
      trend > 0
        ? `<span class="sphere-trend up">↑ +${trend}</span>`
        : trend < 0
          ? `<span class="sphere-trend down">↓ ${trend}</span>`
          : `<span class="sphere-trend">→ 0</span>`;

    const row = document.createElement("div");
    row.className = "slider-row";
    row.innerHTML = `
      <div class="slider-top">
        <span>${escapeHtml(s.label)} ${trendHtml}</span>
        <span style="display:flex;align-items:center;gap:8px">
          <select class="sphere-weight-select" aria-label="Важливість сфери ${escapeHtml(s.label)}" title="Важливість сфери для Індексу гармонії">
            <option value="1" ${weight === 1 ? "selected" : ""}>Вага 1×</option>
            <option value="2" ${weight === 2 ? "selected" : ""}>Вага 2×</option>
            <option value="3" ${weight === 3 ? "selected" : ""}>Вага 3×</option>
            <option value="4" ${weight === 4 ? "selected" : ""}>Вага 4×</option>
            <option value="5" ${weight === 5 ? "selected" : ""}>Вага 5×</option>
          </select>
          <strong>${val} / 10</strong>
        </span>
      </div>
      <input type="range" min="1" max="10" value="${val}" aria-label="${escapeHtml(s.label)}" />
    `;

    row.querySelector(".sphere-weight-select").addEventListener("change", e => {
      if (!state.balanceWeights) state.balanceWeights = {};
      state.balanceWeights[s.key] = Number(e.target.value) || 1;
      save();
      onRenderAll();
    });

    const range = row.querySelector("input");
    range.addEventListener("input", e => {
      const nextVal = Number(e.target.value);
      if (model.mode === "dynamic") {
        state.balanceManualOverrides[s.key] = nextVal;
      } else {
        state.balance[s.key] = nextVal;
      }
      row.querySelector("strong").textContent = `${nextVal} / 10`;

      const updatedModel = getDynamicBalanceModel(state);
      const updatedTrend = updatedModel.trends[s.key] || 0;
      const trendEl = row.querySelector(".sphere-trend");
      if (trendEl) {
        trendEl.className = `sphere-trend ${updatedTrend > 0 ? "up" : updatedTrend < 0 ? "down" : ""}`;
        trendEl.textContent = updatedTrend > 0 ? `↑ +${updatedTrend}` : updatedTrend < 0 ? `↓ ${updatedTrend}` : "→ 0";
      }
      const updatedHarmony = calculateHarmonyIndex(updatedModel.values, state);
      document.getElementById("harmony-score-text").textContent = `Індекс гармонії: ${updatedHarmony.score}%`;
      document.getElementById("balance-advice-text").textContent = updatedHarmony.advice;
      if (breakdownBox) {
        breakdownBox.innerHTML = `
          <div><span>Рівень (50)</span><strong>${updatedHarmony.breakdown.levelScore}</strong></div>
          <div><span>Рівномірність (35)</span><strong>${updatedHarmony.breakdown.evennessScore}</strong></div>
          <div><span>Стійкість (15)</span><strong>${updatedHarmony.breakdown.sustainabilityScore}</strong></div>
        `;
      }
      animateBalanceCanvas(state, updatedModel.values);
    });

    range.addEventListener("change", () => {
      save();
      onRenderAll();
    });

    slidersEl.appendChild(row);
  });

  // Snapshots dropdown
  const snapSelect = document.getElementById("snapshot-select");
  snapSelect.innerHTML = "";
  if (!state.snapshots.length) {
    const opt = document.createElement("option");
    opt.value = "-1";
    opt.textContent = "Немає зрізів";
    snapSelect.appendChild(opt);
  } else {
    state.snapshots.forEach((snap, idx) => {
      const opt = document.createElement("option");
      opt.value = idx;
      opt.textContent = snap.label;
      if (idx === state.selectedSnapshotIdx) opt.selected = true;
      snapSelect.appendChild(opt);
    });
  }

  animateBalanceCanvas(state, model.values);
}

function animateBalanceCanvas(state, targetValues) {
  if (animFrameId) cancelAnimationFrame(animFrameId);
  const startValues = { ...(animatedBalance || targetValues) };
  const startTime = performance.now();
  const duration = 260;

  function step(now) {
    const t = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const frame = {};
    SPHERES.forEach(s => {
      const a = startValues[s.key] ?? 5;
      const b = targetValues[s.key] ?? 5;
      frame[s.key] = a + (b - a) * eased;
    });
    animatedBalance = frame;
    drawBalanceCanvas(state, frame);
    if (t < 1) animFrameId = requestAnimationFrame(step);
  }

  animFrameId = requestAnimationFrame(step);
}

function drawBalanceCanvas(state, activeValues) {
  const canvas = document.getElementById("balance-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const maxR = Math.min(w, h) * 0.34;
  const count = SPHERES.length;

  ctx.clearRect(0, 0, w, h);

  const styles = getComputedStyle(document.documentElement);
  const accent = styles.getPropertyValue("--accent").trim() || "#10b981";
  const accentRgb = styles.getPropertyValue("--accent-rgb").trim() || "16, 185, 129";
  const textColor = styles.getPropertyValue("--text").trim() || "#e2e8f0";
  const gridColor = "rgba(148, 163, 184, 0.22)";

  for (let ring = 2; ring <= 10; ring += 2) {
    const r = (ring / 10) * maxR;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count - Math.PI / 2;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.font = "600 12px system-ui, sans-serif";
  ctx.fillStyle = textColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count - Math.PI / 2;
    const x2 = cx + Math.cos(angle) * maxR;
    const y2 = cy + Math.sin(angle) * maxR;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = gridColor;
    ctx.stroke();

    const lx = cx + Math.cos(angle) * (maxR + 28);
    const ly = cy + Math.sin(angle) * (maxR + 22);
    ctx.fillText(SPHERES[i].label, lx, ly);
  }

  const snap = state.snapshots?.[state.selectedSnapshotIdx];
  if (snap && snap.values) {
    drawPolygon(ctx, cx, cy, maxR, snap.values, "rgba(148, 163, 184, 0.14)", "#94a3b8", true);
  }

  drawPolygon(ctx, cx, cy, maxR, activeValues, `rgba(${accentRgb}, 0.26)`, accent, false, accent);
}

function drawPolygon(ctx, cx, cy, maxR, dataMap, fillStyle, strokeStyle, dashed, pointColor) {
  const count = SPHERES.length;
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const val = Math.max(1, Math.min(10, dataMap[SPHERES[i].key] ?? 5));
    const r = (val / 10) * maxR;
    const angle = (Math.PI * 2 * i) / count - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();

  if (dashed) ctx.setLineDash([6, 5]);
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.restore();

  if (pointColor) {
    for (let i = 0; i < count; i++) {
      const val = Math.max(1, Math.min(10, dataMap[SPHERES[i].key] ?? 5));
      const r = (val / 10) * maxR;
      const angle = (Math.PI * 2 * i) / count - Math.PI / 2;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = pointColor;
      ctx.fill();
    }
  }
}
