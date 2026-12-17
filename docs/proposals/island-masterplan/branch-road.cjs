const path = require('node:path');

function loadRoadEngine() {
  const original = process.cwd();
  try {
    process.chdir(path.resolve(__dirname, '../../..'));
    return require('../../playbook/catalog.cjs')(
      'packages/shared/src/utils/park-branch-road.utils.ts',
    );
  } finally {
    process.chdir(original);
  }
}

const { PARK_BRANCH_ROAD, getParkBranchRoads } = loadRoadEngine();

// Use the same projected tile axes as world-data, including half-tile edges.
function projector({ bounds, polygon: [origin, right, , bottom] }) {
  return ({ x, y }) => {
    const u = (x - bounds.x + 0.5) / bounds.width;
    const v = (y - bounds.y + 0.5) / bounds.height;
    return origin.map((o, i) => +(o + u * (right[i] - o) + v * (bottom[i] - o)).toFixed(3));
  };
}

function edge(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function drawRoad({ start, tiles, end, length, cost, seconds }, project) {
  const path = [start, ...tiles, end];
  const track = [project(edge(start, tiles[0]))];
  for (let i = 1; i <= length; i++) {
    const before = path[i - 1];
    const after = path[i + 1];
    if (before.x !== after.x && before.y !== after.y) track.push(project(path[i]));
  }
  track.push(project(edge(tiles[length - 1], end)));
  return { track, length, cost, seconds };
}

function branchRoads(start, parcels) {
  const project = projector(start);
  const roads = getParkBranchRoads([start.bounds], parcels);
  return new Map(
    parcels.map(({ id }) => {
      const road = roads.get(id);
      if (!road && !start.adjacent.includes(id)) throw new Error(`No land route to ${id}`);
      return [id, road ? drawRoad(road, project) : null];
    }),
  );
}

module.exports = Object.assign(branchRoads, PARK_BRANCH_ROAD);
