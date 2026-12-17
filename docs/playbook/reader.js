'use strict';

const guide = window.BOOK.guide;
const guideById = new Map(guide.topics.map((t) => [t.id, t]));
const chapters = guide.topics.filter((t) => t.id === t.chapter);
const chapterNotes = {
  '01': '첫 손님부터 Lv.50까지',
  '02': '재건 이야기와 장면별 목표',
  '03': '분야별 GP와 영입 조건',
  '04': '생산과 수확, 재료의 쓰임새',
  '05': '입장료와 금고, 고용 비용',
  '06': '시설 강화와 전시 배치',
  '07': '선행 연구와 단계별 효과',
  '08': '지역별 파견 조건과 보상',
  '09': '조합과 성공률, 실패 보호',
  10: '획득 경로와 사육 조건',
  11: '이벤트와 거래, 공룡 경기',
  12: '문제 해결과 이름 색인',
};

function guideSearch() {
  const entries = guide.topics
    .filter((t) => t.id !== 'index')
    .map((t) => ({
      url: 'guide/' + t.id,
      key: 'guide',
      title: t.title,
      label: guideById.get(t.chapter)?.title || '플레이 가이드',
      body: textOf(t.html),
    }));
  // Index names (including alternate English names) lead straight to their entry.
  const template = document.createElement('template');
  template.innerHTML = guideById.get('index').html;
  for (const tr of template.content.querySelectorAll('tr:has(td)')) {
    const [name, group, targets] = tr.cells;
    for (const a of targets.querySelectorAll('a')) {
      entries.push({
        url: a.getAttribute('href').slice(1),
        key: 'guide',
        title: name.textContent,
        label: '이름 색인 · ' + group.textContent,
        body: a.textContent,
      });
    }
  }
  return entries;
}

function guideShelf() {
  return (
    '<div class="guide-shelf">' +
    chapters
      .map(({ id, title }) =>
        link(
          'guide/' + id,
          '<b>' +
            id +
            '</b><span>' +
            h(title.slice(3)) +
            '<small>' +
            h(chapterNotes[id]) +
            '</small></span>' +
            icon('right', 15),
          'chapter',
        ),
      )
      .join('') +
    '</div>'
  );
}

function guideNavigation(route) {
  const current = guideById.get(guide.anchors[route.split('/')[1]]);
  const entries = [
    ['guide', 'book', '전체 목차'],
    ['guide/quick', 'search', '빠른 찾기'],
    ['guide/index', 'guide', '이름 색인'],
    ['saved', 'saved', '북마크'],
  ];
  const shortcuts = entries
    .map(([url, pic, title]) => link(url, icon(pic) + title, route === url ? 'active' : ''))
    .join('');
  const list = chapters
    .map(({ id, title }) =>
      link(
        'guide/' + id,
        '<span>' + id + '</span>' + h(title.slice(3)),
        current?.chapter === id ? 'active' : '',
      ),
    )
    .join('');
  return (
    link(
      'guide',
      img('art/book.webp') + '<span>다이노파크<small>PLAY GUIDE</small></span>',
      'brand',
    ) +
    '<nav class="navgroup reader-nav" aria-label="가이드">' +
    shortcuts +
    '</nav>' +
    '<nav class="navgroup chapter-nav" aria-label="전체 장"><small>차례</small>' +
    list +
    '</nav>' +
    '<div class="archive">' +
    link('art', icon('art', 16) + ' 제작 자료') +
    '</div>'
  );
}

function guidePage(id) {
  const topic = guideById.get(guide.anchors[id]);
  if (!topic) {
    return (
      '<section class="hero"><div class="eyebrow">DINO PARK</div>' +
      '<h1>다이노 파크 플레이 가이드</h1><p>파크의 재건부터 탐험과 DNA 합성까지</p>' +
      link('guide/01', '첫 장 읽기 ' + icon('arrow', 17), 'cta') +
      link('guide/maps', '초승달 만 지도 ' + icon('right', 14), 'credit') +
      '</section>' +
      '<div class="guide-shortcuts">' +
      [
        ['start', '첫 개장', 'guide'],
        ['maps', '파크 지도', 'areas'],
        ['facilities', '건물 시트', 'building'],
        ['dino', '공룡 시트', 'dino'],
      ]
        .map(([key, label, pic]) => link(key === 'dino' ? key : 'guide/' + key, icon(pic) + label))
        .join('') +
      '</div><div class="bar"><h2>전체 목차</h2>' +
      jump('guide/help', '이용 안내') +
      '</div>' +
      guideShelf() +
      '<footer>웹북 갱신 ' +
      h(date) +
      '</footer>'
    );
  }
  heading = topic.title;
  const here = guide.topics.indexOf(topic);
  const siblings = guide.topics.filter((t) => t.chapter === topic.chapter);
  const toc = siblings
    .map((t) => link('guide/' + t.id, h(t.title), t === topic ? 'here' : ''))
    .join('');
  const other = (offset, label) => {
    const t = guide.topics[here + offset];
    return t ? link('guide/' + t.id, '<small>' + label + '</small>' + h(t.title)) : '<span></span>';
  };
  const field = { '03': 'figures', '06': 'building', '07': 'tech', '08': 'areas', 10: 'dino' }[
    topic.chapter
  ];
  const chapter = guideById.get(topic.chapter);
  const parent =
    chapter && chapter !== topic
      ? jump('guide/' + chapter.id, chapter.title)
      : jump('guide', '전체 목차');
  const index = topic.id === 'index';
  const searchIndex = index
    ? '<label class="index-lookup">' +
      icon('search') +
      '<input type="search" id="index-search" aria-label="이름 색인 검색" placeholder="이름, ID 또는 분야로 찾기"><small id="index-count" aria-live="polite"></small></label>'
    : '';
  return (
    '<div class="reader"><div><div class="meta">' +
    parent +
    (field ? jump(field, nav[field]) : jump('guide/quick', '빠른 찾기')) +
    '</div>' +
    '<h1>' +
    h(topic.title) +
    '</h1><details class="mobile-toc"><summary>이 장의 목차</summary>' +
    toc +
    '</details>' +
    searchIndex +
    '<article class="guide-body' +
    (index ? ' guide-index' : '') +
    '">' +
    topic.html +
    '</article><nav class="guide-pages" aria-label="이어 읽기">' +
    other(-1, '이전') +
    other(1, '다음') +
    '</nav></div><nav class="toc"><strong>이 장의 목차</strong>' +
    toc +
    '</nav></div>'
  );
}

function positionGuide(id) {
  const input = $('#index-search');
  if (input) {
    const rows = $$('.guide-index tr:has(td)').map((tr) => [tr, norm(tr.textContent)]);
    function filter() {
      const q = norm(input.value);
      let count = 0;
      for (const [tr, name] of rows) {
        tr.hidden = !name.includes(q);
        if (!tr.hidden) count++;
      }
      $('#index-count').textContent = num(count) + '건';
      $('.guide-index .scroll').scrollTop = 0;
    }
    input.addEventListener('input', filter);
    filter();
  }
  const toc = $('.reader .toc');
  const currentTopic = toc?.querySelector('.here');
  if (currentTopic) toc.scrollTop = currentTopic.offsetTop - toc.clientHeight / 3;
  if (guide.anchors[id] && id !== guide.anchors[id]) {
    const anchor = document.getElementById(id);
    if (anchor && anchor !== $('.guide-body')?.firstElementChild) anchor.scrollIntoView();
  }
}
