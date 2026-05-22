const STORAGE_KEY = 'towerDefence360_save_v8_settlement_resources';

export function loadSave(defaultSave) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultSave();
    const parsed = JSON.parse(raw);
    const base = defaultSave();
    const merged = {
      ...base,
      ...parsed,
      unlocked: Array.from(new Set([...(parsed.unlocked || []), ...base.unlocked])),
      permanent: { ...base.permanent, ...(parsed.permanent || {}) },
      heroLevels: { ...(parsed.heroLevels || {}) },
      permanentRuntime: { ...(parsed.permanentRuntime || {}) },
      bankedEquipment: parsed.bankedEquipment || null,
      nextEquipmentId: parsed.nextEquipmentId || 1,
      starterShardsGranted: parsed.starterShardsGranted || false,
    };
    if (!merged.starterShardsGranted) {
      merged.metaShards = (merged.metaShards || 0) + 12;
      merged.starterShardsGranted = true;
    }
    return merged;
  } catch {
    return defaultSave();
  }
}

export function saveGame(save) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
}
