const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const guide = require('../../../packages/game-data/src/research/park-guide-missions.json');
const cards = require('../../../packages/game-data/src/park-policies.json');
const {
  facilities,
} = require('../../../packages/game-data/src/research/progression.generated.json');
const read = (name) => readFileSync(path.join(__dirname, name), 'utf8');

module.exports = (leaders, rows, policySlots) => {
  const plan = read('park-levels-25-50.md');
  const list = rows(plan, '도달');
  const steps = rows(plan, '리더');
  const routes = rows(plan, '주인공');
  const rules = plan
    .split('## 경제와 자동화가 지켜야 할 선')[1]
    .split('## 시험 순서')[0]
    .trim()
    .split('\n')
    .map((s) => s.replace(/^\d+\. /, '').replaceAll('**', ''));
  assert.equal(list.length, 26);
  const levels = list.map(([label, title, benefit, limit], i) => {
    const level = i + 25;
    assert.equal(label, String(level) + (level % 5 === 0 ? '★' : ''));
    assert(title && benefit && limit);
    const mission = guide.find((m) => m.level === level);
    const policy = mission && cards.find((c) => c.source === mission.id);
    if (mission) assert(policy, mission.id);
    const currencies = { gold: '골드', wood: '목재', stone: '석재' };
    const supply = mission && mission.reward.kind;
    if (supply) assert(currencies[supply]);
    return {
      level,
      title,
      benefit,
      limit,
      mission: mission && {
        action: mission.action,
        title: mission.title,
        reward:
          supply === 'gold'
            ? mission.reward.amount + '골드'
            : currencies[supply] + ' ' + mission.reward.amount + '개',
        policy: policy.name,
      },
    };
  });
  const data = leaders.map(({ id, name, group, preview }) => {
    const [, place, ...stages] = steps.find(([s]) => s === name);
    const [, first, second, compare] = routes.find(([s]) => s === name);
    assert.equal(stages.length, 6);
    assert([first, second, compare, ...stages].every(Boolean));
    return {
      id,
      name,
      group,
      preview,
      place,
      stages,
      first,
      second,
      compare,
      slots: levels.map((l) => policySlots(l.level, id)),
    };
  });
  assert.equal(data.length, 8);
  const recurring = guide.filter((m) => m.level >= 25 && m.level <= 50);
  const totals = { gold: 0, stone: 0, wood: 0 };
  for (const m of recurring) totals[m.reward.kind] += m.reward.amount;
  const price = facilities['operation-vault'].find((f) => f.level === 25).costs.gold;
  // The dated proposal retains its original estimate. Recalculate the comparison
  // for the current web book when the vault or mission prices change.
  const format = (n) => n.toLocaleString('ko-KR');
  const saving = Math.floor(price / 100);
  const scale = totals.gold
    ? '의 ' + (saving / totals.gold).toFixed(1) + '배'
    : '과 비교할 수 없다';
  rules[2] =
    rules[2].split('파크 금고 Lv.25')[0] +
    '파크 금고 Lv.25의 기본 ' +
    format(price) +
    '골드에서 1%를 빼면 ' +
    format(saving) +
    '골드를 아낀다. 이 구간 미션 ' +
    recurring.length +
    '개의 골드 합계 ' +
    format(totals.gold) +
    '골드' +
    scale +
    (totals.gold ? '다.' : '.');
  return read('levels.html').replace('/*LEVEL_DATA*/', () =>
    JSON.stringify({ levels, leaders: data, rules }).replaceAll('<', '\\u003c'),
  );
};
