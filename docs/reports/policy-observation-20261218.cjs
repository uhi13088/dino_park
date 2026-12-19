// 2026-12-18에 저장한 응답을 다시 센다. 실제 계정 식별자, 시간, 대사 원문은 내보내지 않는다.
// node docs/reports/policy-observation-20261218.cjs [tmp가 있는 경로의 tmp 폴더] [--check]
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const args = process.argv.slice(2);
const dir = path.resolve(args.find((x) => x !== '--check') || path.join(__dirname, '../../tmp'));
const dst = path.join(__dirname, 'policy-observation-20261218.csv');
const entries = ['alex', 'mira', 'leo', 'ines', 'sora', 'nadia', 'yujin', 'mateo'];
const labels = ['알렉스', '미라', '레오', '이네스', '소라', '나디아', '유진', '마테오'];
const series = { progress: [], expansion: [], bench: [], raw: [] };
const cards = Array.from({ length: 50 }, (_, i) => i + 1);
const last = (items, key) => [...new Map(items.map((r) => [r[key], r])).values()];
const read = (f) => fs.readFileSync(f, 'utf8').trim();
const prior = read(path.join(__dirname, 'policy-cards-20261218.csv')).split(/\r?\n/).slice(1);
assert.equal(prior.length, 50);
// 이전 보고서에서 번호, 당시 이름, 분야, 유형만 사용한다. 앞으로 변경될 카드 제목에 의존하지 않는다.
const headings = prior.map((line, index) => {
  const parsed = line.match(/^"(\d+)","([^"]+)","([^"]+)","([^"]+)",/);
  assert.equal(Number(parsed[1]), index + 1);
  return parsed.slice(1);
});

for (const leader of entries) {
  const file = (f) => path.join(dir, 'pol-' + leader, f);
  const log = read(file('policy.jsonl'))
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
  for (const r of log) {
    assert.equal(r.leader, leader);
    assert.deepEqual(
      r.readings.map((c) => c.id),
      cards,
    );
    assert.ok(r.active.every((id) => r.unlocked[id]));
    assert.ok(r.suggestions.length <= 3);
  }
  series.raw.push(...log);
  const growth = last(
    log.filter((s) => s.label !== 'large'),
    'level',
  );
  assert.deepEqual(
    growth.map((r) => r.level),
    [1, ...cards.slice(5)],
  );
  assert.equal(new Set(growth.map((s) => s.simTime)).size, growth.length);
  series.progress.push(...growth);

  // 장착 묶음 뒤에도 개별 연구·급여·시설 실험이 이어져 파일 끝 위치를 쓸 수 없다.
  const { groups } = JSON.parse(read(file('after.json'))).finalCheck;
  const from = log.findIndex(
    (r, j) =>
      r.label === 'large' &&
      r.active.join() === groups[0].ids.join() &&
      log[j + 1]?.simTime - r.simTime === 300000,
  );
  assert.ok(from > 0);
  groups.forEach((group, j) => {
    const before = log[from + j * 2],
      after = log[from + j * 2 + 1];
    assert.equal(after.simTime - before.simTime, 300000);
    assert.deepEqual(before.active, group.ids);
    assert.deepEqual(after.active, group.ids);
    assert.deepEqual(
      after.readings.filter((c) => after.active.includes(c.id)).map((c) => [c.id, c.status]),
      group.metrics.map((c) => [c.id, c.status]),
    );
    series.bench.push(after);
  });
  const cutoff = log[from].simTime;
  const expanded = last(
    log.filter(
      (s) => s.label === 'large' && s.simTime > growth.at(-1).simTime && s.simTime < cutoff,
    ),
    'simTime',
  );
  series.expansion.push(...expanded);
}
const { progress, expansion, bench, raw } = series;
const main = [...progress, ...expansion];
assert.deepEqual(
  [progress.length, expansion.length, bench.length, raw.length],
  [368, 389, 63, 1449],
);
assert.ok(main.every((r) => !r.paused));

