import { TAU, rand, clamp, dist, now, weightedPick } from './utils.js';
import { defaultSave, initializeSave, persistSave, hasUnlock, addUnlock, state } from './state.js';
import { PLACEABLES, PLACE_TABS } from '../data/buildings.js';
import { PERM_UPS, RUNTIME_UPGRADE_DEFS } from '../data/upgrades.js';
import { RESEARCH, RESEARCH_PREREQS } from '../data/research.js';

initializeSave();
let save = state.save;
let game = null;
let keys = {};
let mouse = { x: 0, y: 0, worldX: 0, worldY: 0, down: false };
let selectedPlaceable = null;
let wallBuildStart = null;
let activeRuntimeTab = 'base';
let paused = false;
let inMenu = true;
let lastT = now();
let simT = now();
let toastTimer = null;
let lastRuntimeUiKey = '';
let lastPlaceUiKey = '';
let activePlaceTab = 'housing';
const STARTING_UNLOCKS = defaultSave().unlocked;

const els = {
  stats: document.getElementById('stats'),
  runtimeTabs: document.getElementById('runtimeTabs'),
  runtimeUpgrades: document.getElementById('runtimeUpgrades'),
  placeBar: document.getElementById('placeBar'),
  matchTradeControls: document.getElementById('matchTradeControls'),
  matchTradeSummary: document.getElementById('matchTradeSummary'),
  matchSellGoodsBtn: document.getElementById('matchSellGoodsBtn'),
  matchSellResourcesBtn: document.getElementById('matchSellResourcesBtn'),
  mainMenu: document.getElementById('mainMenu'),
  deathScreen: document.getElementById('deathScreen'),
  researchOverlay: document.getElementById('researchOverlay'),
  metaShardText: document.getElementById('metaShardText'),
  menuRunStats: document.getElementById('menuRunStats'),
  unlockedSummary: document.getElementById('unlockedSummary'),
  permCards: document.getElementById('permCards'),
  researchCards: document.getElementById('researchCards'),
  heroCards: document.getElementById('heroCards'),
  researchCostText: document.getElementById('researchCostText'),
  openResearchBtn: document.getElementById('openResearchBtn'),
  reel: document.getElementById('reel'),
  researchResult: document.getElementById('researchResult'),
  closeResearchBtn: document.getElementById('closeResearchBtn'),
  deathStats: document.getElementById('deathStats'),
  toast: document.getElementById('toast'),
  speedControls: document.getElementById('speedControls'),
};

function saveGame() {
  persistSave();
}

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 1700);
}

function defaultSaveUnlocks() {
  return STARTING_UNLOCKS;
}

function createNewRun() {
  const perm = save.permanent;
  const previousSpeed = game ? game.gameSpeed || 1 : 1;
  game = state.game = {
    running: true,
    waveActive: false,
    gameSpeed: clamp(previousSpeed, 1, maxGameSpeed()),
    nextWaveAt: 0,
    wave: 0,
    enemiesToSpawn: 0,
    spawnTimer: 0,
    spawnInterval: 820,
    waveKills: 0,
    totalKills: 0,
    gold: 150 + perm.startingGold * 60,
    shardsEarnedThisRun: 0,
    xp: 0,
    cameraZoom: 1,
    maxViewZoom: 1,
    cameraX: 0,
    cameraY: 0,
    castle: {
      x: 0,
      y: 0,
      radius: 34,
      maxHp: 120 + perm.baseHealth * 35,
      hp: 120 + perm.baseHealth * 35,
      damage: 12 + perm.baseDamage * 2.5,
      range: 185,
      fireDelay: 760 * Math.pow(.95, perm.attackSpeed || 0),
      lastShot: 0,
    },
    levels: {},
    enemies: [],
    bullets: [],
    particles: [],
    floatTexts: [],
    placeables: [],
    tarZones: [],
    fireZones: [],
    orbitals: [],
    heroes: [],
    defenders: [],
    heroRespawns: {},
    shelteredHeroes: {},
    ores: 0,
    maxOres: 50,
    resources: { logs: 10, planks: 0, food: 20, stone: 0, bricks: 0, gems: 0, charcoal: 0, power: 0, goods: 0, expensive_goods: 0, luxury_goods: 0 },
    maxResources: { logs: 100, planks: 80, food: 100, stone: 80, bricks: 60, gems: 25, charcoal: 60, power: 40, goods: 50, expensive_goods: 35, luxury_goods: 20 },
    workers: [],
    populationDots: [],
    workerDeathsThisWave: 0,
    deliveryJobs: [],
    settlementEfficiency: 1,
    equipment: [],
    heroEquipment: {},
    marketOffers: [],
    nextFarmTick: 0,
    lastOrbitalWave: 0,
    waveStartedAt: 0,
    waveCastleDamage: 0,
    wavePlaceableDestroyed: false,
    waveTankTrophyClaimed: false,
    killStreak: 0,
    lastKillAt: 0,
    killStreakUntil: 0,
    runBossTrophies: 0,
  };

  const runtimeDefs = getRuntimeUpgradeDefs();
  for (const up of runtimeDefs) game.levels[up.id] = 0;
  applyPermanentRuntimeLevels(runtimeDefs);
  if (save.bankedEquipment) {
    game.equipment.push({ ...save.bankedEquipment, equippedTo: null });
    save.bankedEquipment = null;
    saveGame();
    showToast('Banked equipment recovered for this run');
  }
  spawnAllHeroes();
  selectedPlaceable = null;
  paused = false;
  lastRuntimeUiKey = '';
  lastPlaceUiKey = '';
  rebuildRuntimeUI();
  rebuildPlaceBar();
  rebuildSpeedControls();
  updateStats();
}

function getRuntimeUpgradeDefs() {
  return RUNTIME_UPGRADE_DEFS.filter(def => def.unlocked || !def.req || hasUnlock(def.req));
}

function runtimeCost(def) {
  const lvl = game.levels[def.id] || 0;
  return Math.floor(def.base * Math.pow(def.growth, lvl));
}

function resourceLabel(id) {
  return ({ logs:'logs', planks:'planks', food:'food', stone:'stone', bricks:'bricks', gems:'gems', charcoal:'charcoal', power:'power', goods:'goods', expensive_goods:'expensive goods', luxury_goods:'luxury goods' })[id] || id;
}

function resourceText(cost = {}) {
  const parts = [];
  if (cost.gold) parts.push(`${cost.gold}g`);
  for (const [id, amount] of Object.entries(cost)) {
    if (id !== 'gold' && amount > 0) parts.push(`${amount} ${resourceLabel(id)}`);
  }
  return parts.join(' + ') || 'Free';
}

function upgradeResourceCost(def) {
  const lvl = game.levels[def.id] || 0;
  const cost = { gold: runtimeCost(def) };
  const scale = 1 + Math.floor(lvl / 5);
  if (lvl >= 5) cost.logs = 8 * scale;
  if (lvl >= 10) cost.planks = 5 * scale;
  if (lvl >= 20) cost.stone = 4 * scale;
  if (lvl >= 40) cost.bricks = 3 * scale;
  if (lvl >= 65) cost.gems = Math.max(1, Math.floor(scale / 2));
  return cost;
}

function canPayCost(cost) {
  if (!game) return false;
  if ((cost.gold || 0) > game.gold) return false;
  for (const [id, amount] of Object.entries(cost)) {
    if (id !== 'gold' && (game.resources?.[id] || 0) < amount) return false;
  }
  return true;
}

function payCost(cost) {
  game.gold -= cost.gold || 0;
  for (const [id, amount] of Object.entries(cost)) {
    if (id !== 'gold') game.resources[id] = (game.resources[id] || 0) - amount;
  }
}

function populationCapacity() {
  if (!game) return 0;
  return game.placeables.filter(p => ['house','apartment','hotel'].includes(p.kind) && p.hp > 0).reduce((sum, p) => {
    if (p.kind === 'apartment') return sum + 18 + (p.level || 1) * 4;
    if (p.kind === 'hotel') return sum + 10 + (p.level || 1) * 2;
    return sum + 4 + (p.level || 1) * 2;
  }, 0);
}

function civilianPopulation() {
  if (!game) return 0;
  return Math.max(0, populationCapacity() - (game.populationDeaths || 0));
}

function populationNeeded() {
  if (!game) return 0;
  return game.placeables.filter(p => p.hp > 0).reduce((sum, p) => sum + (PLACEABLES[p.id]?.workerNeed || 0), 0);
}

function poweredNeed() {
  if (!game) return 0;
  return game.placeables.filter(p => p.hp > 0).reduce((sum, p) => sum + (PLACEABLES[p.id]?.powerNeed || 0), 0);
}

function recomputeSettlementEfficiency() {
  if (!game) return 1;
  const cap = Math.max(1, populationCapacity());
  const need = Math.max(1, populationNeeded());
  const foodFactor = Math.min(1, (game.resources.food || 0) / Math.max(1, cap * .75));
  const popFactor = Math.min(1, cap / need);
  const powerFactor = poweredNeed() ? Math.min(1, (game.resources.power || 0) / poweredNeed()) : 1;
  game.settlementEfficiency = clamp(Math.min(foodFactor, popFactor, powerFactor), .15, 1);
  return game.settlementEfficiency;
}

function ensureResourceCaps() {
  if (!game) return;
  const warehouses = game.placeables.filter(p => p.kind === 'warehouse' && p.hp > 0).length;
  const bonus = warehouses * (80 + (game.levels.warehouse_capacity || 0) * 40);
  game.maxResources = { logs:100+bonus, planks:80+bonus, food:100+bonus, stone:80+bonus, bricks:60+bonus, gems:25+Math.floor(bonus/4), charcoal:60+bonus, power:40+bonus, goods:50+bonus, expensive_goods:35+bonus, luxury_goods:20+Math.floor(bonus/3) };
}

function buyRuntimeUpgrade(id) {
  if (!game || !game.running) return;
  const def = getRuntimeUpgradeDefs().find(d => d.id === id);
  if (!def) return;
  const cost = upgradeResourceCost(def);
  if (!canPayCost(cost)) {
    showToast(`Need ${resourceText(cost)}`);
    return;
  }
  payCost(cost);
  game.levels[id] = (game.levels[id] || 0) + 1;
  if (def.apply) def.apply(game);
  lastRuntimeUiKey = '';
  lastPlaceUiKey = '';
  showToast(`${def.name} upgraded -${resourceText(cost)}`);
  rebuildRuntimeUI();
  rebuildPlaceBar();
  updateStats();
}

function runtimeUpgradeCategory(id) {
  const trap = new Set([
    'spike_reinforcement','regenerating_trap','sharper_spikes','barbed_spikes','reset_mechanism','poisoned_spikes','burning_spikes','spring_trap','trap_durability','hidden_traps','trap_salvage','trap_network','moat_slow','thorn_hedge_thorns'
  ]);
  const turret = new Set([
    'ice_turret_damage','ice_turret_speed','ice_turret_health','ice_turret_quantity','cannon_turret_damage','cannon_turret_speed','cannon_turret_health','cannon_turret_quantity','minigun_turret_damage','minigun_turret_speed','minigun_turret_health','minigun_turret_quantity',
    'turret_foundations','turret_optics','turret_grease','turret_ammunition','target_sync','emergency_reload','auto_repair_frame','fortified_turrets','turret_salvage','scavenged_parts'
  ]);
  const construction = new Set([
    'repair_station_power','command_beacon_power','shield_generator_power','watch_tower_optics','war_drum_rhythm','emergency_shelter_care'
  ]);
  const building = new Set([
    'assembly_lines','farm_health','copper_mine_level','ore_prospecting','blacksmith_quality','master_smithing','lucky_drops','market_discount','warehouse_capacity','gold_mint_efficiency','gem_mine_yield','salvage_bench_yield'
  ]);
  const financial = new Set([
    'quality_control','master_artisans','farm_income','better_farms','faster_harvest','golden_crops','tax_office','scavenger_crews','bounty_hunter','interest_banking','execution_bonus','wave_momentum','perfect_defence','trophy_hunter','blood_price'
  ]);
  if (trap.has(id)) return 'trap';
  if (turret.has(id)) return 'turret';
  if (construction.has(id)) return 'construction';
  if (building.has(id)) return 'building';
  if (financial.has(id)) return 'financial';
  return 'base';
}

function rebuildRuntimeTabs(defs) {
  if (!els.runtimeTabs) return;
  const counts = RUNTIME_UPGRADE_DEFS.reduce((acc, tab) => ({ ...acc, [tab.id]: 0 }), {});
  for (const def of defs) counts[runtimeUpgradeCategory(def.id)] = (counts[runtimeUpgradeCategory(def.id)] || 0) + 1;
  if (!['base','trap','turret','construction','building','financial'].some(tab => activeRuntimeTab === tab && counts[tab] > 0)) {
    const first = ['base','trap','turret','construction','building','financial'].find(tab => counts[tab] > 0);
    activeRuntimeTab = first || 'base';
  }
  els.runtimeTabs.innerHTML = '';
  const tabs = [
    { id:'base', name:'Base Upgrades' },
    { id:'trap', name:'Trap Upgrades' },
    { id:'turret', name:'Turret Upgrades' },
    { id:'construction', name:'Construction' },
    { id:'building', name:'Buildings' },
    { id:'financial', name:'Financial' },
  ];
  for (const tab of tabs) {
    const btn = document.createElement('button');
    btn.className = activeRuntimeTab === tab.id ? 'active' : '';
    btn.innerHTML = `${tab.name}<br><span class="tiny">${counts[tab.id] || 0}</span>`;
    btn.disabled = !counts[tab.id];
    btn.onclick = () => {
      activeRuntimeTab = tab.id;
      rebuildRuntimeUI();
    };
    els.runtimeTabs.appendChild(btn);
  }
}

function rebuildRuntimeUI() {
  if (!game) return;
  const defs = getRuntimeUpgradeDefs();
  rebuildRuntimeTabs(defs);
  els.runtimeUpgrades.innerHTML = '';
  const visibleDefs = defs.filter(def => runtimeUpgradeCategory(def.id) === activeRuntimeTab);
  if (!visibleDefs.length) {
    const empty = document.createElement('div');
    empty.className = 'runtimeEmpty';
    empty.textContent = 'No upgrades in this category yet. Research more unlocks to add new in-run upgrades here.';
    els.runtimeUpgrades.appendChild(empty);
    return;
  }
  for (const def of visibleDefs) {
    if (!game.levels.hasOwnProperty(def.id)) game.levels[def.id] = 0;
    const cost = upgradeResourceCost(def);
    const btn = document.createElement('button');
    btn.innerHTML = `<div style="display:flex;justify-content:space-between;gap:6px;"><span>${def.name}</span><span class="goldText">${resourceText(cost)}</span></div><div class="tiny">Lv ${game.levels[def.id] || 0} - ${def.desc}</div>`;
    btn.disabled = !game.running;
    btn.onclick = () => buyRuntimeUpgrade(def.id);
    els.runtimeUpgrades.appendChild(btn);
  }
}

function getPlaceableCost(id) {
  const base = PLACEABLES[id].cost;
  let discount = 0;
  const type = PLACEABLES[id].turretType;
  if (type === 'ice') discount += (game.levels.ice_turret_quantity || 0) * .06;
  if (type === 'cannon') discount += (game.levels.cannon_turret_quantity || 0) * .06;
  if (type === 'minigun') discount += (game.levels.minigun_turret_quantity || 0) * .06;
  return Math.max(15, Math.floor(base * (1 - Math.min(.55, discount))));
}

function placeableUnlocked(id) {
  return id === 'hero_barracks' ? anyHeroUnlocked() : hasUnlock(id);
}

function rebuildPlaceBar() {
  els.placeBar.innerHTML = '';
  const availableIds = Object.keys(PLACEABLES).filter(placeableUnlocked);
  if (!availableIds.length) return;

  const tabs = document.createElement('div');
  tabs.className = 'placeTabs';
  const buttons = document.createElement('div');
  buttons.className = 'placeButtons';

  const visibleTabs = PLACE_TABS.filter(tab => tab.ids.some(id => availableIds.includes(id)));
  if (!visibleTabs.some(tab => tab.id === activePlaceTab)) activePlaceTab = visibleTabs[0]?.id || 'housing';

  for (const tab of visibleTabs) {
    const count = tab.ids.filter(id => availableIds.includes(id)).length;
    const btn = document.createElement('button');
    btn.className = activePlaceTab === tab.id ? 'active' : '';
    btn.textContent = `${tab.name} (${count})`;
    btn.onclick = () => { activePlaceTab = tab.id; lastPlaceUiKey = ''; rebuildPlaceBar(); };
    tabs.appendChild(btn);
  }

  const currentTab = PLACE_TABS.find(tab => tab.id === activePlaceTab) || PLACE_TABS[0];
  for (const id of currentTab.ids.filter(id => availableIds.includes(id))) {
    const p = PLACEABLES[id];
    const btn = document.createElement('button');
    btn.textContent = `${p.name} (${game ? resourceText({ gold:getPlaceableCost(id), ...(p.resourceCost || {}) }) : p.cost + 'g'})`;
    btn.className = selectedPlaceable === id ? 'selecting' : '';
    btn.onclick = () => {
      const nextSelection = selectedPlaceable === id ? null : id;
      selectedPlaceable = nextSelection;
      wallBuildStart = null;
      lastPlaceUiKey = '';
      rebuildPlaceBar();
      const isWall = selectedPlaceable && isWallPlaceable(selectedPlaceable);
      showToast(selectedPlaceable ? (isWall ? `${p.name} selected - click once to start the wall, then click again to place the line` : `${p.name} selected - click the map to place it`) : 'Placement cancelled');
    };
    buttons.appendChild(btn);
  }

  els.placeBar.appendChild(tabs);
  els.placeBar.appendChild(buttons);
}

function isWallPlaceable(id) {
  const def = PLACEABLES[id];
  return !!def && (def.kind === 'wall' || def.kind === 'thorn_hedge');
}

function snapWallPoint(x, y) {
  const snap = 6;
  return { x: Math.round(x / snap) * snap, y: Math.round(y / snap) * snap };
}

function wallLinePoints(start, end, def) {
  if (!start || !end || !def) return [];
  const step = Math.max(6, Math.round(def.radius * 2.1));
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);
  const count = Math.max(1, Math.ceil(distance / step));
  const pts = [];
  const seen = new Set();
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const pt = snapWallPoint(start.x + dx * t, start.y + dy * t);
    const key = `${pt.x},${pt.y}`;
    if (!seen.has(key)) {
      seen.add(key);
      pts.push(pt);
    }
  }
  return pts;
}

function placeableHpFor(def) {
  let hp = def.hp;
  if (save.selectedHero === 'engineer') hp *= 1.2;
  if (def.kind === 'trap') hp += (game.levels.trap_durability || 0) * 20;
  if (def.kind === 'turret') hp += (game.levels.turret_foundations || 0) * 22;
  if (def.kind === 'farm') hp += (game.levels.farm_health || 0) * 25;
  if (def.turretType === 'ice') hp += (game.levels.ice_turret_health || 0) * 25;
  if (def.turretType === 'cannon') hp += (game.levels.cannon_turret_health || 0) * 30;
  if (def.turretType === 'minigun') hp += (game.levels.minigun_turret_health || 0) * 22;
  return hp;
}

function canPlaceAt(id, x, y, quiet = false) {
  const def = PLACEABLES[id];
  if (!def) return false;
  if (Math.hypot(x, y) < game.castle.radius + def.radius + 12) {
    if (!quiet) showToast('Too close to castle');
    return false;
  }
  for (const p of game.placeables) {
    const bothWalls = (p.kind === 'wall' || p.kind === 'thorn_hedge') && (def.kind === 'wall' || def.kind === 'thorn_hedge');
    const minGap = bothWalls ? Math.max(1, Math.min(p.radius, def.radius) * .10) : p.radius + def.radius + 8;
    if (Math.hypot(p.x - x, p.y - y) < minGap) {
      if (!quiet) showToast(bothWalls ? 'Wall already there' : 'Too close to another object');
      return false;
    }
  }
  return true;
}

