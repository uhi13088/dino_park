// Run after building shared, game-data and the server:
// node docs/models/check_natural_discovery.cjs
// No database, account, inventory mutations or rewards. Uses the server quote and RNG.
const assert = require('node:assert/strict');
const g = require('../../packages/game-data/dist');
const {
  discoveryEstimate,
  drawDiscovery,
} = require('../../apps/server/dist/modules/exploration/scout-discovery');
const { trainingOffer } = require('../../apps/server/dist/modules/exploration/scout-training');
const { scoutMissionBlock } = require('../../apps/server/dist/modules/exploration/scout-mission.rules');
const {
  quoteResearchRank,
  researchRankPrerequisites,
} = require('../../apps/server/dist/modules/research/technology-progress');
const {
  researchFacilityBlock,
  researchFacilityCap,
} = require('../../apps/server/dist/modules/research/research-facilities');

const now = new Date('2026-12-17T00:00:00Z');
const natural = new Set(
  g.DINOSAUR_DATA.filter((d) => g.getDinosaurOrigin(d) === 'natural').map((d) => d.id),
);
const sites = g.FREE_SURVEY_SPOTS;
const stages = g.FREE_SURVEY_STAGES;
const track = g.FREE_SURVEY_TRACKING;
const discoverySites = g.SCOUT_REGIONS.filter((r) => r.type === 'discovery').flatMap(
  (r) => r.spots,
);
assert.equal(natural.size, 200);
assert.equal(sites.length, 40);
assert.equal(stages.length, 4);
assert.deepEqual(
  sites.map((s) => s.spotId),
  discoverySites.map((s) => s.id),
);
assert.deepEqual(new Set(sites.flatMap((s) => s.candidates.map((c) => c.speciesId))), natural);
for (const site of sites) {
  assert.equal(new Set(site.candidates.map((c) => c.speciesId)).size, 10);
  for (const { speciesId, mission } of site.candidates) {
    assert.equal(mission.reward.type, 'egg');
    assert.equal(mission.reward.speciesId, speciesId);
    assert(mission.reward.hatchSeconds > 0 && !mission.gate?.once);
  }
}

// A comparison ceiling. All species research and previous registrations are present.
// No copies of protected species are currently owned, incubating or on a pending trip.
function profile(skill, stage) {
  const research = new Map(g.TECHNOLOGY_CATALOG.map((t) => [t.id, t.ranks.length]));
  for (const [i, tech] of stages.entries()) {
    if (i) research.set(tech.id, i <= stage ? tech.level : 0);
  }
  return {
    park: {
      level: 50,
      firstSynthesis: { claimedAt: now, exhibitedAt: now },
      scouts: [{ id: 'test', experience: 0, searchLevel: skill }],
    },
    currency: { gold: 1_000_000, explorationEnergy: 10, energyLastRechargedAt: now },
    research,
    labLevel: 25,
    registered: new Set(natural),
    owned: new Set(),
    claimed: new Set(),
    claimedDrives: new Set(),
    eggs: [],
    assignments: [],
  };
}
const quote = (world, spotId, focusSpeciesId) =>
  discoveryEstimate(world, now, { scoutId: 'test', spotId, focusSpeciesId });
const sum = (ns) => ns.reduce((a, b) => a + b, 0);
const rates = (q) => q.candidates.map((c) => c.basisPoints);
let checked = 0,
  focused = 0;
const counts = [];
for (let skill = 1; skill <= 3; skill++) {
  const row = [];
  for (let stage = 0; stage < stages.length; stage++) {
    const world = profile(skill, stage);
    const accessible = new Set();
    for (const site of sites) {
      const q = quote(world, site.spotId);
      const label = [site.spotId, skill, stage].join('/');
      assert.equal(q.blockedReason, undefined, label);
      assert.equal(q.researchLevel, stage, label);
      assert.deepEqual([q.gold, q.fuel, q.seconds], [site.gold, site.fuel, site.seconds], label);
      const weights = site.candidates.map((c) =>
        c.searchLevel <= skill && c.stage <= stage ? c.weight : 0,
      );
      assert.equal(sum(rates(q)), 10000, label);
      assert.equal(q.candidates.length, 10);
      for (const [i, c] of q.candidates.entries()) {
        assert.equal(c.speciesId, site.candidates[i].speciesId, label);
        assert(Number.isInteger(c.basisPoints) && c.basisPoints >= 0, label);
        assert.equal(c.basisPoints, c.baseBasisPoints, label);
        assert.equal(!!c.basisPoints, !!weights[i], label);
        assert.equal(!!c.blockedReason, !weights[i], label);
        assert(Math.abs(c.basisPoints - (10000 * weights[i]) / sum(weights)) < 1, label);
        if (!c.basisPoints) continue;
        accessible.add(c.speciesId);
        if (c.basisPoints >= 1000) continue;
        const f = quote(world, site.spotId, c.speciesId);
        assert.equal(f.blockedReason, undefined, label);
        assert.equal(f.candidates[i].basisPoints, 1000, label);
        assert.equal(sum(rates(f)), 10000, label);
        assert.deepEqual(rates(f).map(Boolean), weights.map(Boolean), label);
        assert.deepEqual(
          [f.gold, f.fuel, f.seconds],
          [q.gold, q.fuel, 60 * Math.ceil((q.seconds * 1.25) / 60)],
        );
        focused++;
      }
      checked++;
    }
    row.push(accessible.size);
  }
  counts.push(row);
}
assert.equal(checked, 480);
assert.equal(counts[2][3], natural.size);
console.log('서버 견적 검증', { checked, focused, counts });

