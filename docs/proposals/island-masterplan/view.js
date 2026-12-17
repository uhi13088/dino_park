(() => {
  const root = document.getElementById('dino-isle');
  const $ = (sel) => root.querySelector(sel);
  const data = JSON.parse($('.data').textContent);
  const { areas, regions, parcels, start, width: W, height: H } = data;
  const plots = new Map(parcels.map((p) => [p.id, p]));
  const byId = new Map(areas.map((a) => [a.id, a]));
  const fmt = (n) => n.toLocaleString('ko-KR');
  const esc = (v) =>
    String(v)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  const xy = (pt) => 'left:' + (pt[0] * 100) / W + '%;top:' + (pt[1] * 100) / H + '%';
  const modes = ['main', 'spots', 'land', 'scale', 'art'];
  const icons = {
    discovery:
      '<path fill="currentColor" d="M12 2C7.3 2 4 10 4 14.5S7.7 22 12 22s8-3.1 8-7.5S16.7 2 12 2Zm-2.2 6a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4ZM15 14a1.6 1.6 0 1 1 0 3.2A1.6 1.6 0 0 1 15 14Z" fill-rule="evenodd"/>',
    material:
      '<path d="M6 4h12l4 6-10 11L2 10Z M2 10h20 M9 4l-2 6 5 11 5-11-2-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>',
    start:
      '<path d="M3 20V7h4v2h10V7h4v13h-6v-5a3 3 0 0 0-6 0v5H3Zm7-13V2h7l-2 2 2 2h-5v1Z" fill="currentColor"/>',
    territory:
      '<path d="m2 9 10-6 10 6-10 6L2 9ZM2 15l10 6 10-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>',
  };
  const token = (k) =>
    '<span class="token" aria-hidden="true"><svg viewBox="0 0 24 24">' + icons[k] + '</svg></span>';
  const tone = (k) => (k === 'discovery' ? '#85e8ff' : k === 'material' ? '#ffb56c' : '#ffdb77');
  const buttons = (attrs, cls, inner) =>
    '<button type="button" class="' + cls + '" ' + attrs + '>' + inner + '</button>';
  const point = (pt, r, fill, stroke = '#173442', weight = 2) =>
    '<circle cx="' +
    pt[0] +
    '" cy="' +
    pt[1] +
    '" r="' +
    r +
    '" fill="' +
    fill +
    '" stroke="' +
    stroke +
    '" stroke-width="' +
    weight +
    '"/>';
  const pts = (p) => p.map((t) => t.join(',')).join(' ');
  const poly = (p, attr) => '<polygon points="' + pts(p) + '" ' + attr + '/>';
  const path = (d, attr) => '<path d="' + d + '" ' + attr + '/>';
  const line = (a, b, color, skipDot = false) => {
    const d = 'M' + a + 'L' + b;
    return (
      path(d, 'stroke="#18241c" stroke-opacity=".46" stroke-width="5"') +
      path(d, 'stroke="' + color + '" stroke-width="2.6"') +
      (skipDot ? '' : point(b, 7, color, '#152b2e', 3) + point(b, 2.8, '#fffce9', 'none'))
    );
  };
  function pin(cls, label, num, pt, action, mark, extra = '') {
    return buttons(
      action +
        ' style="' +
        xy(pt) +
        ';' +
        extra +
        '" aria-label="' +
        esc(label.replace(/<[^>]+>/g, '')) +
        '"',
      'pin ' + cls,
      mark + '<span class="tag">' + label + '</span><span class="badge-no">' + num + '</span>',
    );
  }
  const keys = () =>
    '<div class="keys">' +
    [
      ['discovery', '공룡 발견 5곳'],
      ['material', '재료 채집 5곳'],
      ['territory', '확장 ' + parcels.length + '필지'],
    ]
      .map(
        ([k, n]) =>
          '<span class="key ' +
          (k === 'territory' ? 'parcel-key' : k) +
          '">' +
          token(k) +
          n +
          '</span>',
      )
      .join('') +
    '</div>';
  const rows = (items) => '<div class="row">' + items + '</div>';
  const strip = (left, right) => '<div class="deck">' + left + right + '</div>';
  const title = (s) => '<span class="headline">' + s + '</span>';
  const note = (s) => '<span class="note">' + s + '</span>';
  const hint = (s) => '<div class="hint">' + s + '</div>';
  const option = (a, sel) =>
    '<option value="' +
    a.id +
    '" ' +
    (a.id === sel ? 'selected' : '') +
    '>' +
    esc(a.name) +
    '</option>';
  const spotsTotal = areas.reduce((n, a) => n + a.spots.length, 0);
  $('.total').textContent = ' ' + spotsTotal;
  const landTotal = data.ownedMax - start.tileCount;
  let state = { mode: 'main' };
  const stage = $('.map-world');
  const display = $('.below');
  const inFrame = (v, a, b) => Math.min(Math.max(v, a), b);
  function camera(focus) {
    const [x, y, width] = focus || [W / 2, H / 2, W];
    const z = W / width;
    stage.style.setProperty('--unzoom', String(1 / z));
    stage.style.transform =
      'translate(' +
      (-inFrame(x * z - W / 2, 0, W * (z - 1)) * 100) / W +
      '%,' +
      (-inFrame(y * z - H / 2, 0, H * (z - 1)) * 100) / H +
      '%) scale(' +
      z +
      ')';
  }
  const boundary = () =>
    path(
      data.outline,
      'fill="#ffdb64" fill-opacity=".055" stroke="#351f07" stroke-opacity=".35" stroke-width="6" stroke-linejoin="round"',
    ) +
    path(
      data.outline,
      'fill="none" stroke="#fff3b7" stroke-width="3.1" stroke-dasharray="9 7" stroke-linejoin="round" stroke-linecap="round"',
    );
  function overview() {
    const all = state.mode === 'spots';
    let svg = all ? '' : boundary(),
      labels = '';
    areas.forEach((a, i) => {
      const color = tone(a.kind);
      if (all) {
        if (a.floor) {
          svg +=
            point(a.anchor, 17, '#2e251d', color, 3) +
            '<text x="' +
            a.anchor[0] +
            '" y="' +
            (a.anchor[1] + 7) +
            '" fill="white" font-size="20" font-weight="800" text-anchor="middle">8</text>';
        } else for (const s of a.spots) svg += point(s.xy, 8, color, '#122d40', 3);
      }
      const label = (all && a.spotLabel) || a.label;
      svg += line(label, a.anchor, color, all);
      labels += pin(a.kind, a.name, i + 1, label, 'data-area="' + a.id + '"', token(a.kind));
    });
    const home = all ? [172, 784] : [296, 719];
    svg += line(home, [318, 532], '#ffda84');
    labels += pin(
      'start',
      all ? '초승달 만' : '초승달 만 <small>시작 20×20</small>',
      '★',
      home,
      'data-mode="scale"',
      token('start'),
    );
    if (!all)
      labels += pin(
        'territory',
        '파크 확장 부지 <small>' + parcels.length + '필지</small>',
        '＋',
        [948, 456],
        'data-mode="land"',
        token('territory'),
      );
    const mobile = areas
      .map((a, i) =>
        buttons(
          'data-area="' + a.id + '"',
          'chip ' + a.kind,
          '<strong>' + (i + 1) + '</strong>' + token(a.kind) + a.name,
        ),
      )
      .join('');
    const info = all
      ? strip(
          title('10개 지역 · ' + spotsTotal + '개 스팟'),
          note('지상·바다 64곳과 연구소·동굴 내부 각 8곳이에요.'),
        ) +
        hint(
          '지역을 선택하면 조사 지점별 난도와 보상을 볼 수 있어요. 조건을 갖추면 순서에 관계없이 파견할 수 있어요.',
        )
      : strip(
          keys(),
          note(
            '시작 400칸 ＋ 확장 ' +
              fmt(landTotal) +
              '칸  ·  육지의 ' +
              ((data.ownedMax * 100) / data.landArea).toFixed(1) +
              '%',
          ),
        );
    return {
      svg,
      labels,
      info: info + '<div class="list-mobile choices">' + mobile + '</div>',
      description: '초승달 만에서 시작하는 섬 전체 배치',
    };
  }
  function siteArea(a) {
    const s = a.spots[state.spot],
      m = s.targets[state.goal];
    const color = tone(a.kind);
    let svg = '',
      labels = '';
    if (a.floor) {
      const x = a.anchor[0] + a.inset[0],
        y = a.anchor[1] + a.inset[1];
      svg += line([x - 34, y + 40], a.anchor, color);
      svg +=
        '<rect x="' +
        (x - 36) +
        '" y="' +
        (y - 54) +
        '" width="312" height="174" rx="14" fill="#102938" fill-opacity=".94" stroke="#ffc27e" stroke-width="1.2"/>';
      svg +=
        '<text x="' +
        (x + 120) +
        '" y="' +
        (y - 28) +
        '" font-size="13" font-weight="750" fill="#ffda94" text-anchor="middle">' +
        a.floor +
        ' · 구획도</text>';
      svg += path(
        'M' +
          x +
          ',' +
          y +
          'h240v83h-240z M' +
          (x + 80) +
          ',' +
          y +
          'v83 M' +
          (x + 160) +
          ',' +
          y +
          'v83',
        'stroke="#aeb9ae" stroke-width="4" opacity=".55" fill="none"',
      );
    }
    a.spots.forEach((o, i) => {
      const pt = a.floor ? o.xy.map((v, k) => a.anchor[k] + v + a.inset[k]) : o.xy;
      labels += buttons(
        'data-spot="' +
          i +
          '" style="' +
          xy(pt) +
          ';--tone:' +
          color +
          '" aria-pressed="' +
          (i === state.spot) +
          '" aria-label="' +
          (i + 1) +
          '번 ' +
          o.name +
          '"',
        'spot-pin',
        i + 1,
      );
    });
    const choose =
      '<select aria-label="탐험 지역" data-select="area">' +
      areas.map((t) => option(t, a.id)).join('') +
      '</select>';
    const list = a.spots
      .map((o, i) =>
        buttons(
          'data-spot="' + i + '" aria-pressed="' + (i === state.spot) + '"',
          'chip',
          '<strong>' +
            (i + 1) +
            '</strong><span>' +
            o.name +
            '<small class="stars" aria-label="별 ' +
            o.stars +
            '개">' +
            '★'.repeat(o.stars) +
            '☆'.repeat(5 - o.stars) +
            '</small></span>',
        ),
      )
      .join('');
    const target =
      s.targets.length > 1
        ? '<select data-select="goal" aria-label="파견 목표">' +
          s.targets.map((t, i) => option({ name: t.title, id: i }, state.goal)).join('') +
          '</select>'
        : '';
    const price = [
      fmt(m.gold) + '골드',
      m.fuel ? '연료 ' + m.fuel : '연료 없음',
      duration(m.seconds),
    ].join(' · ');
    const detail =
      '<div class="read" aria-live="polite">' +
      strip(
        rows('<b>' + s.name + '</b>' + target + '<span>' + m.reward + '</span>'),
        note('기본 ' + price),
      ) +
      hint(
        [
          m.condition ? '해금 조건 · ' + m.condition : '',
          s.parcel ? '확장 필지와 겹침 · ' + plots.get(s.parcel).name : '',
        ]
          .filter(Boolean)
          .join('　/　'),
      ) +
      '</div>';
    const info =
      strip(
        rows(choose, note(a.kind === 'material' ? '재료 채집' : '공룡 발견')),
        buttons('data-mode="spots"', 'action', '전체 스팟 보기'),
      ) +
      hint(a.story) +
      '<div class="choices">' +
      list +
      '</div>' +
      detail +
      (a.kind === 'discovery' && location.pathname.endsWith('/island-plan.html')
        ? '<a class="eco" href="ecosystem.html#' +
          s.id +
          '" target="_blank" rel="noopener">200종 탐험 도감 · 이곳의 발견 확률 보기 ↗</a>'
        : '');
    return {
      svg,
      labels,
      focus: a.focus,
      info,
      description: a.name + ' · ' + s.name + ' · ' + m.reward,
    };
  }
  function duration(seconds) {
    const h = Math.floor(seconds / 3600),
      m = Math.floor((seconds % 3600) / 60),
      s = seconds % 60;
    return [h ? h + '시간' : '', m ? m + '분' : '', s ? s + '초' : ''].filter(Boolean).join(' ');
  }
  // One independent what-if per destination. No writes to the player's park.
  const trials = new Map();
  const sample = regions['layered-ridge'].sample;
  const landPrice = (p) => p.route.reduce((sum, id) => sum + plots.get(id).price, 0);
  const gold = (n) => fmt(n) + '골드';
  const { vehicles } = data.branch;
  const trial = (p) =>
    trials.get(p.id) || {
      stage: 'offer',
      vehicle: '',
      purchased: [],
      connected: false,
      operating: 0,
    };
  const actions = {
    offer: ['부지만 매입', 'owned'],
    owned: ['도로 착공', 'building'],
    building: ['완공 시점 보기', 'ready'],
    ready: ['지점 개장', 'open'],
    open: ['지점 휴장', 'returning'],
    returning: ['귀환 완료 보기', 'closed'],
    closed: ['다시 개장', 'open'],
  };
  function changeTrial(key, value) {
    const p = plots.get(state.plot);
    if (!state.branch || !p?.road) return;
    const current = trial(p);
    const { stage, vehicle, purchased, connected } = current;
    if (key === 'reset') trials.delete(p.id);
    if (key === 'connect' && stage === 'ready') trials.set(p.id, { ...current, connected: true });
    if (key === 'vehicle' && ['ready', 'closed'].includes(stage) && Object.hasOwn(vehicles, value))
      trials.set(p.id, {
        ...current,
        vehicle: value,
        purchased: purchased.includes(value) ? purchased : [...purchased, value],
      });
    if (key === 'advance' && value === stage) {
      const next = actions[stage][1];
      if (next === 'open' && (!connected || !vehicle)) return;
      // Each demonstration opening sends out one vehicle with guests.
      const operating = current.operating + (next === 'open' ? vehicles[vehicle].goldPerTrip : 0);
      trials.set(p.id, { ...current, stage: next, operating });
    }
  }
  function branchTrack(p) {
    if (!p.road) return '';
    const { stage } = trial(p);
    const complete = ['ready', 'open', 'returning', 'closed'].includes(stage);
    const d = 'M' + p.road.track.join('L');
    const stroke = complete ? '#fff5c7' : stage === 'building' ? '#ffb440' : '#fff';
    return (
      path(d, 'fill="none" stroke="#253930" stroke-width="10" stroke-linejoin="round"') +
      path(
        d,
        'class="link-road" fill="none" stroke="' +
          stroke +
          '" stroke-width="5" ' +
          (complete ? '' : 'stroke-dasharray="12 8"') +
          ' stroke-linejoin="round"',
      ) +
      point(p.road.track[0], 7, '#ffe080') +
      point(p.center, 12, stage === 'open' ? '#157658' : '#e96b17', '#fff', 4)
    );
  }
  function branchLabels(p) {
    // Put the names on opposite sides, even for two nearby plots.
    const above = p.center[1] <= start.center[1] || p.center[1] > H * 0.79;
    const label = ([x, y], top, name) =>
      '<span class="road-label ' +
      (top ? 'above' : 'below-pin') +
      '" style="left:clamp(45px,' +
      (x * 100) / W +
      '%,100% - 45px);top:' +
      (y * 100) / H +
      '%">' +
      esc(name) +
      '</span>';
    return label(start.center, !above, '본점') + label(p.center, above, p.name);
  }
  function branchPlan(p) {
    if (!p) return hint('지도에서 초승달 만과 떨어진 땅을 골라 보세요.');
    if (!p.road)
      return strip(
        hint(p.name + ' · 시작 파크에 맞닿아 있어요. 본점에서 바로 넓힐 수 있어요.'),
        buttons('data-expansion="main"', 'action', '본점에서 확장 보기'),
      );
    const { stage, vehicle, purchased, connected, operating } = trial(p);
    const { length, cost, seconds, roundTrip } = p.road;
    const paid = stage === 'offer' ? 0 : stage === 'owned' ? p.price : p.price + cost;
    const vehicleCost = purchased.reduce((sum, key) => sum + vehicles[key].price, 0);
    const assigned = vehicles[vehicle];
    const choose = stage === 'ready' || stage === 'closed';
    const status = {
      offer: [
        '후보지',
        'Lv.' +
          data.branch.unlockLevel +
          '부터 먼 땅 한 곳을 살 수 있어요. 지금은 주황색 땅값만 내요. 점선은 착공 전까지 비용이 들지 않아요.',
      ],
      owned: [
        '부지 보유',
        '지점 매표소 한 칸과 도로 경로가 정해졌어요. 원하는 때까지 보유하거나 옆 땅을 더 살 수 있어요. 착공할 때 ' +
          gold(cost) +
          '를 내요.',
      ],
      building: [
        '공사 중',
        duration(seconds) +
          ' 뒤에 도로가 연결돼요. 접속을 종료해도 공사는 계속되고 완공 후 개장은 직접 결정해요.',
      ],
      ready: [
        '완공 · 미개장',
        '손님은 아직 0명이에요. 본점 영업 중에 지점 전시와 전용 차량을 준비한 뒤 직접 여세요.',
      ],
      open: [
        '개장 중',
        '첫 차가 출발했어요. 본점과 배편·수요·금고를 공유하며 한 사람당 입장료 ' +
          gold(data.ticketPrice) +
          '를 한 번만 받아요.',
      ],
      returning: [
        '휴장 · 손님 귀환 중',
        '새 출발을 멈췄어요. 남은 손님이 모두 돌아오면 차량을 바꿀 수 있어요.',
      ],
      closed: [
        '휴장 · 귀환 완료',
        '기존 차량을 계속 쓰거나 교체한 뒤 다시 열 수 있어요. 땅과 도로, 보유 차량은 그대로예요.',
      ],
    };
    const [label, text] = status[stage];
    const choices = Object.entries(vehicles)
      .map(([key, v]) => {
        const name = v.name + ' ' + v.seats + '석';
        const purchase = purchased.includes(key)
          ? key === vehicle
            ? '배정 중'
            : '다시 배정'
          : gold(v.price) + ' 구매·배정';
        return buttons(
          'data-vehicle="' + key + '" aria-pressed="' + (key === vehicle) + '"',
          'action',
          name +
            ' · ' +
            purchase +
            '<br>' +
            v.minimum +
            '명부터 출발 · 왕복당 ' +
            gold(v.goldPerTrip),
        );
      })
      .join('');
    const prices = Object.values(vehicles)
      .map((v) => v.name + ' ' + gold(v.price))
      .join(' / ');
    return (
      '<div class="branch-plan">' +
      '<div class="estimate">' +
      '<div><strong>부지 1필지 · ' +
      p.tileCount +
      '칸</strong><b>' +
      gold(p.price) +
      '</b></div>' +
      '<div><strong>연결도로 ' +
      length +
      '칸</strong><b>' +
      gold(cost) +
      '</b></div>' +
      '<div><strong>공사 시간</strong><b>' +
      duration(seconds) +
      '</b></div></div>' +
      '<div class="trial-status">' +
      strip(title(p.name + ' · ' + label), note('부지와 도로에 쓴 금액 ' + gold(paid))) +
      hint(text) +
      (choose
        ? (connected
            ? hint('매표소에서 정상 전시까지 관람길 연결 완료')
            : buttons('data-connect="path"', 'action', '매표소와 전시 잇기 · 무료 관람길')) +
          rows(choices)
        : '') +
      (assigned
        ? hint(
            assigned.name +
              ' ' +
              assigned.seats +
              '석 · 왕복 ' +
              duration(roundTrip) +
              ' · 시간당 편도 약 ' +
              Math.round((assigned.seats * 3600) / roundTrip) +
              '석 · 왕복당 ' +
              gold(assigned.goldPerTrip),
          ) +
          hint(
            '차량 구매 누계 ' +
              gold(vehicleCost) +
              ' · 운행비 누계 ' +
              gold(operating) +
              ' · 총지출 ' +
              gold(paid + vehicleCost + operating),
          )
        : choose
          ? ''
          : hint('차량 별도 구매 · ' + prices)) +
      strip(
        stage !== 'offer' ? buttons('data-reset="trial"', 'action', '이 예시 초기화') : '',
        buttons(
          'data-advance="' + stage + '"' + (choose && (!vehicle || !connected) ? ' disabled' : ''),
          'action proceed',
          actions[stage][0],
        ),
      ) +
      '</div>' +
      hint(
        '체험용 예시예요. 본점은 영업 중이고 지점에는 공룡 전시 한 곳이 있어요. 개장마다 한 번 운행하며 실제 저장과 골드에는 영향이 없어요.',
      ) +
      '<details><summary>본점을 여기까지 넓힌다면?</summary>' +
      hint(
        '본점에서 이어 사면 ' +
          p.route.length +
          '필지에 ' +
          gold(landPrice(p)) +
          '를 쓰고 중간 땅에도 지을 수 있어요. 새 지점은 땅과 도로를 합쳐 ' +
          gold(p.price + cost) +
          '예요. 중간 땅을 따로 사도 도로 칸에는 지을 수 없어요.',
      ) +
      hint(
        '시작 부지만 보유한 기본가 기준이에요. 연결도로는 한 칸당 ' +
          gold(data.roadRates.gold) +
          '·' +
          duration(data.roadRates.seconds) +
          '이며 차량과 시설 비용은 별도예요.',
      ) +
      '</details>' +
      '<details><summary>손님은 어떻게 받나요?</summary>' +
      hint(
        '지점은 한 곳까지 열 수 있고 본점만으로도 Lv.50까지 키울 수 있어요. 매표소와 전시 사이에 관람길을 놓고 지프나 단체버스 한 대를 배정하세요.',
      ) +
      hint(
        '운행비는 실제 출발한 왕복 편에만 들어요. 표시한 수송량은 빈자리 없이 연속 운행하는 경우예요. 실제 인원은 손님 수와 정원에 따라 달라져요.',
      ) +
      '</details></div>'
    );
  }
  function development() {
    const selected = plots.get(state.plot);
    const branch = state.branch;
    const route = new Set(branch ? [] : selected?.route || []);
    let svg = '',
      labels = '';
    for (const p of parcels) {
      const on = route.has(p.id);
      const color = on ? '#ffe064' : regions[p.region].color;
      const highlighted = p === selected;
      const alpha = on ? '.94' : !selected ? '.55' : p.region === selected.region ? '.47' : '.19';
      svg += poly(
        p.polygon,
        'class="parcel" data-plot="' +
          p.id +
          '" fill="' +
          color +
          '" fill-opacity="' +
          alpha +
          '" stroke="#213729" stroke-opacity=".7" stroke-width="1.45"',
      );
      if (highlighted) svg += poly(p.polygon, 'fill="#fa8824" stroke="#fff5ce" stroke-width="4"');
    }
    svg +=
      boundary() +
      poly(start.polygon, 'stroke="#fff7cb" stroke-width="4.5" fill="#ffc540" fill-opacity=".14"');
    if (selected && branch) {
      svg += branchTrack(selected);
      if (selected.road) labels = branchLabels(selected);
    } else if (selected) {
      const track = [start.center, ...selected.route.map((id) => plots.get(id).center)];
      svg +=
        '<polyline points="' +
        pts(track) +
        '" fill="none" stroke="#524023" stroke-width="4.2" stroke-linejoin="round" stroke-linecap="round"/>';
      for (const pt of track) svg += point(pt, 5, '#fff0b0', '#524023', 2);
      svg += point(selected.center, 10, '#f88a20', '#fff', 3);
    } else {
      for (const [i, [key, region]] of Object.entries(regions).entries()) {
        svg += line(region.label, region.anchor, region.color);
        labels += pin(
          'region',
          region.name + ' <small>' + region.count + '</small>',
          i + 1,
          region.label,
          'data-plot="' + region.sample + '"',
          '<i></i>',
          '--tint:' + region.color,
        );
      }
    }
    const zone = Object.entries(regions)
      .map(([id, r], i) =>
        buttons(
          'style="--tint:' +
            r.color +
            '" data-plot="' +
            r.sample +
            '" aria-pressed="' +
            (selected?.region === id) +
            '"',
          'chip',
          '<i></i><span><span class="badge-no">' +
            (i + 1) +
            '</span>' +
            r.name +
            '<small>' +
            r.count +
            '필지 · ' +
            fmt(r.tiles) +
            '칸</small></span>',
        ),
      )
      .join('');
    const selector =
      '<select data-select="plot" aria-label="목적 필지"><option value="">확장할 필지 선택</option>' +
      Object.keys(regions)
        .map(
          (id) =>
            '<optgroup label="' +
            regions[id].name +
            '">' +
            parcels
              .filter((p) => p.region === id)
              .map((p) =>
                option(
                  branch && trials.has(p.id) ? { ...p, name: p.name + ' · 보유' } : p,
                  selected?.id,
                ),
              )
              .join('') +
            '</optgroup>',
        )
        .join('') +
      '</select>';
    let detail = hint(
      'Lv.' +
        data.unlockLevel +
        '부터 보유지와 가장자리가 맞닿은 필지를 매입해요. 유진은 Lv.3에 이구아노돈을 받으면 한 곳을 먼저 살 수 있어요.',
    );
    if (branch) {
      detail = branchPlan(selected);
    } else if (selected) {
      const cost = landPrice(selected);
      const overlaps = areas.flatMap((a) => a.spots).filter((s) => route.has(s.parcel));
      detail =
        hint(regions[selected.region].use) +
        '<div class="read">' +
        strip(
          rows(
            '<b>시작 파크 → ' +
              selected.name +
              '</b>' +
              buttons('data-mode="land"', 'action', '경로 지우기'),
          ),
          title(route.size + '필지 · ' + fmt(cost) + '골드'),
        ) +
        hint(
          (route.size > 1
            ? '노란색 땅부터 주황색 목적지까지 차례로 사요. '
            : '바로 옆 땅이라 한 번에 살 수 있어요. ') +
            '목적지 한 곳은 ' +
            selected.tileCount +
            '칸 · ' +
            fmt(selected.price) +
            '골드예요. 경로 합계는 시작 부지만 보유하고 할인 없이 구입할 때의 예시예요.' +
            (overlaps.length
              ? ' 겹치는 조사 지점은 ' + overlaps.map((s) => s.name).join(', ') + '입니다.'
              : ''),
        ) +
        '</div>';
    }
    const info =
      strip(
        '<div class="expansion" role="group" aria-label="확장 방식">' +
          buttons('data-expansion="main" aria-pressed="' + !branch + '"', 'action', '본점 넓히기') +
          buttons(
            'data-expansion="branch" aria-pressed="' + !!branch + '"',
            'action',
            '새 지점 · Lv.' + data.branch.unlockLevel,
          ) +
          '</div>',
        selector,
      ) +
      detail +
      '<div class="choices picks">' +
      zone +
      '</div>' +
      (branch
        ? hint(
            '지도나 목록에서 땅을 바꿔 보세요. 필지별로 따로 계산하며 새로고침하면 처음으로 돌아가요.',
          )
        : hint(
            '확장 ' +
              parcels.length +
              '필지 · 최대 ' +
              fmt(data.ownedMax) +
              '칸. ' +
              '최대 면적은 시작 ' +
              fmt(start.tileCount) +
              '칸을 포함해요. 지도를 누르면 매입 경로를 볼 수 있어요. 1칸당 기본 ' +
              fmt(data.goldPerTile) +
              '골드로 계산하며 실제 매입 시 정문 위치와 기존 보유지, 리더·연구 효과를 확인해요.',
          ));
    const description = selected?.name || '파크 확장 필지';
    return { svg, labels, info, description };
  }
  function scaleView() {
    const [left, back, right] = start.polygon;
    let svg = '',
      labels = '';
    const tag = (at, content, measure = false) =>
      '<span class="dim ' +
      (measure ? 'measure' : '') +
      '" style="' +
      xy(at) +
      '">' +
      content +
      '</span>';
    const leader = (at, pt, label) => {
      const d = 'M' + at + 'L' + pt;
      svg +=
        path(d, 'stroke="#333124" stroke-width="1.5"') +
        path(d, 'stroke="#fff6ce" stroke-width=".85"') +
        point(pt, 1.85, '#ffdd73', '#453823', 0.6);
      labels += tag(at, label);
    };
    function ruler(p, q, off, label) {
      const [x, y] = p.map((v, i) => v + off[i]),
        [u, v] = q.map((a, i) => a + off[i]);
      const d = 'M' + x + ',' + y + 'L' + u + ',' + v;
      svg +=
        path(d, 'stroke="#443719" stroke-width="2.1"') +
        path(d, 'stroke="#ffdd79" stroke-width="1.15"');
      for (let k = 0; k <= 20; k++) {
        const a = x + ((u - x) * k) / 20,
          b = y + ((v - y) * k) / 20,
          r = k % 5 === 0 ? 1.65 : 0.78;
        svg += point([a, b], r, '#ffdc78', '#5e4318', 0.36);
      }
      labels += tag([(x + u) / 2, (y + v) / 2], label, true);
    }
    ruler(left, back, [-16, -18], '20칸');
    ruler(back, right, [16, -18], '20칸');
    leader([268, 510], [335, 493], '초원<span class="num">3 × 3</span>');
    leader([459, 517], [370, 526], '정문 부지<span class="num">4 × 4</span>');
    leader([315, 586], [414, 587], '선착장');
    const info =
      strip(title('초승달 만 · 400칸'), note('20 × 20 시작 부지　/　가로세로 2 : 1 투영')) +
      hint(
        '초원 서식지 3×3칸 · 정문 부지 4×4칸. 정문부터 선착장까지 기존 3D 모델의 비율을 유지했어요. 주변 지형은 시안이에요.',
      );
    return { focus: [366, 507, 510], svg, labels, info, description: '초승달 만 20칸 × 20칸' };
  }

  function paint() {
    const area = byId.get(state.area);
    const v = area
      ? siteArea(area)
      : state.mode === 'scale'
        ? scaleView()
        : state.mode === 'art'
          ? { description: '섬 지형' }
          : state.mode === 'land'
            ? development()
            : overview();
    for (const b of root.querySelectorAll('.modes button'))
      b.setAttribute('aria-pressed', b.dataset.mode === state.mode);
    camera(v.focus);
    $('.marks').innerHTML = v.svg || '';
    $('.labels').innerHTML = v.labels || '';
    display.innerHTML = v.info || '';
    $('.sr').textContent = $('.trial-status')?.textContent || v.description;
  }
  function restore(snapshot) {
    const v = snapshot?.privateContent;
    if (!v || !modes.includes(v.mode)) return;
    state = { mode: v.mode };
    if (v.mode === 'land' && plots.has(v.plot)) state.plot = v.plot;
    if (v.mode === 'land' && v.branch) state.branch = true;
    if (v.mode === 'spots' && byId.has(v.area)) {
      state.area = v.area;
      const a = byId.get(v.area);
      state.spot = Number.isInteger(v.spot) && a.spots[v.spot] ? v.spot : 0;
      state.goal = Number.isInteger(v.goal) && a.spots[state.spot].targets[v.goal] ? v.goal : 0;
    }
    paint();
  }
  function apply(key, value) {
    if (key === 'mode') state = { mode: value };
    if (key === 'plot') state = { mode: 'land', plot: value, branch: !!state.branch };
    if (key === 'expansion') {
      const branch = value === 'branch';
      state = { mode: 'land', branch, plot: state.plot || (branch ? sample : undefined) };
    }
    if (['advance', 'connect', 'vehicle', 'reset'].includes(key)) changeTrial(key, value);
    if (key === 'area') state = { mode: 'spots', area: value, spot: 0, goal: 0 };
    if (key === 'spot') state = { ...state, spot: Number(value), goal: 0 };
    if (key === 'goal') state = { ...state, goal: Number(value) };
    paint();
    window.openai
      ?.setWidgetState?.({ modelContent: { view: $('.sr').textContent }, privateContent: state })
      ?.catch(() => {});
  }
  root.addEventListener('click', (e) => {
    const button = e.target.closest('button,[data-plot]');
    if (!button) return;
    const key = [
      'mode',
      'area',
      'plot',
      'spot',
      'expansion',
      'advance',
      'connect',
      'vehicle',
      'reset',
    ].find((k) => k in button.dataset);
    if (!key) return;
    const value = button.dataset[key];
    const keyboard = e.detail === 0,
      onMap = button.classList.contains('spot-pin');
    apply(key, value);
    if (keyboard && !button.isConnected) {
      const sel =
        key === 'spot'
          ? (onMap ? '.spot-pin' : '.chip') + '[aria-pressed="true"]'
          : key === 'mode'
            ? '.modes [aria-pressed="true"]'
            : 'select';
      const next =
        key === 'expansion'
          ? $('.expansion [aria-pressed="true"]')
          : key === 'vehicle'
            ? $('[data-vehicle][aria-pressed="true"]')
            : key === 'advance' || key === 'connect' || key === 'reset'
              ? $('[data-advance]:enabled') || $('[data-connect]') || $('[data-vehicle]')
              : $(sel);
      next?.focus({ preventScroll: true });
    }
  });
  root.addEventListener('change', (e) => {
    const key = e.target.dataset.select;
    if (!key) return;
    apply(key, e.target.value);
    $('[data-select="' + key + '"]')?.focus({ preventScroll: true });
  });
  function openBranch() {
    state = { mode: 'land', branch: true, plot: sample };
    paint();
  }
  if (location.hash === '#branch') openBranch();
  else paint();
  window.addEventListener('hashchange', () => {
    if (location.hash === '#branch') openBranch();
  });
  restore(window.openai?.widgetState);
  window.addEventListener('openai:set_globals', (e) => restore(e.detail?.globals?.widgetState));
})();
