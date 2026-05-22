import { loadSave, saveGame } from './saveLoad.js';

export const state = {
  save: null,
  game: null,
  keys: {},
  mouse: { x: 0, y: 0, worldX: 0, worldY: 0, down: false },
  selectedPlaceable: null,
  wallBuildStart: null,
  activeRuntimeTab: 'base',
  paused: false,
  inMenu: true,
  lastT: 0,
  simT: 0,
  toastTimer: null,
  lastRuntimeUiKey: '',
  lastPlaceUiKey: '',
  activePlaceTab: 'housing',
};

export function defaultSave() {
  return {
    metaShards: 12,
    starterShardsGranted: true,
    unlocked: [
      'attack_damage', 'attack_speed', 'castle_health', 'house', 'farm', 'warehouse', 'logger', 'sawmill', 'stone_quarry', 'masonry_yard', 'charcoal_kiln', 'power_plant', 'wood_wall'
    ],
    permanent: {
      startingGold: 0,
      baseDamage: 0,
      attackSpeed: 0,
      gameSpeedCap: 0,
      baseHealth: 0,
      researchDiscount: 0,
      turretPower: 0,
    },
    heroLevels: {},
    permanentRuntime: {},
    bankedEquipment: null,
    nextEquipmentId: 1,
    totalRuns: 0,
    bestWave: 0,
  };
}

export function initializeSave() {
  state.save = loadSave(defaultSave);
}

export function persistSave() {
  if (state.save) saveGame(state.save);
}

export function hasUnlock(id) {
  if (!state.save) return false;
  return state.save.unlocked.includes(id);
}

export function addUnlock(id) {
  if (!state.save) return;
  if (!state.save.unlocked.includes(id)) state.save.unlocked.push(id);
  persistSave();
}