// Compare the same explorer at each early lab level, including the species gates
// of both mission types. Each count is a ceiling, not a simulated collection.
const protectedEggs = new Set(
  g.SCOUT_MISSIONS.filter((m) => m.gate?.noDuplicateEgg).map((m) => m.reward.speciesId),
);
assert.equal(protectedEggs.size, 5);
function earlyAccess(labLevel, completed) {
  const world = profile(2, 1);
  world.labLevel = labLevel;
  world.owned = protectedEggs;
  world.flags = new Set();
  world.park.scouts[0].experience = 15;
  world.research =
    completed ??
    new Map(
      g.TECHNOLOGY_CATALOG.map((t) => [
        t.id,
        t.ranks.filter((r) => r.labLevel <= labLevel).length,
      ]),
    );
  const surveys = sites.map((s) => quote(world, s.spotId)).filter((q) => !q.blockedReason);
  const candidates = new Set(
    surveys.flatMap((s) => s.candidates.filter((c) => c.basisPoints).map((c) => c.speciesId)),
  );
  const named = new Set(
    g.SCOUT_MISSIONS.filter(
      (m) => m.reward.type === 'egg' && !m.gate?.once && !scoutMissionBlock(world, m, 3),
    ).map((m) => m.reward.speciesId),
  );
  return { world, named, counts: [surveys.length, candidates.size, named.size] };
}
const atFive = earlyAccess(5);
assert.deepEqual(atFive.counts, [14, 44, 17]);
for (const lab of [6, 7]) assert.deepEqual(earlyAccess(lab).counts, [18, 53, 23]);
for (const lab of [8, 9]) assert.deepEqual(earlyAccess(lab).counts, [21, 61, 30]);
assert.deepEqual(earlyAccess(10).counts, [24, 71, 35]);
const noResearch = earlyAccess(6, atFive.world.research);
assert.deepEqual(noResearch.counts, atFive.counts);
const target = g.getScoutMission('natural-target-nothosaurus');
assert.equal(scoutMissionBlock(atFive.world, target, 3).blocker.kind, 'lab');
assert.equal(scoutMissionBlock(noResearch.world, target, 3).blocker.kind, 'research');
const carnivore = earlyAccess(6, new Map(atFive.world.research).set('gene-common-carnivore', 3));
assert.deepEqual(carnivore.counts, [17, 49, 21]);
assert(carnivore.named.has('nothosaurus'));
assert.equal(quote(carnivore.world, 'reed-channel').blockedReason, undefined);
for (const mission of g.SCOUT_MISSIONS) {
  const research = mission.gate?.research;
  if (!research || mission.reward.type !== 'egg') continue;
  const tech = g.getTechnology(research.id);
  assert.equal(mission.gate.labLevel, tech.ranks[research.level - 1].labLevel, mission.id);
  if (!mission.id.startsWith('parent-')) {
    const label = g.rankEffectText(tech.id, research.level);
    assert(label.includes(g.getDinosaurById(mission.reward.speciesId).nameKo), mission.id);
  }
}

// Check real random draws separately from exact integer arithmetic. Seven binomial
// standard deviations tolerate normal sampling fluctuation in the 30 comparisons.
function sample(skill, stage, focusSpeciesId) {
  const q = quote(profile(skill, stage), 'submarine-canyon', focusSpeciesId);
  const n = 100000;
  const labels = q.candidates.map((c) => c.speciesId);
  const observed = Array(labels.length).fill(0);
  const expected = rates(q);
  for (let draw = 0; draw < n; draw++) {
    const { reward } = drawDiscovery(q);
    const i = labels.indexOf(reward.speciesId);
    assert.equal(reward.type, 'egg');
    assert(expected[i] > 0);
    observed[i]++;
  }
  assert.equal(sum(observed), n);
  expected.forEach((bp, i) => {
    const p = bp / 10000;
    assert(Math.abs(observed[i] - n * p) <= 7 * Math.sqrt(n * p * (1 - p)), labels[i]);
  });
  console.log('해저 협곡', {
    skill,
    stage,
    focusSpeciesId,
    n,
    gold: q.gold,
    fuel: q.fuel,
    minutes: q.seconds / 60,
    species: labels,
    expectedPercent: expected.map((v) => v / 100),
    samplePercent: observed.map((v) => v / 1000),
  });
}
sample(1, 0);
sample(3, 3);
sample(3, 3, 'helicoprion');

