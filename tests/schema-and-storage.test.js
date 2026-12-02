import test from "node:test";
import assert from "node:assert/strict";
import { createCleanState, LEGACY_STORAGE_KEY, migrateState, SCHEMA_VERSION } from "../script-js/core/schema.js";
import { loadState, saveState, switchMode } from "../script-js/core/storage.js";

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, val) => map.set(key, String(val)),
    removeItem: key => map.delete(key)
  };
}

test("createCleanState creates empty real-user state with water tracking disabled by default", () => {
  const state = createCleanState("2026-12-01");
  assert.equal(state.schemaVersion, SCHEMA_VERSION);
  assert.equal(state.mode, "real");
  assert.equal(state.habits.length, 0);
  assert.equal(state.settings.waterTrackingEnabled, false);
  assert.equal(state.settings.balanceMode, "dynamic");
  assert.deepEqual(state.experiments, []);
});

test("migrateState upgrades legacy v1 focusLog and dailyTasks to v2 schema", () => {
  const legacy = {
    activeDate: "2026-12-01",
    habits: [{ id: "h1", title: "Сон", category: "Сон", weeklyGoal: 7, archived: false }],
    history: { "2026-12-01": ["h1"] },
    focusLog: { "2026-12-01": 2 },
    dailyTasks: {
      "2026-12-01": [{ id: "t1", title: "Прочитати розділ", done: false }]
    }
  };

  const migrated = migrateState(legacy, "2026-12-01");
  assert.equal(migrated.schemaVersion, 2);
  assert.equal(migrated.focusSessions.length, 2);
  assert.equal(migrated.focusSessions[0].durationMin, 25);
  assert.equal(migrated.plannerTasks["2026-12-01"].length, 1);
  assert.equal(migrated.plannerTasks["2026-12-01"][0].loadPoints, 2);
});

test("Demo mode is isolated and does not overwrite real user data", () => {
  const storage = createMemoryStorage();
  const realState = createCleanState("2026-12-01");
  realState.habits.push({ id: "real_h1", title: "Моя реальна звичка", category: "Спорт", weeklyGoal: 5, archived: false });
  saveState(realState, storage);

  // Switch to demo mode
  const demoState = switchMode("demo", storage, "2026-12-01");
  assert.equal(demoState.mode, "demo");
  assert.ok(demoState.habits.length >= 4);
  assert.notEqual(demoState.habits[0].id, "real_h1");

  // Switch back to real mode -> real habit must still be intact
  const restoredReal = switchMode("real", storage, "2026-12-01");
  assert.equal(restoredReal.mode, "real");
  assert.equal(restoredReal.habits.length, 1);
  assert.equal(restoredReal.habits[0].id, "real_h1");
});

test("loadState automatically migrates legacy v1 storage key on first load", () => {
  const storage = createMemoryStorage();
  storage.setItem(LEGACY_STORAGE_KEY, JSON.stringify({
    habits: [{ id: "leg1", title: "Legacy", category: "Сон" }],
    history: { "2026-12-01": ["leg1"] },
    focusLog: { "2026-12-01": 1 }
  }));

  const loaded = loadState(storage, "2026-12-01");
  assert.equal(loaded.mode, "real");
  assert.equal(loaded.habits[0].id, "leg1");
  assert.equal(loaded.focusSessions.length, 1);
});
