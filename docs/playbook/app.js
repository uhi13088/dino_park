'use strict';
const {
  docs,
  tasks,
  dinosaurs,
  buildings,
  tech,
  figures,
  leaders,
  rides,
  figureRules,
  areas,
  artbook,
  version,
  date,
} = window.BOOK;
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const h = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const num = (n) => (typeof n === 'number' ? n.toLocaleString('ko-KR') : (n ?? '—'));
const textOf = (html) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const norm = (s) => String(s).toLowerCase().replace(/\s+/g, '');
const paths = {
  guide: 'M4 5q0-2 2-2h14v18H6q-2 0-2-2V5m0 14q0-2 2-2h14M9 3v9l3-2 3 2V3',
  leaders: 'M3 6l5 5 4-8 4 8 5-5-2 11H5L3 6m3 15h12',
  home: 'M3 10 12 3l9 7v10H15v-7H9v7H3z',
  book: 'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15',
  task: 'M7 4H4v18h16V4h-3M8 2h8v5H8z M8 14l3 3 5-6',
  saved: 'M6 3h12v18l-6-4-6 4z',
  dino: 'M3 20c3-2 4-6 4-10a6 6 0 0 1 6-6h4a5 5 0 0 1 5 5v4H12q0 3 6 3v2h-5v3M13 8h.4M3.5 15 1 12l5-1-3-3 4-1-1-4 5 2',
  building: 'M3 21h18M5 21V9m14 12V9M3 8l9-4 9 4v2H3zM9 21v-5a3 3 0 1 1 6 0v5M12 4V1h5',
  tech: 'M9 3h6m-5 0v7L3 20q0 1 1 1h16q1 0 1-1l-7-10V3M7 15q3-2 6 0t4 0',
  areas: 'M2 6l7-3 6 3 7-3v15l-7 3-6-3-7 3zm7-3v15m6 3V6',
  figures: 'M15 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM3 21a8 7 0 0 1 16 0m-1-17q6 4 0 8m1 3q3 1 3 5',
  art: 'M3 3h18v18H3zm0 14 6-6 4 4 3-3 5 5M17 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zm-2 5 6 6',
  right: 'm9 5 7 7-7 7',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  menu: 'M3 5h18M3 12h18M3 19h18',
  link: 'm10 13 4-4m-6 2-3 3a4 4 0 0 0 6 6l3-3m2-4 3-3a4 4 0 0 0-6-6l-3 3',
  file: 'M5 2h9l5 5v15H5zM14 2v6h5m-10 5h6m-6 4h5',
  download: 'M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  check: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
  open: 'M7 17 18 6M7 6h11v11',
};
const icon = (id, w = 19) =>
  `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="${paths[id]}"/></svg>`;
const nav = {
  home: '플레이 가이드',
  guide: '플레이 가이드',
  leaders: '리더',
  book: '기획 문서',
  task: '구현 현황',
  dino: '공룡 도감',
  building: '건물과 시설',
  tech: '기술 연구',
  areas: '탐험 지도',
  figures: '위인 도감',
  art: '에셋 보관함',
  saved: '북마크',
};
const groups = {
  둘러보기: ['guide', 'saved'],
  '게임 데이터': ['dino', 'building', 'tech', 'areas', 'leaders', 'figures'],
  '제작 자료': ['book', 'art', 'task'],
};
const category = {
  herbivore: '초식',
  carnivore: '육식',
  hybrid: '하이브리드',
  pterosaur: '익룡',
  marine: '해양',
};
const family = { ops: '운영', care: '사육', exp: '탐험', gene: '유전' };
const catalog = {
  dino: dinosaurs,
  building: buildings,
  tech,
  areas,
  leaders,
  figures,
  art: artbook,
};
const docsList = Object.values(docs);
const current = docsList.filter((d) => d.file.startsWith('docs/current/'));
const pending = tasks.filter((t) => !t.done);
const sheets = buildings.filter((t) => t.img);
const titleOf = (o) => o.label || o.title || o.nameKo || o.name;
const groupOf = (o) => category[o.category] || family[o.family] || o.group || o.category;
const nameOf = (d) => d.title.replace(/ 0\.6$/, '');
const link = (url, label, cls = '') => `<a class="${cls}" href="#${h(url)}">${label}</a>`;
const tag = (s, cls = '') => `<span class="tag ${cls}">${h(s)}</span>`;
const img = (src, alt = '', cls = '') =>
  `<img class="${cls}" loading="lazy" src="${h(src)}" alt="${h(alt)}">`;
const jump = (url, label) => link(url, h(label) + icon('arrow', 16), 'jump');
const dl = (url, label) =>
  `<a class="btn" href="${h(url)}" download>${icon('download', 16)}${h(label)}</a>`;
const source = (...ids) =>
  `<div class="related">${ids.map((id) => jump('doc/' + id, nameOf(docs[id]))).join('')}</div>`;
const row = (url, title, label = '', key = 'file') =>
  link(
    url,
    `<span class="tileicon ${key}">${icon(key, 18)}</span><span>${h(title)}${label ? `<small>${h(label)}</small>` : ''}</span>${icon('right', 15)}`,
    'row',
  );
