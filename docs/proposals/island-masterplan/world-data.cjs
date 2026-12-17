// Node-only input for the proposal. All screen points are [x, y] in the island
// artwork. Only "bounds" and the area figures use game tiles.
const assert = require('node:assert/strict');
const path = require('node:path');

function readCatalogs() {
  const original = process.cwd();
  try {
    process.chdir(path.resolve(__dirname, '../../..'));
    const catalog = require('../../playbook/catalog.cjs');
    return {
      shared: catalog('packages/shared/src/index.ts'),
      game: catalog('packages/game-data/src/index.ts'),
      meadow: catalog('apps/client/src/game/engine/IslandWorld.ts').PARK_MEADOW_SITE,
    };
  } finally {
    process.chdir(original);
  }
}

const { shared, game, meadow } = readCatalogs();
const layout = shared.DEFAULT_PARK_ISLAND_LAYOUT;
assert.equal(layout, 'crescent-v2', 'Check the reference frame before changing island layouts');
const point = ({ x, y }) => [+x.toFixed(3), +y.toFixed(3)];
const projected = (p) => point(shared.projectIslandTile(p, layout));
const parcelCatalog = shared.getIslandParcelCatalog(layout);
const size = shared.INITIAL_GRID_SIZE;
const starterBounds = { x: 0, y: 0, width: size, height: size };

function shape(bounds) {
  // Integer grid positions mark tile centers. Shared half-tile edges keep
  // neighbors aligned, including the narrow strips alongside the first plot.
  const x = bounds.x - 0.5;
  const y = bounds.y - 0.5;
  const right = x + bounds.width;
  const bottom = y + bounds.height;
  return {
    bounds,
    tileCount: bounds.width * bounds.height,
    polygon: [
      { x, y },
      { x: right, y },
      { x: right, y: bottom },
      { x, y: bottom },
    ].map(projected),
    center: projected({ x: (x + right) / 2, y: (y + bottom) / 2 }),
  };
}

const start = {
  id: 'start',
  name: '시작 파크',
  ...shape(starterBounds),
  adjacent: shared.getAdjacentIslandParcels([], [starterBounds], layout).map((p) => p.id),
};
const parcels = parcelCatalog.map(({ id, name, region, bounds, tileCount }) => {
  assert(shared.isIslandParcelDry(bounds, layout), id);
  const adjacent = shared.getAdjacentIslandParcels([id], [], layout).map((p) => p.id);
  if (start.adjacent.includes(id)) adjacent.unshift(start.id);
  return {
    id,
    name,
    region,
    regionName: shared.PARK_ISLAND_REGIONS[region],
    ...shape(bounds),
    adjacent,
    // Full plot only. Existing holdings and leader/research discounts are
    // applied for a particular park by the in-game parcel service.
    price: shared.PARK_PARCELS.goldPerTile * tileCount,
  };
});

const species = (id) => game.getDinosaurById(id).nameKo;
function rewardText(reward) {
  if (reward.type === 'egg') return species(reward.speciesId) + ' 알';
  return reward.items
    .map(({ quality, material, amount }) =>
      [
        shared.MATERIAL_QUALITY_LABELS[quality],
        shared.RESEARCH_MATERIAL_LABELS[material],
        amount + '개',
      ].join(' '),
    )
    .join(' + ');
}

function conditionText(gate = {}) {
  // These are the mission's prerequisites. The live server also checks
  // available scouts, inventory, repeat claims, pending reports and funds.
  const g = gate;
  return [
    g.platform && '첫 관람대 완공',
    g.iguanodon && '이구아노돈 부화·수령',
    g.safety && '2장 안전 목표 완료',
    g.firstHero && '첫 스테고케라톱스 수령',
    g.registered && species(g.registered) + ' 등록',
    g.parkLevel && '파크 Lv.' + g.parkLevel,
    g.labLevel && 'DNA 연구소 Lv.' + g.labLevel,
    g.research && g.research.name + ' Lv.' + g.research.level,
    g.responseLevel && '탐험 대응력 Lv.' + g.responseLevel,
    ...(g.claimed ?? []).map((id) => game.getScoutMission(id).title + ' 보상 수령'),
    g.once && '최초 1회',
  ]
    .filter(Boolean)
    .join(' · ');
}

const areas = game.SCOUT_REGIONS.map(({ id, name, type, spots }) => ({
  id,
  name,
  kind: type,
  spots: spots.map(({ id, name, stars, missionIds }) => {
    const targets = missionIds.map((missionId) => {
      const mission = game.getScoutMission(missionId);
      return {
        id: missionId,
        title: mission.title,
        reward: rewardText(mission.reward),
        condition: conditionText(mission.gate),
        seconds: mission.seconds,
        gold: mission.gold,
        // The same mission may use more fuel at another site.
        fuel: game.getScoutFuelCost(id, missionId),
      };
    });
    const { reward, condition } = targets[0];
    return { id, name, stars, reward, condition, targets };
  }),
}));

const { landfall, head } = shared.CRESCENT_BAY_PIER_ART;
const data = {
  layout,
  cove: [206, 380, 369, 247],
  width: 1816,
  height: 866,
  start,
  parcels,
  coast: shared.getIslandCoast(layout).map(projected),
  meadow: projected(meadow),
  pier: { landfall: point(landfall), head: point(head) },
  landArea: shared.getIslandLandArea(layout),
  ownedMax: parcels.reduce((sum, p) => sum + p.tileCount, start.tileCount),
  unlockLevel: shared.PARK_PARCELS.unlockLevel,
  goldPerTile: shared.PARK_PARCELS.goldPerTile,
  branch: {
    ...shared.PARK_BRANCH,
    vehicles: Object.fromEntries(
      Object.entries(shared.PARK_BRANCH.vehicles).map(([id, v]) => [
        id,
        { ...v, minimum: shared.branchMinimumRiders(v.goldPerTrip) },
      ]),
    ),
  },
  ticketPrice: shared.PARK_ADMISSION.ticketPrice,
  branchRoundTripSeconds: shared.branchRoundTripSeconds,
  areas,
};

module.exports = data;