// 기록 당시의 후보 판정. 후속 버전의 '다른 제안'은 노출만 따로 대입한다.
const owned = (s, i) => !!s.unlocked[i];
const active = (s, i) => s.active.includes(i);
const status = (s, i) => s.readings[i - 1].status;
const ready = (s, i) => owned(s, i) && status(s, i) === 'ready';
const advice = (s, i) => s.suggestions.includes(i);
const extra = (s, i) =>
  !s.paused &&
  s.suggestions.length > 0 &&
  status(s, s.suggestions[0]) !== 'urgent' &&
  ready(s, i) &&
  !advice(s, i);
const visible = (s, i) => advice(s, i) || extra(s, i);
const visibleReady = (s, i) => visible(s, i) && ready(s, i);
const top = (s, i) => s.suggestions[0] === i;
const protectedOut = (s, i) =>
  status(s, i) === 'blocked' &&
  /^(투자금을 남기면|보호할 투자 견적)/.test(s.readings[i - 1].summary);
const eligible = (s, i) =>
  status(s, i) === 'urgent' ||
  (!s.paused &&
    owned(s, i) &&
    (ready(s, i) || (active(s, i) && status(s, i) === 'blocked' && !protectedOut(s, i))));
assert.ok(raw.every((s) => s.suggestions.every((i) => eligible(s, i))));
const totals = (observations, predicate) =>
  cards.filter((i) => observations.some((s) => predicate(s, i))).length;
const stages = {
  'Lv.1·6~9': progress.filter((s) => s.level < 10),
  'Lv.10~19': progress.filter((s) => s.level >= 10 && s.level < 20),
  'Lv.20~34': progress.filter((s) => s.level >= 20 && s.level < 35),
  'Lv.35~49': progress.filter((s) => s.level >= 35 && s.level < 50),
  'Lv.50 도달': progress.filter((s) => s.level === 50),
  'Lv.50 확장': expansion,
};
const fields = [
  ['미보유', (s, i) => !owned(s, i)],
  ['보유', owned],
  ['장착', active],
  ['준비', ready],
  ['대기', (s, i) => owned(s, i) && status(s, i) === 'waiting'],
  ['막힘', (s, i) => owned(s, i) && status(s, i) === 'blocked'],
  ['완료·기록', (s, i) => owned(s, i) && status(s, i) === 'done'],
  ['보유 긴급', (s, i) => owned(s, i) && status(s, i) === 'urgent'],
  ['미보유 긴급', (s, i) => !owned(s, i) && status(s, i) === 'urgent'],
  ['장착 중 준비', (s, i) => active(s, i) && ready(s, i)],
  ['조언 후보', eligible],
  ['조언 목록', advice],
  ['첫 조언', top],
  ['준비 상태로 조언', (s, i) => ready(s, i) && advice(s, i)],
  ['장착 중 준비 상태로 조언', (s, i) => active(s, i) && ready(s, i) && advice(s, i)],
  ['막힘으로 조언', (s, i) => status(s, i) === 'blocked' && advice(s, i)],
  ['긴급으로 조언', (s, i) => status(s, i) === 'urgent' && advice(s, i)],
  ['준비하나 미추천 시 첫 조언이 01', (s, i) => ready(s, i) && !advice(s, i) && top(s, 1)],
  ['준비하나 미추천 시 첫 조언이 32', (s, i) => ready(s, i) && !advice(s, i) && top(s, 32)],
  ['다른 제안 규칙 대입 시 추가 열람', extra],
  ['다른 제안 대입 후 전체 열람 가능', visible],
  ['다른 제안 대입 후 준비 열람 가능', visibleReady],
];
const byStage = [
  ['보유', owned],
  ['장착', active],
  ['준비', ready],
  ['막힘', (s, i) => owned(s, i) && status(s, i) === 'blocked'],
  ['후보', eligible],
  ['조언', advice],
  ['다른 제안 대입 후 전체 열람 가능', visible],
  ['다른 제안 대입 후 준비 열람 가능', visibleReady],
];
const summary = (observations) => [
  observations.length,
  ...[owned, active, ready, eligible, advice, top, (s, i) => ready(s, i) && advice(s, i)].map((p) =>
    totals(observations, p),
  ),
  observations.filter((s) => top(s, 1)).length,
  observations.filter((s) => top(s, 32)).length,
  totals(observations, visible),
  totals(observations, visibleReady),
];
const header = [
  '번호',
  '시험 당시 이름',
  '분야',
  '유형',
  '진행·확장 진단',
  '표본 수',
  ...fields.map(([k]) => k),
  '조언이 나온 계정 수',
  ...Object.keys(stages).flatMap((label) => byStage.map(([k]) => label + ' ' + k)),
  '순환 시험 장착',
  '순환 시험 장착·준비',
  '순환 시험 장착·준비·조언',
  '원응답 1449회 전체 중 조언',
];
const out = [header];
for (const id of cards) {
  const count = (fn, records = main) => records.filter((r) => fn(r, id)).length;
  const diagnosis = count((s, i) => advice(s, i) && ready(s, i))
    ? '준비 상태로 추천'
    : count(advice)
      ? '막힘·긴급만 추천'
      : count(eligible)
        ? '후보였지만 미추천'
        : !count(owned)
          ? '후속 획득'
          : [3, 8, 11, 20, 28, 44, 47].includes(id)
            ? '점검·기록'
            : [22, 29, 31, 33, 49].includes(id)
              ? '목표 설정 편향'
              : '상황 미충족';
  const counts = fields.map(([, p]) => count(p));
  assert.equal(counts[0] + counts[1], main.length);
  assert.equal(
    counts.slice(3, 8).reduce((a, b) => a + b),
    counts[1],
  );
  out.push([
    ...headings[id - 1],
    diagnosis,
    main.length,
    ...counts,
    new Set(main.filter((s) => advice(s, id)).map((s) => s.leader)).size,
    ...Object.values(stages).flatMap((list) => byStage.map(([, p]) => count(p, list))),
    count(active, bench),
    count((s, i) => active(s, i) && ready(s, i), bench),
    count((s, i) => active(s, i) && ready(s, i) && advice(s, i), bench),
    count(advice, raw),
  ]);
}
assert.ok(out.every((r) => r.length === header.length));
const csv =
  '\ufeff' +
  out.map((r) => r.map((x) => '"' + String(x).replaceAll('"', '""') + '"').join(',')).join('\r\n') +
  '\r\n';