function addPlacedObject(id, x, y) {
  const def = PLACEABLES[id];
  const hp = placeableHpFor(def);
  game.placeables.push({
    id,
    kind:def.kind,
    turretType:def.turretType,
    x, y,
    radius:def.radius,
    color:def.color,
    blocks:def.blocks,
    maxHp:hp,
    hp,
    lastShot:0,
    lastTrapHit:0,
    lastFarmWave:0, lastFarm:now(), level:1,
  });
}

function placeObject(x, y) {
  if (!selectedPlaceable || !game || !game.running) return;
  const def = PLACEABLES[selectedPlaceable];
  const baseCost = { gold:getPlaceableCost(selectedPlaceable), ...(def.resourceCost || {}) };

  if (isWallPlaceable(selectedPlaceable)) {
    const snapped = snapWallPoint(x, y);
    if (!wallBuildStart) {
      wallBuildStart = snapped;
      showToast('Wall start set - move the mouse, then click again to place the linked wall');
      return;
    }

    const points = wallLinePoints(wallBuildStart, snapped, def).filter(pt => canPlaceAt(selectedPlaceable, pt.x, pt.y, true));
    if (!points.length) return showToast('No valid wall space');
    const totalCost = {};
    for (const [key, value] of Object.entries(baseCost)) totalCost[key] = value * points.length;
    if (!canPayCost(totalCost)) return showToast(`Need ${resourceText(totalCost)}`);
    payCost(totalCost);
    for (const pt of points) addPlacedObject(selectedPlaceable, pt.x, pt.y);
    wallBuildStart = snapped;
    lastRuntimeUiKey = '';
    lastPlaceUiKey = '';
    showToast(`${def.name} line placed (${points.length} segments)`);
    rebuildPlaceBar();
    rebuildRuntimeUI();
    updateStats();
    return;
  }

  wallBuildStart = null;
  if (!canPayCost(baseCost)) return showToast(`Need ${resourceText(baseCost)}`);
  if (!canPlaceAt(selectedPlaceable, x, y, false)) return;
  payCost(baseCost);
  lastRuntimeUiKey = '';
  lastPlaceUiKey = '';
  addPlacedObject(selectedPlaceable, x, y);
  showToast(`${def.name} placed`);
  rebuildPlaceBar();
  rebuildRuntimeUI();
  updateStats();
}

function startWave() {
  if (!game || !game.running) createNewRun();
  if (game.waveActive) return;
  game.nextWaveAt = 0;
  game.wave++;
  game.waveActive = true;
  game.waveKills = 0;
  game.enemiesToSpawn = game.wave === 1 ? 8 : Math.floor(12 + game.wave * 4.8);
  game.spawnInterval = Math.max(160, 720 - game.wave * 20);
  game.spawnTimer = 0;
  game.waveStartedAt = now();
  game.waveCastleDamage = 0;
  game.wavePlaceableDestroyed = false;
  game.waveTankTrophyClaimed = false;
  createSettlementProductionJobs();
  if ((game.levels.veteran_defender || 0) > 0 && game.wave % 5 === 0) {
    const bonus = 1 + (game.levels.veteran_defender || 0) * 0.7;
    game.castle.damage += bonus;
    addFloatText(`Veteran +${bonus.toFixed(1)} dmg`, game.castle.x, game.castle.y - 70, '#ffd36b');
  }
  if (hasUnlock('orbital_strike') && (game.levels.orbital_strike || 0) > 0 && game.wave - game.lastOrbitalWave >= Math.max(2, 5 - Math.floor((game.levels.orbital_strike || 0) / 2))) {
    game.lastOrbitalWave = game.wave;
    scheduleOrbitalStrike();
  }
  respawnMissingHeroes();
  showToast(`Wave ${game.wave} started`);
  updateStats();
}

function screenPointIsClearOfUi(sx, sy, padding = 52) {
  const samples = [
    [sx, sy],
    [sx - padding, sy],
    [sx + padding, sy],
    [sx, sy - padding],
    [sx, sy + padding],
  ];

  for (const [px, py] of samples) {
    const x = clamp(px, 0, window.innerWidth - 1);
    const y = clamp(py, 0, window.innerHeight - 1);
    const el = document.elementFromPoint(x, y);
    if (el && el !== canvas) return false;
  }

  return true;
}

function chooseVisibleSpawnPoint() {
  const margin = 72;
  const width = canvas.width;
  const height = canvas.height;
  const minCastleDistance = (game.castle?.radius || 50) + 130;

  for (let attempt = 0; attempt < 80; attempt++) {
    const side = Math.floor(Math.random() * 4);
    let sx = margin;
    let sy = margin;

    if (side === 0) {
      sx = rand(margin, width - margin);
      sy = margin;
    } else if (side === 1) {
      sx = width - margin;
      sy = rand(margin, height - margin);
    } else if (side === 2) {
      sx = rand(margin, width - margin);
      sy = height - margin;
    } else {
      sx = margin;
      sy = rand(margin, height - margin);
    }

    if (!screenPointIsClearOfUi(sx, sy)) continue;
    const point = screenToWorld(sx, sy);
    if (Math.hypot(point.x, point.y) < minCastleDistance) continue;
    return point;
  }

  const fallback = [
    [margin, height * 0.55],
    [width * 0.58, height - margin],
    [width - margin, height * 0.82],
    [width * 0.48, margin],
  ].find(([sx, sy]) => screenPointIsClearOfUi(sx, sy, 34));

  const [sx, sy] = fallback || [margin, height * 0.55];
  return screenToWorld(sx, sy);
}

function spawnEnemy() {
  const spawn = chooseVisibleSpawnPoint();
  const typeRoll = Math.random();
  let type = 'normal';
  if (game.wave >= 5 && typeRoll < .16) type = 'fast';
  if (game.wave >= 8 && typeRoll > .84) type = 'tank';
  if (game.wave >= 12 && typeRoll > .94) type = 'splitter';
  if (game.wave >= 10 && game.wave % 10 === 0 && game.enemiesToSpawn === 1) type = 'boss';

  const scale = 1 + Math.max(0, game.wave - 1) / 9;
  const stats = {
    normal: { hp: 34 * scale, speed: 38 + game.wave * .7, radius: 3, gold: 10, damage: 7, color:'#ff6670' },
    fast: { hp: 22 * scale, speed: 70 + game.wave, radius: 2, gold: 12, damage: 5, color:'#ffad66' },
    tank: { hp: 92 * scale, speed: 25 + game.wave * .35, radius: 4, gold: 22, damage: 13, color:'#cf8cff' },
    splitter: { hp: 58 * scale, speed: 42 + game.wave * .6, radius: 3, gold: 18, damage: 8, color:'#75d16b' },
    boss: { hp: 420 * scale, speed: 20 + game.wave * .25, radius: 7, gold: 90, damage: 22, color:'#ffd36b' },
  }[type];

  game.enemies.push({
    type,
    x: spawn.x,
    y: spawn.y,
    vx: 0,
    vy: 0,
    hp: stats.hp,
    maxHp: stats.hp,
    speed: stats.speed,
    baseSpeed: stats.speed,
    radius: stats.radius,
    gold: stats.gold,
    damage: stats.damage,
    color: stats.color,
    burnUntil: 0,
    burnDps: 0,
    slowUntil: 0,
    slowFactor: 1,
    attackCooldown: 0,
    targetPlaceable: null,
    poisonStacks: [],
    focusedStacks: 0,
    sniperChecked: false,
  });
}

function update(dt, t) {
  if (!game || !game.running || paused || inMenu) return;

  if (!game.waveActive && game.nextWaveAt && t >= game.nextWaveAt) {
    game.nextWaveAt = 0;
    startWave();
    return;
  }

  if (game.waveActive) {
    game.spawnTimer -= dt;
    if (game.enemiesToSpawn > 0 && game.spawnTimer <= 0) {
      spawnEnemy();
      game.enemiesToSpawn--;
      game.spawnTimer = game.spawnInterval;
    }
    if (game.enemiesToSpawn <= 0 && game.enemies.length === 0) {
      game.waveActive = false;
      let reward = 40 + game.wave * 15;
      const hotelIncome = game.placeables.filter(p => p.kind === 'hotel' && p.hp > 0).length * 12;
      reward += hotelIncome;
      const taxBuildings = game.placeables.filter(p => p.kind === 'tax' && p.hp > 0).length;
      reward += (game.levels.tax_office || 0) * 18 + taxBuildings * (25 + (game.levels.tax_office || 0) * 8);
      if ((game.levels.interest_banking || 0) > 0) {
        reward += Math.min(220 + game.levels.interest_banking * 35, Math.floor(game.gold * (.025 + game.levels.interest_banking * .008)));
      }
      if ((game.levels.wave_momentum || 0) > 0 && game.waveCastleDamage <= 0) {
        reward += 35 + game.wave * (4 + game.levels.wave_momentum * 2);
      }
      if ((game.levels.perfect_defence || 0) > 0 && !game.wavePlaceableDestroyed) {
        const shardBonus = 1 + Math.floor((game.levels.perfect_defence || 0) / 3);
        game.shardsEarnedThisRun += shardBonus;
        addFloatText(`+${shardBonus} shards`, game.castle.x, game.castle.y - 88, '#cf8cff');
      }
      for (const p of game.placeables) {
        if (p.kind === 'turret' && p.hp > 0 && (game.levels.auto_repair_frame || 0) > 0) {
          p.hp = Math.min(p.maxHp, p.hp + 10 + game.levels.auto_repair_frame * 8);
        }
      }
      game.workerDeathsThisWave = 0;
      processOreAndSmithing();
      game.gold += reward;
      game.shardsEarnedThisRun += Math.max(1, Math.floor(game.wave / 3));
      game.nextWaveAt = t + 2000;
      showToast(`Wave cleared +${reward} gold - next wave in 2s`);
    }
  }

  updateHeroes(dt, t);
  updateEnemies(dt, t);
  updateCastleShooting(t);
  updateTurrets(t);
  updateBullets(dt, t);
  updatePlaceables(dt, t);
  updateWorkers(dt);
  updatePopulationDots(dt);
  updateZones(dt, t);
  updateOrbitals(dt, t);
  updateParticles(dt);
  updateFloatTexts(dt);
  updateStats();
}

function rollRarity(source = 'drop') {
  const quality = game ? ((game.levels.blacksmith_quality || 0) + (game.levels.master_smithing || 0) * 2) : 0;
  return weightedPick(RARITIES, r => {
    let w = r.weight;
    if (quality > 0) {
      if (['rare','super_rare','legendary','godly'].includes(r.id)) w *= 1 + quality * .12;
      if (r.id === 'common') w *= Math.max(.35, 1 - quality * .055);
    }
    if (source === 'market' && ['rare','super_rare','legendary','godly'].includes(r.id)) w *= 1.18;
    if (source === 'drop' && ['legendary','godly'].includes(r.id)) w *= .55;
    return w;
  });
}

function makeEquipment(source = 'drop') {
  const base = EQUIPMENT_BASES[Math.floor(Math.random() * EQUIPMENT_BASES.length)];
  const rarity = rollRarity(source);
  const smithLvl = game ? (game.levels.blacksmith_quality || 0) : 0;
  const level = Math.max(1, Math.floor(1 + Math.random() * (3 + Math.floor((game?.wave || 1) / 3) + smithLvl)));
  const levelMult = 1 + (level - 1) * .13;
  const mult = rarity.mult * levelMult;
  const attrs = [];
  const attrPool = [...EQUIPMENT_ATTRIBUTES];
  let rolls = rarity.maxAttrs;
  for (let i = 0; i < rolls; i++) {
    if (Math.random() < rarity.attrChance * (1 + Math.min(.35, level * .025))) {
      const picked = attrPool.splice(Math.floor(Math.random() * attrPool.length), 1)[0];
      if (picked) attrs.push(picked.id);
    }
  }
  const item = {
    uid: `eq_${save.nextEquipmentId++}`,
    baseId: base.id,
    name: `${rarity.name} ${base.name}`,
    slot: base.slot,
    rarity: rarity.id,
    level,
    damage: base.slot === 'weapon' ? Math.round(base.baseDamage * mult) : 0,
    defence: base.slot === 'armor' ? +(base.baseDefence * mult).toFixed(3) : 0,
    health: base.slot === 'armor' ? Math.round(base.baseHealth * mult) : 0,
    speedMod: base.speedMod || 1,
    rangeBonus: base.rangeBonus || 0,
    attributes: attrs,
    value: Math.floor((base.slot === 'weapon' ? 90 : 110) * rarity.mult * levelMult * (1 + attrs.length * .22)),
    equippedTo: null,
  };
  saveGame();
  return item;
}

function equipmentSummary(item) {
  if (!item) return '';
  const rarity = rarityById(item.rarity);
  const attrs = item.attributes?.length ? item.attributes.map(a => EQUIPMENT_ATTRIBUTES.find(x => x.id === a)?.name || a).join(', ') : 'No attributes';
  const main = item.slot === 'weapon'
    ? `Damage +${item.damage}, Speed x${item.speedMod.toFixed(2)}${item.rangeBonus ? `, Range +${item.rangeBonus}` : ''}`
    : `Defence +${Math.round(item.defence * 100)}%, Health +${item.health}`;
  return `<span class="${rarity.className}"><b>${item.name}</b></span> Lv ${item.level}<br><span class="tiny">${main}<br>${attrs}<br>Value ${item.value}g - Sell ${Math.max(1, Math.floor(item.value / 10))}g</span>`;
}

function getEquippedItem(heroId, slot) {
  if (!game || !game.heroEquipment[heroId]) return null;
  const uid = game.heroEquipment[heroId][slot];
  return game.equipment.find(i => i.uid === uid) || null;
}

function equipItemToHero(uid, heroId) {
  if (!game || !game.running) return;
  const hasBarracks = game.placeables.some(p => p.kind === 'barracks' && p.hp > 0);
  if (!hasBarracks) return showToast('Build a Hero Barracks before equipping items');
  const item = game.equipment.find(i => i.uid === uid);
  if (!item) return;
  if (!hasUnlock(HEROES.find(h => h.id === heroId)?.unlock)) return;
  if (!game.heroEquipment[heroId]) game.heroEquipment[heroId] = {};
  const oldUid = game.heroEquipment[heroId][item.slot];
  if (oldUid) {
    const old = game.equipment.find(i => i.uid === oldUid);
    if (old) old.equippedTo = null;
  }
  item.equippedTo = heroId;
  game.heroEquipment[heroId][item.slot] = item.uid;
  applyEquipmentToLiveHero(heroId);
  renderMenuData();
  showToast(`${item.name} equipped`);
}

function unequipHeroItem(heroId, slot) {
  if (!game || !game.heroEquipment[heroId]) return;
  const uid = game.heroEquipment[heroId][slot];
  const item = game.equipment.find(i => i.uid === uid);
  if (item) item.equippedTo = null;
  delete game.heroEquipment[heroId][slot];
  applyEquipmentToLiveHero(heroId);
  renderMenuData();
}

function loseHeroEquipment(heroId) {
  if (!game || !game.heroEquipment[heroId]) return;
  const lost = Object.values(game.heroEquipment[heroId]).filter(Boolean);
  if (!lost.length) return;
  game.equipment = game.equipment.filter(item => !lost.includes(item.uid));
  delete game.heroEquipment[heroId];
  showToast('A defeated hero lost equipped gear forever');
  renderMenuData();
}

function applyEquipmentToLiveHero(heroId) {
  const h = game?.heroes.find(hero => hero.id === heroId && hero.hp > 0);
  const def = HEROES.find(hero => hero.id === heroId);
  if (!h || !def) return;
  const stats = heroComputedStats(def);
  const hpPct = h.maxHp > 0 ? h.hp / h.maxHp : 1;
  h.maxHp = stats.maxHp;
  h.hp = Math.max(1, Math.min(h.maxHp, h.maxHp * hpPct));
  h.defence = stats.defence;
  h.damage = stats.damage;
  h.range = stats.range;
  h.fireDelay = stats.fireDelay;
  h.crit = stats.crit;
}

function itemHas(heroId, attr) {
  const weapon = getEquippedItem(heroId, 'weapon');
  const armor = getEquippedItem(heroId, 'armor');
  return !![weapon, armor].filter(Boolean).find(item => item.attributes?.includes(attr));
}

function applyEquipmentAttributes(heroId, target, t) {
  if (!heroId || !target || target.hp <= 0) return;
  if (itemHas(heroId, 'freeze')) {
    target.slowUntil = Math.max(target.slowUntil || 0, t + 900);
    target.slowFactor = Math.min(target.slowFactor || 1, .42);
  }
  if (itemHas(heroId, 'poison')) applyPoison(target, t, 3.5, 2600);
  if (itemHas(heroId, 'flame')) applyBurn(target, t, 4.2, 2300);
  if (itemHas(heroId, 'bleed')) applyPoison(target, t, 2.2, 1800);
  if (itemHas(heroId, 'coins') && Math.random() < .18) {
    const bonus = 2 + Math.floor((game.wave || 1) / 2);
    game.gold += bonus;
    addFloatText(`+${bonus}g`, target.x, target.y - 18, '#ffd66b');
  }
  if (itemHas(heroId, 'healing')) {
    const h = game.heroes.find(hero => hero.id === heroId && hero.hp > 0);
    if (h) h.hp = Math.min(h.maxHp, h.hp + 2.2);
  }
}

function activeWorkerSlotsUsed() {
  if (!game) return 0;
  return (game.workers || []).filter(w => !w.done && !w.killed).length;
}

function addDeliveryJob(source, resource, amount) {
  if (!game || !source || amount <= 0) return;
  const civilians = Math.max(0, civilianPopulation());
  if (activeWorkerSlotsUsed() >= civilians) {
    addFloatText('No free civilians', source.x, source.y - 24, '#ff6670');
    return;
  }
  const worker = {
    x:game.castle.x + rand(-8,8), y:game.castle.y + rand(-8,8),
    tx:source.x, ty:source.y,
    from:source, to:game.castle,
    resource, amount,
    phase:'toSource',
    speed:82 + Math.random()*28,
    radius:3.4,
    color:'#ffffff'
  };
  game.workers.push(worker);
}

