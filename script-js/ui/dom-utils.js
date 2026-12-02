export function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function applyTheme(themeName) {
  document.documentElement.setAttribute("data-theme", themeName);
  document.querySelectorAll(".theme-dot").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.setTheme === themeName);
  });
}

export function updateNavIndicator() {
  const nav = document.getElementById("main-nav");
  const indicator = document.getElementById("nav-indicator");
  const activeBtn = nav?.querySelector(".nav-btn.active");
  if (!nav || !indicator || !activeBtn) return;

  indicator.style.width = `${activeBtn.offsetWidth}px`;
  indicator.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
}

export function spawnConfettiBurst(originEl, count = 14) {
  if (!originEl) return;
  const rect = originEl.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#10b981";
  const palette = [accent, "#f59e0b", "#38bdf8", "#a855f7", "#fb7185"];

  for (let i = 0; i < count; i++) {
    const piece = document.createElement("span");
    piece.className = "confetti-piece";
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    const dist = 36 + Math.random() * 58;
    piece.style.left = `${cx}px`;
    piece.style.top = `${cy}px`;
    piece.style.background = palette[i % palette.length];
    piece.style.setProperty("--dx", `${Math.cos(angle) * dist}px`);
    piece.style.setProperty("--dy", `${Math.sin(angle) * dist - 14}px`);
    piece.style.setProperty("--rot", `${Math.round(Math.random() * 360)}deg`);
    document.body.appendChild(piece);
    setTimeout(() => piece.remove(), 750);
  }
}
