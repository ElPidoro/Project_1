import { DEFAULT_JOURNAL_TAGS } from "../core/schema.js";
import { escapeHtml } from "./dom-utils.js";

export function renderJournalView(ctx) {
  const { state, save, activeJournalTags, onRenderAll } = ctx;

  renderJournalTagsBar(state, activeJournalTags);

  const feedEl = document.getElementById("journal-feed");
  const countEl = document.getElementById("journal-count-label");
  const searchVal = (document.getElementById("journal-search-input")?.value || "").trim().toLowerCase();
  const filterTag = document.getElementById("journal-filter-tag")?.value || "Усі";

  const notes = (state.journalNotes || [])
    .slice()
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
    .filter(n => {
      const matchTag = filterTag === "Усі" || (n.tags || []).includes(filterTag);
      const haystack = [
        n.text,
        n.reflection?.helped,
        n.reflection?.hindered,
        n.reflection?.takeaway,
        ...(n.tags || [])
      ].filter(Boolean).join(" ").toLowerCase();
      const matchSearch = !searchVal || haystack.includes(searchVal);
      return matchTag && matchSearch;
    });

  if (countEl) {
    countEl.textContent = `${notes.length} ${notes.length === 1 ? "запис" : notes.length < 5 ? "записи" : "записів"}`;
  }

  feedEl.innerHTML = "";
  if (!notes.length) {
    feedEl.innerHTML = `<p class="muted-text">Записів поки немає. Заповни рефлексію вище, щоб відстежувати фактори енергії.</p>`;
    return;
  }

  notes.forEach(note => {
    const card = document.createElement("article");
    card.className = "journal-note-card";

    const tagsHtml = (note.tags || []).map(t => `<span class="cat-tag">${escapeHtml(t)}</span>`).join("");
    const ref = note.reflection || {};
    const hasReflection = ref.helped || ref.hindered || ref.takeaway;

    card.innerHTML = `
      <div class="journal-note-top">
        <div class="journal-note-meta">
          <strong>${escapeHtml(note.date)}</strong>
          <span class="muted-text">${escapeHtml(note.time || "")}</span>
          ${note.moodEnergy ? `<span class="badge">⚡ ${note.moodEnergy}/5</span>` : ""}
        </div>
        <button type="button" class="btn-icon delete-note-btn" title="Видалити запис">✕</button>
      </div>
      ${hasReflection ? `
        <div class="reflection-summary">
          ${ref.helped ? `<div><strong>⚡ Допомогло:</strong> ${escapeHtml(ref.helped)}</div>` : ""}
          ${ref.hindered ? `<div><strong>🧱 Заважало:</strong> ${escapeHtml(ref.hindered)}</div>` : ""}
          ${ref.takeaway ? `<div><strong>💡 Висновок:</strong> ${escapeHtml(ref.takeaway)}</div>` : ""}
        </div>
      ` : ""}
      ${note.text ? `<p class="journal-note-text">${escapeHtml(note.text)}</p>` : ""}
      ${tagsHtml ? `<div class="journal-note-tags">${tagsHtml}</div>` : ""}
    `;

    card.querySelector(".delete-note-btn").addEventListener("click", () => {
      state.journalNotes = state.journalNotes.filter(n => n.id !== note.id);
      save();
      onRenderAll();
    });

    feedEl.appendChild(card);
  });
}

function renderJournalTagsBar(state, activeJournalTags) {
  const tagsWrap = document.getElementById("journal-tags");
  const filterSelect = document.getElementById("journal-filter-tag");
  if (!tagsWrap) return;

  const tags = state.journalTags || DEFAULT_JOURNAL_TAGS;
  tagsWrap.innerHTML = "";
  tags.forEach(tag => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `pill ${activeJournalTags.has(tag) ? "active" : ""}`;
    btn.textContent = tag;
    btn.addEventListener("click", () => {
      if (activeJournalTags.has(tag)) activeJournalTags.delete(tag);
      else activeJournalTags.add(tag);
      btn.classList.toggle("active", activeJournalTags.has(tag));
    });
    tagsWrap.appendChild(btn);
  });

  if (filterSelect) {
    const prev = filterSelect.value || "Усі";
    filterSelect.innerHTML = `<option value="Усі">Усі теги</option>` +
      tags.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("");
    filterSelect.value = tags.includes(prev) ? prev : "Усі";
  }
}