function nearestWarehouse(x, y) {
  let best = null, bestD = Infinity;
  for (const p of game.placeables) {
    if (p.kind !== 'warehouse' || p.hp <= 0) continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

function addResource(resource, amount) {
  ensureResourceCaps();
  game.resources[resource] = Math.min(game.maxResources[resource] || 999, (game.resources[resource] || 0) + amount);
}

function spendResource(resource, amount) {
  if ((game.resources[resource] || 0) < amount) return false;
  game.resources[resource] -= amount;
  return true;
}

function createSettlementProductionJobs() {
  ensureResourceCaps();
  const eff = recomputeSettlementEfficiency();
  const pop = populationCapacity();
  if (pop > 0) game.resources.food = Math.max(0, (game.resources.food || 0) - Math.ceil(pop * .35));
  for (const p of game.placeables) {
    if (p.hp <= 0) continue;
    if (p.kind === 'logger') addDeliveryJob(p, 'logs', Math.max(1, Math.floor((8 + game.wave) * eff)));
    if (p.kind === 'farm') {
      let food = Math.max(1, Math.floor((10 + (game.levels.better_farms || 0) * 3 + (game.levels.farm_income || 0) * 2) * eff));
      if ((game.levels.golden_crops || 0) > 0 && Math.random() < .08 + game.levels.golden_crops * .035) food *= 3;
      addDeliveryJob(p, 'food', food);
    }
    if (p.kind === 'stone_quarry') addDeliveryJob(p, 'stone', Math.max(1, Math.floor((5 + Math.floor(game.wave/3)) * eff)));
    if (p.kind === 'gem_mine' && game.wave % 3 === 0) addDeliveryJob(p, 'gems', Math.max(1, Math.floor((1 + (game.levels.gem_mine_yield || 0) * .4) * eff)));
    if (p.kind === 'sawmill' && spendResource('logs', 6)) addDeliveryJob(p, 'planks', Math.max(1, Math.floor((4 + Math.floor(game.wave/6)) * eff)));
    if (p.kind === 'masonry_yard' && spendResource('stone', 5)) addDeliveryJob(p, 'bricks', Math.max(1, Math.floor((3 + Math.floor(game.wave/8)) * eff)));
    if (p.kind === 'charcoal_kiln' && spendResource('logs', 5)) addDeliveryJob(p, 'charcoal', Math.max(1, Math.floor(4 * eff)));
    if (p.kind === 'power_plant' && spendResource('charcoal', 3)) addDeliveryJob(p, 'power', Math.max(1, Math.floor(5 * eff)));
    if (p.kind === 'factory' && hasUnlock('factory')) {
      const bonus = 1 + (game.levels.assembly_lines || 0) * .15;
      if (spendResource('logs', 5) && spendResource('stone', 3)) addDeliveryJob(p, 'goods', Math.max(1, Math.floor(3 * eff * bonus)));
      if (spendResource('bricks', 3)) addDeliveryJob(p, 'expensive_goods', Math.max(1, Math.floor(2 * eff * bonus)));
      if (spendResource('gems', 1) && spendResource('bricks', 2)) addDeliveryJob(p, 'luxury_goods', Math.max(1, Math.floor(1 * eff * bonus)));
    }
  }
}

function killWorker(w, killer) {
  if (!w || w.killed) return;
  w.killed = true;
  w.done = true;
  game.workerDeathsThisWave = (game.workerDeathsThisWave || 0) + 1;
  game.populationDeaths = (game.populationDeaths || 0) + 1;
  addParticles(w.x, w.y, '#ffffff', 8);
  addFloatText('civilian killed', w.x, w.y - 12, '#ff6670');
  if (killer) killer.slowUntil = Math.max(killer.slowUntil || 0, now() + 120);
}

function updateWorkers(dt) {
  if (!game) return;
  for (const w of game.workers) {
    if (game.waveActive) {
      for (const e of game.enemies) {
        if (e.hp > 0 && Math.hypot(e.x - w.x, e.y - w.y) < e.radius + (w.radius || 3)) {
          killWorker(w, e);
          break;
        }
      }
      if (w.done) continue;
    }
    const dx = w.tx - w.x, dy = w.ty - w.y;
    const d = Math.hypot(dx, dy) || 1;
    const move = w.speed * dt / 1000;
    if (d <= move + 2) {
      w.x = w.tx; w.y = w.ty;
      if (w.phase === 'toSource') {
        w.phase = 'toCastle';
        w.tx = game.castle.x; w.ty = game.castle.y;
      } else {
        addResource(w.resource, w.amount);
        addFloatText(`+${w.amount} ${resourceLabel(w.resource)}`, game.castle.x, game.castle.y - 56, '#ffffff');
        w.done = true;
      }
    } else {
      w.x += dx / d * move;
      w.y += dy / d * move;
    }
  }
  game.workers = game.workers.filter(w => !w.done);
}

const RESOURCE_SELL_VALUES = {
  logs:2, planks:5, food:1, stone:3, bricks:9, gems:55, charcoal:4, power:8,
  goods:14, expensive_goods:45, luxury_goods:140
};

function resourceSaleValue(resource, amount) {
  const quality = 1 + (game?.levels?.quality_control || 0) * .12 + (game?.levels?.master_artisans || 0) * .18;
  const value = RESOURCE_SELL_VALUES[resource] || 0;
  return Math.floor((amount || 0) * value * (resource.includes('goods') || resource === 'luxury_goods' || resource === 'expensive_goods' ? quality : 1));
}

function hasActiveEquipmentMarket() {
  return !!(game && game.running && hasUnlock('equipment_market') && game.placeables.some(p => p.kind === 'equipment_market' && p.hp > 0));
}

function canSellResourcesNow() {
  return !!(game && game.running && !inMenu && hasActiveEquipmentMarket());
}

function finishResourceSale(goldValue, label) {
  if (!canSellResourcesNow()) return showToast('Resources can only be sold during the match');
  if (goldValue <= 0) return showToast('No resources to sell');
  game.gold += goldValue;
  showToast(`Sold ${label} for ${goldValue}g`);
  updateStats();
}

function sellGoods() {
  if (!game) return;
  const goods = ['goods','expensive_goods','luxury_goods'];
  let gold = 0;
  for (const id of goods) gold += resourceSaleValue(id, game.resources[id] || 0);
  if (gold <= 0) return showToast('No goods to sell');
  for (const id of goods) game.resources[id] = 0;
  finishResourceSale(gold, 'goods');
}

function sellAllResources() {
  if (!game) return;
  const ids = Object.keys(RESOURCE_SELL_VALUES);
  let gold = 0;
  for (const id of ids) gold += resourceSaleValue(id, game.resources[id] || 0);
  if (gold <= 0) return showToast('No resources to sell');
  for (const id of ids) game.resources[id] = 0;
  finishResourceSale(gold, 'resources');
}

function resourceSellSummary() {
  if (!game) return 'No active resources.';
  const goodsGold = ['goods','expensive_goods','luxury_goods'].reduce((sum, id) => sum + resourceSaleValue(id, game.resources[id] || 0), 0);
  const allGold = Object.keys(RESOURCE_SELL_VALUES).reduce((sum, id) => sum + resourceSaleValue(id, game.resources[id] || 0), 0);
  if (canSellResourcesNow()) return `Goods value: ${goodsGold}g - All resources value: ${allGold}g`;
  return 'Resource selling is only available during the actual match.';
}

function processOreAndSmithing() {
  if (!game) return;
  createSettlementProductionJobs();
  let mined = 0;
  for (const p of game.placeables) {
    if (p.kind === 'mine' && p.hp > 0) {
      mined += 2 + (game.levels.copper_mine_level || 0) + (game.levels.ore_prospecting || 0) * 2;
    }
  }
  const warehouses = game.placeables.filter(p => p.kind === 'warehouse' && p.hp > 0).length;
  game.maxOres = 50 + warehouses * (50 + (game.levels.warehouse_capacity || 0) * 30);
  if (mined > 0) {
    const before = game.ores;
    game.ores = Math.min(game.maxOres, game.ores + mined);
    addFloatText(`+${game.ores - before}/${mined} ore`, game.castle.x, game.castle.y - 118, '#c9855a');
  }
  let minted = 0;
  const mints = game.placeables.filter(p => p.kind === 'gold_mint' && p.hp > 0).length;
  for (let i = 0; i < mints; i++) {
    if (game.ores >= 3) {
      game.ores -= 3;
      const gold = 28 + (game.levels.gold_mint_efficiency || 0) * 11;
      game.gold += gold;
      minted += gold;
    }
  }
  if (minted > 0) addFloatText(`Mint +${minted}g`, game.castle.x, game.castle.y - 132, '#ffd66e');
  const gemMines = game.placeables.filter(p => p.kind === 'gem_mine' && p.hp > 0).length;
  if (gemMines && game.wave > 0) {
    const every = Math.max(2, 4 - Math.floor((game.levels.gem_mine_yield || 0) / 2));
    if (game.wave % every === 0) {
      const shards = gemMines * (1 + Math.floor((game.levels.gem_mine_yield || 0) / 3));
      game.shardsEarnedThisRun += shards;
      addFloatText(`Gem Mine +${shards} shards`, game.castle.x, game.castle.y - 150, '#d99bff');
    }
  }
  let crafted = 0;
  const smiths = game.placeables.filter(p => p.kind === 'blacksmith' && p.hp > 0).length;
  for (let i = 0; i < smiths; i++) {
    if (game.ores >= 5) {
      game.ores -= 5;
      const item = makeEquipment('smith');
      game.equipment.push(item);
      crafted++;
      addFloatText(`Crafted ${item.name}`, game.castle.x, game.castle.y - 140 - crafted * 16, rarityById(item.rarity).color);
    }
  }
  if (crafted > 0) renderMenuData();
}

function maybeDropEquipment(e) {
  if (!game || !hasUnlock('lucky_drops')) return;
  const lvl = game.levels.lucky_drops || 0;
  let chance = .0025 + lvl * .0015 + Math.min(.006, (game.wave || 1) * .00018);
  if (e.type === 'boss') chance += .045;
  if (e.type === 'tank') chance += .006;
  if (Math.random() < chance) {
    const item = makeEquipment('drop');
    game.equipment.push(item);
    addFloatText(`Drop: ${item.name}`, e.x, e.y - 26, rarityById(item.rarity).color);
    renderMenuData();
  }
}

function buyMarketPack() {
  if (!game || !game.running) return;
  const hasMarket = game.placeables.some(p => p.kind === 'equipment_market' && p.hp > 0);
  if (!hasMarket) return showToast('Build an Equipment Market first');
  const cost = Math.max(120, Math.floor((360 + (game.wave || 1) * 22) * Math.pow(.92, game.levels.market_discount || 0)));
  if (game.gold < cost) return showToast('Not enough gold for market equipment');
  game.gold -= cost;
  const pack = [makeEquipment('market'), makeEquipment('market'), makeEquipment('market')];
  game.equipment.push(...pack);
  renderMenuData();
  updateStats();
  showToast(`Bought 3 equipment items for ${cost}g`);
}

function sellEquipment(uid) {
  if (!game) return;
  const item = game.equipment.find(i => i.uid === uid);
  if (!item || item.equippedTo) return showToast('Unequip item before selling');
  const gold = Math.max(1, Math.floor(item.value / 10));
  game.gold += gold;
  game.equipment = game.equipment.filter(i => i.uid !== uid);
  renderMenuData();
  updateStats();
  showToast(`Sold ${item.name} for ${gold}g`);
}

function salvageEquipment(uid) {
  if (!game) return;
  const hasBench = game.placeables.some(p => p.kind === 'salvage_bench' && p.hp > 0);
  if (!hasBench) return showToast('Build a Salvage Bench first');
  const item = game.equipment.find(i => i.uid === uid);
  if (!item || item.equippedTo) return showToast('Unequip item before salvaging');
  const ore = Math.max(1, Math.floor(item.value / 65) + (game.levels.salvage_bench_yield || 0));
  game.maxOres = game.maxOres || 50;
  game.ores = Math.min(game.maxOres, (game.ores || 0) + ore);
  game.equipment = game.equipment.filter(i => i.uid !== uid);
  renderMenuData();
  updateStats();
  showToast(`Salvaged ${item.name} for ${ore} ore`);
}

function bankEquipment(uid) {
  if (!game) return;
  const hasBank = game.placeables.some(p => p.kind === 'equipment_bank' && p.hp > 0);
  if (!hasBank) return showToast('Build an Equipment Bank first');
  if (save.bankedEquipment) return showToast('Only one item can be banked for the next run');
  const item = game.equipment.find(i => i.uid === uid);
  if (!item || item.equippedTo) return showToast('Unequip item before banking it');
  save.bankedEquipment = { ...item, equippedTo: null };
  game.equipment = game.equipment.filter(i => i.uid !== uid);
  saveGame();
  renderMenuData();
  showToast(`${item.name} banked for next run`);
}

function heroLevels(heroId) {
  if (!save.heroLevels[heroId]) save.heroLevels[heroId] = { damage:0, health:0, defence:0, speed:0, crit:0, respawn:0 };
  return save.heroLevels[heroId];
}

function heroComputedStats(def) {
  const lvl = heroLevels(def.id);
  const weapon = getEquippedItem(def.id, 'weapon');
  const armor = getEquippedItem(def.id, 'armor');
  const itemCrit = (itemHas(def.id, 'crit_chance') ? .10 : 0);
  const weaponDamage = weapon ? weapon.damage : 0;
  const armorHealth = armor ? armor.health : 0;
  const armorDefence = armor ? armor.defence : 0;
  const speedMod = (weapon?.speedMod || 1) * (armor?.speedMod || 1);
  return {
    maxHp: def.hp * (1 + (lvl.health || 0) * .20) + armorHealth,
    defence: clamp(def.defence + (lvl.defence || 0) * .04 + armorDefence, 0, .88),
    damage: def.damage * (1 + (lvl.damage || 0) * .15) + weaponDamage,
    range: def.range + (weapon?.rangeBonus || 0),
    fireDelay: Math.max(120, def.fireDelay * Math.pow(.92, lvl.speed || 0) * speedMod),
    speed: def.speed,
    crit: clamp(def.crit + (lvl.crit || 0) * .03 + itemCrit, 0, .82),
    area: def.area || 0,
  };
}

function heroSpawnPoint() {
  const barracks = game.placeables.find(p => p.kind === 'barracks' && p.hp > 0);
  if (barracks) return { x:barracks.x + rand(-24,24), y:barracks.y + rand(-24,24) };
  return { x:rand(-54,54), y:rand(-54,54) };
}

function spawnHero(heroId) {
  const def = HEROES.find(h => h.id === heroId);
  if (!def || !hasUnlock(def.unlock)) return;
  if (game.heroes.some(h => h.id === heroId && h.hp > 0)) return;
  const stats = heroComputedStats(def);
  const pt = heroSpawnPoint();
  game.heroes.push({
    id:def.id,
    name:def.name,
    color:def.color,
    x:pt.x,
    y:pt.y,
    radius:10,
    hp:stats.maxHp,
    maxHp:stats.maxHp,
    defence:stats.defence,
    damage:stats.damage,
    range:stats.range,
    fireDelay:stats.fireDelay,
    speed:stats.speed,
    crit:stats.crit,
    area:stats.area,
    summon:!!def.summon,
    lastShot:0,
    lastSummon:0,
    dead:false,
  });
}

function spawnAllHeroes() {
  if (!game) return;
  for (const h of HEROES) if (hasUnlock(h.unlock)) spawnHero(h.id);
}

function heroRespawnWave(heroId) {
  const lvl = heroLevels(heroId).respawn || 0;
  return Math.max(6, 20 - lvl * 2);
}

function scheduleHeroRespawn(heroId, reasonText = 'down') {
  if (!game || game.heroRespawns[heroId]) return;
  game.heroRespawns[heroId] = game.wave + heroRespawnWave(heroId);
  const def = HEROES.find(h => h.id === heroId);
  if (def) addFloatText(`${def.name} ${reasonText} - returns wave ${game.heroRespawns[heroId]}`, game.castle.x, game.castle.y - 120, '#ff6670');
}

function respawnMissingHeroes() {
  if (!game) return;
  for (const h of HEROES) {
    if (!hasUnlock(h.unlock)) continue;
    const alive = game.heroes.some(u => u.id === h.id && u.hp > 0);
    if (!alive && game.heroRespawns[h.id] && game.wave >= game.heroRespawns[h.id]) {
      spawnHero(h.id);
      delete game.heroRespawns[h.id];
      showToast(`${h.name} has returned`);
    }
  }
}

function nearestShelter(x, y, range) {
  let best = null, bestD = Infinity;
  for (const p of game.placeables) {
    if (p.kind !== 'shelter' || p.hp <= 0) continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < range && d < bestD) { best = p; bestD = d; }
  }
  return best;
}

function updateHeroes(dt, t) {
  respawnMissingHeroes();
  for (const heroId of Object.keys(game.shelteredHeroes)) {
    if (t >= game.shelteredHeroes[heroId] && !game.heroes.some(h => h.id === heroId && h.hp > 0)) {
      spawnHero(heroId);
      delete game.shelteredHeroes[heroId];
      const hero = game.heroes.find(h => h.id === heroId && h.hp > 0);
      if (hero) hero.hp = Math.max(1, hero.maxHp * (.55 + Math.min(.3, (game.levels.emergency_shelter_care || 0) * .05)));
    }
  }

  for (const h of game.heroes) {
    if (h.hp <= 0) {
      scheduleHeroRespawn(h.id, 'down');
      loseHeroEquipment(h.id);
      continue;
    }
    const shelter = nearestShelter(h.x, h.y, 170);
    const lowHpPct = h.hp / h.maxHp;
    if (shelter && lowHpPct < .18 && !game.shelteredHeroes[h.id]) {
      game.shelteredHeroes[h.id] = t + Math.max(3500, 9000 - (game.levels.emergency_shelter_care || 0) * 900);
      h.hp = 0;
      addFloatText(`${h.name} retreated`, shelter.x, shelter.y - 26, '#62ef9d');
      continue;
    }
    if (h.summon && t - h.lastSummon > 3600) {
      const active = game.defenders.filter(d => d.hp > 0).length;
      if (active < 10) {
        game.defenders.push({
          x:h.x + rand(-16,16), y:h.y + rand(-16,16), radius:6,
          hp:26, maxHp:26, defence:.05, damage:3.2, range:24,
          fireDelay:850, speed:62, lastShot:0, color:'#b78cff'
        });
        h.lastSummon = t;
        addFloatText('Defender', h.x, h.y - 24, '#cf8cff');
      }
    }
    const target = nearestEnemy(h.x, h.y, 520) || nearestEnemy(h.x, h.y, 99999);
    if (!target) continue;
    const dx = target.x - h.x, dy = target.y - h.y;
    const d = Math.hypot(dx, dy) || 1;
    const holdRange = Math.max(28, Math.min(h.range * .82, h.range - 8));
    if (d > holdRange) {
      h.x += dx / d * h.speed * dt / 1000;
      h.y += dy / d * h.speed * dt / 1000;
    }
    const drumMult = heroDrumMultiplier(h.x, h.y);
    if (d <= h.range && t - h.lastShot >= h.fireDelay * drumMult) {
      let dmg = h.damage;
      if (Math.random() < h.crit) dmg *= 2.1;
      if (h.range > 45) fireBullet(h.x, h.y, target, dmg, `hero_${h.id}`, { heroId:h.id });
      else {
        damageEnemy(target, dmg, null, true);
        applyEquipmentAttributes(h.id, target, t);
      }
      if (itemHas(h.id, 'double_attack') && Math.random() < .22) {
        if (h.range > 45) fireBullet(h.x, h.y, target, dmg * .75, `hero_${h.id}`, { heroId:h.id });
        else damageEnemy(target, dmg * .75, null, true);
      }
      if (h.area && d <= h.range) splash(target.x, target.y, h.area, dmg * .58, target);
      h.lastShot = t;
    }
  }

  for (const dfn of game.defenders) {
    if (dfn.hp <= 0) continue;
    const target = nearestEnemy(dfn.x, dfn.y, 360);
    if (!target) continue;
    const dx = target.x - dfn.x, dy = target.y - dfn.y;
    const distTo = Math.hypot(dx, dy) || 1;
    if (distTo > dfn.range) {
      dfn.x += dx / distTo * dfn.speed * dt / 1000;
      dfn.y += dy / distTo * dfn.speed * dt / 1000;
    } else if (t - dfn.lastShot >= dfn.fireDelay * heroDrumMultiplier(dfn.x, dfn.y)) {
      damageEnemy(target, dfn.damage, null, true);
      dfn.lastShot = t;
    }
  }

  game.heroes = game.heroes.filter(h => h.hp > 0);
  game.defenders = game.defenders.filter(d => d.hp > 0);
}

function heroDrumMultiplier(x, y) {
  let mult = 1;
  for (const p of game.placeables) {
    if (p.kind === 'war_drum' && p.hp > 0 && Math.hypot(p.x - x, p.y - y) < 155) {
      mult = Math.min(mult, Math.max(.45, .82 - (game.levels.war_drum_rhythm || 0) * .045));
    }
  }
  return mult;
}

function nearestFriendlyUnit(x, y, range) {
  let best = null, bestD = Infinity;
  const pool = [...game.heroes, ...game.defenders].filter(u => u.hp > 0);
  for (const u of pool) {
    const d = Math.hypot(u.x - x, u.y - y);
    if (d < range && d < bestD) { bestD = d; best = u; }
  }
  return best;
}

function updateEnemies(dt, t) {
  for (const e of game.enemies) {
    if (t < e.burnUntil) {
      damageEnemy(e, e.burnDps * dt / 1000, null, false);
      const wildfireLvl = game.levels.wildfire_spread || 0;
      if (wildfireLvl > 0 && Math.random() < (.000035 + wildfireLvl * .000018) * dt) {
        const near = game.enemies.find(o => o !== e && o.hp > 0 && Math.hypot(o.x - e.x, o.y - e.y) < 70);
        if (near) applyBurn(near, t, e.burnDps * .65, 1200 + wildfireLvl * 250);
      }
    }
    if (e.poisonStacks && e.poisonStacks.length) {
      e.poisonStacks = e.poisonStacks.filter(p => t < p.until);
      const poisonDps = e.poisonStacks.reduce((sum, p) => sum + p.dps, 0);
      if (poisonDps > 0) damageEnemy(e, poisonDps * dt / 1000, null, false);
    }

    const tar = game.tarZones.find(z => Math.hypot(e.x - z.x, e.y - z.y) < z.radius);
    const moat = game.placeables.find(p => p.kind === 'moat' && p.hp > 0 && Math.hypot(e.x - p.x, e.y - p.y) < p.radius + e.radius);
    const tarFactor = tar ? .45 : 1;
    const moatFactor = moat ? Math.max(.32, .72 - (game.levels.moat_slow || 0) * .06) : 1;
    const slowFactor = t < e.slowUntil ? e.slowFactor : 1;
    const speed = e.baseSpeed * slowFactor * tarFactor * moatFactor;

    let target = game.castle;
    e.targetPlaceable = null;
    let nearestBlock = null;
    let nearestD = Infinity;
    for (const p of game.placeables) {
      if (p.hp <= 0) continue;
      const dToPath = distancePointToSegment(p, e, game.castle);
      const dEnemy = Math.hypot(p.x - e.x, p.y - e.y);
      const trapStealth = p.kind === 'trap' ? Math.max(.35, 1 - (game.levels.hidden_traps || 0) * .09) : 1;
      const targetableRadius = p.radius * trapStealth;
      if ((p.blocks && dToPath < targetableRadius + e.radius + 10 && dEnemy < nearestD) || dEnemy < targetableRadius + e.radius + 3) {
        nearestBlock = p;
        nearestD = dEnemy;
      }
    }
    const heroTarget = nearestFriendlyUnit(e.x, e.y, 88);
    if (heroTarget) {
      target = heroTarget;
    } else if (nearestBlock) {
      target = nearestBlock;
      e.targetPlaceable = nearestBlock;
    }

    const dx = target.x - e.x;
    const dy = target.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    const hitRange = (target.radius || game.castle.radius) + e.radius;
    if (d > hitRange) {
      e.x += (dx / d) * speed * dt / 1000;
      e.y += (dy / d) * speed * dt / 1000;
    } else {
      e.attackCooldown -= dt;
      if (e.attackCooldown <= 0) {
        if (target === game.castle) {
          game.castle.hp -= e.damage;
          game.waveCastleDamage += e.damage;
          if ((game.levels.blood_price || 0) > 0) {
            const bloodGold = Math.max(1, Math.floor(e.damage * (.35 + game.levels.blood_price * .12)));
            game.gold += bloodGold;
            addFloatText(`+${bloodGold}g`, game.castle.x, game.castle.y - 68, '#ffd36b');
          }
          addFloatText(`-${Math.ceil(e.damage)}`, game.castle.x, game.castle.y - 50, '#ff6670');
          if (game.castle.hp <= 0) endRun();
        } else {
          let buildingDamage = e.damage;
          if (target.defence) buildingDamage *= Math.max(.18, 1 - target.defence);
          if (target.kind === 'turret' && (game.levels.fortified_turrets || 0) > 0) {
            buildingDamage *= Math.max(.35, 1 - game.levels.fortified_turrets * .08);
          }
          if (target.shield && (!target.shieldUntil || t < target.shieldUntil)) {
            const absorbed = Math.min(target.shield, buildingDamage);
            target.shield -= absorbed;
            buildingDamage -= absorbed;
            if (absorbed > 0) addFloatText(`-${Math.ceil(absorbed)} shield`, target.x, target.y - 32, '#8fd3ff');
          }
          if (buildingDamage > 0) target.hp -= buildingDamage;
          if (target.kind === 'thorn_hedge') {
            damageEnemy(e, 4 + (game.levels.thorn_hedge_thorns || 0) * 3, null, true);
          }
          addFloatText(`-${Math.ceil(buildingDamage)}`, target.x, target.y - 20, '#ff6670');
        }
        e.attackCooldown = 650;
      }
    }
  }
  game.enemies = game.enemies.filter(e => e.hp > 0);
}

function distancePointToSegment(p, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y;
  const wx = p.x - a.x, wy = p.y - a.y;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(p.x - b.x, p.y - b.y);
  const t = c1 / c2;
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
}

function effectiveCastleRange() {
  let r = game.castle.range;
  for (const p of game.placeables) {
    if (p.kind === 'watch_tower' && p.hp > 0 && Math.hypot(p.x - game.castle.x, p.y - game.castle.y) < 220) r += 28 + (game.levels.watch_tower_optics || 0) * 12;
  }
  return r;
}

function updateCastleShooting(t) {
  const c = game.castle;
  let effectiveDelay = c.fireDelay;
  if ((game.levels.kill_streak || 0) > 0 && t < game.killStreakUntil) {
    effectiveDelay *= Math.max(.45, 1 - Math.min(.45, game.killStreak * (.018 + game.levels.kill_streak * .006)));
  }
  if ((game.levels.battle_rhythm || 0) > 0 && game.waveActive && game.waveStartedAt) {
    const rhythm = Math.min(.35, ((t - game.waveStartedAt) / 10000) * (.015 + game.levels.battle_rhythm * .006));
    effectiveDelay *= 1 - rhythm;
  }
  if (t - c.lastShot < effectiveDelay) return;

  let target = nearestEnemy(c.x, c.y, effectiveCastleRange());
  if (!target && (game.levels.satellite_targeting || 0) > 0) {
    const chance = .05 + (game.levels.satellite_targeting || 0) * .035;
    if (Math.random() < chance) target = nearestEnemy(c.x, c.y, 99999);
  }
  if (!target) return;
  fireBullet(c.x, c.y, target, c.damage, 'castle');
  c.lastShot = t;

  const chainChance = (game.levels.chain_trigger || 0) * .055;
  if (Math.random() < chainChance) {
    setTimeout(() => {
      if (!game || !game.running) return;
      const t2 = nearestEnemy(c.x, c.y, c.range + 40);
      if (t2) fireBullet(c.x, c.y, t2, c.damage * .65, 'chainTrigger');
    }, 70);
  }
}

function updateTurrets(t) {
  for (const p of game.placeables) {
    if (p.kind !== 'turret' || p.hp <= 0) continue;
    const cfg = turretStats(p.turretType, p);
    if (t - p.lastShot < cfg.delay) continue;
    const target = nearestEnemy(p.x, p.y, cfg.range);
    if (!target) continue;
    fireBullet(p.x, p.y, target, cfg.damage, p.turretType);
    p.lastShot = t;
  }
}

function turretStats(type, placed) {
  let perm = 1 + save.permanent.turretPower * .06;
  const beaconBoostAt = (x, y) => {
    let boost = 1;
    for (const p of game.placeables) {
      if (p.kind === 'support' && p.supportType === 'damage' && p.hp > 0 && Math.hypot(p.x - x, p.y - y) < 170) {
        boost += .12 + (game.levels.command_beacon_power || 0) * .045;
      }
    }
    return boost;
  };
  if (placed) perm *= beaconBoostAt(placed.x, placed.y);
  perm *= 1 + (game.levels.turret_ammunition || 0) * .08;
  let rangeBonus = (game.levels.turret_optics || 0) * 15;
  if (placed) {
    for (const p of game.placeables) {
      if (p.kind === 'watch_tower' && p.hp > 0 && Math.hypot(p.x - placed.x, p.y - placed.y) < 180) rangeBonus += 30 + (game.levels.watch_tower_optics || 0) * 12;
    }
  }
  const speedMult = Math.pow(.93, game.levels.turret_grease || 0);
  let emergencyMult = 1;
  if (placed && (game.levels.emergency_reload || 0) > 0) {
    const closeEnemy = nearestEnemy(placed.x, placed.y, 75);
    if (closeEnemy) emergencyMult = Math.max(.55, 1 - game.levels.emergency_reload * .07);
  }
  if (type === 'ice') return {
    range: 155 + rangeBonus,
    damage: (5 + (game.levels.ice_turret_damage || 0) * 2.2) * perm,
    delay: Math.max(160, 900 * Math.pow(.9, game.levels.ice_turret_speed || 0) * speedMult * emergencyMult),
  };
  if (type === 'cannon') return {
    range: 180 + rangeBonus,
    damage: (28 + (game.levels.cannon_turret_damage || 0) * 8) * perm,
    delay: Math.max(420, 1850 * Math.pow(.9, game.levels.cannon_turret_speed || 0) * speedMult * emergencyMult),
  };
  return {
    range: 150 + rangeBonus,
    damage: (4 + (game.levels.minigun_turret_damage || 0) * 1.8) * perm,
    delay: Math.max(45, 260 * Math.pow(.88, game.levels.minigun_turret_speed || 0) * speedMult * emergencyMult),
  };
}

function fireBullet(x, y, target, damage, source, meta = {}) {
  game.bullets.push({ x, y, target, damage, source, meta, speed: source === 'cannon' ? 360 : 560, radius: source === 'cannon' ? 6 : 4 });
}

function updateBullets(dt, t) {
  for (const b of game.bullets) {
    if (!b.target || b.target.hp <= 0) { b.dead = true; continue; }
    const dx = b.target.x - b.x;
    const dy = b.target.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    const move = b.speed * dt / 1000;
    if (d <= move + b.target.radius) {
      b.x = b.target.x;
      b.y = b.target.y;
      onBulletHit(b, b.target, t);
      if (b.nextTarget && b.pierceRemaining > 0) {
        b.target = b.nextTarget;
        b.nextTarget = null;
      } else {
        b.dead = true;
      }
    } else {
      b.x += dx / d * move;
      b.y += dy / d * move;
    }
  }
  game.bullets = game.bullets.filter(b => !b.dead);
}

function onBulletHit(b, e, t) {
  let dmg = b.damage;
  if (b.source === 'castle' || b.source === 'chainTrigger') e.castleMarkedUntil = t + 2400;
  if (b.source !== 'castle' && b.source !== 'chainTrigger' && (game.levels.target_sync || 0) > 0 && e.castleMarkedUntil && t < e.castleMarkedUntil) {
    dmg *= 1 + (game.levels.target_sync || 0) * .08;
  }

  const focusedLvl = game.levels.focused_fire || 0;
  if (focusedLvl > 0 && Math.random() < .18 + focusedLvl * .045) {
    e.focusedStacks = Math.min(12, (e.focusedStacks || 0) + 1);
    dmg *= 1 + e.focusedStacks * (.045 + focusedLvl * .01);
  }

  const sniperLvl = game.levels.sniper_calibration || 0;
  if (sniperLvl > 0 && !e.sniperChecked) {
    e.sniperChecked = true;
    if (Math.random() < .15 + sniperLvl * .045) dmg *= 1.7 + sniperLvl * .18;
  }

  if ((game.levels.execution_rounds || 0) > 0 && e.hp / e.maxHp < .25) {
    dmg *= 1 + (game.levels.execution_rounds || 0) * .18;
  }
  if ((game.levels.corrosive_venom || 0) > 0 && e.poisonStacks && e.poisonStacks.length) {
    dmg *= 1 + (game.levels.corrosive_venom || 0) * .07;
  }
  damageEnemy(e, dmg, b, true);
  if (b.meta?.heroId) applyEquipmentAttributes(b.meta.heroId, e, t);

  if (b.source === 'hero_mage') splash(e.x, e.y, 52, dmg * .55, e);

  const explosiveLvl = game.levels.explosive_tips || 0;
  if (explosiveLvl > 0 && Math.random() < .08 + explosiveLvl * .035) splash(e.x, e.y, 30 + explosiveLvl * 9, dmg * (.22 + explosiveLvl * .035), e);

  const poisonLvl = game.levels.poison_rounds || 0;
  if (poisonLvl > 0 && Math.random() < .16 + poisonLvl * .04) {
    applyPoison(e, t, 2.8 + poisonLvl * 1.1, 2600 + (game.levels.lingering_toxins || 0) * 650);
    if ((game.levels.acid_splash || 0) > 0) splash(e.x, e.y, 26 + game.levels.acid_splash * 5, 4 + game.levels.acid_splash * 2.5, e);
  }

  const ricochetLvl = game.levels.ricochet_rounds || 0;
  if (ricochetLvl > 0 && Math.random() < .10 + ricochetLvl * .04) {
    const ric = nearestEnemyExcept(e.x, e.y, 130 + ricochetLvl * 12, e);
    if (ric) fireBullet(e.x, e.y, ric, dmg * .48, 'ricochet');
  }

  const pierceLvl = game.levels.deep_piercing || 0;
  if (pierceLvl > 0 && Math.random() < .08 + pierceLvl * .035) {
    b.pierceRemaining = b.pierceRemaining || Math.min(1 + Math.floor(pierceLvl / 3), 4);
    const next = nearestEnemyExcept(e.x, e.y, 110 + pierceLvl * 10, e);
    if (next && b.pierceRemaining > 0) {
      b.pierceRemaining--;
      b.nextTarget = next;
      b.damage = dmg * .65;
    }
  }

  if (b.source === 'ice') {
    e.slowUntil = t + 1200;
    e.slowFactor = .55;
  }
  if (b.source === 'cannon') splash(e.x, e.y, 55, dmg * .45, e);

  const burnLvl = game.levels.burning_rounds || 0;
  if (burnLvl > 0 && Math.random() < .18 + burnLvl * .04) {
    const heroBoost = save.selectedHero === 'pyromancer' ? 1.35 : 1;
    const flameBoost = 1 + (game.levels.hotter_flames || 0) * .18;
    const burnDuration = 2200 + burnLvl * 300 + (game.levels.long_burn || 0) * 650;
    applyBurn(e, t, (3 + burnLvl * 1.5) * heroBoost * flameBoost, burnDuration);
  }

  const cripChanceLvl = game.levels.crippling_chance || 0;
  if (cripChanceLvl > 0 && Math.random() < .08 + cripChanceLvl * .045) {
    const lengthLvl = game.levels.crippling_length || 0;
    e.slowUntil = t + 1200 + lengthLvl * 550;
    e.slowFactor = .48;
  }

  const tarChanceLvl = game.levels.sticky_tar_chance || 0;
  if (tarChanceLvl > 0 && Math.random() < .045 + tarChanceLvl * .035) {
    const len = 2500 + (game.levels.sticky_tar_length || 0) * 100;
    game.tarZones.push({ x:e.x, y:e.y, radius:44, until:t + len });
  }

  const riftLvl = game.levels.reality_rift || 0;
  if (riftLvl > 0 && Math.random() < .035 + riftLvl * .025) {
    const d = Math.hypot(e.x, e.y) || 1;
    e.x += e.x / d * (70 + riftLvl * 18);
    e.y += e.y / d * (70 + riftLvl * 18);
    addParticles(e.x, e.y, '#cf8cff', 12);
  }

  const splashLvl = game.levels.splash_damage || 0;
  if (splashLvl > 0 && b.source !== 'cannon') splash(e.x, e.y, 35 + splashLvl * 7, dmg * (.18 + splashLvl * .035), e);

  const coneLvl = game.levels.cone_blast || 0;
  if (coneLvl > 0 && (b.source === 'castle' || b.source === 'chainTrigger')) coneBlast(b.x, b.y, e, dmg * (.16 + coneLvl * .04));

  const lightningLvl = game.levels.lightning_arc || 0;
  if (lightningLvl > 0 && Math.random() < .12 + lightningLvl * .035) lightningArc(e, dmg * .42, 2 + Math.floor(lightningLvl / 2));
}

function damageEnemy(e, amount, source, canKill) {
  if (!e || e.hp <= 0) return;
  const beforePct = e.hp / e.maxHp;
  e.hp -= amount;
  if (e.hp <= 0) e.hpBeforeKillPct = beforePct;
  if (amount > 2) addFloatText(Math.ceil(amount), e.x, e.y - e.radius - 6, '#e9f3ff');
  if (e.hp <= 0 && canKill !== false) killEnemy(e, source);
}

function killEnemy(e, source) {
  if (e.deadRewarded) return;
  e.deadRewarded = true;
  let dropGold = e.gold;
  dropGold *= 1 + (game.levels.scavenger_crews || 0) * .08;
  if (e.type === 'boss') dropGold *= 1 + (game.levels.bounty_hunter || 0) * .35;
  if ((game.levels.execution_bonus || 0) > 0 && (e.hpBeforeKillPct || 1) < .10) {
    dropGold += 5 + game.levels.execution_bonus * 4;
  }
  if (e.type === 'tank' && (game.levels.trophy_hunter || 0) > 0 && !game.waveTankTrophyClaimed) {
    game.waveTankTrophyClaimed = true;
    dropGold += 35 + game.levels.trophy_hunter * 12;
  }
  dropGold = Math.floor(dropGold);
  game.gold += dropGold;
  game.totalKills++;
  game.waveKills++;
  const tNow = now();
  game.killStreak = (tNow - game.lastKillAt < 1800) ? game.killStreak + 1 : 1;
  game.lastKillAt = tNow;
  if ((game.levels.kill_streak || 0) > 0 && game.killStreak >= 3) game.killStreakUntil = tNow + 1800 + game.levels.kill_streak * 220;
  if (e.type === 'boss' && (game.levels.boss_trophy || 0) > 0) {
    game.runBossTrophies++;
    game.castle.damage += 1.5 + game.levels.boss_trophy * .8;
    game.castle.maxHp += 8 + game.levels.boss_trophy * 4;
    game.castle.hp = Math.min(game.castle.maxHp, game.castle.hp + 18 + game.levels.boss_trophy * 5);
    addFloatText('Boss Trophy!', game.castle.x, game.castle.y - 104, '#ffd36b');
  }
  if ((game.levels.scavenged_parts || 0) > 0) {
    for (const p of game.placeables) {
      if (p.kind === 'turret' && p.hp > 0 && p.hp < p.maxHp && Math.hypot(p.x - e.x, p.y - e.y) < 130) {
        p.hp = Math.min(p.maxHp, p.hp + 2 + game.levels.scavenged_parts * 1.8);
      }
    }
  }
  addParticles(e.x, e.y, e.color, 12);
  addFloatText(`+${dropGold}g`, e.x, e.y, '#ffd66b');
  maybeDropEquipment(e);

  if ((game.levels.napalm_coating || 0) > 0 && e.burnUntil > now()) {
    game.fireZones.push({ x:e.x, y:e.y, radius:38 + game.levels.napalm_coating * 6, dps:7 + game.levels.napalm_coating * 2.5, until:now() + 2600 + game.levels.long_burn * 350 });
  }
  if ((game.levels.plague_carrier || 0) > 0 && e.poisonStacks && e.poisonStacks.length) {
    for (const other of game.enemies) {
      if (other !== e && other.hp > 0 && Math.hypot(other.x - e.x, other.y - e.y) < 70 + game.levels.plague_carrier * 8) {
        applyPoison(other, now(), 2 + game.levels.plague_carrier * .8, 1800 + (game.levels.lingering_toxins || 0) * 450);
      }
    }
  }

  if (e.type === 'splitter' && e.radius > 8) {
    for (let i = 0; i < 2; i++) {
      game.enemies.push({
        ...e,
        type:'fast',
        x:e.x + rand(-12,12),
        y:e.y + rand(-12,12),
        hp:e.maxHp*.22,
        maxHp:e.maxHp*.22,
        radius:2,
        speed:e.baseSpeed*1.35,
        baseSpeed:e.baseSpeed*1.35,
        gold:5,
        damage:4,
        color:'#ffad66',
        deadRewarded:false,
      });
    }
  }

  const volatileLvl = game.levels.volatile_payload || 0;
  if (volatileLvl > 0) splash(e.x, e.y, 45 + volatileLvl * 9, 12 + volatileLvl * 6, e);
}

function splash(x, y, radius, damage, ignore) {
  addParticles(x, y, '#ffad66', 16);
  for (const e of game.enemies) {
    if (e !== ignore && e.hp > 0 && Math.hypot(e.x - x, e.y - y) <= radius + e.radius) damageEnemy(e, damage, null, true);
  }
}

function knockbackEnemy(e, amount) {
  if (!e || e.hp <= 0) return;
  const d = Math.hypot(e.x, e.y) || 1;
  e.x += e.x / d * amount;
  e.y += e.y / d * amount;
  e.slowUntil = Math.max(e.slowUntil || 0, now() + 180);
  e.slowFactor = Math.min(e.slowFactor || 1, .82);
}

function coneBlast(x, y, target, damage) {
  const lvl = game.levels.cone_blast || 0;
  const angle = Math.atan2(target.y - y, target.x - x);
  const range = 115 + lvl * 9;
  const spread = Math.PI / 3.8;
  const knockback = 34 + lvl * 9;
  const affected = new Set();

  affected.add(target);
  for (const e of game.enemies) {
    if (e.hp <= 0 || e === target) continue;
    const dx = e.x - x;
    const dy = e.y - y;
    const d = Math.hypot(dx, dy);
    if (d > range) continue;
    const a = Math.atan2(dy, dx);
    const diff = Math.abs(((a - angle + Math.PI) % TAU) - Math.PI);
    if (diff < spread) affected.add(e);
  }

  for (const e of affected) {
    if (e !== target) damageEnemy(e, damage, null, true);
    knockbackEnemy(e, knockback);
    addParticles(e.x, e.y, '#cf8cff', 5);
  }
}

function lightningArc(start, damage, jumps) {
  let current = start;
  const hit = new Set([start]);
  for (let i = 0; i < jumps; i++) {
    let next = null, best = Infinity;
    for (const e of game.enemies) {
      if (hit.has(e) || e.hp <= 0) continue;
      const d = Math.hypot(e.x - current.x, e.y - current.y);
      if (d < 125 && d < best) { best = d; next = e; }
    }
    if (!next) break;
    hit.add(next);
    game.particles.push({ type:'line', x:current.x, y:current.y, x2:next.x, y2:next.y, life:180, maxLife:180, color:'#75d7ff' });
    damageEnemy(next, damage, null, true);
    current = next;
    damage *= .75;
  }
}

function nearestEnemy(x, y, range) {
  let best = null, bestD = Infinity;
  for (const e of game.enemies) {
    if (e.hp <= 0) continue;
    const d = Math.hypot(e.x - x, e.y - y);
    if (d <= range && d < bestD) { bestD = d; best = e; }
  }
  return best;
}

function nearestEnemyExcept(x, y, range, ignore) {
  let best = null, bestD = Infinity;
  for (const e of game.enemies) {
    if (e === ignore || e.hp <= 0) continue;
    const d = Math.hypot(e.x - x, e.y - y);
    if (d <= range && d < bestD) { bestD = d; best = e; }
  }
  return best;
}

function applyBurn(e, t, dps, duration) {
  if (!e || e.hp <= 0) return;
  if (t + duration > e.burnUntil || dps > e.burnDps) {
    e.burnUntil = t + duration;
    e.burnDps = Math.max(e.burnDps || 0, dps);
  }
}

function applyPoison(e, t, dps, duration) {
  if (!e || e.hp <= 0) return;
  if (!e.poisonStacks) e.poisonStacks = [];
  e.poisonStacks = e.poisonStacks.filter(p => t < p.until);
  const maxStacks = 1 + (game.levels.toxic_stacking || 0);
  if (e.poisonStacks.length >= maxStacks) e.poisonStacks.sort((a,b) => a.until - b.until).shift();
  e.poisonStacks.push({ dps, until:t + duration });
}

function updatePlaceables(dt, t) {
  for (const p of game.placeables) {
    if (p.hp <= 0) continue;
    const def = PLACEABLES[p.id];
    if (p.kind === 'trap') {
      for (const e of game.enemies) {
        if (Math.hypot(e.x - p.x, e.y - p.y) < p.radius + e.radius && t - p.lastTrapHit > Math.max(120, def.cooldown * Math.pow(.88, game.levels.reset_mechanism || 0))) {
          const nearbyTraps = game.placeables.filter(o => o !== p && o.kind === 'trap' && o.hp > 0 && Math.hypot(o.x - p.x, o.y - p.y) < 120).length;
          const networkMult = 1 + Math.min(.6, nearbyTraps * (game.levels.trap_network || 0) * .05);
          const dmg = (def.damage + (game.levels.spike_reinforcement || 0) * 8 + (game.levels.sharper_spikes || 0) * 7) * networkMult;
          damageEnemy(e, dmg, null, true);
          if ((game.levels.barbed_spikes || 0) > 0) {
            e.slowUntil = t + 650 + game.levels.barbed_spikes * 220;
            e.slowFactor = Math.min(e.slowFactor || 1, .62);
          }
          if ((game.levels.poisoned_spikes || 0) > 0) applyPoison(e, t, 2.5 + game.levels.poisoned_spikes * 1.0, 2200 + game.levels.poisoned_spikes * 250);
          if ((game.levels.burning_spikes || 0) > 0) applyBurn(e, t, 3 + game.levels.burning_spikes * 1.2, 1800 + game.levels.burning_spikes * 280);
          if ((game.levels.spring_trap || 0) > 0) {
            const d = Math.hypot(e.x, e.y) || 1;
            e.x += e.x / d * (28 + game.levels.spring_trap * 12);
            e.y += e.y / d * (28 + game.levels.spring_trap * 12);
          }
          p.lastTrapHit = t;
          addParticles(p.x, p.y, '#d4d4d4', 8);
        }
      }
    }
    if (p.kind === 'farm') {
      // Farms now create food delivery jobs when a wave is cleared; faster harvest is used in production balancing.
    }
    if (p.kind === 'shield_generator') {
      const interval = Math.max(2400, 5200 - (game.levels.shield_generator_power || 0) * 450);
      if (!p.lastShieldPulse || t - p.lastShieldPulse > interval) {
        p.lastShieldPulse = t;
        const shieldAmount = 22 + (game.levels.shield_generator_power || 0) * 12;
        for (const target of game.placeables) {
          if (target !== p && target.hp > 0 && Math.hypot(target.x - p.x, target.y - p.y) < 150) {
            target.shield = Math.min(120 + shieldAmount, (target.shield || 0) + shieldAmount);
            target.shieldUntil = t + 5200;
            addFloatText(`+${Math.floor(shieldAmount)} shield`, target.x, target.y - 24, '#8fd3ff');
          }
        }
      }
    }
    if (p.kind === 'support' && p.supportType === 'repair') {
      const heal = (2.2 + (game.levels.repair_station_power || 0) * 1.4) * dt / 1000;
      for (const target of game.placeables) {
        if (target !== p && target.hp > 0 && target.hp < target.maxHp && Math.hypot(target.x - p.x, target.y - p.y) < 145) {
          target.hp = Math.min(target.maxHp, target.hp + heal);
        }
      }
    }
    if ((game.levels.regenerating_trap || 0) > 0 && (p.kind === 'trap' || p.kind === 'wall') && p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + (1 + game.levels.regenerating_trap * .7) * dt / 1000);
    }
  }
  for (const p of game.placeables) {
    if (p.hp <= 0 && !p.destroyHandled) {
      p.destroyHandled = true;
      game.wavePlaceableDestroyed = true;
      const def = PLACEABLES[p.id];
      let refund = 0;
      if (p.kind === 'trap' && (game.levels.trap_salvage || 0) > 0) refund = Math.floor(def.cost * Math.min(.45, .08 + game.levels.trap_salvage * .04));
      if (p.kind === 'turret' && (game.levels.turret_salvage || 0) > 0) refund = Math.floor(def.cost * Math.min(.45, .08 + game.levels.turret_salvage * .04));
      if (refund > 0) {
        game.gold += refund;
        addFloatText(`+${refund}g`, p.x, p.y - 24, '#ffd66b');
      }
    }
  }
  game.placeables = game.placeables.filter(p => p.hp > 0);
}

