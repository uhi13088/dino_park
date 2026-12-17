const assert = require('node:assert/strict');
const w = require('./world-data.cjs');
const place = require('./placement.cjs');
const branchRoads = require('./branch-road.cjs');
const regions = {
  'crescent-bay': {
    label: [258, 637],
    anchor: [329, 517],
    use: '선착장과 정문 앞을 비워 두고 파크 양옆으로 넓혀요.',
    color: '#ffd469',
  },
  'fern-forest': {
    label: [433, 141],
    anchor: [441, 296],
    use: '숲 가장자리에서 작은 전시들을 연결해요. 조사 지점에 건물을 놓아도 파견은 유지돼요.',
    color: '#79efb5',
  },
  'central-meadow': {
    label: [902, 493],
    anchor: [894, 493],
    use: '가장 넓은 연속 평지예요. 대형 서식지와 사파리를 여러 필지에 걸쳐 설계할 수 있어요.',
    color: '#cde866',
  },
  'layered-ridge': {
    label: [1056, 120],
    anchor: [1055, 273],
    use: '암벽과 동굴 아래의 평지를 이용해요. 동굴 내부 조사는 지상 시설과 분리해요.',
    color: '#ffad76',
  },
  'waterfall-mouth': {
    label: [1473, 485],
    anchor: [1310, 429],
    use: '폭포 양쪽으로 길게 뻗는 두 끝에서 물가를 조망해요. 습지는 자연 상태로 남겨요.',
    color: '#6ee4ff',
  },
};
// The layout annotation layer uses exact game coordinates. The concept illustration
// behind it is not consulted for coastline, parcel ownership, or expedition rules.
function contains([x, y], poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = poly[i],
      [c, d] = poly[j];
    if (b > y !== d > y && x < a + ((y - b) * (c - a)) / (d - b)) hit = !hit;
  }
  return hit;
}
function mark(xy, sea) {
  assert.equal(contains(xy, w.coast), !sea, 'wrong side of coastline at ' + xy);
  return w.parcels.find((p) => contains(xy, p.polygon))?.id;
}
const areas = w.areas.map(({ id, name, kind, spots }) => {
  const { spots: points, ...info } = place[id];
  assert.deepEqual(Object.keys(points).sort(), spots.map((s) => s.id).sort());
  const sea = id === 'coast' || id === 'deep-sea';
  if (info.floor) assert.equal(mark(info.anchor, false), undefined);
  return {
    id,
    name,
    kind,
    ...info,
    spots: spots.map(({ id: key, name, stars, targets }) => {
      const xy = points[key] === 'meadow' ? w.meadow : points[key];
      const parcel = info.floor ? undefined : mark(xy, sea);
      return { id: key, name, stars, targets, xy, parcel };
    }),
  };
});
const parcels = w.parcels;
const start = w.start;
const roads = branchRoads(start, parcels);
const lookup = new Map([start, ...parcels].map((p) => [p.id, p]));
// Shortest path by edges in the actual plot graph. Starting scenario only,
// no level skipping, speculative leader discount, or change of save state.
const cells = new Set();
for (const {
  bounds: { x, y, width, height },
} of lookup.values()) {
  for (let i = x; i < x + width; i++) for (let j = y; j < y + height; j++) cells.add(i + ',' + j);
}
assert.equal(cells.size, w.ownedMax, 'Overlapping plots');
const paths = new Map([[start.id, []]]);
for (const [id, r] of paths) {
  for (const next of lookup.get(id).adjacent) {
    if (!paths.has(next)) paths.set(next, [...r, next]);
  }
}
assert.equal(paths.size, parcels.length + 1);
for (const [id, region] of Object.entries(regions)) {
  const plots = parcels.filter((p) => p.region === id);
  region.name = plots[0].regionName;
  region.tiles = plots.reduce((s, p) => s + p.tileCount, 0);
  region.count = plots.length;
  const distance = (p) =>
    Math.hypot(p.center[0] - region.anchor[0], p.center[1] - region.anchor[1]);
  region.sample = plots.sort((a, b) => distance(a) - distance(b))[0].id;
}
// Cancel shared edges; form a single quiet boundary instead of 198 outlines.
function outline(ps) {
  const edges = new Map();
  for (const p of ps)
    p.polygon.forEach((pt, i) => {
      const next = p.polygon[(i + 1) % 4],
        key = [pt, next].sort().join(':');
      if (edges.has(key)) edges.delete(key);
      else edges.set(key, [pt, next]);
    });
  let path = '';
  while (edges.size) {
    const [key, [from, to]] = edges.entries().next().value;
    edges.delete(key);
    path += 'M' + from + 'L' + to;
    let last = to;
    while (last.join() !== from.join()) {
      const edge = [...edges].find(([, pts]) => pts[0].join() === last.join());
      assert(edge, 'open parcel edge');
      edges.delete(edge[0]);
      last = edge[1][1];
      path += 'L' + last;
    }
    path += 'Z';
  }
  return path;
}
const all = areas.flatMap((a) => a.spots);
assert.equal(areas.length, 10);
assert(areas.every((a) => a.spots.length === 8));
assert.equal(new Set(all.map((s) => s.id)).size, 80);
assert.equal(lookup.get(all.find((s) => s.id === 'park-meadow').parcel).name, '초승달 만 6');
const { coast, branchRoundTripSeconds, ...world } = w;
module.exports = {
  ...world,
  regions,
  areas,
  roadRates: { gold: branchRoads.goldPerTile, seconds: branchRoads.secondsPerTile },
  outline: outline([start, ...parcels]),
  parcels: parcels.map(({ adjacent, regionName, bounds, ...p }) => {
    const road = roads.get(p.id);
    return {
      ...p,
      route: paths.get(p.id),
      road: road && { ...road, roundTrip: branchRoundTripSeconds(road.length) },
    };
  }),
};
