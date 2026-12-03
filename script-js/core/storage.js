import {
  DEMO_STORAGE_KEY,
  LEGACY_STORAGE_KEY,
  MODE_STORAGE_KEY,
  REAL_STORAGE_KEY,
  createCleanState,
  migrateState
} from "./schema.js";
import { createDemoState } from "./demo-data.js";
import { getTodayISO } from "./dates.js";
import { loadFromIndexedDB, saveToIndexedDB } from "./idb-storage.js";

/**
 * Storage adapter that keeps Real User Data and Demo Mode Data strictly isolated.
 * Persists synchronously to localStorage and asynchronously to IndexedDB.
 */
export function getDefaultStorage() {
  if (typeof globalThis !== "undefined" && globalThis.localStorage) {
    return globalThis.localStorage;
  }
  return null;
}

export function loadActiveMode(storage = getDefaultStorage()) {
  if (!storage) return "real";
  const savedMode = storage.getItem(MODE_STORAGE_KEY);
  return savedMode === "demo" ? "demo" : "real";
}

export function loadState(storage = getDefaultStorage(), referenceDate = getTodayISO(0)) {
  if (!storage) {
    return createCleanState(referenceDate);
  }

  const mode = loadActiveMode(storage);

  if (mode === "demo") {
    try {
      const rawDemo = storage.getItem(DEMO_STORAGE_KEY);
      if (rawDemo) {
        return migrateState({ ...JSON.parse(rawDemo), mode: "demo" }, referenceDate);
      }
    } catch {
      // fallback to fresh demo state
    }
    const freshDemo = createDemoState(referenceDate);
    saveState(freshDemo, storage);
    return freshDemo;
  }

  try {
    const rawReal = storage.getItem(REAL_STORAGE_KEY);
    if (rawReal) {
      return migrateState({ ...JSON.parse(rawReal), mode: "real" }, referenceDate);
    }

    const rawLegacy = storage.getItem(LEGACY_STORAGE_KEY);
    if (rawLegacy) {
      const migrated = migrateState({ ...JSON.parse(rawLegacy), mode: "real" }, referenceDate);
      storage.setItem(REAL_STORAGE_KEY, JSON.stringify(migrated));
      return migrated;
    }
  } catch {
    // fallback to clean state
  }

  return createCleanState(referenceDate);
}

export function saveState(state, storage = getDefaultStorage()) {
  if (!storage || !state) return;
  try {
    const mode = state.mode === "demo" ? "demo" : "real";
    const key = mode === "demo" ? DEMO_STORAGE_KEY : REAL_STORAGE_KEY;
    storage.setItem(MODE_STORAGE_KEY, mode);
    storage.setItem(key, JSON.stringify(state));
    // Async mirror to IndexedDB
    saveToIndexedDB(mode, state);
  } catch (err) {
    console.error("Помилка збереження стану:", err);
  }
}

export async function hydrateFromIndexedDB(mode = loadActiveMode(), referenceDate = getTodayISO(0)) {
  const idbData = await loadFromIndexedDB(mode === "demo" ? "demo" : "real");
  if (!idbData || typeof idbData !== "object") return null;
  return migrateState({ ...idbData, mode }, referenceDate);
}

export function switchMode(nextMode, storage = getDefaultStorage(), referenceDate = getTodayISO(0)) {
  const normalized = nextMode === "demo" ? "demo" : "real";
  if (storage) {
    storage.setItem(MODE_STORAGE_KEY, normalized);
  }
  return loadState(storage, referenceDate);
}

export function resetDemoState(storage = getDefaultStorage(), referenceDate = getTodayISO(0)) {
  const freshDemo = createDemoState(referenceDate);
  if (storage) {
    storage.setItem(MODE_STORAGE_KEY, "demo");
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(freshDemo));
    saveToIndexedDB("demo", freshDemo);
  }
  return freshDemo;
}

export function exportStateJSON(state) {
  return JSON.stringify({
    exportedAt: new Date().toISOString(),
    app: "RhythmAndDecisions",
    schemaVersion: state.schemaVersion || 2,
    data: state
  }, null, 2);
}

export function importStateJSON(jsonString, storage = getDefaultStorage(), referenceDate = getTodayISO(0)) {
  try {
    const parsed = JSON.parse(jsonString);
    const payload = parsed && parsed.data && typeof parsed.data === "object" ? parsed.data : parsed;
    if (!payload || typeof payload !== "object" || (!Array.isArray(payload.habits) && typeof payload.history !== "object")) {
      return { ok: false, error: "Файл не містить коректної структури даних трекера." };
    }
    const migrated = migrateState({ ...payload, mode: "real" }, referenceDate);
    if (storage) {
      saveState(migrated, storage);
    }
    return { ok: true, state: migrated };
  } catch {
    return { ok: false, error: "Помилка читання JSON: перевірте формат файлу." };
  }
}