// Baseline with DNA lab Lv.1 already built and the first hero received. No leader,
// support, stock or vault bottleneck. Follow the named targets in order and upgrade
// the lab only as needed. Construction and research workloads may overlap.
const budget = () => ({ gold: 0, wood: 0, stone: 0, metal: 0, seconds: 0 });
function charge(total, { costs, durationSeconds }) {
  for (const [key, value] of Object.entries(costs)) total[key] += value;
  total.seconds += durationSeconds;
}
function plan(name, targets, skill = 1) {
  const world = profile(1, 0);
  const completed = new Map();
  const research = budget(),
    genetics = budget(),
    labPrereqs = budget(),
    lab = budget(),
    training = budget();
  const steps = [];
  let labLevel = 1;
  function upgrade(level) {
    while (labLevel < level) {
      const base = g.getResearchFacilityUpgrade(g.RESEARCH_LAB_ID, labLevel + 1);
      if (base.prerequisite) study(base.prerequisite.technologyId, base.prerequisite.level);
      assert(base.level <= researchFacilityCap(completed));
      assert.equal(researchFacilityBlock(base, world.park.level, true, completed), undefined);
      charge(lab, g.facilityQuote(base, completed));
      labLevel++;
    }
  }
  function study(id, level) {
    const tech = g.getTechnology(id);
    while ((completed.get(id) ?? 0) < level) {
      const rank = tech.ranks[completed.get(id) ?? 0];
      for (const p of researchRankPrerequisites(tech, rank)) study(p.technologyId, p.level);
      upgrade(rank.labLevel);
      const q = quoteResearchRank(tech, rank, {
        completed,
        parkLevel: world.park.level,
        firstHero: true,
        activeJobs: 0,
        labLevel,
        gold: 1e6,
        goldCapacity: 1e6,
        capacityPerMaterial: 1e6,
        stock: { wood: 1e6, stone: 1e6, metal: 1e6 },
      });
      assert.equal(q.unavailableReason, undefined, tech.id);
      charge(tech.family === 'ops' ? labPrereqs : tech.family === 'gene' ? genetics : research, q);
      completed.set(id, rank.level);
      steps.push(tech.name + ' ' + rank.level);
    }
  }
  for (const { id, level } of targets) if (level) study(id, level);
  const scout = world.park.scouts[0];
  while (scout.searchLevel < skill) {
    world.labLevel = labLevel;
    const needed = trainingOffer(world, scout).labLevel;
    upgrade(needed);
    world.labLevel = labLevel;
    const offer = trainingOffer(world, scout);
    assert(!offer.blockedReason && offer.targetLevel === scout.searchLevel + 1);
    training.gold += offer.gold;
    training.seconds += offer.seconds;
    scout.searchLevel++;
  }
  const gold = research.gold + genetics.gold + labPrereqs.gold + lab.gold + training.gold;
  console.log(
    name,
    JSON.stringify({ labLevel, research, genetics, labPrereqs, lab, training, gold, steps }),
  );
  return { ...world, labLevel, research: completed };
}
for (const t of stages.slice(1)) plan(t.name, [t]);
plan(track.name, [track]);
plan('탐색력 Lv.2', [], 2);
plan('탐색력 Lv.3', [], 3);
plan('탐색력 Lv.3 + 심부 원정 + 집중 추적', [stages[3], track], 3);

// No unrelated rank from the comparison fixture can open a spot in these plans.
for (const [label, area] of [
  ['해저 협곡', [g.getFreeSurveySpot('submarine-canyon')]],
  ['전체', sites],
]) {
  const genes = area
    .flatMap((s) => s.candidates.map((c) => c.mission.gate?.research))
    .filter(Boolean);
  const actual = plan(label + ' 종별 연구 포함', [stages[3], track, ...genes], 3);
  for (const { spotId } of area) {
    const q = quote(actual, spotId);
    assert.equal(q.blockedReason, undefined, spotId);
    assert(q.canFocus && rates(q).filter(Boolean).length === 10, spotId);
  }
}
