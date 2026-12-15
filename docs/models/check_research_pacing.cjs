// Build game-data, shared and the server first. This is a sensitivity test, not a playthrough.
// One researcher. A free builder can upgrade the lab while the previous tier stays operational.
// The park reaches Lv.20 on day 10 and Lv.50 on day 30 by assumption. Materials and storage
// are not limiting. The constrained case reserves a daily gold budget for BOTH lab and research.
const assert = require('node:assert/strict');
const days = [
  [
    [0, 50],
    [8 * 60 + 27, 10],
    [14 * 60 + 3, 13],
  ],
  [
    [24, 15],
    [6 * 60 + 7, 10],
    [14 * 60 + 20, 12],
  ],
  [
    [0, 25],
    [13 * 60 + 15, 11],
  ],
  [],
  [
    [29, 10],
    [7 * 60 + 8, 12],
    [14 * 60 + 39, 17],
  ],
  [[9 * 60 + 40, 120]],
  [
    [2 * 60 + 15, 23],
    [14 * 60 + 35, 8],
  ],
];
const week = 7 * 86400000;
const windows = days.flatMap((slots, day) =>
  slots.map(([offset, duration]) => ({
    start: (day * 1440 + offset) * 60000,
    end: (day * 1440 + offset + duration) * 60000,
  })),
);
function session(relative) {
  const weekStart = Math.floor(relative / week) * week;
  const withinWeek = relative - weekStart;
  const previous = windows.findLast((window) => window.start <= withinWeek);
  const next = windows.find((window) => window.start > withinWeek);
  return {
    start: weekStart + previous.start,
    end: weekStart + previous.end,
    next: next ? weekStart + next.start : weekStart + week + windows[0].start,
  };
}
const g = require('../../packages/game-data/dist'),
  s = require('../../packages/shared/dist'),
  { quoteResearchRank } = require('../../apps/server/dist/modules/research/technology-progress'),
  {
    researchFacilityCap,
    researchFacilityBlock,
  } = require('../../apps/server/dist/modules/research/research-facilities');
const D = 86400000,
  H = D / 24,
  tech = g.TECHNOLOGY_CATALOG;
assert.equal(g.TECHNOLOGY_RESEARCH_POLICY.defaultResearcherCount, 1);
function run(leaderId, fam, dailyBudget) {
  let now = 0,
    labLevel = 1,
    labReady = null,
    job = null,
    cost = 0,
    upgrades = 0,
    researchMaterials = [0, 0, 0],
    completed = new Map(),
    milestones = [];
  while (now < 30 * D) {
    const cur = session(now);
    if (now >= cur.end) {
      now = cur.next;
      continue;
    }
    if (job && job.end <= now) {
      completed.set(job.id, job.level);
      job = null;
    }
    if (labReady && labReady <= now) {
      labLevel++;
      labReady = null;
    }
    const d = now / D,
      firstHero = d >= 1.5;
    const parkLevel =
      d < 1
        ? 3
        : d < 1.5
          ? 5
          : Math.min(50, Math.floor(d < 10 ? 5 + ((d - 1.5) * 15) / 8.5 : 20 + (d - 10) * 1.5));
    const n = [...completed.values()].reduce((a, b) => a + b, 0);
    if (d >= (milestones.length + 1) * 10) milestones.push([labLevel, n]);
    let allowance = dailyBudget
      ? 10000 +
        Math.min(d, 10) * dailyBudget[0] +
        Math.max(0, Math.min(d - 10, 10)) * dailyBudget[1] +
        Math.max(0, d - 20) * dailyBudget[2] -
        cost -
        upgrades
      : Infinity;
    const lab = g.getResearchFacilityUpgrade(g.RESEARCH_LAB_ID, labLevel + 1);
    if (
      lab &&
      !labReady &&
      labLevel < researchFacilityCap(completed) &&
      !researchFacilityBlock(lab, parkLevel, firstHero, completed) &&
      labLevel < Math.max(3, Math.floor(parkLevel * 0.32))
    ) {
      const plan = g.facilityQuote(
        {
          ...lab,
          costs: {
            ...lab.costs,
            gold: g.calculateMiraBuildingGold(g.RESEARCH_LAB_ID, leaderId, lab.costs.gold),
          },
        },
        completed,
      );
      if (allowance >= plan.costs.gold) {
        labReady = now + plan.durationSeconds * 1000;
        upgrades += plan.costs.gold;
        allowance -= plan.costs.gold;
      }
    }
    const context = {
      completed,
      labLevel,
      leaderId,
      parkLevel,
      firstHero,
      activeJobs: 0,
      gold: 2e7,
      goldCapacity: 2e7,
      capacityPerMaterial: 4500,
      stock: { wood: 4500, stone: 4500, metal: 4500 },
    };
    if (!job) {
      const priority = [
        'ops-entry',
        'care-adaptation',
        'exp-field-mapping',
        'ops-land',
        'ops-engineering',
        'gene-study-protocol',
        'gene-study-budget',
      ];
      const options = tech
        .flatMap((t) => {
          const r = t.ranks[completed.get(t.id) || 0];
          if (!r) return [];
          const q = quoteResearchRank(t, r, context);
          if (q.unavailableReason) return [];
          const score =
            priority.includes(t.id) && r.level === 1
              ? priority.indexOf(t.id)
              : t.id === 'ops-engineering'
                ? 8
                : 10 + q.durationSeconds / (t.family === fam ? 1.6 : 1);
          return [{ id: t.id, q, score }];
        })
        .sort((a, b) => a.score - b.score);
      if (options.length && options[0].q.costs.gold <= allowance) {
        const { id, q } = options[0];
        job = { id, level: q.level, end: now + q.durationSeconds * 1000 };
        cost += q.costs.gold;
        assert(allowance >= q.costs.gold);
        ['wood', 'stone', 'metal'].forEach((k, i) => (researchMaterials[i] += q.costs[k]));
      }
    }
    now = Math.max(now + 1000, Math.min(job?.end ?? Infinity, labReady ?? Infinity, now + H));
  }
  if (job && job.end <= 30 * D) completed.set(job.id, job.level);
  if (labReady && labReady <= 30 * D) labLevel++;
  const finished = [...completed.values()].reduce((a, b) => a + b, 0);
  return {
    leaderId,
    fam,
    dailyBudget,
    milestones,
    labLevel,
    finished,
    researchGold: cost,
    labGold: upgrades,
    researchMaterials,
  };
}
const families = ['care', 'ops', 'exp', 'gene', 'ops', 'ops', 'exp', 'care'];

for (const [i, id] of s.PARK_LEADER_IDS.entries()) {
  for (const dailyBudget of [null, [7000, 15000, 22000], [12000, 25000, 36000]]) {
    const result = run(id, families[i], dailyBudget);
    assert(result.finished > 0 && result.finished < 239);
    console.log(JSON.stringify(result));
  }
}
