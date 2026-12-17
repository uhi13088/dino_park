const assert = require('node:assert/strict');
const test = require('node:test');
const { start, parcels } = require('./world-data.cjs');
const branchRoads = require('./branch-road.cjs');
const { getParkBranchRoads } = require('../../playbook/catalog.cjs')(
  require.resolve('../../../packages/shared/src/utils/park-branch-road.utils.ts'),
);

const roads = branchRoads(start, parcels);

function cell(x, y) {
  return { id: `${x},${y}`, bounds: { x, y, width: 1, height: 1 } };
}

test('main park expansions supply road origins and exclude overlapping and adjacent destinations', () => {
  const row = [0, 1, 2, 3].map((x) => cell(x, 0));
  const origins = [row[0].bounds, row[1].bounds];
  const result = getParkBranchRoads(origins, row);
  assert.deepEqual([...result.keys()], ['3,0']);
  assert.deepEqual(result.get('3,0'), {
    start: { x: 1, y: 0 },
    end: { x: 3, y: 0 },
    tiles: [{ x: 2, y: 0 }],
    length: 1,
    cost: 200,
    seconds: 120,
  });
});

test('blocked tiles require a detour, including when the only direct border is closed', () => {
  const origins = [cell(0, 0).bounds];
  const lots = [cell(1, 0), cell(2, 0), cell(0, 1), cell(1, 1), cell(2, 1)];
  const result = getParkBranchRoads(origins, lots, [{ x: 1, y: 0 }]);
  assert.equal(result.has('1,0'), false);
  assert.deepEqual(result.get('2,0').tiles, [
    { x: 0, y: 1 },
    { x: 1, y: 1 },
    { x: 2, y: 1 },
  ]);
  const border = { x: 1, y: 0, width: 2, height: 1 };
  const across = [{ id: 'near', bounds: border }, ...lots.slice(2)];
  assert.equal(getParkBranchRoads(origins, across, [{ x: 1, y: 0 }]).has('near'), false);
  assert.equal(getParkBranchRoads(origins, lots, [{ x: 0, y: 0 }]).size, 0);
});

test('no diagonal shortcuts or travel across missing ground', () => {
  const origins = [cell(0, 0).bounds];
  const lots = [cell(-1, -1), cell(-2, -1), cell(-4, -1)];
  assert.equal(getParkBranchRoads(origins, lots).size, 0);
  const result = getParkBranchRoads(origins, [...lots, cell(0, -1)]);
  assert.equal(result.get('-1,-1').length, 1);
  assert.equal(result.get('-2,-1').length, 2);
  assert.equal(result.has('-4,-1'), false);
});

const land = new Map();
for (const { id, bounds: b } of [start, ...parcels]) {
  for (let x = b.x; x < b.x + b.width; x++) {
    for (let y = b.y; y < b.y + b.height; y++) land.set(`${x},${y}`, id);
  }
}

test('198 destinations, only the eight plots sharing an edge are direct expansions', () => {
  assert.equal(roads.size, 198);
  assert.equal(start.adjacent.length, 8);
  for (const { id } of parcels) {
    assert.ok(roads.has(id));
    assert.equal(roads.get(id) === null, start.adjacent.includes(id), id);
  }
});

test('shortest land distances and separate road costs for all plots', () => {
  // Count whole rings of land between plots independently of the chosen path.
  const unseen = new Map(land);
  const shortest = new Map();
  const frontier = [];
  for (const [key, id] of land) {
    if (id === start.id) {
      frontier.push(key.split(',').map(Number));
      unseen.delete(key);
    }
  }
  for (let distance = 0; frontier.length; distance++) {
    for (const [x, y] of frontier.splice(0)) {
      for (const [a, b] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ]) {
        const key = `${a},${b}`;
        const id = unseen.get(key);
        if (!unseen.delete(key)) continue;
        if (!shortest.has(id)) shortest.set(id, distance);
        frontier.push([a, b]);
      }
    }
  }
  for (const [id, road] of roads) {
    assert.equal(road?.length ?? 0, shortest.get(id), id);
    if (!road) continue;
    assert.equal(road.cost, road.length * 200, id);
    assert.equal(road.seconds, road.length * 120, id);
  }
  assert.equal(roads.get('crescent-v2:20:28').length, 18); // missing plots force a detour
});

// Invert the isometric artwork coordinates to inspect each half-tile step.
function gridPoint([x, y]) {
  const [origin, right] = start.polygon;
  const span = ((x - origin[0]) * start.bounds.width) / (right[0] - origin[0]);
  const depth = ((y - origin[1]) * start.bounds.width) / (origin[1] - right[1]);
  return [span - depth - 1, span + depth - 1].map((v) => {
    assert.ok(Math.abs(v - Math.round(v)) < 0.001);
    return Math.round(v) / 2;
  });
}

test('tracks start and end at plot edges, bend only at turns, never cross missing land', () => {
  const owner = (x, y) => land.get(`${Math.round(x)},${Math.round(y)}`);
  for (const [id, road] of roads) {
    if (!road) continue;
    const points = road.track.map(gridPoint);
    let length = 0;
    let lastAxis;
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i - 1];
      const [a, b] = points[i];
      const dx = Math.sign(a - x);
      const dy = Math.sign(b - y);
      assert.equal(Math.abs(dx) + Math.abs(dy), 1, id);
      assert.notEqual(Math.abs(dx), lastAxis, id);
      lastAxis = Math.abs(dx);
      if (i === 1) assert.equal(owner(x - dx / 4, y - dy / 4), start.id, id);
      if (i === points.length - 1) assert.equal(owner(a + dx / 4, b + dy / 4), id, id);
      const distance = Math.abs(a - x) + Math.abs(b - y);
      length += distance;
      for (let t = 0.25; t < distance; t += 0.5) {
        const crossed = owner(x + dx * t, y + dy * t);
        assert.ok(crossed && crossed !== start.id && crossed !== id, id);
      }
    }
    assert.equal(length, road.length, id);
  }
});