if (args.includes('--check'))
  assert.ok(fs.readFileSync(dst, 'utf8') === csv, '집계표가 관측 기록과 다릅니다.');
else fs.writeFileSync(dst, csv);
console.log(
  '구간, 시점, 보유, 장착, 준비, 후보, 조언, 첫 조언, 준비 조언, 01 첫 횟수, 32 첫 횟수, 다른 제안 대입 후 전체, 다른 제안 대입 후 준비',
);
assert.equal(totals(main, visible), 24);
assert.equal(totals(main, visibleReady), 22);
assert.deepEqual(
  cards.filter((i) => main.some((s) => extra(s, i)) && !main.some((s) => advice(s, i))),
  [16, 26, 27, 30, 36],
);
console.log(
  '다른 제안이 하나 이상 있는 시점',
  main.filter((s) => cards.some((i) => extra(s, i))).length,
);
for (const [k, list] of Object.entries({
  ...stages,
  '주 표본': main,
  '5분 순환': bench,
  '전체 원응답': raw,
}))
  console.log(k, ...summary(list));
for (const [j, leader] of entries.entries())
  console.log(labels[j], ...summary(main.filter((r) => r.leader === leader)));
console.log(
  '순환 시험 장착·준비 / 장착·준비·조언',
  totals(bench, (s, i) => active(s, i) && ready(s, i)),
  totals(bench, (s, i) => active(s, i) && ready(s, i) && advice(s, i)),
);
console.log('13번 가정 계산 · 실제 확률, 한 구간 이하, 두 구간 연속 이하 (%)');
for (const p of [0.1, 0.08, 0.07, 0.06, 0.05]) {
  let pmf = (1 - p) ** 200,
    cdf = pmf;
  for (let i = 1; i <= 12; i++) {
    pmf = (pmf * (201 - i) * p) / (i * (1 - p));
    cdf += pmf;
  }
  console.log(...[p, cdf, cdf * cdf].map((n) => (100 * n).toFixed(3)));
}
