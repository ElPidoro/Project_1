/**
 * Pure date utility helpers using YYYY-MM-DD ISO keys.
 * Uses noon (T12:00:00) when shifting dates to avoid DST/timezone off-by-one issues.
 */

export function getTodayISO(offsetDays = 0, baseDate = new Date()) {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 12, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDaysISO(dateISO, offsetDays) {
  const [y, m, d] = dateISO.split("-").map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  dt.setDate(dt.getDate() + offsetDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function getDateRange(endDateISO, daysCount) {
  const result = [];
  for (let i = daysCount - 1; i >= 0; i--) {
    result.push(addDaysISO(endDateISO, -i));
  }
  return result;
}

export function getWeekdayIndex(dateISO) {
  const [y, m, d] = dateISO.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0).getDay(); // 0=Sun..6=Sat
}

export function formatShortDate(dateISO) {
  if (!dateISO || !dateISO.includes("-")) return dateISO || "";
  const [, m, d] = dateISO.split("-");
  return `${d}.${m}`;
}

export const DAY_NAMES_UK = ["Нд", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
export const HEATMAP_MONTH_NAMES_UK = [
  "Січ", "Лют", "Бер", "Кві", "Тра", "Чер",
  "Лип", "Сер", "Вер", "Жов", "Лис", "Гру"
];
