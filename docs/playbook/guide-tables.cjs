const assert = require('node:assert/strict');

function text(value) {
  assert(value != null, '표에 필요한 값이 없습니다.');
  return (typeof value === 'number' ? value.toLocaleString('ko-KR') : String(value))
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function table(columns, rows) {
  const head = columns.map((c) => '<th scope="col">' + text(c) + '</th>').join('');
  const body = rows.map((row) => {
    assert.equal(row.length, columns.length);
    return '<tr>' + row.map((c) => '<td>' + text(c) + '</td>').join('') + '</tr>';
  });
  return '<div class="scroll"><table><tr>' + head + '</tr>' + body.join('') + '</table></div>';
}

function duration(seconds) {
  const units = [
    [86400, '일'],
    [3600, '시간'],
    [60, '분'],
    [1, '초'],
  ];
  return (
    units
      .map(([unit, label]) => {
        const n = Math.floor(seconds / unit);
        seconds %= unit;
        return n ? n + label : '';
      })
      .filter(Boolean)
      .join(' ') || '즉시'
  );
}

function research(t, tech) {
  const needs = (p) => tech.find((other) => other.id === p.technologyId).name + ' Lv.' + p.level;
  const lead = '<p>선행 연구 · ' + text(t.prerequisites.map(needs).join(', ') || '없음') + '</p>';
  const condition = (rank) =>
    [
      rank.park && '파크 ' + rank.park,
      rank.afterFirstHero && '첫 스테고케라톱스 수령',
      ...(rank.prerequisites?.map(needs) || []),
    ]
      .filter(Boolean)
      .join(', ') || '—';
  return (
    lead +
    '<h2>레벨별 총효과와 조건</h2>' +
    table(
      ['Lv.', '효과와 해금', '연구소 Lv.', '추가 조건', '연구 GP'],
      t.ranks.map((r, i) => [r.level, t.effect[i], r.labLevel, condition(r), r.gp]),
    ) +
    '<h2>단계별 연구비와 시간</h2>' +
    table(
      ['Lv.', '골드', '목재 / 석재 / 금속', '기본 시간', '시간 하한'],
      t.ranks.map((r) => [
        r.level,
        r.costs.gold,
        [r.costs.wood, r.costs.stone, r.costs.metal].join(' / '),
        duration(r.durationSeconds),
        r.minimumDurationSeconds ? duration(r.minimumDurationSeconds) : '별도 없음',
      ]),
    )
  );
}

const operatingTables = {
  arrivals: '파크 | 연결 전시 / 선착장',
  revenue: '시작 파크 | 전시 / 정문 / 선착장',
  gates: '정문 | 분당 입장',
  lab: '파크 | 연구소 강화비 | 기술 연구비',
};

function branchPrices() {
  const {
    branch,
    parcels,
    roadRates,
    ticketPrice,
  } = require('../proposals/island-masterplan/plan.cjs');
  const plot = parcels.find((p) => p.name === '층층 암릉 7');
  const gold = (n) => n.toLocaleString('ko-KR') + '골드';
  const road = plot.road;
  const fixed = plot.price + road.cost;
  return (
    '<p>시작 부지만 가진 파크가 할인 없이 <strong>' +
    text(plot.name) +
    '</strong>을 사는 예다. 차량은 한 대만 골라 처음 구매하고 전시 건설비는 따로 계산한다.</p>' +
    table(
      ['결제 시점', '비용', '확인할 내용'],
      [
        ['부지 매입', gold(plot.price), plot.tileCount + '칸 중 매표소 1칸 포함'],
        [
          '도로 착공',
          gold(road.cost),
          road.length +
            '칸 · ' +
            duration(road.seconds) +
            ' · 칸당 ' +
            gold(roadRates.gold) +
            ' · ' +
            duration(roadRates.seconds),
        ],
        ...Object.values(branch.vehicles).map((v) => [
          v.name + ' ' + v.seats + '석 구매',
          gold(v.price),
          '땅·도로·차량 합계 ' +
            gold(fixed + v.price) +
            ' · ' +
            v.minimum +
            '명부터 출발 · 왕복당 ' +
            gold(v.goldPerTrip),
        ]),
      ],
    ) +
    '<p>이 구간의 차량 왕복 시간은 ' +
    duration(road.roundTrip) +
    '이다. 입장료는 손님 한 명당 ' +
    gold(ticketPrice) +
    '로 한 번 받는다. 차량 이동에는 별도 요금을 받지 않는다.</p>'
  );
}

module.exports = function expandTables({ tech, figures, leaders, buildings, current, rows }) {
  const included = new Set();
  const operations = current('operation-balance');
  function expand(type, key, from, to) {
    const marker = [type, key, from, to].join(':');
    assert(!included.has(marker), marker);
    included.add(marker);
    if (type === 'branch' && key === 'prices') return branchPrices();
    if (type === 'policies') {
      const cards = require('../../packages/game-data/src/park-policies.json');
      const plans = require('../../packages/game-data/src/park-policy-plans.json');
      assert.equal(cards.length, 50);
      assert(cards.every((c, i) => c.id === i + 1));
      if (key === 'plans') {
        const presets = leaders.flatMap(({ id, name }) => plans[id].map((plan) => [
          name, plan.name, plan.ids.map((n) => cards[n - 1].name).join(' → '),
        ]));
        assert.equal(presets.length, 22);
        return table(['리더', '운영 방식', '먼저 맡길 순서'], presets);
      }
      if (key === 'cards') {
        return [...new Set(cards.map((c) => c.field))].map((field) =>
          '<h3>' + text(field) + ' 전문가</h3>' +
          cards.filter((c) => c.field === field).map((c) => {
            const speaker = leaders.find((l) => l.name === c.leader);
            assert(speaker, c.name + ' 담당 리더 누락');
            const incompatible = cards.filter((other) => other.id !== c.id && other.axis === c.axis)
              .map((other) => other.name).join(', ');
            return '<details class="policy-story"><summary><strong>' +
              String(c.id).padStart(2, '0') + ' ' + text(c.name) + ' · ' + text(c.mode) +
              '</strong><span>' + text(c.heading) + '</span></summary><p>' + text(c.story) +
              '</p><div class="policy-voice"><img loading="lazy" src="' + text(speaker.preview) +
              '" alt=""><p><strong>' + text(speaker.name) + '</strong> ' + text(c.quote) + '</p></div>' +
              '<p><strong>효과</strong> ' + text(c.effect) +
              '</p><p><strong>획득</strong> ' + text(c.title) + ' · ' + text(c.unlock) +
              '</p><p><strong>판단 기준</strong> ' + text(c.when) +
              '</p><p><strong>직접 결정</strong> ' + text(c.ask) +
              '</p><p><strong>살펴볼 점</strong> ' + text(c.cost) + '</p>' +
              (incompatible ? '<p><strong>함께 쓸 수 없는 카드</strong> ' + text(incompatible) + '</p>' : '') +
              '</details>';
          }).join(''),
        ).join('');
      }
    }
    if (type === 'leaders' && key === 'start') {
      return table(
        ['리더와 직함', '자기소개', '성향', '특기'],
        leaders.map(({ name, group, background, description, benefit }) => [
          name + ' · ' + group,
          background,
          description,
          benefit,
        ]),
      );
    }
    if (type === 'operations') {
      const start = '| ' + operatingTables[key] + ' |';
      const header = operations.split('\n').find((line) => line.startsWith(start));
      assert(header, key);
      const columns = header
        .slice(1, -1)
        .split('|')
        .map((v) => v.trim());
      return table(columns, rows(operations, operatingTables[key]));
    }
    if (type === 'building') {
      const { levels } = buildings.find((b) => b.upgrade?.code === key).upgrade;
      const selected = levels.filter(([level]) => level >= Number(from) && level <= Number(to));
      assert.equal(selected.length, Number(to) - Number(from) + 1);
      for (const [level] of selected) {
        const id = 'level/' + key + '/' + level;
        assert(!included.has(id), id);
        included.add(id);
      }
      return table(
        ['Lv.', '골드', '목재 / 석재 / 금속', '기본 공사', '유지비 / 시간', '완료 효과'],
        selected.map(([level, gold, wood, stone, metal, seconds, cost, effect]) => [
          level,
          gold,
          [wood, stone, metal].join(' / '),
          duration(seconds),
          cost,
          effect.replaceAll('; ', ' · '),
        ]),
      );
    }
    if (type === 'research')
      return research(
        tech.find((t) => t.id === key),
        tech,
      );
    const f = figures.find((v) => v.id === key);
    assert(f, key);
    const memorial = f.recruitment.kind === 'memorial_record';
    if (type === 'recruit') {
      return (
        '<p><strong>' +
        (memorial ? '유산 기록 등록' : '영입') +
        '</strong> ' +
        text(f.unit) +
        ' ' +
        text(f.recruitment.gp_cost) +
        '점 · ' +
        text(f.recruitment.appearance_condition) +
        '</p>' +
        '<p><strong>' +
        text(f.unit) +
        ' 모으기</strong> ' +
        text(f.earn) +
        '</p>'
      );
    }
    assert.equal(type, 'figure');
    return table(
      [
        'Lv.',
        '보유 효과 %',
        '배정 효과 %',
        '다음 단계 XP',
        memorial ? '기록 정리비' : '골드 훈련비',
      ],
      f.levels.map((l) => [
        l.level,
        l.possession_value,
        l.assignment_value ?? '—',
        l.xp_to_next || '—',
        l.gold_to_next || '—',
      ]),
    );
  }
  return {
    render(source) {
      const value = source.replace(
        /\{\{([\w-]+):([\w-]+)(?::(\d+):(\d+))?\}\}/g,
        (_, type, key, from, to) => expand(type, key, from, to),
      );
      assert(!value.includes('{{'), '웹북 표 연결 기호를 확인하세요.');
      return value;
    },
    verify() {
      assert(included.has('policies:plans::') && included.has('policies:cards::'), '정책 표 누락');
      assert(included.has('leaders:start::'), '시작 리더 표 누락');
      for (const t of tech) assert(included.has('research:' + t.id + '::'), t.id);
      for (const f of figures)
        for (const kind of ['figure', 'recruit'])
          assert(included.has(kind + ':' + f.id + '::'), f.id);
      for (const b of buildings)
        for (const [level] of b.upgrade?.levels || [])
          assert(included.has('level/' + b.upgrade.code + '/' + level), b.id + ' Lv.' + level);
    },
  };
};
