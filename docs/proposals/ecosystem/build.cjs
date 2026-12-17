const fs = require('node:fs');
const path = require('node:path');
const model = require('./model.cjs');
const odds = require('./odds.cjs');
const { areas, animals, current, stages, slots, scenarios } = model;
const read = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8');
const fmt = (p) => (p / 100).toFixed(2) + '%';
const tech = (r) => (r ? stages[r].name + ' Lv.' + stages[r].level : '기본');
const csv = (rows) =>
  '\ufeff' +
  rows
    .map((row) => row.map((value) => '"' + String(value).replaceAll('"', '""') + '"').join(','))
    .join('\r\n') +
  '\r\n';
function tables() {
  const common = (d) => [d.name, d.latin, d.existing ? '기존' : '신규', d.group, d.grade, d.gate];
  const names = ['이름', '영문명', '구분', '사육 분류', '등급', '별도 조건'];
  const roster = [...Object.values(animals)]
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
    .map((d) => {
      const regions = areas.filter((r) => r.ids.includes(d.id));
      const spots = regions.flatMap((r) =>
        r.spots
          .filter((s) => s.ids.includes(d.id))
          .map(
            (s) => r.name + ' · ' + s.name + ' ' + fmt(slots[s.stars - 1][s.ids.indexOf(d.id)][2]),
          ),
      );
      return [
        ...common(d),
        d.motif,
        regions.map((a) => a.name).join(' · '),
        spots.length,
        spots.join(' / '),
        d.id,
      ];
    });
  const rows = areas.flatMap((r) =>
    r.spots.flatMap((s) => {
      const weights = slots[s.stars - 1];
      const rates = scenarios.map((x) => odds(weights, x.skill, x.research));
      return s.ids.map((id, i) => [
        r.name,
        s.name,
        s.stars,
        ...common(animals[id]),
        s.unique.includes(id) ? '전용' : '',
        weights[i][0],
        tech(weights[i][1]),
        ...rates.map((v) => fmt(v[i])),
        s.access,
        s.gold,
        s.fuel,
        s.minutes,
        s.trace,
        s.id,
        id,
      ]);
    }),
  );
  const existing = current.flatMap((r) =>
    r.spots.flatMap((s) =>
      s.targets.map((m) => [
        r.name,
        s.name,
        s.stars,
        m.title,
        m.reward,
        m.egg ? '지정 알 100%' : '재료 · 알 0%',
        m.condition,
        m.gold,
        m.fuel,
        m.seconds,
        m.limited ? '최초 전용' : m.protected ? '중복 제한' : '',
        s.id,
        m.id,
      ]),
    ),
  );
  return {
    'ecosystem-species.csv': csv([
      [
        ...names,
        '외형 제안',
        '발견 지역',
        '자유 조사 스팟 수',
        '스팟별 확률 (모두 해금 · 집중 제외)',
        '종 ID',
      ],
      ...roster,
    ]),
    'ecosystem-odds.csv': csv([
      [
        '지역',
        '스팟',
        '별',
        ...names,
        '신규 전용종',
        '최소 탐색력',
        '최소 탐험 연구',
        ...scenarios.map(
          (x) => '탐색 ' + x.skill + ' · ' + tech(x.research) + ' (종 조건 충족 · 집중 제외)',
        ),
        '스팟 조건 (첫 스테고케라톱스 수령 공통)',
        '기본 골드',
        '연료',
        '시간(분)',
        '현장 단서',
        '스팟 ID',
        '종 ID',
      ],
      ...rows,
    ]),
    'ecosystem-missions.csv': csv([
      [
        '지역',
        '스팟',
        '별',
        '기존 목표',
        '기본 보상',
        '공룡 발견',
        '조건',
        '골드',
        '연료',
        '시간(초)',
        '주의',
        '스팟 ID',
        '목표 ID',
      ],
      ...existing,
    ]),
  };
}
function page(image, bay) {
  return read('index.html')
    .replace('__DATA__', () => JSON.stringify(model).replaceAll('<', '\\u003c'))
    .replace('__CSS__', () => read('style.css'))
    .replace('__ODDS__', () => odds.toString())
    .replace('__CODE__', () => read('view.js'))
    .replace('__ISLAND__', () => image)
    .replace('__BAY__', () => bay);
}
function publish(dest, image, bay) {
  for (const [name, body] of Object.entries({ ...tables(), 'ecosystem.html': page(image, bay) }))
    fs.writeFileSync(dest(name), body);
}
module.exports = { tables, page, publish };
