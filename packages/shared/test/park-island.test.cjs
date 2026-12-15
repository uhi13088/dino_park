const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  CRESCENT_BAY_PIER_ART,
  DEFAULT_PARK_ISLAND_LAYOUT,
  PARK_ISLAND_REGIONS,
  containsIslandLand,
  getAdjacentIslandParcels,
  getHarborTrail,
  getIslandArtFrame,
  getIslandHarborPoints,
  getIslandLandArea,
  getIslandParcel,
  getIslandParcelCatalog,
  islandArtTile,
  isIslandParcelDry,
  projectIslandArt,
  projectIslandTile,
  resolveParkIslandLayout,
} = require('../dist/index.js');

const layout = DEFAULT_PARK_ISLAND_LAYOUT;
const starter = { x: 0, y: 0, width: 20, height: 20 };

test('scales the bay-side starter to the approved proportion and preserves larger saves', () => {
  const starterShare = 400 / getIslandLandArea(layout);
  assert(starterShare >= 0.015 && starterShare <= 0.017);
  assert(getIslandArtFrame('legacy').width / getIslandArtFrame(layout).width > 3);
  assert.equal(resolveParkIslandLayout(20, 20), layout);
  assert.equal(resolveParkIslandLayout(28, 28), layout);
  assert.equal(resolveParkIslandLayout(64, 64), 'legacy');
  assert.equal(resolveParkIslandLayout(100, 100), 'legacy');
  const previousParcel = { x: 20, y: 7, width: 4, height: 4 };
  assert.equal(resolveParkIslandLayout(20, 20, previousParcel), layout);
  assert(isIslandParcelDry(previousParcel, layout));
  const pier = islandArtTile(CRESCENT_BAY_PIER_ART.landfall, layout);
  assert(containsIslandLand(pier, layout));
  assert(pier.y > 28.1, 'The 28×28 plot leaves the original pier approach outside of the fence');
});

for (const registration of [layout, 'legacy']) {
  test(`${registration} parcels are dry, non-overlapping and connected to nearly half the island`, () => {
    const catalog = getIslandParcelCatalog(registration);
    const owners = new Map();
    const land = new Map([[null, starter]]);
    for (const parcel of catalog) {
      assert.equal(getIslandParcel(parcel.id), parcel);
      assert.equal(parcel.tileCount, parcel.bounds.width * parcel.bounds.height);
      assert(isIslandParcelDry(parcel.bounds, registration), parcel.id);
      land.set(parcel.id, parcel.bounds);
    }
    for (const [id, { x, y, width, height }] of land) {
      for (let dx = 0; dx < width; dx += 1) {
        for (let dy = 0; dy < height; dy += 1) {
          const key = `${x + dx}:${y + dy}`;
          assert(!owners.has(key), `${id} overlaps the owner of ${key}`);
          owners.set(key, id);
        }
      }
    }
    const connected = [null];
    const visited = new Set(connected);
    for (const id of connected) {
      const { x, y, width, height } = land.get(id);
      const boundary = [];
      for (let dx = 0; dx < width; dx += 1) {
        boundary.push(`${x + dx}:${y - 1}`, `${x + dx}:${y + height}`);
      }
      for (let dy = 0; dy < height; dy += 1) {
        boundary.push(`${x - 1}:${y + dy}`, `${x + width}:${y + dy}`);
      }
      for (const cell of boundary) {
        const neighbor = owners.get(cell);
        if (!neighbor || visited.has(neighbor)) continue;
        visited.add(neighbor);
        connected.push(neighbor);
      }
    }
    assert.equal(visited.size, land.size);
    const share = owners.size / getIslandLandArea(registration);
    assert(share >= 0.49 && share <= 0.51, `owned dry land share is ${share}`);
    assert.deepEqual(
      new Set(catalog.map((entry) => entry.region)),
      new Set(Object.keys(PARK_ISLAND_REGIONS)),
    );
    assert(
      catalog.some((parcel) => {
        const art = projectIslandTile(parcel.center, registration);
        return parcel.region === 'waterfall-mouth' && art.x >= 1235 && art.y > 390 && art.y < 465;
      }),
      'The connected territory includes the dry bench next to the waterfall',
    );
    const first = getAdjacentIslandParcels([], [starter], registration);
    assert(first.length >= 4);
    assert(first.every(({ tileCount }) => tileCount >= 40 && tileCount <= 90));
  });
}

test('a bought rectangular extension can share part of the next named parcel', () => {
  const overlap = getIslandParcel(`${layout}:20:0`);
  assert(overlap);
  const existing = { x: 0, y: 0, width: 24, height: 20 };
  assert(getAdjacentIslandParcels([], [existing], layout).includes(overlap));
  assert(!getAdjacentIslandParcels([overlap.id], [existing], layout).includes(overlap));
});

test('the pier stays in place and accessible after all islands parcels are bought', () => {
  for (const registration of [layout, 'legacy']) {
    const points = getIslandHarborPoints(registration);
    assert.deepEqual(
      points.landfall,
      projectIslandArt(CRESCENT_BAY_PIER_ART.landfall, registration),
    );
    assert.deepEqual(points.head, projectIslandArt(CRESCENT_BAY_PIER_ART.head, registration));
    const ownedBounds = getIslandParcelCatalog(registration).map(({ bounds }) => bounds);
    for (const width of [20, 28]) {
      for (const x of [2.5, 12.5]) {
        const approach = [
          { x, y: width - 0.5 },
          { x, y: width + 0.25 },
          { x: x + 0.1, y: width + 0.75 },
        ];
        const path = getHarborTrail(approach, width, width, null, registration, ownedBounds);
        assert(path.length >= 3, `${registration} ${width}×${width} gate at ${x}`);
        assert.deepEqual(path.at(-1), islandArtTile(CRESCENT_BAY_PIER_ART.landfall, registration));
        assert(path.every((point) => containsIslandLand(point, registration)));
      }
    }
  }
});
