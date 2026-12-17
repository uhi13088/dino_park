// Run from the repository root with node docs/proposals/ecosystem/check-rates.cjs.
const assert = require('node:assert/strict');
const { areas, animals, current, scenarios, slots } = require('./model.cjs');
const odds = require('./odds.cjs');
const game = require('../../playbook/catalog.cjs')('packages/game-data/src/index.ts');

// Keep the existing material areas and guaranteed targets in the comparison.
const spots = areas.flatMap((a) => a.spots);
const original = game.SCOUT_REGIONS.flatMap((a) => a.spots);
const published = current.flatMap((a) => a.spots);
assert.equal(new Set(published.map((s) => s.id)).size, 80);
assert.deepEqual(
  published.map((s) => [s.id, s.targets.map((t) => t.id)]),
  original.map((s) => [s.id, s.missionIds]),
);
assert.deepEqual(
  spots.map((s) => s.id),
  game.SCOUT_REGIONS.filter((a) => a.type === 'discovery').flatMap((a) => a.spots.map((s) => s.id)),
);
assert.equal(Object.values(animals).filter((d) => d.existing).length, 68);
assert.equal(Object.values(animals).filter((d) => !d.existing).length, 132);
assert.equal(spots.flatMap((s) => s.unique).length, 70);
assert.equal(new Set(spots.map((s) => s.trace)).size, 40);
assert.deepEqual(
  areas.map((a) => [a.ids.length, a.original]),
  [
    [67, 33],
    [32, 6],
    [40, 8],
    [42, 23],
    [35, 10],
  ],
);
for (const d of Object.values(animals).filter((d) => !d.existing)) {
  assert.match(d.gate, /원종/);
  if (d.grade === '전설') assert.match(d.gate, /전설 원종 계통 조사 Lv\.3/);
}
const all = spots.flatMap((s) => s.ids);
assert.equal(all.length, 400);
assert.deepEqual(new Set(all), new Set(Object.keys(animals)));
assert.equal(new Set(all).size, 200);
for (const s of spots) {
  const unique = s.ids.filter(
    (id) => !animals[id].existing && all.indexOf(id) === all.lastIndexOf(id),
  );
  assert(unique.length > 0, s.id);
  assert.deepEqual(s.unique, unique, s.id);
}

// Eligibility and the 10% tracking floor are independent of rounding.
function check(s, skill, research, excluded = []) {
  const row = slots[s.stars - 1];
  const open = row.map(
    ([minSkill, minResearch], i) =>
      skill >= minSkill && research >= minResearch && !excluded.includes(i),
  );
  const sum = (ns) => ns.reduce((a, b) => a + b, 0);
  const total = sum(row.map(([, , w], i) => (open[i] ? w : 0)));
  const rates = odds(row, skill, research, excluded);
  const label = [s.id, skill, research, ...excluded].join('/');
  const validate = (result) => {
    assert.equal(sum(result), total ? 10000 : 0, label);
    assert(
      result.every((n) => Number.isInteger(n) && n >= 0),
      label,
    );
    assert.deepEqual(result.map(Boolean), open, label);
  };
  validate(rates);
  for (const [i, [, , w]] of row.entries()) {
    if (open[i]) assert(Math.abs(rates[i] - (10000 * w) / total) < 1, label);
    const focused = odds(row, skill, research, excluded, i);
    validate(focused);
    if (open[i] && 10 * w < total) assert.equal(focused[i], 1000, label);
    else assert.deepEqual(focused, rates, label);
  }
  // Previous calls (including focused ones) cannot change the next survey.
  assert.deepEqual(odds(row, skill, research, excluded), rates, label);
  return rates;
}

const counts = [
  [2, 3, 4, 5],
  [3, 5, 6, 7],
  [4, 6, 8, 10],
];
assert.equal(scenarios.length, 12);
for (let skill = 1; skill <= 3; skill++) {
  for (let research = 0; research <= 3; research++) {
    const expected = counts[skill - 1][research];
    const byRegion = areas.map((a) => {
      const available = new Set();
      for (const s of a.spots) {
        const row = slots[s.stars - 1];
        const rates = check(s, skill, research);
        assert.equal(rates.filter(Boolean).length, expected, s.id);
        // New candidates dilute some odds. They must never displace an open species.
        if (skill > 1) {
          const lower = odds(row, skill - 1, research);
          assert(
            lower.every((p, i) => !p || rates[i]),
            s.id,
          );
        }
        if (research > 0) {
          const lower = odds(row, skill, research - 1);
          assert(
            lower.every((p, i) => !p || rates[i]),
            s.id,
          );
        }
        s.ids.forEach((id, i) => {
          if (rates[i]) available.add(id);
        });
      }
      return available;
    });
    const ids = new Set(byRegion.flatMap((r) => [...r]));
    const summary = scenarios.find((s) => s.skill === skill && s.research === research);
    assert.equal(summary.available, expected);
    assert.equal(summary.count, ids.size);
    assert.equal(summary.extra, [...ids].filter((id) => !animals[id].existing).length);
    assert.deepEqual(
      summary.region,
      byRegion.map((r) => r.size),
    );
  }
}

const canyon = spots.find((s) => s.id === 'submarine-canyon');
assert.equal(canyon.ids[0], 'tylosaurus');
assert.deepEqual(
  odds(slots[canyon.stars - 1], 3, 3),
  [3000, 2100, 1400, 1000, 800, 600, 400, 300, 250, 150],
);
const indexes = canyon.ids.map((_, i) => i);
for (let mask = 0; mask < 1 << indexes.length; mask++) {
  check(
    canyon,
    3,
    3,
    indexes.filter((i) => mask & (1 << i)),
  );
}
console.log(
  'Verified 80 spots, 200 species, 40 × 12 distributions and 1,024 canyon eligibility masks.',
);
