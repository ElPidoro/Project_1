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

/**
 * Storage adapter that keeps Real User Data and Demo Mode Data strictly isolated.
 * Accepts an optional storage backend (defaults to window.localStorage) for testability.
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

  // Real mode: check v2 real key first, then migrate legacy v1 if present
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
    const key = state.mode === "demo" ? DEMO_STORAGE_KEY : REAL_STORAGE_KEY;
    storage.setItem(MODE_STORAGE_KEY, state.mode === "demo" ? "demo" : "real");
    storage.setItem(key, JSON.stringify(state));
  } catch (err) {
    console.error("Помилка збереження стану:", err);
  }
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
  }
  return freshDemo;
}
