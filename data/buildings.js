export const BUILDING_SIZE_SCALE = 0.13;

export const PLACEABLES = {
  house: { name:'House', cost:25, hp:70, radius:16, color:'#f0e1b6', kind:'house', blocks:true, resourceCost:{ logs:5 } },
  apartment: { name:'Apartment', cost:220, hp:120, radius:18, color:'#c7d8ff', kind:'apartment', blocks:true, workerNeed:0, resourceCost:{ planks:12, stone:8 } },
  hotel: { name:'Hotel', cost:480, hp:150, radius:20, color:'#ffd66e', kind:'hotel', blocks:true, workerNeed:1, resourceCost:{ bricks:8, planks:12 } },
  logger: { name:'Logger Building', cost:80, hp:90, radius:19, color:'#8f6337', kind:'logger', blocks:true, workerNeed:1 },
  sawmill: { name:'Sawmill', cost:140, hp:110, radius:22, color:'#b77c43', kind:'sawmill', blocks:true, workerNeed:2 },
  stone_quarry: { name:'Stone Quarry', cost:150, hp:130, radius:23, color:'#8d99a6', kind:'stone_quarry', blocks:true, workerNeed:2 },
  masonry_yard: { name:'Masonry Yard', cost:190, hp:135, radius:23, color:'#b7bec8', kind:'masonry_yard', blocks:true, workerNeed:2 },
  charcoal_kiln: { name:'Charcoal Kiln', cost:150, hp:110, radius:20, color:'#5d6170', kind:'charcoal_kiln', blocks:true, workerNeed:1 },
  power_plant: { name:'Power Plant', cost:260, hp:150, radius:24, color:'#72c2ff', kind:'power_plant', blocks:true, workerNeed:3 },
  factory: { name:'Factory', cost:620, hp:190, radius:28, color:'#d99bff', kind:'factory', blocks:true, workerNeed:4, powerNeed:2 },
  wood_wall: { name:'Wood Wall', cost:30, hp:10, radius:13, color:'#9a6b3b', kind:'wall', blocks:true },
  thick_wood_wall: { name:'Thick Wood Wall', cost:75, hp:50, radius:17, color:'#b57b42', kind:'wall', blocks:true },
  stone_wall: { name:'Stone Wall', cost:120, hp:100, radius:15, color:'#9aa4ad', kind:'wall', blocks:true },
  tall_stone_wall: { name:'Tall Stone Wall', cost:220, hp:250, radius:18, color:'#c1c8d0', kind:'wall', blocks:true },
  spike_trap: { name:'Spike Trap', cost:95, hp:60, radius:18, color:'#d4d4d4', kind:'trap', blocks:false, damage:18, cooldown:550 },
  ice_turret: { name:'Ice Turret', cost:260, hp:120, radius:20, color:'#75d7ff', kind:'turret', turretType:'ice' },
  cannon_turret: { name:'Cannon Turret', cost:340, hp:160, radius:23, color:'#ffb35c', kind:'turret', turretType:'cannon' },
  minigun_turret: { name:'Mini Gun Turret', cost:310, hp:110, radius:19, color:'#d8f07b', kind:'turret', turretType:'minigun' },
  farm: { name:'Farm', cost:45, hp:90, radius:14, color:'#75d16b', kind:'farm', blocks:false, workerNeed:1, resourceCost:{ logs:2 } },
  tax_office: { name:'Tax Office', cost:420, hp:110, radius:24, color:'#ffd36e', kind:'tax', blocks:false },
  repair_station: { name:'Repair Station', cost:360, hp:130, radius:23, color:'#62ef9d', kind:'support', supportType:'repair', blocks:false },
  command_beacon: { name:'Command Beacon', cost:470, hp:120, radius:24, color:'#cf8cff', kind:'support', supportType:'damage', blocks:false },
  copper_mine: { name:'Copper Mine', cost:380, hp:140, radius:24, color:'#c9855a', kind:'mine', blocks:true },
  blacksmith: { name:'Blacksmith', cost:540, hp:170, radius:26, color:'#e06f47', kind:'blacksmith', blocks:true },
  equipment_bank: { name:'Equipment Bank', cost:460, hp:150, radius:24, color:'#8fd3ff', kind:'equipment_bank', blocks:true },
  equipment_market: { name:'Equipment Market', cost:620, hp:160, radius:26, color:'#ffd66e', kind:'equipment_market', blocks:true },
  shield_generator: { name:'Shield Generator', cost:520, hp:120, radius:20, color:'#8fd3ff', kind:'shield_generator', blocks:true },
  emergency_shelter: { name:'Emergency Shelter', cost:430, hp:160, radius:22, color:'#62ef9d', kind:'shelter', blocks:true },
  watch_tower: { name:'Watch Tower', cost:380, hp:130, radius:20, color:'#d8f07b', kind:'watch_tower', blocks:true },
  war_drum: { name:'War Drum', cost:330, hp:105, radius:18, color:'#ff8f66', kind:'war_drum', blocks:false },
  gold_mint: { name:'Gold Mint', cost:560, hp:150, radius:22, color:'#ffd66e', kind:'gold_mint', blocks:true },
  warehouse: { name:'Warehouse', cost:360, hp:180, radius:24, color:'#b7bec8', kind:'warehouse', blocks:true },
  gem_mine: { name:'Gem Mine', cost:1200, hp:170, radius:24, color:'#d99bff', kind:'gem_mine', blocks:true },
  salvage_bench: { name:'Salvage Bench', cost:410, hp:130, radius:20, color:'#c9855a', kind:'salvage_bench', blocks:true },
  moat_segment: { name:'Moat Segment', cost:80, hp:80, radius:16, color:'#4f9dff', kind:'moat', blocks:false },
  thorn_hedge: { name:'Thorn Hedge', cost:95, hp:35, radius:14, color:'#75d16b', kind:'thorn_hedge', blocks:true },
  hero_barracks: { name:'Hero Barracks', cost:520, hp:240, radius:28, color:'#ffffff', kind:'barracks', blocks:true },
};

export const PLACE_TABS = [
  { id:'housing', name:'Housing', ids:['house','farm','apartment','hotel'] },
  { id:'raw', name:'Raw Industry', ids:['farm','logger','stone_quarry','gem_mine','copper_mine'] },
  { id:'industry', name:'Industry', ids:['warehouse','sawmill','masonry_yard','charcoal_kiln','power_plant','factory','blacksmith','gold_mint','salvage_bench','equipment_bank','equipment_market'] },
  { id:'defence', name:'Defences', ids:['wood_wall','thick_wood_wall','stone_wall','tall_stone_wall','thorn_hedge','moat_segment','spike_trap','shield_generator','emergency_shelter'] },
  { id:'offensive', name:'Offensive', ids:['ice_turret','cannon_turret','minigun_turret','repair_station','command_beacon','watch_tower','war_drum','hero_barracks'] },
];

for (const def of Object.values(PLACEABLES)) {
  def.originalRadius = def.radius;
  def.radius = Math.max(2, Math.round(def.radius * BUILDING_SIZE_SCALE));
}