function updateZones(dt, t) {
  game.tarZones = game.tarZones.filter(z => t < z.until);
  for (const z of game.fireZones) {
    for (const e of game.enemies) {
      if (e.hp > 0 && Math.hypot(e.x - z.x, e.y - z.y) < z.radius + e.radius) {
        damageEnemy(e, z.dps * dt / 1000, null, true);
      }
    }
  }
  game.fireZones = game.fireZones.filter(z => t < z.until);
}

function scheduleOrbitalStrike() {
  for (let i = 0; i < 4 + (game.levels.orbital_strike || 0); i++) {
    const angle = Math.random() * TAU;
    const r = rand(90, 430);
    game.orbitals.push({ x:Math.cos(angle)*r, y:Math.sin(angle)*r, timer:700 + i * 260, radius:58, damage:75 + (game.levels.orbital_strike || 0) * 28, hit:false });
  }
  showToast('Orbital Strike incoming');
}

function updateOrbitals(dt) {
  for (const o of game.orbitals) {
    o.timer -= dt;
    if (o.timer <= 0 && !o.hit) {
      o.hit = true;
      splash(o.x, o.y, o.radius, o.damage, null);
      addParticles(o.x, o.y, '#6db7ff', 32);
    }
  }
  game.orbitals = game.orbitals.filter(o => o.timer > -400);
}