const docRow = (id) => row('doc/' + id, nameOf(docs[id]), docs[id].group);
const docState = (d) => (d.file.startsWith('docs/current/') ? '기획 ' + version : d.group);
const when = (s) =>
  s === 0
    ? '즉시'
    : [
        [86400, '일'],
        [3600, '시간'],
        [60, '분'],
        [1, '초'],
      ]
        .map(([unit, label]) => {
          const n = Math.floor(s / unit);
          s %= unit;
          return n ? n + label : '';
        })
        .filter(Boolean)
        .join(' ');
const table = (head, rows) =>
  `<div class="scroll"><table><thead><tr>${head.map((k) => `<th>${h(k)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${h(num(v))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
function facts(values) {
  return (
    '<dl>' +
    Object.entries(values)
      .map(([k, v]) => (v == null ? '' : `<div><dt>${h(k)}</dt><dd>${h(v)}</dd></div>`))
      .join('') +
    '</dl>'
  );
}
const archives = `<div class="archive">${img('art/book.webp')}<div><strong>플레이 가이드</strong><small>${link('guide/quick', '빠른 찾기')} · ${link('guide/index', '이름 색인')}</small></div></div>`;
let saved = [];
try {
  saved = JSON.parse(localStorage.getItem('dinopark.bookmarks')) || [];
} catch {}
let route, active, item, section, heading;
function reading() {
  return active === 'guide' || active === 'saved';
}
function navigation() {
  $('#side').innerHTML = reading()
    ? guideNavigation(route)
    : link(
        'home',
        `${img('art/book.webp')}<span>다이노파크<small>PLAYBOOK</small></span>`,
        'brand',
      ) +
      Object.entries(groups)
        .map(
          ([key, ids]) =>
            `<div class="navgroup"><small>${key}</small>${ids.map((id) => link(id, icon(id) + nav[id] + (id === 'saved' && saved.length ? `<b>${saved.length}</b>` : ''), id === active ? 'active' : '')).join('')}</div>`,
        )
        .join('') +
      archives;
  $('#query').placeholder = reading()
    ? '본문과 이름 색인 검색'
    : '공룡, 연구, 위인, 제작 자료 검색';
  $('#top').innerHTML =
    `<button class="mobile" data-do="menu" aria-label="메뉴">${icon('menu', 22)}</button><div class="crumb">${link('home', '다이노파크')}${icon('right', 14)}${link(active, nav[active])}</div><button class="open-search" data-do="find" aria-label="통합 검색">${icon('search')}<span>플레이북 검색</span><kbd>${/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd></button><button data-do="save" aria-label="북마크" title="북마크" aria-pressed="${saved.some((s) => s.route === route)}">${icon('saved', 21)}</button><button data-do="copy" aria-label="링크 복사" title="링크 복사">${icon('link', 21)}</button>`;
}
const searchable = [
  ...Object.entries(catalog).flatMap(([key, list]) =>
    list.map((o) => ({
      url: key + '/' + o.id,
      title: titleOf(o),
      label: nav[key] + ' · ' + (o.no || groupOf(o)),
      key,
      body: [
        o.no,
        o.id,
        o.name,
        o.nameKo,
        groupOf(o),
        o.description,
        o.route,
        o.recipe,
        o.space,
        o.effect,
        o.benefit,
        o.background,
        o.english_name,
        o.rarity,
        o.unit,
        o.earn,
        o.pairs?.map((pair) => pair.name),
        o.assignment_effect?.scope,
        o.targets?.map((target) => target.title),
        o.ride && '탑승 체험관',
        o.spots,
        o.role,
        o.recruitment?.appearance_condition,
        o.possession_effect?.label,
        o.assignment_effect?.label,
        o.upgrade?.name,
      ]
        .flat(3)
        .join(' '),
    })),
  ),
  ...guideSearch(),
  ...docsList
    .filter((d) => d.id !== 'tasks')
    .flatMap((d) =>
      d.sections.map((s, i) => ({
        url: 'doc/' + d.id + '/' + i,
        title: s.title,
        label: docState(d) + ' · ' + nameOf(d),
        key: 'file',
        body: textOf(s.html),
        legacy: d.group === '초기 자료' || d.group === '검토안',
      })),
    ),
  ...tasks.map((t) => ({
    url: 'task/' + t.id,
    title: t.title,
    label: t.done ? '완료 기록' : '미완료 기록',
    body: textOf(t.details),
    legacy: true,
    key: t.done ? 'check' : 'clock',
  })),
];
for (const o of searchable) o.hay = norm([o.title, o.label, o.body].join(' '));
const none = (s) => `<p class="empty">${h(s)}</p>`;
const localState = {};
function filters(names, placeholder) {
  const state = (localState[active] ??= { q: '', filter: '전체' });
  return `<div class="filters"><label>${icon('search', 17)}<input id="filter" type="search" value="${h(state.q)}" placeholder="${h(placeholder)}" aria-label="${h(placeholder)}"></label><div class="chips">${['전체', ...new Set(names)].map((s) => `<button data-filter="${h(s)}" aria-pressed="${state.filter === s}">${h(s)}</button>`).join('')}</div></div><div id="listing"></div>`;
}
function intro(desc) {
  return `<div class="intro"><h1>${h(heading)}</h1><p>${h(desc)}</p></div>`;
}
function overview() {
  if (active === 'saved')
    return (
      intro('이 브라우저에 저장한 페이지와 문서 위치입니다.') +
      (saved.length
        ? `<div class="panel">${saved.map((s) => row(s.route, s.heading, '', 'saved')).join('')}</div>`
        : none('저장할 페이지에서 상단의 북마크를 누르세요.'))
    );
  if (active === 'book')
    return (
      intro(`현행 기획 ${current.length}개와 제작 원본 안내, 작업 기록을 모았습니다.`) +
      '<div class="shortcuts"><a class="btn" href="park-levels.html">파크 설계 · Lv.25~50 리더별 혜택 비교</a></div>' +
      filters(
        docsList.map((d) => d.group),
        '문서 제목 또는 본문 찾기',
      )
    );
  if (active === 'task')
    return (
      intro(
        'TASK.md의 체크 표시를 기준으로 분류했습니다. 완료 표시는 작업자가 남긴 기록이며 현재 빌드의 검증 여부는 각 항목에서 확인하세요.',
      ) +
      source('tasks', 'production-direction') +
      filters(['미완료', '완료'], '작업 이름 또는 기록 찾기')
    );
  const desc = {
    dino:
      '네 방향 제작 시트가 있는 ' +
      dinosaurs.length +
      '종의 획득 경로와 사육 기준을 확인하세요. 탑승 가능한 종은 체험권 가격도 볼 수 있어요.',
    building:
      '시설별 역할과 강화 비용을 확인하세요. 시작 레벨과 목표 레벨을 고르면 필요한 자재와 골드가 표시돼요.',
    tech: `DNA 연구소에서 연구 보기를 열면 ${tech.length}개 기술의 ${tech.flatMap((t) => t.ranks).length}단계를 확인할 수 있어요. 기술을 골라 선행 연구와 완료 효과를 살펴보세요.`,
    areas: '지역마다 8개 스팟이 있어요. 조건을 갖추면 어느 곳이든 바로 파견할 수 있어요.',
    leaders:
      '여덟 명의 자기소개를 읽고 초상화를 눌러 각자의 특기를 살펴보세요. ‘이 리더로 시작’을 누르면 리더를 바꿀 수 없어요. 어느 리더로 시작해도 같은 위인을 영입할 수 있어요.',
    figures: `파크 왼쪽 아래 위인에서 전체 위인을 열면 ${figures.length}명의 자격과 분야별 GP 잔액을 확인할 수 있어요. 인물을 골라 영입 조건과 점수 모으는 법을 살펴보세요.`,
    art: '캐릭터와 시설의 네 방향 시트, 환경 원화, 연구 도식과 3D 검토본을 모았습니다.',
  };
  const sources = {
    dino: ['dinosaur-acquisition-tables', 'habitat-welfare'],
    building: ['buildings', 'balance'],
    tech: ['research-trees', 'research-cost-tables'],
    areas: ['exploration-spots'],
    leaders: ['production-direction'],
    figures: ['great-figures'],
    art: ['clay-3d', 'design'],
  };
  let extra = '';
  if (active === 'art')
    extra = `<div class="shortcuts">${link('dino', '공룡 시트 ' + dinosaurs.length, 'btn')}${link('building', '건물 시트 ' + sheets.length, 'btn')}${link('doc/clay-3d', '클레이 3D 적용 범위', 'btn')}<a class="btn" href="wildwood.html" target="_blank" rel="noopener">초승달 만 3D 시연 ${icon('open', 16)}</a><a class="btn" href="island-plan.html" target="_blank" rel="noopener">섬 전체 배치 시안 ${icon('open', 16)}</a></div>`;
  if (active === 'dino')
    extra = `<div class="shortcuts"><a class="btn" href="ecosystem.html#list" target="_blank" rel="noopener">자연종 200종 전체 목록 · 발견 장소와 해금 조건 ${icon('open', 16)}</a></div>`;
  if (active === 'tech') extra = jump('art/tree-overview', '연구 트리 도식 보기');
  if (active === 'figures')
    extra =
      '<details><summary>분야별 GP 모으는 법</summary>' +
      table(['분야', '지급 조건'], figureRules.careers) +
      `<p>${h(figureRules.workRule)}</p>` +
      '<p>열린 영입 자격은 계속 유지돼요. 이전에 모은 공용 GP는 경영·탐험·사육·의료·보안·유산에 한 번 배분할 수 있어요.</p></details>';
  if (active === 'areas')
    extra = `<div class="shortcuts"><a class="btn" href="ecosystem.html" target="_blank" rel="noopener">자연종 200종 탐험 도감 · 발견 확률 ${icon('open', 16)}</a></div><a href="art/overworld.webp" target="_blank" rel="noopener">${img('art/overworld.webp', '탐험 지도 크게 보기', 'world')}</a>`;
  return (
    intro(desc[active]) +
    source(...sources[active]) +
    extra +
    filters(
      [
        ...catalog[active].map(groupOf),
        ...(active === 'building' ? ['강화표 있음', '시트 있음'] : []),
      ],
      nav[active] + ' 검색',
    )
  );
}
function filterPage() {
  const { q, filter } = localState[active];
  const test = (label, body) =>
    (!q || norm(body).includes(norm(q))) && (filter === '전체' || filter === label);
  let body = '';
  if (active === 'book') {
    for (const group of new Set(docsList.map((d) => d.group))) {
      const list = docsList.filter(
        (d) =>
          d.group === group &&
          test(
            d.group,
            d.title +
              ' ' +
              d.file +
              ' ' +
              d.sections.map((s) => s.title + textOf(s.html)).join(' '),
          ),
      );
      if (list.length)
        body += `<section><h3>${group} · ${list.length}</h3><div class="panel">${list.map((d) => row('doc/' + d.id, d.title, docState(d) + ' · ' + d.file)).join('')}</div></section>`;
    }
  } else if (active === 'task') {
    const list = tasks.filter((t) => test(t.done ? '완료' : '미완료', t.title + textOf(t.details)));
    if (list.length)
      body = `<h3>작업 ${list.length}건</h3><div class="panel">${list.map((t) => row('task/' + t.id, t.title, (t.done ? '완료' : '미완료') + ' · TASK.md L' + t.line, t.done ? 'check' : 'clock')).join('')}</div>`;
  } else {
    const list = searchable.filter((v) => v.key === active);
    const items = catalog[active].filter((o, i) =>
      test(
        (filter === '강화표 있음' && o.upgrade) || (filter === '시트 있음' && o.img)
          ? filter
          : groupOf(o),
        list[i].hay,
      ),
    );
    if (items.length)
      body = `<div class="count">${items.length}개 항목</div><div class="grid ${active}">${items
        .map((o) => {
          const visual = o.preview ? img(o.preview) : icon(active, 42);
          let detail = o.route?.[1] || o.rarity || (o.ranks ? o.ranks.length + '단계' : '');
          if (active === 'building')
            detail = [o.upgrade ? '강화표' : null, o.img ? '시트' : o.size ? '장식' : '특수 서식지']
              .filter(Boolean)
              .join(' · ');
          if (active === 'areas') detail = o.spots.length + '곳';
          if (active === 'leaders') detail = '자기소개';
          if (active === 'figures')
            detail = o.rarity + ' · ' + o.unit + ' ' + num(o.recruitment.gp_cost);
          if (active === 'art') detail = '원본 보기';
          const summary = o.background || o.possession_effect?.label || o.effect?.[0];
          return link(
            active + '/' + o.id,
            `${['tech', 'figures'].includes(active) ? '' : `<div class="visual">${visual}${o.no ? `<small>${o.no}</small>` : ''}</div>`}<div class="cardtitle"><small>${h(groupOf(o))} · ${h(detail)}</small><strong>${h(titleOf(o))}</strong>${summary ? `<p>${h(summary)}</p>` : ''}</div>`,
            'card',
          );
        })
        .join('')}</div>`;
  }
  $('#listing').innerHTML = body || none('일치하는 항목이 없습니다. 검색어나 분류를 바꿔 보세요.');
  $$('.chips button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.filter === filter));
}
function documentPage(d) {
  const i = Number(section) || 0;
  heading = nameOf(d) + (i && d.sections[i] ? ' · ' + d.sections[i].title : '');
  const toc = d.sections
    .map((s, n) =>
      link(
        'doc/' + d.id + '/' + n,
        h(n ? s.title : '처음으로'),
        'depth' + s.depth + (i === n ? ' here' : ''),
      ),
    )
    .join('');
  return `<div class="reader"><div><div class="meta">${tag(docState(d))}${dl(d.raw, '원문')}</div><h1>${h(d.title)}</h1><small>${h(d.file)}</small><details class="mobile-toc"><summary>문서 목차</summary>${toc}</details>
 <article>${d.sections.map((s, n) => `<section id="s${n}">${n ? `<h${Math.max(2, s.depth)}>${link('doc/' + d.id + '/' + n, h(s.title))}</h${Math.max(2, s.depth)}>` : ''}${s.html}</section>`).join('')}</article></div>
 <nav class="toc"><strong>이 문서에서</strong>${toc}</nav></div>`;
}
function angles(o) {
  if (!o.directions || !o.img.endsWith('/design.png')) return '';
  return (
    '<div class="angles">' +
    o.directions
      .map((url, i) => {
        const label = ['정면', '왼쪽', '후면', '오른쪽'][i];
        return (
          '<a href="' +
          h(url) +
          '" target="_blank" rel="noopener">' +
          img(url, titleOf(o) + ' ' + label) +
          '<span>' +
          label +
          '</span></a>'
        );
      })
      .join('') +
    '</div>'
  );
}
function gallery(o) {
  if (!o.img) return '';
  return `<div class="gallery"><a id="large" href="${o.img}" target="_blank" rel="noopener">${img(o.img, titleOf(o))}</a>${angles(o)}${o.directions ? `<div class="chips">${[o.img, ...o.directions].map((f, i) => `<button data-view="${f}" aria-pressed="${i === 0}">${[o.img.endsWith('/design.png') ? '기본형' : '시트', '정면', '왼쪽', '후면', '오른쪽'][i]}</button>`).join('')}</div>` : ''}<div class="shortcuts">${o.studio ? '<a class="btn" href="para-studio.html" target="_blank" rel="noopener">3D 동작 보기 ↗</a>' : ''}<a class="btn" id="download" href="${o.img}" download="${o.id}-sheet.${o.img.split('.').pop()}">${icon('download', 16)}원본 받기</a>${o.prompt ? dl(o.prompt, '프롬프트') : ''}</div></div>`;
}
function detail(o) {
  heading = titleOf(o);
  let body = '',
    more = '',
    ids = [];
  if (active === 'dino') {
    const [, grade, get, condition, cost, time, again] = o.route;
    const [, size, min, peer, sensitivity, mix] = o.space;
    body =
      '<h3>획득 방법</h3>' +
      facts({
        '분류와 등급': grade,
        '최초 획득': get,
        조건: condition,
        비용: cost,
        '기본 대기': time,
        '다시 얻기': again,
        '합성 재료': o.recipe,
      });
    more =
      '<h3>사육 기준</h3>' +
      facts({
        크기: size,
        '최소 / 적정': min,
        '같은 종 동료 수 (본인 제외)': peer,
        민감도: sensitivity,
        '합사 방식': mix,
      }) +
      (o.ride
        ? '<h3>탑승 체험</h3>' +
          facts({
            체험권: num(o.ride) + '골드',
            '탑승 조건': `행복 ${rides.minHappiness} 이상 · 허기 ${rides.maxHunger} 이하`,
          }) +
          jump('leaders/mateo', '마테오의 체험관 운영하기')
        : '');
    const spots = areas.flatMap((a) =>
      Array.from(new Set(a.targets.filter((t) => t.species === o.id).map((t) => t.spot))).map(
        (spot) => jump('areas/' + a.id, a.name + ' · ' + spot),
      ),
    );
    const parents = o.recipe
      ? dinosaurs
          .filter((d) => o.recipe.includes(d.nameKo) && o.id !== d.id)
          .filter(
            (d) =>
              !dinosaurs.some(
                (other) =>
                  other.nameKo.startsWith(d.nameKo + ' ') && o.recipe.includes(other.nameKo),
              ),
          )
          .map((d) => jump('dino/' + d.id, d.nameKo))
      : [];
    if (spots.length)
      more += '<h3>알을 찾을 수 있는 스팟</h3><div class="related">' + spots.join('') + '</div>';
    if (parents.length)
      more += '<h3>합성에 쓰이는 공룡</h3><div class="related">' + parents.join('') + '</div>';
    ids = ['dinosaur-acquisition-tables', 'habitat-welfare', 'dna-and-collection'];
  } else if (active === 'building') {
    const u = o.upgrade;
    const firstGold = u?.levels[0][1] ?? o.unlockCondition?.cost?.gold;
    body = o.size
      ? '<h3>시설 정보</h3>' +
        facts({
          용도: o.mode,
          크기: o.size.width + ' × ' + o.size.height + '칸',
          '개방 파크 Lv.': o.unlockCondition?.parkLevel,
          '첫 시설':
            o.id === rides.buildingTypeId
              ? `마테오 전용 · ${num(rides.firstConstructionGold)}골드, 이후 ${num(rides.constructionGold)}골드`
              : firstGold === 0
                ? '무료'
                : firstGold != null
                  ? num(firstGold) + '골드'
                  : null,
        })
      : '<p>특수 서식지 강화표에서 비용과 효과를 확인하세요.</p>';
    if (o.id === rides.buildingTypeId) body += jump('leaders/mateo', '탑승 가능한 공룡과 체험권');
    if (u?.code === 'lab') body += jump('tech', '연구할 기술 고르기');
    if (u?.code === 'gate')
      body +=
        '<p>정문은 Lv.5까지 강화할 수 있어요. 창구를 늘리면 정문에서 한 번에 받을 수 있는 손님이 늘어나요. Lv.6부터는 후속 설계입니다.</p>';
    more = u
      ? `<h3>강화 비용 계산</h3><p>가이드북의 25단계 기본표로 계산합니다. 후속 설계 단계도 포함하며 리더 할인과 시간 단축은 반영하지 않아요.</p>
 <div class="calc">${['시작', '목표'].map((name, i) => `<label>${name} <select id="level${i}">${Array.from({ length: 25 }, (_, j) => `<option value="${j + i}" ${j === (i ? 4 : 1) ? 'selected' : ''}>Lv.${j + i}</option>`).join('')}</select></label>`).join('')}<div id="sum"></div></div>` +
        table(
          ['Lv.', '골드', '목재', '석재', '금속', '기본 시간', '시간당 유지비', '완료 효과'],
          u.levels.map((r) => r.map((v, i) => (i === 5 ? when(v) : v))),
        )
      : '<p>주요 25개 시설 강화표에 포함되지 않은 항목입니다.</p>';
    ids = ['buildings', 'balance', 'followup-content-tables'];
  } else if (active === 'tech') {
    const conditions = o.ranks.flatMap((r) => [
      ...(r.park ? [`<p>Lv.${r.level} 연구는 파크 ${h(r.park)}부터 시작할 수 있어요.</p>`] : []),
      ...(r.prerequisites || []).map((p) =>
        jump(
          'tech/' + p.technologyId,
          `Lv.${r.level} 추가 조건 · ${tech.find((t) => t.id === p.technologyId).name} Lv.${p.level}`,
        ),
      ),
    ]);
    body =
      '<h3>선행 연구</h3>' +
      (o.prerequisites
        .map((p) =>
          jump(
            'tech/' + p.technologyId,
            tech.find((t) => t.id === p.technologyId).name + ' Lv.' + p.level,
          ),
        )
        .join(' ') || '첫 단계에 필요한 선행 연구가 없어요.') +
      conditions.join('');
    more =
      '<h3>레벨별 연구 비용과 효과</h3><p>직전 단계를 마친 뒤 다음 단계로 넘어가세요. 연구 GP는 각 단계에 필요한 연구소 레벨에 따라 한 번씩 받아요. 비용과 시간은 할인 전 기준이에요.</p>' +
      table(
        [
          'Lv.',
          '효과',
          '연구소 Lv.',
          '첫 스테고케라톱스 수령',
          '연구 GP',
          '골드',
          '목재',
          '석재',
          '금속',
          '기본 시간',
          '시간 하한',
        ],
        o.ranks.map((r, i) => [
          r.level,
          o.effect[i],
          r.labLevel,
          r.afterFirstHero ? '필요' : '—',
          r.gp,
          r.costs.gold,
          r.costs.wood,
          r.costs.stone,
          r.costs.metal,
          when(r.durationSeconds),
          r.minimumDurationSeconds ? when(r.minimumDurationSeconds) : '없음',
        ]),
      ) +
      jump('art/tree-' + o.family, '계열 연구 트리 보기');
    ids = ['research-trees', 'research-effect-tables', 'research-cost-tables'];
  } else if (active === 'leaders') {
    body = facts({ 자기소개: o.background, 특기: o.benefit });
    if (o.id === 'mateo') {
      const eligible = dinosaurs.filter((d) => d.ride).sort((a, b) => a.ride - b.ride);
      more =
        '<h3>체험관 운영</h3><p>리더에서 체험관을 열고 한 종에 한 곳씩 설치하세요. 체험관과 전시를 모두 정문에 연결해야 해요.</p>' +
        facts({
          '체험관 수': rides.venueLevels.map((l, i) => `Lv.${l}에 ${i + 1}곳`).join(' · '),
          '탑승과 휴식': `한 명씩 ${when(rides.rideSeconds)} 탑승 후 ${when(rides.restSeconds)} 휴식`,
          '공룡 상태': `행복 ${rides.minHappiness} 이상 · 허기 ${rides.maxHunger} 이하`,
        }) +
        '<h3>공룡별 체험권</h3><div class="related">' +
        eligible.map((d) => jump('dino/' + d.id, `${d.nameKo} · ${d.ride}골드`)).join('') +
        '</div>';
    }
    more +=
      '<h3>함께할 위인</h3><p>리더와 별도로 활동 분야에 맞춰 GP를 모아 위인을 영입하세요. 첫 스테고케라톱스 합성은 모든 리더에게 100% 성공해요.</p>' +
      jump('figures', '위인 도감 보기');
    ids = ['production-direction', 'great-figures'];
  } else if (active === 'figures') {
    const { recruitment: r, possession_effect: p, assignment_effect: a } = o;
    const memorial = r.kind === 'memorial_record';
    body = facts({
      역할: o.role,
      등급: o.rarity,
      [memorial ? '등록 조건' : '영입 조건']: r.appearance_condition,
      [memorial ? '등록 비용' : '영입 비용']: o.unit + ' ' + num(r.gp_cost) + '점',
      [o.unit + ' 모으기']: o.earn,
      보유: p.label + ' · 합산 상한 ' + o.heldCap + '%',
      배정: a.available
        ? a.scope + ' · ' + a.label + ' · 합산 상한 ' + o.assignedCap + '%'
        : '유산 기록으로 등록해요. 시설 배정은 없어요.',
    });
    if (o.track === 'research' || o.track === 'construction')
      body += `<details><summary>GP 지급 횟수와 제외 대상</summary><p>${h(figureRules.workRule)}</p></details>`;
    if (o.track === 'research') body += jump('tech', '기술별 연구 GP 확인');
    if (o.track === 'construction') body += jump('building', '시설별 강화 비용 확인');
    if (o.track === 'exploration') body += jump('areas', '파견할 스팟 고르기');
    more =
      `<h3>레벨별 효과와 훈련비</h3><p>지원 경험치가 1점 쌓일 때마다 다음 단계 훈련비가 ${num(figureRules.goldPerXp)}골드씩 줄어요. 표의 금액은 해당 단계에서 경험치를 얻기 전 기준이에요.</p>` +
      table(
        ['Lv.', '보유', '배정', '누적 XP', '다음 XP', '다음 골드', '변화'],
        o.levels.map((l) => [
          l.level,
          l.possession_value + p.unit,
          a.available ? l.assignment_value + a.unit : '—',
          l.xp_total,
          l.xp_to_next || '—',
          l.gold_to_next || '—',
          l.milestone,
        ]),
      );
    more +=
      '<h3>관계와 분야별 효과</h3><p>같은 효과는 보유·배정·관계에서 가장 큰 값 하나씩만 합쳐요. 분야별 수집 효과도 관계에 포함돼요.</p>';
    for (const pair of o.pairs) {
      const partners = figures.filter((f) => f.id !== o.id && pair.member_ids.includes(f.id));
      more +=
        `<h4>${h(pair.name)}</h4><div class="related">` +
        partners.map((f) => jump('figures/' + f.id, f.name)).join('') +
        '</div>' +
        `<p>${h(pair.effect_label)} · 모두 Lv.5일 때 ${pair.value}% → 모두 Lv.10일 때 ${pair.max_value}%</p>`;
    }
    const group = o.collection;
    if (group) more += `<p>${h(group.requirement)} · ${h(group.effect_label)} ${group.value}%</p>`;
    more +=
      '<details><summary>지원 경험치 모으기</summary>' +
      table(
        ['활동', 'XP', '대상', '지급 기준'],
        figureRules.xp.map((x) => [x.trigger, x.xp, x.recipient, x.repeat]),
      ) +
      '</details>';
    ids = ['great-figures', 'story-and-characters'];
  } else if (active === 'areas') {
    body = `<a href="${o.preview}" target="_blank" rel="noopener">${img(o.preview, o.name, 'world')}</a>`;
    more =
      table(['스팟', '난도', '획득', '파견 조건'], o.spots) +
      '<h3>목표별 준비비와 조사 시간</h3><p>같은 스팟에서 목표 하나를 골라 파견하세요. 시간과 준비비는 보정 전 기준이에요.</p>' +
      table(
        ['스팟', '목표', '골드', '연료', '조사 시간'],
        o.targets.map((t) => [t.spot, t.title, t.gold, t.fuel || '—', when(t.seconds)]),
      );
    const required = [...new Set(o.targets.map((t) => t.research?.id).filter(Boolean))];
    if (required.length)
      more +=
        '<h3>파견에 필요한 기술</h3><div class="related">' +
        required.map((id) => jump('tech/' + id, tech.find((t) => t.id === id).name)).join('') +
        '</div>';
    ids = ['exploration-spots', 'exploration-play'];
  } else ids = o.id.startsWith('tree-') ? ['research-trees'] : ['clay-3d', 'design'];
  const hits = tasks.filter((t) =>
    [heading, o.nameKo].some(
      (name) => name && norm(t.title + textOf(t.details)).includes(norm(name)),
    ),
  );
  const title = `${tag([o.no, groupOf(o)].filter(Boolean).join(' · '))}<h1>${h(heading)}</h1><p>${h(o.role && active === 'building' ? o.role : o.description || o.english_name || '')}</p>`;
  const detailHeader =
    active === 'leaders'
      ? `<div class="leader-profile">${img(o.preview, heading + ' 초상화')}<div>${title}</div></div>`
      : title;
  return `<div class="intro">${detailHeader}</div><div class="details ${o.img && body ? 'split' : ''}">${gallery(o)}${body ? '<div>' + body + '</div>' : ''}</div>${more}${source(...ids)}${hits.length ? `<h3>이름이 언급된 작업 기록</h3><div class="panel">${hits.map((t) => row('task/' + t.id, t.title, '', t.done ? 'check' : 'clock')).join('')}</div>` : ''}`;
}
function calculate() {
  const start = Number($('#level0').value),
    end = Number($('#level1').value);
  const rows = item.upgrade.levels.slice(start, end);
  const total = (i) => rows.reduce((a, b) => a + b[i], 0);
  $('#sum').innerHTML = rows.length
    ? ['gold', 'wood', 'stone', 'metal']
        .map(
          (name, i) =>
            `<b>${img('art/' + name + '.webp', ['골드', '목재', '석재', '금속'][i])}${num(total(i + 1))}</b>`,
        )
        .join('') + `<b>${icon('clock', 17)} ${when(total(5))}</b>`
    : '목표를 시작 레벨보다 높게 설정하세요.';
}
function render() {
  $('#finder').close();
  drawer(false);
  route = location.hash.slice(1);
  if (!route || route === 'home') route = 'guide';
  const [key, id, s] = route.split('/');
  section = s;
  active = key === 'doc' ? 'book' : key;
  if (!Object.hasOwn(nav, active)) active = 'guide';
  heading = nav[active];
  item =
    id &&
    (key === 'doc'
      ? Object.hasOwn(docs, id) && docs[id]
      : key === 'task'
        ? tasks.find((t) => t.id === id)
        : catalog[active]?.find((v) => v.id === id));
  let page;
  if (active === 'guide') page = guidePage(id);
  else if (!item) page = overview();
  else {
    page = jump(active, nav[active] + ' 목록');
    if (key === 'doc') page += documentPage(item);
    else if (active === 'task') {
      heading = item.title;
      page += `<div class="intro">${tag(item.done ? '완료 기록' : '미완료 기록', item.done ? '' : 'warm')}<h1>${h(heading)}</h1><small>TASK.md · L${item.line}</small></div><article>${item.details || '추가 기록 없음'}</article>${source('tasks')}`;
    } else page += detail(item);
  }
  $('#main').innerHTML = page;
  navigation();
  document.title = heading + ' · 다이노파크 플레이북';
  if ($('#listing')) filterPage();
  if ($('#sum')) calculate();
  window.scrollTo(0, 0);
  if (key === 'guide') positionGuide(id);
  if (key === 'doc' && Number(s) > 0) document.getElementById('s' + s)?.scrollIntoView();
}
function drawer(open) {
  document.body.classList.toggle('drawer', open);
  $('#shade').hidden = !open;
  if ('inert' in $('#side')) {
    $('#side').inert = !open && matchMedia('(max-width: 900px)').matches;
    $('.workspace').inert = open;
  }
}
function search() {
  const q = norm($('#query').value);
  if (reading() && !q) {
    $('#results').innerHTML =
      row('guide/quick', '빠른 찾기', '', 'guide') +
      row('guide/index', '이름과 항목 색인', '', 'search') +
      row('guide/maps', '초승달 만과 섬 전체 지도', '', 'areas') +
      row('guide/facilities', '시설별 기본 외형', '', 'building') +
      row('guide/10', '공룡 도감', '', 'dino');
    return;
  }
  if (!q) {
    $('#results').innerHTML =
      '<div class="count">바로 찾기</div>' +
      row('guide/quick', '플레이 가이드 빠른 찾기', '', 'guide') +
      row('guide/index', '이름과 항목 색인', '', 'search') +
      row('leaders', '리더별 배경과 특기', '', 'leaders') +
      [
        'game-design',
        'production-direction',
        'dinosaur-acquisition-tables',
        'building-upgrade-tables',
        'research-effect-tables',
      ]
        .map(docRow)
        .join('');
    return;
  }
  const rank = (o) =>
    (o.legacy ? 10 : o.key === 'file' ? 3 : 0) +
    (norm(o.title) === q ? 0 : norm(o.title).includes(q) ? 1 : 2);
  const result = searchable
    .filter((o) => (!reading() || o.key === 'guide') && o.hay.includes(q))
    .sort((a, b) => rank(a) - rank(b));
  $('#results').innerHTML = result.length
    ? `<div class="count">검색 결과 ${result.length}건</div>` +
      result
        .map((o) => {
          const i = o.body.toLowerCase().indexOf($('#query').value.trim().toLowerCase());
          const sample =
            i >= 0
              ? ' · ' + (i > 18 ? '…' : '') + o.body.slice(Math.max(0, i - 18), i + 52) + '…'
              : '';
          return row(o.url, o.title, o.label + sample, o.key);
        })
        .join('')
    : none('검색 결과가 없습니다.');
}
function find() {
  $('#query').value = '';
  search();
  $('#finder').showModal();
  $('#query').focus();
}
let timer;
function notify(message) {
  $('#notice').textContent = message;
  clearTimeout(timer);
  timer = setTimeout(() => ($('#notice').textContent = ''), 2200);
}
function bookmark() {
  const i = saved.findIndex((s) => s.route === route);
  if (i >= 0) saved.splice(i, 1);
  else saved.unshift({ route, heading });
  try {
    localStorage.setItem('dinopark.bookmarks', JSON.stringify(saved));
    notify(i >= 0 ? '북마크에서 삭제했습니다.' : '이 브라우저에 저장했습니다.');
  } catch {
    notify('현재 탭에서만 저장할 수 있습니다.');
  }
  if (active === 'saved') render();
  else navigation();
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest('button,a,dialog');
  if (!el) return;
  if (el === document.getElementById('shade')) drawer(false);
  if (el.id === 'finder' && e.target === el) {
    const r = el.getBoundingClientRect();
    if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right)
      el.close();
  }
  if (el.hash && el.getAttribute('href').startsWith('#')) {
    $('#finder').close();
    drawer(false);
    if (el.hash === location.hash) {
      e.preventDefault();
      render();
    }
  }
  if (el.dataset.filter) {
    localState[active].filter = el.dataset.filter;
    filterPage();
  }
  if (el.dataset.view) {
    const f = el.dataset.view;
    $('#large img').src = f;
    $('#large').href = f;
    $('#download').href = f;
    $('#download').download = item.id + '-' + f.split('/').pop();
    $$('[data-view]').forEach((b) => b.setAttribute('aria-pressed', el === b));
  }
  switch (el.dataset.do) {
    case 'menu':
      drawer(true);
      break;
    case 'find':
      find();
      break;
    case 'close':
      $('#finder').close();
      break;
    case 'save':
      bookmark();
      break;
    case 'copy':
      try {
        await navigator.clipboard.writeText(location.href);
        notify('링크를 복사했습니다.');
      } catch {
        prompt('페이지 링크', location.href);
      }
      break;
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') drawer(false);
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    drawer(false);
    find();
  }
  if (e.key === 'Enter' && !e.isComposing && e.target.id === 'query') $('#results a')?.click();
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'query') search();
  if (e.target.id === 'filter') {
    localState[active].q = e.target.value;
    filterPage();
  }
  if (e.target.id.startsWith('level')) calculate();
});
matchMedia('(max-width: 900px)').addEventListener('change', () => drawer(false));
window.addEventListener('hashchange', render);
$('#lens').innerHTML = icon('search');
render();
