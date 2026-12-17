const assert = require('node:assert/strict');
const island = require('../island-masterplan/plan.cjs');
const catalog = require('../../playbook/catalog.cjs');
const game = catalog('packages/game-data/src/index.ts');
const odds = game.surveyBasisPoints;
const traces = require('./traces.cjs');
const {
  slots,
  spots: pool,
} = require('../../../packages/game-data/src/expedition/ecosystem.generated.json');
const animals = {};
const byGrade = { common: '일반', uncommon: '고급', rare: '희귀', epic: '영웅', legendary: '전설' };
const byGroup = {
  herbivore: '육상 초식',
  carnivore: '육상 육식',
  pterosaur: '익룡',
  marine: '해양',
};
const add = (id, name, latin, group, grade, motif, gate, existing = false) => {
  assert(!animals[id] && name && latin && byGroup[group] && byGrade[grade] && gate, id);
  animals[id] = {
    id,
    name,
    latin,
    group: byGroup[group],
    grade: byGrade[grade],
    motif,
    gate,
    existing,
  };
};

const missions = new Map(
  game.FREE_SURVEY_SPOTS.flatMap((s) => s.candidates.map((c) => [c.speciesId, c.mission])),
);
for (const d of game.DINOSAUR_DATA) {
  if (game.getDinosaurOrigin(d) !== 'natural') continue;
  const { gate } = missions.get(d.id);
  const req = gate.noDuplicateEgg
    ? '도감 등록 후 개체·알·진행 중인 동일 알 조사 없음'
    : 'DNA 연구소 Lv.' + gate.labLevel + ' · ' + gate.research.name + ' Lv.' + gate.research.level;
  const existing = d.unlockCondition.value !== 'free-survey';
  add(d.id, d.nameKo, d.name, d.category, d.rarity, existing ? '' : d.description, req, existing);
}
const values = Object.values(animals);
assert.equal(values.length, 200);
for (const key of ['name', 'latin'])
  assert.equal(new Set(values.map((d) => d[key].toLowerCase())).size, values.length, key);
function technology(id, level) {
  const t = game.TECHNOLOGY_CATALOG.find((t) => t.id === id);
  const rank = t.ranks.find((v) => v.level === level);
  return {
    id,
    name: t.name,
    level,
    lab: rank.labLevel,
    prereq: t.prerequisites.map(
      ({ technologyId, level }) =>
        game.TECHNOLOGY_CATALOG.find((v) => v.id === technologyId).name + ' Lv.' + level,
    ),
  };
}

const stages = game.FREE_SURVEY_STAGES.map((t) =>
  t.id ? technology(t.id, t.level) : { ...t, lab: 1, prereq: [] },
);
const tracking = technology(game.FREE_SURVEY_TRACKING.id, game.FREE_SURVEY_TRACKING.level);
const areas = island.areas
  .filter((a) => a.kind === 'discovery')
  .map((a) => {
    const spots = a.spots.map((s) => {
      const ids = pool[s.id];
      assert(traces[s.id], s.id);
      assert.equal(ids?.length, 10, s.name);
      assert.equal(new Set(ids).size, 10, s.name);
      for (const id of ids) assert(animals[id], id);
      for (const t of s.targets)
        assert(ids.includes(game.getScoutMission(t.id).reward.speciesId), s.name);
      const live = game.getFreeSurveySpot(s.id);
      assert.deepEqual(
        live.candidates.map((d) => d.speciesId),
        ids,
      );
      return {
        id: s.id,
        name: s.name,
        stars: s.stars,
        xy: s.xy,
        trace: traces[s.id],
        ids,
        gold: live.gold,
        minutes: live.seconds / 60,
        fuel: live.fuel,
        access: live.access.map((m) => animals[m.reward.speciesId].gate).join(' 또는 '),
      };
    });
    const ids = [...new Set(spots.flatMap((s) => s.ids))];
    return {
      id: a.id,
      name: a.name,
      focus: a.focus,
      spots,
      ids,
      original: ids.filter((id) => animals[id].existing).length,
    };
  });
const all = areas.flatMap((a) => a.spots);
const found = all.flatMap((s) => s.ids);
assert.equal(areas.length, 5);
assert.equal(all.length, 40);
assert.equal(Object.keys(pool).length, 40);
assert.equal(new Set(found).size, 200);
for (const s of all) {
  s.unique = s.ids.filter(
    (id) => !animals[id].existing && found.indexOf(id) === found.lastIndexOf(id),
  );
  assert(s.unique.length > 0, '신규 전용종 없음 ' + s.name);
}
const current = island.areas.map((a) => ({
  id: a.id,
  name: a.name,
  kind: a.kind,
  spots: a.spots.map((s) => ({
    id: s.id,
    name: s.name,
    stars: s.stars,
    targets: s.targets.map((t) => {
      const m = game.getScoutMission(t.id);
      return {
        ...t,
        common: m.gate?.firstHero ? '첫 스테고케라톱스 수령' : '',
        specific: m.gate?.firstHero
          ? t.condition.replace(/^첫 스테고케라톱스 수령( · )?/, '')
          : t.condition,
        egg: m.reward.type === 'egg',
        limited: !!m.gate?.once,
        protected: !!m.gate?.noDuplicateEgg,
      };
    }),
  })),
}));
const scenarios = [];
for (let skill = 1; skill <= 3; skill++)
  for (let research = 0; research < 4; research++) {
    const rates = odds(slots[2], skill, research);
    const collect = (spots) => [
      ...new Set(spots.flatMap((s) => s.ids.filter((id, i) => rates[i]))),
    ];
    const available = collect(all);
    scenarios.push({
      skill,
      research,
      available: rates.filter(Boolean).length,
      count: available.length,
      extra: available.filter((id) => !animals[id].existing).length,
      region: areas.map((a) => collect(a.spots).length),
    });
  }
module.exports = {
  training: game.SCOUT_TRAINING,
  areas,
  animals,
  slots,
  stages,
  tracking,
  current,
  scenarios,
  frame: [island.width, island.height],
  crop: island.cove,
};