function addParticles(x, y, color, count) {
  for (let i = 0; i < count; i++) {
    game.particles.push({ x, y, vx:rand(-90,90), vy:rand(-90,90), life:rand(250,650), maxLife:650, color, radius:rand(2,5) });
  }
}

function addFloatText(text, x, y, color) {
  game.floatTexts.push({ text, x, y, vy:-30, life:850, maxLife:850, color });
}

function updateParticles(dt) {
  for (const p of game.particles) {
    p.life -= dt;
    if (p.type !== 'line') {
      p.x += p.vx * dt / 1000;
      p.y += p.vy * dt / 1000;
    }
  }
  game.particles = game.particles.filter(p => p.life > 0);
}

function updateFloatTexts(dt) {
  for (const f of game.floatTexts) {
    f.life -= dt;
    f.y += f.vy * dt / 1000;
  }
  game.floatTexts = game.floatTexts.filter(f => f.life > 0);
}

function endRun() {
  if (!game || !game.running) return;
  game.running = false;
  const runWave = game.wave;
  const runKills = game.totalKills;
  const runGold = Math.floor(game.gold || 0);
  const runLogs = Math.floor(game.resources?.logs || 0);
  const runFood = Math.floor(game.resources?.food || 0);
  const runStone = Math.floor(game.resources?.stone || 0);
  const runBricks = Math.floor(game.resources?.bricks || 0);
  const shards = game.shardsEarnedThisRun + Math.floor(game.wave * 1.5) + Math.floor(game.totalKills / 30);
  save.metaShards += shards;
  save.totalRuns++;
  save.bestWave = Math.max(save.bestWave, game.wave);
  saveGame();
  const unlockedItems = unlockedRuntimeItemNames();
  els.deathStats.innerHTML = `
      <div class="deathStatCol">
        <h3>Current Run</h3>
        <div class="small">
          Reached Wave: <b>${runWave}</b><br>
          Kills: <b>${runKills}</b><br>
          Meta Shards Earned: <b>${shards}</b><br>
          Current Gold: <b>${runGold}</b><br>
          Resources: <b>Logs ${runLogs}, Food ${runFood}, Stone ${runStone}, Bricks ${runBricks}</b><br>
          <span class="tiny">Resources are kept for summary, but selling is disabled after death.</span>
        </div>
      </div>
      <div class="deathStatCol">
        <h3>Unlocked Runtime Items</h3>
        <div class="small">${unlockedItems.length ? unlockedItems.map(name => `- ${name}`).join('<br>') : 'Only basic attack, speed, and health are available.'}</div>
      </div>
    `;
  els.deathScreen.classList.add('active');
  renderMenuData();
}

function ensureCastleOverlay() {
  let castleEl = document.getElementById('castleOverlay');
  if (!castleEl) {
    castleEl = document.createElement('div');
    castleEl.id = 'castleOverlay';
    castleEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(castleEl);
  }

  if (!castleEl.querySelector('.castleAsset')) {
    const assetUrl = new URL('../assets/player-castle.png', import.meta.url).href;
    castleEl.innerHTML = `
      <img class="castleAsset" src="${assetUrl}" alt="" />
      <div class="castleHp"><div></div></div>
    `;
  }

  let style = document.getElementById('castleOverlayStyles');
  if (!style) {
    style = document.createElement('style');
    style.id = 'castleOverlayStyles';
    document.head.appendChild(style);
  }
  if (style.dataset.castleAssetStyle !== '1') {
    style.dataset.castleAssetStyle = '1';
    style.textContent = `
    #castleOverlay {
      position: fixed;
      left: 50%;
      top: 50%;
      width: min(8.2vw, 132px);
      min-width: 68px;
      transform: translate(-50%, -50%);
      z-index: 4;
      pointer-events: none;
      filter: drop-shadow(0 20px 30px rgba(0,0,0,.45));
      transform-origin: center center;
    }
    #castleOverlay .castleAsset {
      display: block;
      width: 100%;
      height: auto;
      image-rendering: auto;
    }
    #castleOverlay .castleHp {
      position: absolute;
      left: 18%;
      right: 18%;
      bottom: -9px;
      height: 8px;
      border-radius: 999px;
      background: rgba(0,0,0,.56);
      overflow: hidden;
      border: 1px solid rgba(255,255,255,.35);
    }
    #castleOverlay .castleHp div {
      width: 100%;
      height: 100%;
      background: linear-gradient(90deg, #62ef9d, #7df7ff);
    }
  `;
  }
  return castleEl;
}

function updateCastleOverlay() {
  if (!game || !game.castle) return;
  const castleEl = ensureCastleOverlay();
  castleEl.style.display = 'block';
  const zoom = clamp(game.cameraZoom || 1, 0.65, 2.35);
  const castleScale = Math.max(0.62, zoom * 0.72);
  castleEl.style.transform = `translate(-50%, -50%) scale(${castleScale})`;
  const hp = castleEl.querySelector('.castleHp div');
  if (hp) hp.style.width = `${Math.round(clamp(game.castle.hp / game.castle.maxHp, 0, 1) * 100)}%`;
}
function drawLayer(name, fn) {
  try {
    fn();
  } catch (err) {
    if (!game) return;
    game.drawErrors = game.drawErrors || {};
    if (!game.drawErrors[name]) {
      game.drawErrors[name] = true;
      console.error(`Draw layer failed: ${name}`, err);
    }
  }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  try {
    ctx.translate(canvas.width / 2, canvas.height / 2);
    const zoom = game ? game.cameraZoom : 1;
    ctx.scale(zoom, zoom);

    drawLayer('grid', drawGrid);
    if (game) {
      drawLayer('zones', drawZones);
      drawLayer('orbitals', drawOrbitals);
      drawLayer('placeables', drawPlaceables);
      drawLayer('population', drawPopulation);
      drawLayer('workers', drawWorkers);
      drawLayer('heroes', drawHeroes);
      drawLayer('enemies', drawEnemies);
      drawLayer('bullets', drawBullets);
      drawLayer('particles', drawParticles);
      drawLayer('floatTexts', drawFloatTexts);
      if (selectedPlaceable && !inMenu && game.running) drawLayer('placementGhost', drawPlacementGhost);
    }
  } finally {
    ctx.restore();
  }

  if (game) {
    updateCastleOverlay();
  }
}
function drawCastleScreenFallback() {
  const c = game.castle;
  const hpPct = clamp(c.hp / c.maxHp, 0, 1);
  const x = canvas.width / 2;
  const y = canvas.height / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(114,194,255,.18)';
  ctx.beginPath();
  ctx.arc(x, y, 76, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#6f8da8';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.fillRect(x - 58, y - 8, 116, 50);
  ctx.strokeRect(x - 58, y - 8, 116, 50);
  ctx.fillStyle = '#9fb9cc';
  for (let i = -4; i <= 4; i++) {
    ctx.fillRect(x + i * 14 - 5, y - 25, 10, 18);
    ctx.strokeRect(x + i * 14 - 5, y - 25, 10, 18);
  }
  for (const side of [-1, 1]) {
    const tx = x + side * 45;
    ctx.fillStyle = '#7898b2';
    ctx.fillRect(tx - 15, y - 42, 30, 80);
    ctx.strokeRect(tx - 15, y - 42, 30, 80);
    ctx.fillStyle = '#31495f';
    ctx.beginPath();
    ctx.moveTo(tx - 22, y - 42);
    ctx.lineTo(tx, y - 70);
    ctx.lineTo(tx + 22, y - 42);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = '#8facbf';
  ctx.fillRect(x - 24, y - 58, 48, 82);
  ctx.strokeRect(x - 24, y - 58, 48, 82);
  ctx.fillStyle = '#152335';
  ctx.fillRect(x - 14, y + 14, 28, 28);
  ctx.fillStyle = '#ffd66e';
  ctx.fillRect(x - 6, y - 38, 12, 14);
  ctx.strokeStyle = hpPct < 0.35 ? '#ff6473' : hpPct < 0.7 ? '#ffd66e' : '#7df7ff';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(x, y, 72, -Math.PI / 2, -Math.PI / 2 + TAU * hpPct);
  ctx.stroke();
  ctx.restore();
}

function drawGrid() {
  ctx.strokeStyle = 'rgba(232, 245, 176, .08)';
  ctx.lineWidth = 1;
  const size = 80;
  const extent = 9000;
  for (let x=-extent; x<=extent; x+=size) {
    ctx.beginPath(); ctx.moveTo(x,-extent); ctx.lineTo(x,extent); ctx.stroke();
  }
  for (let y=-extent; y<=extent; y+=size) {
    ctx.beginPath(); ctx.moveTo(-extent,y); ctx.lineTo(extent,y); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(220, 239, 164, .12)';
  for (let r=220; r<1700; r+=220) {
    ctx.beginPath(); ctx.arc(0,0,r,0,TAU); ctx.stroke();
  }

  drawSubtleGrassLayer();
}

function drawSubtleGrassLayer() {
  const zoom = game ? game.cameraZoom || 1 : 1;
  const halfW = canvas.width / (2 * zoom);
  const halfH = canvas.height / (2 * zoom);
  const step = 64;
  const minX = Math.floor(-halfW / step) * step - step;
  const maxX = Math.ceil(halfW / step) * step + step;
  const minY = Math.floor(-halfH / step) * step - step;
  const maxY = Math.ceil(halfH / step) * step + step;

  ctx.lineCap = 'round';
  for (let x = minX; x <= maxX; x += step) {
    for (let y = minY; y <= maxY; y += step) {
      const seed = hash2d(x / step, y / step);
      if (seed < 0.86) continue;
      const ox = ((hash2d(x + 13, y + 7) * 2) - 1) * 14;
      const oy = ((hash2d(x - 5, y - 11) * 2) - 1) * 14;
      const px = x + ox;
      const py = y + oy;
      const h = 3 + hash2d(x + 19, y + 23) * 4;

      ctx.strokeStyle = seed > 0.96 ? 'rgba(194, 197, 88, .26)' : 'rgba(77, 132, 44, .24)';
      ctx.lineWidth = .9;
      ctx.beginPath();
      ctx.moveTo(px - .8, py + h * .5);
      ctx.lineTo(px, py - h);
      ctx.lineTo(px + .9, py + h * .45);
      ctx.stroke();
    }
  }
}

function hash2d(x, y) {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return v - Math.floor(v);
}

function drawCastle() {
  if (!game || !game.castle) return;
  const c = game.castle;
  const hpPct = clamp(c.hp / c.maxHp, 0, 1);
  const x = c.x;
  const y = c.y;
  const r = 42;

  ctx.save();
  ctx.fillStyle = 'rgba(114,194,255,.14)';
  ctx.beginPath();
  ctx.arc(x, y, 92, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = 'rgba(114,194,255,.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, effectiveCastleRange(), 0, TAU);
  ctx.stroke();

  ctx.fillStyle = '#172536';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(x, y, r + 12, 0, TAU);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#6f8da8';
  ctx.strokeStyle = '#f4f8ff';
  ctx.lineWidth = 3;
  ctx.fillRect(x - 56, y - 8, 112, 48);
  ctx.strokeRect(x - 56, y - 8, 112, 48);

  ctx.fillStyle = '#9fb9cc';
  for (let i = -4; i <= 4; i++) {
    ctx.fillRect(x + i * 14 - 5, y - 24, 10, 18);
    ctx.strokeRect(x + i * 14 - 5, y - 24, 10, 18);
  }

  for (const side of [-1, 1]) {
    const tx = x + side * 44;
    ctx.fillStyle = '#7898b2';
    ctx.fillRect(tx - 14, y - 42, 28, 78);
    ctx.strokeRect(tx - 14, y - 42, 28, 78);
    ctx.fillStyle = '#31495f';
    ctx.beginPath();
    ctx.moveTo(tx - 21, y - 42);
    ctx.lineTo(tx, y - 68);
    ctx.lineTo(tx + 21, y - 42);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.fillStyle = '#8facbf';
  ctx.fillRect(x - 24, y - 58, 48, 82);
  ctx.strokeRect(x - 24, y - 58, 48, 82);

  ctx.fillStyle = '#152335';
  ctx.beginPath();
  ctx.moveTo(x - 14, y + 40);
  ctx.lineTo(x - 14, y + 15);
  ctx.quadraticCurveTo(x, y - 2, x + 14, y + 15);
  ctx.lineTo(x + 14, y + 40);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffd66e';
  ctx.fillRect(x - 6, y - 38, 12, 14);
  ctx.fillRect(x - 42, y - 2, 10, 14);
  ctx.fillRect(x + 32, y - 2, 10, 14);

  ctx.strokeStyle = hpPct < 0.35 ? '#ff6473' : hpPct < 0.7 ? '#ffd66e' : '#7df7ff';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(x, y, 70, -Math.PI / 2, -Math.PI / 2 + TAU * hpPct);
  ctx.stroke();

  drawHpBar(x, y + 64, 96, hpPct);
  ctx.restore();
}
function drawWorkers() {
  if (!game) return;
  for (const w of game.workers) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(w.x, w.y, w.radius || 3.4, 0, TAU);
    ctx.fill();
    if (w.phase === 'toCastle') {
      ctx.strokeStyle = 'rgba(255,255,255,.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(w.x, w.y, (w.radius || 3.4) + 2, 0, TAU);
      ctx.stroke();
    }
  }
}

function drawPopulation() {
  if (!game) return;
  const civilians = Math.max(0, civilianPopulation());
  const busy = Math.max(0, activeWorkerSlotsUsed());
  const idle = Math.max(0, civilians - busy);
  if (idle <= 0) return;

  const maxDots = Math.min(idle, 420);
  const dots = game.populationDots || [];
  if (dots.length < maxDots) return;

  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < maxDots; i++) {
    const d = dots[i];
    ctx.beginPath();
    ctx.arc(d.x, d.y, 1.1, 0, TAU);
    ctx.fill();
  }
}

function updatePopulationDots(dt) {
  if (!game) return;
  const civilians = Math.max(0, civilianPopulation());
  const busy = Math.max(0, activeWorkerSlotsUsed());
  const idle = Math.max(0, civilians - busy);
  const targetCount = Math.min(idle, 420);

  game.populationDots = game.populationDots || [];
  const dots = game.populationDots;

  while (dots.length > targetCount) dots.pop();
  while (dots.length < targetCount) {
    const angle = Math.random() * TAU;
    const radius = game.castle.radius + 20 + Math.random() * 30;
    dots.push({
      x: game.castle.x + Math.cos(angle) * radius,
      y: game.castle.y + Math.sin(angle) * radius,
      vx: rand(-12, 12),
      vy: rand(-12, 12),
    });
  }

  const minR = game.castle.radius + 16;
  const maxR = game.castle.radius + 64;
  const step = dt / 1000;
  for (const d of dots) {
    d.vx += rand(-10, 10) * step;
    d.vy += rand(-10, 10) * step;
    const speed = Math.hypot(d.vx, d.vy) || 1;
    const capped = Math.min(18, speed);
    d.vx = (d.vx / speed) * capped;
    d.vy = (d.vy / speed) * capped;

    d.x += d.vx * step;
    d.y += d.vy * step;

    const ox = d.x - game.castle.x;
    const oy = d.y - game.castle.y;
    const dist = Math.hypot(ox, oy) || 1;
    if (dist < minR || dist > maxR) {
      const target = clamp(dist, minR, maxR);
      d.x = game.castle.x + (ox / dist) * target;
      d.y = game.castle.y + (oy / dist) * target;
      d.vx *= -0.45;
      d.vy *= -0.45;
    }
  }
}

function drawHeroes() {
  if (!game) return;
  for (const h of game.heroes) {
    if (h.hp <= 0) continue;
    ctx.fillStyle = h.color;
    ctx.strokeStyle = 'rgba(255,255,255,.8)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(h.x,h.y,h.radius,0,TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#07111f';
    ctx.font = 'bold 10px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(h.name[0], h.x, h.y + 3);
    drawHpBar(h.x, h.y + h.radius + 8, h.radius*2.5, h.hp / h.maxHp);
    ctx.strokeStyle = 'rgba(255,255,255,.08)';
    ctx.beginPath(); ctx.arc(h.x,h.y,h.range,0,TAU); ctx.stroke();
  }
  for (const d of game.defenders) {
    if (d.hp <= 0) continue;
    ctx.fillStyle = d.color;
    ctx.beginPath(); ctx.arc(d.x,d.y,d.radius,0,TAU); ctx.fill();
    drawHpBar(d.x, d.y + d.radius + 6, d.radius*2, d.hp / d.maxHp);
  }
}

function drawEnemies() {
  for (const e of game.enemies) {
    const rr = Math.max(e.radius || 2, 2);
    const glow = Math.max(rr * 1.45, rr + 1.5);
    ctx.save();
    const body = ctx.createRadialGradient(e.x - rr * .28, e.y - rr * .34, rr * .18, e.x, e.y, glow);
    body.addColorStop(0, '#7ff0ff');
    body.addColorStop(.58, '#36c9ff');
    body.addColorStop(1, '#1d8df5');

    ctx.shadowColor = 'rgba(19, 85, 165, .45)';
    ctx.shadowBlur = Math.max(5, rr * 1.2);
    ctx.fillStyle = body;
    ctx.strokeStyle = '#14307d';
    ctx.lineWidth = Math.max(1.5, rr * .22);
    ctx.beginPath();
    ctx.arc(e.x, e.y, glow, 0, TAU);
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,.48)';
    ctx.beginPath();
    ctx.ellipse(e.x - rr * .18, e.y - rr * .45, rr * .42, rr * .22, -0.55, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.33)';
    ctx.beginPath();
    ctx.ellipse(e.x - rr * .48, e.y - rr * .06, rr * .18, rr * .32, -0.45, 0, TAU);
    ctx.fill();

    const eyeY = e.y + rr * .02;
    const eyeOffsetX = rr * .35;
    const eyeW = rr * .22;
    const eyeH = rr * .31;
    const pupilW = rr * .12;
    const pupilH = rr * .2;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(e.x - eyeOffsetX, eyeY, eyeW, eyeH, -0.06, 0, TAU);
    ctx.ellipse(e.x + eyeOffsetX, eyeY - rr * .01, eyeW, eyeH, -0.04, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#0d1f67';
    ctx.beginPath();
    ctx.ellipse(e.x - eyeOffsetX + rr * .045, eyeY + rr * .01, pupilW, pupilH, -0.06, 0, TAU);
    ctx.ellipse(e.x + eyeOffsetX + rr * .045, eyeY, pupilW, pupilH, -0.04, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(e.x - eyeOffsetX + rr * .01, eyeY - rr * .08, rr * .055, rr * .085, 0, 0, TAU);
    ctx.ellipse(e.x + eyeOffsetX + rr * .01, eyeY - rr * .09, rr * .055, rr * .085, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = '#ff6b74';
    ctx.beginPath();
    ctx.arc(e.x + rr * .1, e.y + rr * .44, rr * .12, 0.05 * Math.PI, 0.95 * Math.PI);
    ctx.fill();
    ctx.strokeStyle = '#14307d';
    ctx.lineWidth = Math.max(1, rr * .12);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(e.x + rr * .1, e.y + rr * .44, rr * .18, 0.08 * Math.PI, 0.92 * Math.PI);
    ctx.stroke();

    if (e.burnUntil > now()) {
      ctx.strokeStyle = '#ffad66';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(e.x, e.y, glow + 3, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    drawHpBar(e.x, e.y - glow - 8, Math.max(glow * 2.1, 10), e.hp / e.maxHp);
  }
}

function drawPlaceables() {
  const wallPieces = game.placeables.filter(p => p.kind === 'wall');
  const wallByPos = new Map();
  for (const w of wallPieces) wallByPos.set(`${w.x},${w.y}`, w);

  drawWallConnections(wallPieces, wallByPos);

  for (const p of game.placeables) {
    ctx.fillStyle = p.color;
    ctx.strokeStyle = 'rgba(255,255,255,.65)';
    ctx.lineWidth = 2;
    if (p.kind === 'house') {
      if (houseSprite.complete && houseSprite.naturalWidth > 0) {
        const drawW = p.radius * 4.8;
        const drawH = drawW * (houseSprite.naturalHeight / houseSprite.naturalWidth);
        ctx.drawImage(houseSprite, p.x - drawW / 2, p.y - drawH * 0.78, drawW, drawH);
      } else {
        ctx.fillRect(p.x-p.radius, p.y-p.radius*.65, p.radius*2, p.radius*2.1);
        ctx.beginPath(); ctx.moveTo(p.x-p.radius-2,p.y-p.radius*.65); ctx.lineTo(p.x,p.y-p.radius*1.45); ctx.lineTo(p.x+p.radius+2,p.y-p.radius*.65); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    } else if (p.kind === 'logger') {
      if (loggerSpriteProcessed || (loggerSprite.complete && loggerSprite.naturalWidth > 0)) {
        const source = loggerSpriteProcessed || loggerSprite;
        const sourceW = source.naturalWidth || source.width;
        const sourceH = source.naturalHeight || source.height;
        const drawW = p.radius * 5.5;
        const drawH = drawW * (sourceH / sourceW);
        ctx.drawImage(source, p.x - drawW / 2, p.y - drawH * 0.78, drawW, drawH);
      } else {
        ctx.fillRect(p.x-p.radius, p.y-p.radius*.65, p.radius*2, p.radius*2.1);
        ctx.strokeRect(p.x-p.radius, p.y-p.radius*.65, p.radius*2, p.radius*2.1);
      }
    } else if (p.kind === 'apartment' || p.kind === 'hotel') {
      const floors = p.kind === 'hotel' ? 3 : p.kind === 'apartment' ? 2 : 1;
      ctx.fillRect(p.x-p.radius, p.y-p.radius*.65, p.radius*2, p.radius*(1.1 + floors*.28));
      ctx.strokeRect(p.x-p.radius, p.y-p.radius*.65, p.radius*2, p.radius*(1.1 + floors*.28));
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      for (let i=0;i<floors;i++) ctx.fillRect(p.x-p.radius*.55, p.y-p.radius*.35 + i*p.radius*.45, p.radius*.32, p.radius*.18);
    } else if (p.kind === 'farm') {
      ctx.fillRect(p.x-p.radius, p.y-p.radius, p.radius*2, p.radius*2);
      ctx.strokeRect(p.x-p.radius, p.y-p.radius, p.radius*2, p.radius*2);
      ctx.strokeStyle = 'rgba(255,255,255,.25)';
      ctx.beginPath();
      ctx.moveTo(p.x - p.radius, p.y); ctx.lineTo(p.x + p.radius, p.y);
      ctx.moveTo(p.x, p.y - p.radius); ctx.lineTo(p.x, p.y + p.radius);
      ctx.stroke();
    } else if (p.kind === 'wall') {
      drawWallSprite(p, wallByPos);
    } else if (p.kind === 'trap') {
      ctx.beginPath();
      for (let i=0;i<8;i++) {
        const a = i/8*TAU;
        const r = i%2 ? p.radius*.45 : p.radius;
        const px = p.x + Math.cos(a)*r, py = p.y + Math.sin(a)*r;
        if (i===0) ctx.moveTo(px,py); else ctx.lineTo(px,py);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(p.x,p.y,p.radius,0,TAU); ctx.fill(); ctx.stroke();
      if (p.kind === 'turret') {
        ctx.fillStyle = 'rgba(0,0,0,.35)';
        ctx.fillRect(p.x-5,p.y-p.radius-8,10,16);
      }
    }
    if (p.shield && (!p.shieldUntil || now() < p.shieldUntil)) {
      ctx.strokeStyle = 'rgba(143,211,255,.75)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x,p.y,p.radius+5,0,TAU); ctx.stroke();
    }
  }
}

function drawWallConnections(wallPieces, wallByPos) {
  if (!wallPieces.length) return;
  const step = 6;
  const dirs = [
    [step, 0],
    [0, step],
    [step, step],
    [step, -step],
  ];
  for (const w of wallPieces) {
    for (const [dx, dy] of dirs) {
      const nx = w.x + dx;
      const ny = w.y + dy;
      if (!wallByPos.has(`${nx},${ny}`)) continue;
      const beamW = Math.max(4, w.radius * 1.1);
      const edgeW = beamW + 1.5;
      ctx.strokeStyle = 'rgba(18, 11, 5, .72)';
      ctx.lineWidth = edgeW;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(w.x, w.y);
      ctx.lineTo(nx, ny);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(132, 82, 40, .95)';
      ctx.lineWidth = beamW;
      ctx.beginPath();
      ctx.moveTo(w.x, w.y);
      ctx.lineTo(nx, ny);
      ctx.stroke();
    }
  }
}

function drawWallSprite(p, wallByPos) {
  const size = Math.max(7, p.radius * 2.2);
  const source = getWallSpriteForPlaceable(p.id);
  const srcW = source?.naturalWidth || source?.width || 0;
  const srcH = source?.naturalHeight || source?.height || 0;
  const loaded = source === woodWallSpriteProcessed
    || source === stoneWallSpriteProcessed
    || (source?.complete && source.naturalWidth > 0);
  if (source && loaded && srcW > 0 && srcH > 0) {
    const hasLeft = wallByPos.has(`${p.x - 6},${p.y}`);
    const hasRight = wallByPos.has(`${p.x + 6},${p.y}`);
    let sx = 0;
    let sw = srcW;
    const sh = srcH;
    if (hasLeft && hasRight) {
      sx = Math.round(srcW * 0.25);
      sw = Math.round(srcW * 0.5);
    } else if (hasLeft) {
      sx = Math.round(srcW * 0.4);
      sw = Math.round(srcW * 0.6);
    } else if (hasRight) {
      sx = 0;
      sw = Math.round(srcW * 0.6);
    }
    ctx.drawImage(source, sx, 0, sw, sh, p.x - size / 2, p.y - size / 2, size, size);
    return;
  }
  ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
  ctx.strokeRect(p.x - size / 2, p.y - size / 2, size, size);
}

function getWallSpriteForPlaceable(id) {
  const isStone = id === 'stone_wall' || id === 'tall_stone_wall';
  if (isStone) return stoneWallSpriteProcessed || stoneWallSprite;
  return woodWallSpriteProcessed || woodWallSprite;
}

function drawBullets() {
  for (const b of game.bullets) {
    ctx.fillStyle = b.source === 'ice' ? '#75d7ff' : b.source === 'cannon' ? '#ffad66' : '#ffd36b';
    ctx.beginPath(); ctx.arc(b.x,b.y,b.radius,0,TAU); ctx.fill();
  }
}

function drawZones() {
  for (const z of game.tarZones) {
    ctx.fillStyle = 'rgba(30, 20, 12, .38)';
    ctx.strokeStyle = 'rgba(255, 173, 102, .35)';
    ctx.beginPath(); ctx.arc(z.x,z.y,z.radius,0,TAU); ctx.fill(); ctx.stroke();
  }
  for (const z of game.fireZones) {
    ctx.fillStyle = 'rgba(255, 94, 46, .28)';
    ctx.strokeStyle = 'rgba(255, 173, 102, .55)';
    ctx.beginPath(); ctx.arc(z.x,z.y,z.radius,0,TAU); ctx.fill(); ctx.stroke();
  }
}

function drawOrbitals() {
  for (const o of game.orbitals) {
    const alpha = clamp(1 - o.timer / 1400, .15, .85);
    ctx.strokeStyle = `rgba(109,183,255,${alpha})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(o.x,o.y,o.radius,0,TAU); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(o.x-o.radius,o.y); ctx.lineTo(o.x+o.radius,o.y); ctx.moveTo(o.x,o.y-o.radius); ctx.lineTo(o.x,o.y+o.radius); ctx.stroke();
  }
}

function drawParticles() {
  for (const p of game.particles) {
    const alpha = clamp(p.life / p.maxLife, 0, 1);
    if (p.type === 'line') {
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(p.x,p.y); ctx.lineTo(p.x2,p.y2); ctx.stroke();
      ctx.globalAlpha = 1;
    } else {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x,p.y,p.radius,0,TAU); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
}

function drawFloatTexts() {
  ctx.font = 'bold 14px Arial';
  ctx.textAlign = 'center';
  for (const f of game.floatTexts) {
    ctx.globalAlpha = clamp(f.life / f.maxLife, 0, 1);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
    ctx.globalAlpha = 1;
  }
}

function drawHpBar(x, y, w, pct) {
  pct = clamp(pct, 0, 1);
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  ctx.fillRect(x-w/2, y, w, 5);
  ctx.fillStyle = pct > .5 ? '#62ef9d' : pct > .25 ? '#ffd66b' : '#ff6670';
  ctx.fillRect(x-w/2, y, w*pct, 5);
}

function drawPlacementGhost() {
  const def = PLACEABLES[selectedPlaceable];
  if (!def) return;
  let gx = mouse.worldX;
  let gy = mouse.worldY;
  if (isWallPlaceable(selectedPlaceable)) {
    const end = snapWallPoint(gx, gy);
    ctx.save();
    ctx.globalAlpha = .48;
    ctx.fillStyle = 'rgba(180, 190, 200, .65)';
    ctx.strokeStyle = 'rgba(220, 230, 240, .75)';
    ctx.lineWidth = 1.5;
    if (wallBuildStart) {
      const pts = wallLinePoints(wallBuildStart, end, def);
      ctx.beginPath();
      ctx.moveTo(wallBuildStart.x, wallBuildStart.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      for (const pt of pts) {
        const size = Math.max(7, def.radius * 2.2);
        ctx.fillRect(pt.x - size/2, pt.y - size/2, size, size);
        ctx.strokeRect(pt.x - size/2, pt.y - size/2, size, size);
      }
    } else {
      const size = Math.max(7, def.radius * 2.2);
      ctx.fillRect(end.x - size/2, end.y - size/2, size, size);
      ctx.strokeRect(end.x - size/2, end.y - size/2, size, size);
    }
    ctx.restore();
    return;
  }
  ctx.globalAlpha = .55;
  ctx.fillStyle = def.color;
  ctx.strokeStyle = '#ffd36b';
  ctx.lineWidth = 2;
  if (def.kind === 'farm') {
    ctx.fillRect(gx - def.radius, gy - def.radius, def.radius * 2, def.radius * 2);
    ctx.strokeRect(gx - def.radius, gy - def.radius, def.radius * 2, def.radius * 2);
  } else {
    ctx.beginPath(); ctx.arc(gx, gy, def.radius, 0, TAU); ctx.fill(); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function runtimeUiKey() {
  if (!game) return 'no-game';
  return [
    activeRuntimeTab,
    game.running ? 1 : 0,
    getRuntimeUpgradeDefs().map(d => `${d.id}:${game.levels[d.id] || 0}:${runtimeCost(d)}`).join('|')
  ].join('~');
}

function placeUiKey() {
  if (!game) return 'no-game';
  const ids = Object.keys(PLACEABLES).filter(id => id === 'hero_barracks' ? anyHeroUnlocked() : hasUnlock(id));
  return [
    selectedPlaceable || '',
    activePlaceTab || '',
    game.running ? 1 : 0,
    ids.map(id => `${id}:${getPlaceableCost(id)}`).join('|')
  ].join('~');
}

function refreshBuyPanelsIfNeeded(force = false) {
  if (!game) return;
  const runtimeKey = runtimeUiKey();
  if (force || runtimeKey !== lastRuntimeUiKey) {
    lastRuntimeUiKey = runtimeKey;
    rebuildRuntimeUI();
  }
  const placeKey = placeUiKey();
  if (force || placeKey !== lastPlaceUiKey) {
    lastPlaceUiKey = placeKey;
    rebuildPlaceBar();
  }
}

function updateStats() {
  if (!game) return;
  const civilians = civilianPopulation();
  const busyWorkers = activeWorkerSlotsUsed();
  const idleWorkers = Math.max(0, civilians - busyWorkers);
  els.stats.innerHTML = `
      <div class="pill">Wave: <b>${game.wave}</b>${game.waveActive ? ' active' : ''}</div>
      <div class="pill">Gold: <b>${Math.floor(game.gold)}</b></div>
      <div class="pill">Castle: <b>${Math.ceil(game.castle.hp)}/${Math.ceil(game.castle.maxHp)}</b></div>
      <div class="pill">Damage: <b>${game.castle.damage.toFixed(1)}</b></div>
      <div class="pill">Speed: <b>${(1000/game.castle.fireDelay).toFixed(2)}/s</b></div>
      <div class="pill">Range: <b>${Math.floor(effectiveCastleRange())}</b></div>
      <div class="pill">Game Speed: <b>${game.gameSpeed || 1}x</b></div>
      <div class="pill">Enemies: <b>${game.enemies.length + game.enemiesToSpawn}</b></div>
      <div class="pill">Heroes: <b>${game.heroes.filter(h => h.hp > 0).length}</b></div>
      <div class="pill">Pop: <b>${civilians}/${populationCapacity()}</b></div>
      <div class="pill">Idle: <b>${idleWorkers}</b></div>
      <div class="pill">Jobs: <b>${busyWorkers}/${populationNeeded()}</b></div>
      <div class="pill">Food: <b>${Math.floor(game.resources.food || 0)}</b></div>
      <div class="pill">Logs: <b>${Math.floor(game.resources.logs || 0)}</b></div>
      <div class="pill">Planks: <b>${Math.floor(game.resources.planks || 0)}</b></div>
      <div class="pill">Stone: <b>${Math.floor(game.resources.stone || 0)}</b></div>
      <div class="pill">Bricks: <b>${Math.floor(game.resources.bricks || 0)}</b></div>
      <div class="pill">Power: <b>${Math.floor(game.resources.power || 0)}/${poweredNeed()}</b></div>
      <div class="pill">Goods: <b>${Math.floor((game.resources.goods||0)+(game.resources.expensive_goods||0)+(game.resources.luxury_goods||0))}</b></div>
      <div class="pill">Ore: <b>${game.ores || 0}/${game.maxOres || 50}</b></div>
      <div class="pill">Gear: <b>${game.equipment ? game.equipment.length : 0}</b></div>
    `;
  updateMatchTradeControls();
  refreshBuyPanelsIfNeeded(false);
}

function updateMatchTradeControls() {
  if (!els.matchTradeControls) return;
  const show = canSellResourcesNow();
  els.matchTradeControls.style.display = show ? 'block' : 'none';
  if (els.matchTradeSummary) {
    els.matchTradeSummary.textContent = show ? resourceSellSummary() : 'Place an Equipment Market during the match to enable sales.';
  }
  if (els.matchSellGoodsBtn) els.matchSellGoodsBtn.disabled = !show;
  if (els.matchSellResourcesBtn) els.matchSellResourcesBtn.disabled = !show;
}

function renderMenuData() {
  els.metaShardText.textContent = save.metaShards;
  els.menuRunStats.innerHTML = `
      Runs: <b>${save.totalRuns}</b><br>
      Best Wave: <b>${save.bestWave}</b><br>
      Current Wave: <b>${game ? game.wave : 0}</b><br>
      Current Gold: <b>${game ? Math.floor(game.gold) : 0}</b><br>
      Resources: <b>${game ? `Logs ${Math.floor(game.resources.logs||0)}, Food ${Math.floor(game.resources.food||0)}, Stone ${Math.floor(game.resources.stone||0)}, Bricks ${Math.floor(game.resources.bricks||0)}` : 'None'}</b><br>
      <span class="tiny">Resource selling appears only after Equipment Market research is unlocked and a market is placed during the run.</span>
    `;
  const unlocked = unlockedRuntimeItemNames();
  els.unlockedSummary.innerHTML = unlocked.length ? unlocked.map(name => `- ${name}`).join('<br>') : 'Only basic attack, speed, and health are available.';
  renderPermanentCards();
  rebuildSpeedControls();
  renderResearchCards();
  renderHeroCards();
}

function unlockedRuntimeItemNames() {
  const names = [];
  const seen = new Set();
  for (const id of save.unlocked || []) {
    const runtimeDef = RUNTIME_UPGRADE_DEFS.find(up => up.id === id);
    const placeableDef = PLACEABLES[id];
    const researchDef = RESEARCH.find(r => r.id === id);
    const label = runtimeDef?.name || placeableDef?.name || researchDef?.name || null;
    if (!label || seen.has(label)) continue;
    seen.add(label);
    names.push(label);
  }
  return names;
}

function permCost(up) {
  const lvl = save.permanent[up.id] || 0;
  if (up.earlyCosts && lvl < up.earlyCosts.length) return up.earlyCosts[lvl];
  if (up.earlyCosts) {
    const start = up.earlyCosts[up.earlyCosts.length - 1];
    const extraLevels = lvl - up.earlyCosts.length + 1;
    return Math.floor(start * Math.pow(up.growth || 1.55, extraLevels));
  }
  return Math.floor(up.base * Math.pow(1.55, lvl));
}

function applyPermanentUpgradeToCurrentRun(upId) {
  if (!game || !game.running) return;
  if (upId === 'baseDamage') {
    game.castle.damage += 2.5;
    addFloatText('+2.5 permanent damage', game.castle.x, game.castle.y - 96, '#ffd36b');
  }
  if (upId === 'attackSpeed') {
    game.castle.fireDelay = Math.max(120, game.castle.fireDelay * .95);
    addFloatText('+5% permanent speed', game.castle.x, game.castle.y - 89, '#75d7ff');
  }
  if (upId === 'baseHealth') {
    game.castle.maxHp += 35;
    game.castle.hp += 35;
    addFloatText('+35 permanent health', game.castle.x, game.castle.y - 82, '#62ef9d');
  }
  if (upId === 'startingGold' && game.wave === 0 && !game.waveActive && game.totalKills === 0) {
    game.gold += 60;
    addFloatText('+60 starting gold', game.castle.x, game.castle.y - 68, '#ffd66b');
  }
  if (upId === 'gameSpeedCap') {
    rebuildSpeedControls();
    addFloatText('Speed cap increased', game.castle.x, game.castle.y - 75, '#ffd66b');
  }
  updateStats();
  rebuildRuntimeUI();
  rebuildPlaceBar();
}

function maxGameSpeed() {
  return Math.min(10, 3 + (save.permanent.gameSpeedCap || 0));
}

function setGameSpeed(speed) {
  if (!game) return;
  game.gameSpeed = clamp(speed, 1, maxGameSpeed());
  rebuildSpeedControls();
  updateStats();
  showToast(`Game speed set to ${game.gameSpeed}x`);
}

function rebuildSpeedControls() {
  if (!els.speedControls) return;
  const current = game ? game.gameSpeed || 1 : 1;
  const maxSpeed = maxGameSpeed();
  els.speedControls.innerHTML = '';
  for (let speed = 1; speed <= maxSpeed; speed++) {
    const btn = document.createElement('button');
    btn.textContent = `${speed}x`;
    btn.className = current === speed ? 'active' : '';
    btn.onclick = () => setGameSpeed(speed);
    els.speedControls.appendChild(btn);
  }
}

function getPermanentRuntimeLevel(id) {
  if (!save.permanentRuntime) save.permanentRuntime = {};
  return save.permanentRuntime[id] || 0;
}

function runtimePermanentCost(def) {
  const lvl = getPermanentRuntimeLevel(def.id);
  return Math.floor(7 * Math.pow(1.45, lvl) + Math.min(40, Math.floor((def.base || 80) / 8)));
}

function applyPermanentRuntimeLevels(defs = getRuntimeUpgradeDefs()) {
  if (!game) return;
  for (const def of defs) {
    if (!def.req || !hasUnlock(def.req)) continue;
    const lvl = getPermanentRuntimeLevel(def.id);
    if (!lvl) continue;
    game.levels[def.id] = lvl;
    if (def.apply) {
      for (let i = 0; i < lvl; i++) def.apply(game);
    }
  }
}

function renderPermanentRuntimeCards() {
  const section = document.createElement('div');
  section.className = 'section';
  section.style.gridColumn = '1 / -1';
  section.innerHTML = `<b>Permanent Researched Upgrade Levels</b><br><span class="small">Once an upgrade is researched, you can buy permanent starting levels for it here. You still can upgrade it more during each match.</span>`;
  els.permCards.appendChild(section);

  const defs = getRuntimeUpgradeDefs().filter(def => def.req && hasUnlock(def.req));
  if (!defs.length) {
    const empty = document.createElement('div');
    empty.className = 'card';
    empty.innerHTML = `<div class="cardTitle"><span>No researched runtime upgrades yet</span></div><div class="cardDesc">Research upgrades first, then their permanent starting-level upgrades will appear here.</div>`;
    els.permCards.appendChild(empty);
    return;
  }

  for (const def of defs) {
    const lvl = getPermanentRuntimeLevel(def.id);
    const cost = runtimePermanentCost(def);
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
        <div class="cardTitle"><span>${def.name}</span><span class="goldText">Start Lv ${lvl}</span></div>
        <div class="cardDesc">${def.desc}</div>
        <div class="tiny">Starts each new run at level ${lvl}. During-match upgrades continue from that level.</div>
        <div class="cardFooter"><span class="tiny">Cost: ${cost} shards</span><button ${save.metaShards < cost ? 'disabled' : ''}>Buy</button></div>
      `;
    card.querySelector('button').onclick = () => {
      if (save.metaShards < cost) return;
      save.metaShards -= cost;
      save.permanentRuntime[def.id] = lvl + 1;
      saveGame();
      if (game && game.running && game.wave === 0 && !game.waveActive && game.totalKills === 0) {
        game.levels[def.id] = lvl + 1;
        if (def.apply) def.apply(game);
        rebuildRuntimeUI();
        updateStats();
      }
      renderMenuData();
      showToast(`${def.name} permanent start level upgraded`);
    };
    els.permCards.appendChild(card);
  }
}

function renderPermanentCards() {
  els.permCards.innerHTML = '';
  for (const up of PERM_UPS) {
    const lvl = save.permanent[up.id] || 0;
    const cost = permCost(up);
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
        <div class="cardTitle"><span>${up.name}</span><span class="goldText">Lv ${lvl}</span></div>
        <div class="cardDesc">${up.desc}</div>
        <div class="tiny">Current bonus: ${permanentBonusText(up.id, lvl)}</div>
        <div class="cardFooter"><span class="tiny">Cost: ${up.maxLevel && lvl >= up.maxLevel ? 'MAX' : cost + ' shards'}</span><button ${save.metaShards < cost || (up.maxLevel && lvl >= up.maxLevel) ? 'disabled' : ''}>Buy</button></div>
      `;
    card.querySelector('button').onclick = () => {
      if (save.metaShards < cost) return;
      save.metaShards -= cost;
      save.permanent[up.id] = lvl + 1;
      saveGame();
      applyPermanentUpgradeToCurrentRun(up.id);
      renderMenuData();
      showToast(`${up.name} upgraded`);
    };
    els.permCards.appendChild(card);
  }
  renderPermanentRuntimeCards();
}

function permanentBonusText(id, lvl) {
  if (id === 'startingGold') return `+${lvl * 60} starting gold`;
  if (id === 'baseDamage') return `+${(lvl * 2.5).toFixed(1)} castle damage`;
  if (id === 'attackSpeed') return `${Math.round((1 - Math.pow(.95, lvl)) * 100)}% faster castle attacks`;
  if (id === 'gameSpeedCap') return `speed buttons up to ${Math.min(10, 3 + lvl)}x`;
  if (id === 'baseHealth') return `+${lvl * 35} castle health`;
  if (id === 'researchDiscount') return `${Math.round(Math.min(.45, lvl * .05) * 100)}% cheaper research`;
  if (id === 'turretPower') return `+${lvl * 6}% turret damage`;
  return 'No bonus';
}

function unmetResearchPrereqs(id) {
  const req = RESEARCH_PREREQS[id];
  if (!req) return [];
  return (Array.isArray(req) ? req : [req]).filter(r => !hasUnlock(r));
}

function isResearchEligible(item) {
  if (hasUnlock(item.id)) return false;
  return unmetResearchPrereqs(item.id).length === 0;
}

function researchReqText(id) {
  return unmetResearchPrereqs(id).map(req => RESEARCH.find(x => x.id === req)?.name || req).join(', ');
}

function getResearchCost() {
  const unlockedCount = RESEARCH.filter(r => hasUnlock(r.id)).length;
  const discount = Math.min(.45, (save.permanent.researchDiscount || 0) * .05);
  return Math.floor((12 + unlockedCount * 4) * (1 - discount));
}

function renderResearchCards() {
  const cost = getResearchCost();
  els.researchCostText.textContent = cost;
  els.openResearchBtn.disabled = save.metaShards < cost || !RESEARCH.some(isResearchEligible);
  els.researchCards.innerHTML = '';
  for (const r of RESEARCH) {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
        <div class="cardTitle"><span>${r.name}</span><span class="${hasUnlock(r.id) ? 'greenText' : isResearchEligible(r) ? 'goldText' : 'redText'}">${hasUnlock(r.id) ? 'Unlocked' : isResearchEligible(r) ? 'Can Roll' : 'Locked'}</span></div>
        <div class="cardDesc">${r.desc}</div>
        <div class="tiny">Category: ${r.cat}${researchReqText(r.id) ? ` - Requires ${researchReqText(r.id)}` : ''}</div>
      `;
    els.researchCards.appendChild(card);
  }
}

function openResearchCrate() {
  const locked = RESEARCH.filter(isResearchEligible);
  if (!locked.length) return showToast('Everything is already researched');
  const cost = getResearchCost();
  if (save.metaShards < cost) return showToast('Not enough Meta Shards');
  save.metaShards -= cost;
  saveGame();
  renderMenuData();

  const result = locked[Math.floor(Math.random() * locked.length)];
  els.researchOverlay.classList.add('active');
  els.closeResearchBtn.disabled = true;
  els.researchResult.textContent = 'Rolling...';
  els.reel.style.transition = 'none';
  els.reel.style.transform = 'translateX(0px)';
  els.reel.innerHTML = '';

  const pool = [];
  for (let i = 0; i < 34; i++) pool.push(locked[Math.floor(Math.random() * locked.length)]);
  pool.push(result);
  for (let i = 0; i < 8; i++) pool.push(locked[Math.floor(Math.random() * locked.length)]);
  for (const item of pool) {
    const div = document.createElement('div');
    div.className = 'reelItem';
    div.innerHTML = `<b>${item.name}</b><span>${item.cat}</span>`;
    els.reel.appendChild(div);
  }

  requestAnimationFrame(() => {
    const itemW = 200;
    const index = 34;
    const wrapW = document.querySelector('.reelWrap').clientWidth;
    const targetX = -(index * itemW) + wrapW / 2 - 95;
    els.reel.style.transition = 'transform 4s cubic-bezier(.12,.82,.13,1)';
    els.reel.style.transform = `translateX(${targetX}px)`;
  });

  setTimeout(() => {
    addUnlock(result.id);
    els.researchResult.innerHTML = `<b class="greenText">Unlocked: ${result.name}</b><br>${result.desc}`;
    els.closeResearchBtn.disabled = false;
    renderMenuData();
    rebuildRuntimeUI();
    rebuildPlaceBar();
  }, 4200);
}

function heroUpgradeCost(heroId, upId) {
  const lvl = heroLevels(heroId)[upId] || 0;
  return Math.floor(8 * Math.pow(1.55, lvl));
}

function renderHeroCards() {
  els.heroCards.innerHTML = '';
  const info = document.createElement('div');
  info.className = 'section';
  info.innerHTML = `<b>Hero system</b><br><span class="small">Research heroes in the Research tab. Researched heroes join every run automatically, move independently, attack enemies, can be attacked, and respawn after being defeated. Once any hero is discovered, Hero Barracks becomes placeable.</span>`;
  els.heroCards.appendChild(info);

  for (const h of HEROES) {
    const unlocked = hasUnlock(h.unlock);
    const levels = heroLevels(h.id);
    const stats = heroComputedStats(h);
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
        <div class="cardTitle"><span>${h.name}</span><span class="${unlocked ? 'greenText' : 'redText'}">${unlocked ? 'Researched' : 'Locked'}</span></div>
        <div class="cardDesc">${h.desc}</div>
        <div class="tiny">
          HP ${Math.round(stats.maxHp)} - Def ${Math.round(stats.defence*100)}% - Damage ${stats.damage.toFixed(1)} - Attack ${(1000/stats.fireDelay).toFixed(2)}/s - Crit ${Math.round(stats.crit*100)}%
        </div>
        <div class="grid1 heroUpgradeButtons"></div>
      `;
    const holder = card.querySelector('.heroUpgradeButtons');
    for (const up of HERO_UPS) {
      const lvl = levels[up.id] || 0;
      const cost = heroUpgradeCost(h.id, up.id);
      const btn = document.createElement('button');
      btn.disabled = !unlocked || save.metaShards < cost;
      btn.innerHTML = `<div style="display:flex;justify-content:space-between;gap:6px;"><span>${up.name} Lv ${lvl}</span><span class="goldText">${cost} shards</span></div><div class="tiny">${up.desc}</div>`;
      btn.onclick = () => {
        if (!hasUnlock(h.unlock) || save.metaShards < cost) return;
        save.metaShards -= cost;
        heroLevels(h.id)[up.id] = lvl + 1;
        saveGame();
        renderMenuData();
        showToast(`${h.name} ${up.name} upgraded`);
      };
      holder.appendChild(btn);
    }
    els.heroCards.appendChild(card);
  }

  renderEquipmentCards();
}

function renderEquipmentCards() {
  if (!els.heroCards) return;
  const section = document.createElement('div');
  section.className = 'section';
  const hasRun = !!(game && game.running);
  const hasBarracks = hasRun && game.placeables.some(p => p.kind === 'barracks' && p.hp > 0);
  const hasMarket = hasRun && game.placeables.some(p => p.kind === 'equipment_market' && p.hp > 0);
  const hasBank = hasRun && game.placeables.some(p => p.kind === 'equipment_bank' && p.hp > 0);
  const hasBench = hasRun && game.placeables.some(p => p.kind === 'salvage_bench' && p.hp > 0);
  const banked = save.bankedEquipment ? equipmentSummary(save.bankedEquipment) : '<span class="tiny">No item banked for next run.</span>';
  section.innerHTML = `
      <h2>Equipment</h2>
      <div class="small">
        Weapons and armour can be equipped only after a Hero Barracks is placed. Each hero can hold one weapon and one armour.
        If a hero dies while carrying equipment, those equipped items are destroyed forever.
      </div>
      <div class="tiny" style="margin-top:8px;">Banked item for next run: ${banked}</div>
      <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:10px;">
        <button id="buyMarketPackBtn" ${!hasMarket ? 'disabled' : ''}>Buy 3 Random Market Items</button>
      </div>
      <div class="tiny" style="margin-top:8px;">
        ${hasBarracks ? 'Hero Barracks active: equipping enabled.' : 'Place a Hero Barracks to equip items.'}
        ${hasMarket ? ' Equipment Market active.' : ''}
        ${hasBank ? ' Equipment Bank active.' : ''}${hasBench ? ' Salvage Bench active.' : ''}
      </div>
    `;
  els.heroCards.appendChild(section);
  const buyBtn = section.querySelector('#buyMarketPackBtn');
  if (buyBtn) buyBtn.onclick = buyMarketPack;

  const equippedSection = document.createElement('div');
  equippedSection.className = 'cards';

  if (!hasRun) {
    const empty = document.createElement('div');
    empty.className = 'card';
    empty.innerHTML = '<div class="cardTitle">No active run</div><div class="cardDesc">Start a run to craft, drop, buy, equip, sell, or bank equipment.</div>';
    els.heroCards.appendChild(empty);
    return;
  }

  for (const h of HEROES.filter(hero => hasUnlock(hero.unlock))) {
    const weapon = getEquippedItem(h.id, 'weapon');
    const armor = getEquippedItem(h.id, 'armor');
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
        <div class="cardTitle"><span>${h.name} Loadout</span><span>${hasBarracks ? 'Ready' : 'Needs Barracks'}</span></div>
        <div class="cardDesc">
          <b>Weapon:</b> ${weapon ? equipmentSummary(weapon) : '<span class="tiny">Empty</span>'}<br>
          <b>Armour:</b> ${armor ? equipmentSummary(armor) : '<span class="tiny">Empty</span>'}
        </div>
        <div class="grid2">
          <button ${!weapon ? 'disabled' : ''} data-unequip="${h.id}:weapon">Unequip Weapon</button>
          <button ${!armor ? 'disabled' : ''} data-unequip="${h.id}:armor">Unequip Armour</button>
        </div>
      `;
    equippedSection.appendChild(card);
  }
  els.heroCards.appendChild(equippedSection);

  els.heroCards.querySelectorAll('[data-unequip]').forEach(btn => {
    btn.onclick = () => {
      const [heroId, slot] = btn.dataset.unequip.split(':');
      unequipHeroItem(heroId, slot);
    };
  });

  const inventoryTitle = document.createElement('div');
  inventoryTitle.className = 'section';
  inventoryTitle.innerHTML = `<h3>Run Inventory</h3><div class="small">Ore: <b class="goldText">${game.ores || 0}</b> - Items: <b>${game.equipment.length}</b></div>`;
  els.heroCards.appendChild(inventoryTitle);

  const inv = document.createElement('div');
  inv.className = 'cards';
  for (const item of game.equipment) {
    const rarity = rarityById(item.rarity);
    const card = document.createElement('div');
    card.className = 'card';
    const equippedName = item.equippedTo ? (HEROES.find(h => h.id === item.equippedTo)?.name || item.equippedTo) : '';
    const eligibleHeroes = HEROES.filter(h => hasUnlock(h.unlock));
    card.innerHTML = `
        <div class="cardTitle"><span class="${rarity.className}">${item.name}</span><span>${item.slot === 'armor' ? 'Armour' : 'Weapon'}</span></div>
        <div class="cardDesc">${equipmentSummary(item)}${equippedName ? `<br><span class="greenText">Equipped to ${equippedName}</span>` : ''}</div>
        <div class="grid1 equipButtons"></div>
        <div class="grid2">
          <button data-sell="${item.uid}" ${item.equippedTo ? 'disabled' : ''}>Sell 10%</button>
          <button data-salvage="${item.uid}" ${item.equippedTo || !hasBench ? 'disabled' : ''}>Salvage Ore</button>
          <button data-bank="${item.uid}" ${item.equippedTo || !hasBank || save.bankedEquipment ? 'disabled' : ''}>Bank Next Run</button>
        </div>
      `;
    const holder = card.querySelector('.equipButtons');
    for (const h of eligibleHeroes) {
      const btn = document.createElement('button');
      btn.disabled = !hasBarracks || !!item.equippedTo;
      btn.textContent = `Equip to ${h.name}`;
      btn.onclick = () => equipItemToHero(item.uid, h.id);
      holder.appendChild(btn);
    }
    inv.appendChild(card);
  }
  if (!game.equipment.length) {
    const empty = document.createElement('div');
    empty.className = 'card';
    empty.innerHTML = '<div class="cardTitle">No Equipment Yet</div><div class="cardDesc">Build Copper Mines and Blacksmiths, buy from the Equipment Market, or unlock Lucky Equipment Drops.</div>';
    inv.appendChild(empty);
  }
  els.heroCards.appendChild(inv);

  els.heroCards.querySelectorAll('[data-sell]').forEach(btn => btn.onclick = () => sellEquipment(btn.dataset.sell));
  els.heroCards.querySelectorAll('[data-bank]').forEach(btn => btn.onclick = () => bankEquipment(btn.dataset.bank));
  els.heroCards.querySelectorAll('[data-salvage]').forEach(btn => btn.onclick = () => salvageEquipment(btn.dataset.salvage));
}

function minAllowedZoom() {
  return game ? (game.maxViewZoom || 1) : 1;
}

function maxAllowedZoom() {
  return 2.35;
}

function setCameraZoom(nextZoom) {
  if (!game) return;
  game.cameraZoom = clamp(nextZoom, minAllowedZoom(), maxAllowedZoom());
  updateStats();
}

function screenToWorld(x, y) {
  const z = game ? game.cameraZoom : 1;
  return { x:(x - canvas.width/2) / z, y:(y - canvas.height/2) / z };
}

function resize() {
  canvas.width = window.innerWidth * devicePixelRatio;
  canvas.height = window.innerHeight * devicePixelRatio;
  canvas.style.width = window.innerWidth + 'px';
  canvas.style.height = window.innerHeight + 'px';
  ctx.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0);
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

function loop(t) {
  const realDt = Math.min(50, t - lastT);
  lastT = t;
  const speed = game && game.running ? (game.gameSpeed || 1) : 1;
  let remaining = realDt * speed;
  while (remaining > 0) {
    const step = Math.min(50, remaining);
    simT += step;
    try {
      update(step, simT);
    } catch (err) {
      console.error('Update failed', err);
      remaining = 0;
      break;
    }
    remaining -= step;
  }
  try {
    draw();
  } catch (err) {
    console.error('Draw failed', err);
  }
  requestAnimationFrame(loop);
}

function anyHeroUnlocked() {
  return HEROES.some(h => hasUnlock(h.unlock));
}

const HEROES = [
  { id:'summoner', unlock:'hero_summoner', name:'Summoner', color:'#cf8cff', desc:'Low health and defence. Summons up to 10 weak defenders.', hp:55, defence:.05, damage:3.5, range:95, fireDelay:1150, speed:58, crit:.04, summon:true },
  { id:'archer', unlock:'hero_archer', name:'Archer', color:'#75d7ff', desc:'Quick ranged attacks with low damage. Vulnerable if enemies reach them.', hp:70, defence:.10, damage:6, range:190, fireDelay:420, speed:72, crit:.10 },
  { id:'paladin', unlock:'hero_paladin', name:'Paladin', color:'#ffd36b', desc:'Huge defence and good health, but low attack.', hp:210, defence:.68, damage:8, range:34, fireDelay:850, speed:46, crit:.05 },
  { id:'ninja', unlock:'hero_ninja', name:'Ninja', color:'#e9f3ff', desc:'Very high attack and crit chance, but low defence.', hp:68, defence:.08, damage:24, range:36, fireDelay:520, speed:98, crit:.34 },
  { id:'mage', unlock:'hero_mage', name:'Mage', color:'#6db7ff', desc:'Ranged area damage. Low defence and health.', hp:60, defence:.06, damage:13, range:165, fireDelay:980, speed:56, crit:.08, area:52 },
];

const HERO_UPS = [
  { id:'damage', name:'Attack', desc:'+15% hero damage per level.' },
  { id:'health', name:'Health', desc:'+20% hero health per level.' },
  { id:'defence', name:'Defence', desc:'+4% damage reduction per level.' },
  { id:'speed', name:'Attack Speed', desc:'Hero attacks 8% faster per level.' },
  { id:'crit', name:'Crit', desc:'+3% crit chance per level.' },
  { id:'respawn', name:'Recovery Time', desc:'Heroes revive 2 waves sooner per level, down to a 6-wave minimum.' },
];
const RARITIES = [
  { id:'common', name:'Common', color:'#b7bec8', className:'rarity-common', mult:.75, attrChance:.10, maxAttrs:1, weight:48 },
  { id:'standard', name:'Standard', color:'#8fd3ff', className:'rarity-standard', mult:1.0, attrChance:.22, maxAttrs:1, weight:30 },
  { id:'rare', name:'Rare', color:'#6bf0a8', className:'rarity-rare', mult:1.35, attrChance:.38, maxAttrs:2, weight:14 },
  { id:'super_rare', name:'Super Rare', color:'#4f7dff', className:'rarity-super_rare', mult:1.75, attrChance:.55, maxAttrs:2, weight:6 },
  { id:'legendary', name:'Legendary', color:'#d99bff', className:'rarity-legendary', mult:2.35, attrChance:.72, maxAttrs:3, weight:1.7 },
  { id:'godly', name:'Godly', color:'#ffd66e', className:'rarity-godly', mult:3.15, attrChance:.90, maxAttrs:4, weight:.3 },
];

const EQUIPMENT_BASES = [
  { id:'long_sword', name:'Long Sword', slot:'weapon', baseDamage:18, speedMod:1.22, rangeBonus:0, desc:'Higher damage, slower to use.' },
  { id:'knife', name:'Knife', slot:'weapon', baseDamage:8, speedMod:.78, rangeBonus:0, desc:'Quick attacks with lower damage.' },
  { id:'staff', name:'Staff', slot:'weapon', baseDamage:20, speedMod:1.30, rangeBonus:80, desc:'High ranged damage, slow speed.' },
  { id:'bow', name:'Bow and Arrow', slot:'weapon', baseDamage:12, speedMod:.86, rangeBonus:120, desc:'Quick ranged damage, not extremely high.' },
  { id:'armour', name:'Armour', slot:'armor', baseDefence:.12, baseHealth:34, speedMod:1.05, desc:'Adds defence and health.' },
];

const EQUIPMENT_ATTRIBUTES = [
  { id:'freeze', name:'Freeze' },
  { id:'poison', name:'Poison' },
  { id:'flame', name:'Flame' },
  { id:'double_attack', name:'Double Attack' },
  { id:'healing', name:'Healing' },
  { id:'coins', name:'Coins' },
  { id:'bleed', name:'Bleed' },
  { id:'crit_chance', name:'Crit Chance' },
];

function rarityById(id) {
  return RARITIES.find(r => r.id === id) || RARITIES[0];
}

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const houseSprite = new Image();
houseSprite.src = new URL('../assets/house-blue.png', import.meta.url).href;
const loggerSprite = new Image();
let loggerSpriteProcessed = null;
loggerSprite.crossOrigin = 'anonymous';
loggerSprite.src = new URL('../assets/logger-white-background.png', import.meta.url).href;
loggerSprite.onload = () => {
  loggerSpriteProcessed = makeBrightBackgroundTransparent(loggerSprite);
};
const woodWallSprite = new Image();
let woodWallSpriteProcessed = null;
woodWallSprite.crossOrigin = 'anonymous';
woodWallSprite.src = new URL('../assets/wall-white-background.png', import.meta.url).href;
woodWallSprite.onload = () => {
  woodWallSpriteProcessed = makeBrightBackgroundTransparent(woodWallSprite);
};
const stoneWallSprite = new Image();
let stoneWallSpriteProcessed = null;
stoneWallSprite.crossOrigin = 'anonymous';
stoneWallSprite.src = new URL('../assets/stone-wall-white-background.png', import.meta.url).href;
stoneWallSprite.onload = () => {
  stoneWallSpriteProcessed = makeBrightBackgroundTransparent(stoneWallSprite);
};

function makeBrightBackgroundTransparent(img) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const cctx = c.getContext('2d', { willReadFrequently: true });
  cctx.drawImage(img, 0, 0);
  const imageData = cctx.getImageData(0, 0, c.width, c.height);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const avg = (r + g + b) / 3;
    if (avg > 210 && max - min < 18) data[i + 3] = 0;
  }
  cctx.putImageData(imageData, 0, 0);
  return c;
}

function updateMouseFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  mouse.x = e.clientX - rect.left;
  mouse.y = e.clientY - rect.top;
  const w = screenToWorld(mouse.x, mouse.y);
  mouse.worldX = w.x;
  mouse.worldY = w.y;
}

canvas.addEventListener('mousemove', updateMouseFromEvent);
canvas.addEventListener('wheel', e => {
  if (!game || inMenu) return;
  e.preventDefault();
  updateMouseFromEvent(e);
  const factor = e.deltaY < 0 ? 1.10 : .90;
  setCameraZoom((game.cameraZoom || 1) * factor);
  updateMouseFromEvent(e);
}, { passive:false });
canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  updateMouseFromEvent(e);
  if (!inMenu && selectedPlaceable) {
    e.preventDefault();
    placeObject(mouse.worldX, mouse.worldY);
  }
});
window.addEventListener('keydown', e => {
  keys[e.key] = true;
  if (e.key === 'Escape') {
    selectedPlaceable = null;
    wallBuildStart = null;
    rebuildPlaceBar();
  }
  if (e.key.toLowerCase() === ' ') startWave();
});
window.addEventListener('keyup', e => keys[e.key] = false);
window.addEventListener('resize', resize);

function setActiveMenuTab(tabId) {
  const tabs = Array.from(document.querySelectorAll('.tabBtn'));
  const contents = Array.from(document.querySelectorAll('.tabContent'));
  if (!tabs.length || !contents.length) return;
  let target = tabId ? document.getElementById(tabId) : null;
  if (!target) {
    const activeBtn = tabs.find(t => t.classList.contains('active'));
    target = activeBtn ? document.getElementById(activeBtn.dataset.tab) : null;
  }
  if (!target) target = contents[0];
  const activeId = target.id;
  tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === activeId));
  contents.forEach(c => c.classList.toggle('active', c.id === activeId));
}

function setupMenuTabs() {
  const tabHost = document.querySelector('#mainMenu .tabs');
  if (!tabHost) return;
  tabHost.addEventListener('click', (e) => {
    const btn = e.target.closest('.tabBtn');
    if (!btn) return;
    const tabId = btn.dataset.tab;
    if (!tabId) return;
    setActiveMenuTab(tabId);
    renderMenuData();
  });
  setActiveMenuTab();
}

function setupUiHandlers() {
  setupMenuTabs();

  const playBtn = document.getElementById('playBtn');
  if (playBtn) playBtn.onclick = () => {
    inMenu = false;
    els.mainMenu.classList.remove('active');
    if (!game || !game.running) createNewRun();
  };
  const menuBtn = document.getElementById('menuBtn');
  if (menuBtn) menuBtn.onclick = () => {
    inMenu = true;
    els.mainMenu.classList.add('active');
    setActiveMenuTab();
    renderMenuData();
  };
  const pauseBtn = document.getElementById('pauseBtn');
  if (pauseBtn) pauseBtn.onclick = () => {
    paused = !paused;
    pauseBtn.textContent = paused ? 'Resume' : 'Pause';
  };
  const startWaveBtn = document.getElementById('startWaveBtn');
  if (startWaveBtn) startWaveBtn.onclick = startWave;
  const openResearchBtn = document.getElementById('openResearchBtn');
  if (openResearchBtn) openResearchBtn.onclick = openResearchCrate;
  const closeResearchBtn = document.getElementById('closeResearchBtn');
  if (closeResearchBtn) closeResearchBtn.onclick = () => els.researchOverlay.classList.remove('active');
  if (els.matchSellGoodsBtn) els.matchSellGoodsBtn.onclick = sellGoods;
  if (els.matchSellResourcesBtn) els.matchSellResourcesBtn.onclick = sellAllResources;
  const deathMenuBtn = document.getElementById('deathMenuBtn');
  if (deathMenuBtn) deathMenuBtn.onclick = () => {
    els.deathScreen.classList.remove('active');
    els.mainMenu.classList.add('active');
    inMenu = true;
    setActiveMenuTab();
    renderMenuData();
  };
  const newRunBtn = document.getElementById('newRunBtn');
  if (newRunBtn) newRunBtn.onclick = () => {
    els.deathScreen.classList.remove('active');
    inMenu = false;
    createNewRun();
  };
}

function playFromMenu() {
  inMenu = false;
  els.mainMenu.classList.remove('active');
  if (!game || !game.running) createNewRun();
}

window.__tdDebug = () => ({
  inMenu,
  selectedPlaceable,
  waveActive: !!game?.waveActive,
  wave: game?.wave,
  enemiesToSpawn: game?.enemiesToSpawn,
  enemies: (game?.enemies || []).map(e => ({ type:e.type, x:Math.round(e.x), y:Math.round(e.y), hp:Math.round(e.hp), radius:e.radius })),
  placeables: (game?.placeables || []).map(p => ({ id:p.id, kind:p.kind, x:Math.round(p.x), y:Math.round(p.y), radius:p.radius, hp:Math.round(p.hp) })),
  drawErrors: game?.drawErrors || null,
});

resize();
setupUiHandlers();
window.__tdOpenTab = (tabId) => {
  setActiveMenuTab(tabId);
  renderMenuData();
};
window.__tdPlay = () => playFromMenu();
createNewRun();
renderMenuData();
rebuildSpeedControls();
requestAnimationFrame(loop);




















