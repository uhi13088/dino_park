'use strict';
const $ = (id) => document.getElementById(id);
const {
  training,
  areas,
  animals,
  slots,
  stages,
  tracking,
  current,
  scenarios,
  frame: [W, H],
  crop: [cx, cy, cw, ch],
} = JSON.parse($('dataset').textContent);
const groupNames = ['기본', '지도화', '외곽', '심부'];
const tech = (i) => (i ? `${stages[i].name} Lv.${stages[i].level}` : '기본 조사');
const lab = (i) => `연구소 Lv.${stages[i].lab}`;
const percent = (n) => `${n / 100}%`;
const fmt = (n) => n.toLocaleString('ko-KR');
const active = (t) => `aria-pressed="${t}"`;
const stars = (n) =>
  `<span class="stars" aria-label="별 ${n}개">${'★'.repeat(n)}<span>${'☆'.repeat(5 - n)}</span></span>`;
const opt = (value, name) => `<option value="${value}">${name}</option>`;
const button = (which, v, txt, selected) =>
  `<button data-${which}="${v}" ${active(selected)}>${txt}</button>`;
const tag = (animal) => (animal.existing ? '' : `<span class="fresh">신규</span>`);
const getSpot = (id) => areas.flatMap((a) => a.spots).find((s) => s.id === id);
const excludedSpecies = new Set();
const linkSpot = (s, txt) => `<button class="link" data-spot="${s.id}">${txt}</button>`;
const section = (name, content) =>
  `<section class="sheet panel"><h3>${name}</h3>${content}</section>`;
const all = Object.values(animals);
let area,
  spot,
  skill = 3,
  research = 3,
  focus = -1,
  tab = 'field';
function show(next) {
  const changed = next !== tab;
  tab = next;
  for (const b of document.querySelectorAll('nav button')) {
    b.setAttribute('aria-pressed', b.dataset.tab === next);
    $(b.dataset.tab).hidden = b.dataset.tab !== next;
  }
  if (changed) window.scrollTo({ top: 0, behavior: 'instant' });
  if (next === 'list') roster();
}
function openSpot(s) {
  const a = areas.find((t) => t.spots.includes(s));
  if (!a) return;
  area = a;
  spot = s;
  focus = -1;
  show('field');
  $('areas').innerHTML = areas
    .map((r) => button('area', r.id, `${r.name} <span>${r.ids.length}종</span>`, r === a))
    .join('');
  const [x, y, w] = area.focus,
    z = W / w,
    left = Math.min(W - w, Math.max(0, x - w / 2)),
    top = Math.min(H - H / z, Math.max(0, y - H / (2 * z)));
  document.querySelector('.world').style.cssText =
    `width:${100 * z}%;height:${100 * z}%;left:${(-left * 100) / w}%;top:${(-top * 100 * z) / H}%`;
  $('bay').style.cssText =
    `left:${(cx * 100) / W}%;top:${(cy * 100) / H}%;width:${(cw * 100) / W}%;height:${(ch * 100) / H}%`;
  $('pins').innerHTML = area.spots
    .map(
      (q, i) =>
        `<button style="left:${(100 * (q.xy[0] - left)) / w}%;top:${(100 * (q.xy[1] - top) * z) / H}%" aria-label="${q.name}" data-spot="${q.id}" ${active(q === spot)}>${i + 1}</button>`,
    )
    .join('');
  $('places').innerHTML =
    `<div class="subhead"><h2>${area.name} <small>${area.ids.length}종</small></h2><button class="link" data-list="${area.id}">신규 ${area.ids.length - area.original}종 보기 →</button></div><div class="spots">${area.spots.map((q, i) => button('spot', q.id, `<i>${i + 1}</i><span>${q.name}${stars(q.stars)}</span>`, q === spot)).join('')}</div>
 <div class="aside"><p class="clue">${spot.trace}</p><b>${spot.name}에서만 찾는 신규종</b><p>${spot.unique.map((id) => animals[id].name).join(' · ')}</p><div class="unlock"><b>스팟 해금 조건</b><p><strong>공통 진행</strong> 첫 스테고케라톱스 수령</p>${spot.access ? '<p><strong>스팟 연구</strong> ' + spot.access + '</p>' : ''}<small>종별 연구 조건은 확률표 아래에서 확인하세요.</small></div><button class="link" data-fixed="${spot.id}">지정 보상과 비교 →</button><button class="jump link" id="jump">확률 보기 ↓</button></div>`;
  $('eligibility').innerHTML =
    `<details><summary>종별 선행 조건과 중복 제한 반영하기</summary><p>아래는 조건을 모두 갖춘 비교용 표예요. 아직 연구하지 않았거나 중복 제한이 있는 종은 체크를 해제하면 해당 종을 뺀 확률을 볼 수 있어요. 게임에서 파견할 때는 이 조건을 자동으로 판정해요.</p>
 ${spot.ids.map((id, i) => `<label class="check"><input type="checkbox" data-access="${id}" ${!excludedSpecies.has(id) ? 'checked' : ''}><span><b>${animals[id].name}</b> · ${animals[id].gate}</span></label>`).join('')}<button class="link" id="clear">전체 종 조건 충족으로 초기화</button></details>`;
  controls();
}
function controls() {
  $('filters').innerHTML =
    `<div class="bar"><b>탐색력</b><div class="choice">${[1, 2, 3].map((n) => button('skill', n, 'Lv.' + n, n === skill)).join('')}</div></div>
 <div class="bar"><b>탐험 연구</b><div class="choice">${groupNames.map((t, i) => button('stage', i, t, i === research)).join('')}</div></div>
 <p class="stage">${research ? tech(research) + ' 완료 · ' + lab(research) + ' 이상' : '탐험 연구를 하기 전'} <button class="link" data-tab="growth">성장표 →</button></p>`;
  distribution();
}
function distribution() {
  const weights = slots[spot.stars - 1];
  const omitted = spot.ids.map((id, i) => (excludedSpecies.has(id) ? i : -1)).filter((i) => i >= 0);
  const base = odds(weights, skill, research, omitted);
  if (!base[focus] || base[focus] >= 1000) focus = -1;
  const result = odds(weights, skill, research, omitted, focus);
  const count = result.filter(Boolean).length;
  const newRate = result.reduce((p, w, i) => p + (animals[spot.ids[i]].existing ? 0 : w), 0);
  const options = base
    .map((p, i) => (p && p < 1000 ? opt(i, animals[spot.ids[i]].name) : ''))
    .join('');
  $('name').innerHTML =
    `<div class="subhead"><h2>${spot.name} ${stars(spot.stars)}</h2><span class="num">${count} / 10종</span></div><p class="fee">자유 조사 1회 · ${fmt(spot.gold)}골드 · ${spot.fuel ? '연료 ' + spot.fuel : '연료 없음'} · ${Math.ceil(spot.minutes * (focus >= 0 ? 1.25 : 1))}분</p>`;
  $('results').innerHTML =
    `<div class="topline"><b>발견 후보</b><span>최소 탐색력 · 연구</span><b>1회 확률</b></div>` +
    spot.ids
      .map((id, i) => {
        const d = animals[id],
          p = result[i],
          [required, phase] = weights[i];
        return `<div class="result ${p ? '' : 'locked'} ${focus === i ? 'chosen' : ''}"><div class="animal"><strong>${d.name}</strong>${tag(d)}<small>${d.grade}${spot.unique.includes(id) ? ' · 이곳 전용' : ''}</small></div><span class="req">${excludedSpecies.has(id) ? '조건 미충족' : `Lv.${required} · ${groupNames[phase]}`}</span><div class="rate"><b>${percent(p)}</b><i><u style="width:${percent(p)}"></u></i></div></div>`;
      })
      .join('') +
    `<p class="sum">${count ? `신규종 확률 ${percent(newRate)} · 합계 ${percent(result.reduce((a, b) => a + b, 0))}` : `후보 없음 · 결제 전 파견 중지 <button class="link" data-fixed="${spot.id}">지정 조사 보기 →</button>`}</p>
 <p class="note">${count ? '한 번에 알 하나를 받아요. 신규는 자유 조사로 추가된 132종이에요.' : '다른 탐험가를 선택하거나 잠긴 연구와 중복 제한을 확인하세요.'} ${omitted.length ? '종별 조건 미충족 ' + omitted.length + '종을 제외했어요.' : '스팟과 종별 조건을 충족했다고 가정해요.'}</p>
 ${options ? `<div class="target"><label>집중 추적 <select id="focus">${opt(-1, '사용 안 함') + options}</select></label><p>${tracking.name} Lv.${tracking.level} 완료 시, 확률이 10% 미만인 한 종을 10%로 높여요. 시간은 25% 더 걸려요.${focus < 0 ? '' : ` <b>${animals[spot.ids[focus]].name} ${percent(base[focus])} → 10%</b>`}</p></div>` : ''}`;
  if ($('focus')) $('focus').value = String(focus);
}
function roster() {
  const q = $('query').value.trim().toLowerCase(),
    zone = $('zone').value,
    grade = $('grade').value,
    origin = $('origin').value;
  const rows = [];
  for (const d of all.slice().sort((a, b) => a.name.localeCompare(b.name, 'ko'))) {
    if ((grade && d.grade !== grade) || (origin && origin !== (d.existing ? 'old' : 'new')))
      continue;
    const sites = areas
      .filter((a) => !zone || a.id === zone)
      .flatMap((a) =>
        a.spots
          .filter((s) => s.ids.includes(d.id))
          .map((s) => ({ s, a, rate: slots[s.stars - 1][s.ids.indexOf(d.id)][2] })),
      )
      .sort((a, b) => b.rate - a.rate);
    if (
      !sites.length ||
      ![d.name, d.latin, ...sites.map((t) => t.s.name)].join(' ').toLowerCase().includes(q)
    )
      continue;
    rows.push(
      `<article><div><b>${d.name}</b>${tag(d)}<small>${d.latin} · ${d.grade} · ${d.group}</small></div><div>${sites.map((t) => linkSpot(t.s, `${t.a.name} / ${t.s.name} ${percent(t.rate)}`)).join(' ')}</div><div>${d.motif || '기존 도감 수록종'}<small>${d.gate}</small></div></article>`,
    );
  }
  $('roster').innerHTML =
    `<p class="count"><b>${rows.length}종</b> · 모든 조건 충족, 집중 추적 전 확률이에요. 장소를 누르면 같은 설정으로 열려요.</p>${rows.join('')}`;
}

const ecology = {
  grassland: '물가의 소형 초식종부터 고원의 대형 용각류까지 무리 규모를 달리해 전시해요.',
  coast: '얕은 물의 소형 해양 파충류와 단단한 먹이를 찾는 해양종을 중심으로 구성했어요.',
  'deep-sea': '대륙붕의 유영종부터 협곡의 포식자와 해구의 대형 해양종까지 나눴어요.',
  desert: '사구에서는 소형 육식종을, 오아시스에서는 초식 무리를, 분지에서는 대형종을 찾아요.',
  cliffs: '바위틈의 작은 익룡부터 상승 기류를 타는 대형 익룡까지 비행 방식에 따라 나눴어요.',
};
function buildGrowth() {
  const heads = areas.map((a) => `<th>${a.name}</th>`).join('');
  const rows = scenarios
    .map(
      (s, i) =>
        `<tr><th scope="row">${button('preset', i, `Lv.${s.skill} · ${groupNames[s.research]} ↗`, skill === s.skill && research === s.research)}</th><td>${s.available}종</td>${s.region.map((n) => `<td>${n}</td>`).join('')}<td><b>${s.count}종</b></td></tr>`,
    )
    .join('');
  const cut = areas
    .map((a) => {
      const only = a.ids.filter(
        (id) => !areas.some((other) => other !== a && other.ids.includes(id)),
      );
      return `<article><h4>${a.name} ${a.ids.length}종<small>기존 ${a.original} · 신규 ${a.ids.length - a.original} · 지역 전용 ${only.length}</small></h4><p>${ecology[a.id] || ecology.grassland}</p><button class="link" data-list="${a.id}">추가종 보기 →</button></article>`;
    })
    .join('');
  $('growthRows').innerHTML =
    section(
      '어디에 투자할까?',
      `
 <p>초원과 해안에 서로 다른 탐험가를 보내려면 연구에 투자하세요. 한 명으로 여러 지역을 돌려면 그 탐험가부터 훈련하는 게 좋아요. 두 쪽을 모두 키우면 한 스팟에서 최대 10종이 열려요.</p>
 <div class="twocol"><div><h4>탐험가 개인 훈련</h4><ul><li>고용 시 탐색력 Lv.1</li>${training.map((t) => '<li>Lv.' + t.level + ' · DNA 연구소 Lv.' + t.labLevel + ', ' + fmt(t.gold) + '골드, ' + t.seconds / 60 + '분</li>').join('')}</ul><p>훈련 중인 탐험가는 파견할 수 없어요. 훈련은 한 단계씩 진행해요. 보고서 5건·15건은 기동력과 대응력을 올려요. 탐색력은 재료 추가 발견에도 쓰여요.</p></div>
 <div><h4>공용 탐험 연구</h4><ul>${stages.map((r, i) => `<li><b>${groupNames[i]}</b> · ${i ? [tech(i), lab(i), ...r.prereq].join(' · ') : '별도 연구 없음'}</li>`).join('')}</ul><p>기존 연구의 효과에 발견 후보를 더해요. 낮은 단계의 후보도 계속 나와요. 별은 스팟의 난도예요. 이전 번호를 돌 필요는 없어요.</p></div></div>`,
    ) +
    section(
      '성장에 따른 발견 후보 수',
      `<p>왼쪽 조합을 누르면 선택한 스팟에서 시험할 수 있어요. 모든 장소와 종별 조건이 열렸을 때의 상한입니다. 예를 들어 파라와 이구아노돈이 모두 있다면 두 종은 중복 제한으로 빠져요. 초원과 사막에 함께 사는 9종, 해안과 깊은 바다를 오가는 7종은 전체에서 한 번만 세었어요.</p>
 <div class="scroll"><table><thead><tr><th>탐색력 · 연구</th><th>한 장소</th>${heads}<th>전체</th></tr></thead><tbody>${rows}</tbody></table></div>`,
    ) +
    section(
      '육상 100종 · 해양 65종 · 익룡 35종',
      `<p>기본 도감 215종 중 자연종은 200종이에요. 하이브리드와 변종은 이 통계에서 제외해요. 여기서 자연종은 게임 속 분류로, 해양 파충류와 고대 물고기도 포함해요. 알은 게임에서 복원한 개체를 얻는 보상입니다.</p>${cut}`,
    ) +
    section(
      '보고서 한 건에 보상 하나',
      `<ol>
 <li><b>지정 조사</b>는 10개 지역의 80개 스팟에서 할 수 있어요. 첫 이구아노돈과 스토리 진행에 필요한 알은 지금처럼 확정으로 받고, 재료 지역 5곳에서는 기존 목표만 선택해요.</li>
 <li><b>자유 조사</b>는 첫 스테고케라톱스를 받은 뒤 공룡 발견 지역 5곳의 40개 스팟에서 선택해요. 스팟에 연구 조건이 여러 개면 그중 하나를 충족하세요. 조사 가능한 종이 하나 이상 있어야 해요. 파견 중인 탐험가에게 다음 조사 한 건을 예약할 수 있어요. 깊은 바다에서는 매번 연료 5가 필요해요. 기본 비용과 시간은 그 장소의 가장 저렴한 반복 조사 기준이에요. 첫 조사뿐인 곳은 같은 종의 반복 조사 기준을 써요.</li>
 <li><b>후보 결정</b>은 탐색력과 탐험 연구, 각 종의 조건을 모두 확인해요. 기존종은 원래의 연구나 중복 제한을 따르고, 신규 일반·고급·희귀종은 해당 등급의 초식 또는 육식 원종 조사 Lv.1이 필요해요. 해양종과 익룡은 기존 분류대로 육식 연구를 써요. 신규 영웅은 영웅 원종 계통 조사 Lv.2, 전설은 전설 원종 계통 조사 Lv.3이 필요해요. 잠긴 종은 0%로 두고 남은 종의 비중대로 총 100%를 나눠요. 0.01% 단위로 내린 다음 소수점 잔여가 큰 순서로 채워요. 후보가 없으면 출발과 결제를 막아요.</li>
 <li><b>기존 도감과 연동</b> · 알을 찾으면 발견, 부화한 개체를 수령하면 도감 등록으로 기록해요. 지역을 확장해 스팟에 시설을 지어도 탐험 지도에서는 계속 조사할 수 있어요.</li>
 <li><b>파견 확인</b>에서 최종 확률을 보여 주고 지정 조사와 자유 조사 중 하나만 결제해요. 결제할 때 확률과 보상 한 건을 서버에 저장하고 보고서를 받을 때 한 번만 지급해요. 중복 제한이 있는 알은 예약된 동안 다른 파견에서도 제외해요. 같은 조건이면 첫 조사와 백 번째 조사의 확률이 같아요.</li>
 </ol>`,
    ) +
    section(
      '틸로사우루스를 이미 얻었다면',
      `<p>틸로사우루스 한 종만 필요하면 지정 조사가 확실해요. 이 종만 보유한 채 해저 협곡에서 자유 조사를 한 번 더 하면, 다른 종을 찾을 확률은 탐색력 Lv.1과 기본 조사에서 41.18%, 탐색력 Lv.3과 심부 원정 Lv.2에서 70%예요. 종별 조건을 모두 충족한 경우입니다.</p>
 <p>이곳 전용종인 헬리코프리온은 탐색력 Lv.3, 심부 원정 Lv.2와 영웅 원종 계통 조사 Lv.2가 필요해요. 보유한 종도 중복 제한이 없으면 다시 등장해요. 부화해 확보한 원종은 무리 전시나 실험 합성에 쓸 수 있어요. 합성해도 부모는 남아요.</p>
 <p><b>집중 추적</b> · ${tracking.name} Lv.${tracking.level}까지 연구하면 한 종에 집중할 수 있어요. 연구소 Lv.${tracking.lab}과 ${tracking.prereq.join(' · ')}이 필요해요. 잠금이 풀린 후보 중 10% 미만인 한 종의 확률을 10%로 맞추고 나머지가 90%를 비율대로 나눠 가져요. 비용은 그대로고 기본 시간은 25% 늘려 분 단위로 올려요.</p>
 <p>모든 종이 열린 해저 협곡에서 헬리코프리온은 1.5%에서 10%로, 기본 시간은 70분에서 88분으로 바뀌어요. 적어도 한 번 발견할 확률이 절반을 넘는 시점은 46회에서 7회로 줄어요. 횟수에 따른 확정 보상은 없어요.</p><button class="link" data-spot="submarine-canyon">해저 협곡 보기 →</button>`,
    );
}
function setFixed(a, s = a.spots[0]) {
  $('fixedArea').value = a.id;
  $('fixedSpot').innerHTML = a.spots.map((t, i) => opt(t.id, `${i + 1} · ${t.name}`)).join('');
  $('fixedSpot').value = s.id;
  $('missions').innerHTML =
    `<div class="subhead"><h3>${s.name} ${stars(s.stars)}</h3>${getSpot(s.id) ? linkSpot(s, '자유 조사 확률 →') : '<span>재료 지역 · 지정 조사 유지</span>'}</div>` +
    (s.targets.some((t) => t.common)
      ? '<p class="common-note">첫 스테고케라톱스 수령은 초반 진행을 확인하는 공통 조건이에요. 한 번 받았다면 계속 보유하거나 조사에 사용할 필요가 없어요.</p>'
      : '') +
    s.targets
      .map(
        (t) =>
          `<article><div><b>${t.title}</b><small>${t.limited ? '최초 1회' : t.protected ? '중복 제한' : '지정 조사'}</small></div><div>${t.reward}<small>${t.egg ? '해당 알 100%' : '공룡 알 0% · 재료 보상'}</small></div><div class="unlock"><b>해금 조건</b>${t.common ? '<p><strong>공통 진행</strong> ' + t.common + '</p>' : ''}${t.specific ? '<p><strong>' + (t.egg && t.common && t.specific.includes('연구소') ? '이 종에 필요한 연구' : '목표 조건') + '</strong> ' + t.specific + '</p>' : ''}<small>${fmt(t.gold)}골드 · ${t.fuel ? '연료 ' + t.fuel : '연료 없음'} · ${Math.floor(t.seconds / 60)}분${t.seconds % 60 ? ' ' + (t.seconds % 60) + '초' : ''}</small></div></article>`,
      )
      .join('');
}
function listByRegion(v, origin) {
  $('zone').value = v;
  $('origin').value = origin;
  $('grade').value = '';
  $('query').value = '';
  show('list');
}
function resetCandidates() {
  excludedSpecies.clear();
  focus = -1;
}
function currentArea() {
  return current.find((a) => a.id === $('fixedArea').value);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (b.id === 'jump' || b.id === 'back') {
    $(b.id === 'jump' ? 'name' : 'areas').scrollIntoView();
    return;
  }
  if (d.tab) {
    if (d.tab === 'growth') buildGrowth();
    if (d.tab === 'fixed') {
      const a = current.find((r) => r.id === area.id);
      setFixed(
        a,
        a.spots.find((s) => s.id === spot.id),
      );
    }
    if (d.tab === 'list' && tab !== 'list') listByRegion('', '');
    else show(d.tab);
  } else if (d.area) openSpot(areas.find((a) => a.id === d.area).spots[0]);
  else if (d.spot) {
    if (tab === 'list' || tab === 'growth') {
      skill = 3;
      research = 3;
      resetCandidates();
    }
    openSpot(getSpot(d.spot));
  } else if (d.skill || d.stage) {
    if (d.skill) skill = Number(d.skill);
    if (d.stage) research = Number(d.stage);
    controls();
    document
      .querySelector(d.skill ? `[data-skill="${skill}"]` : `[data-stage="${research}"]`)
      .focus({ preventScroll: true });
  } else if (d.list) listByRegion(d.list, 'new');
  else if (d.fixed) {
    const a = current.find((r) => r.id === area.id);
    setFixed(
      a,
      a.spots.find((s) => s.id === d.fixed),
    );
    show('fixed');
  } else if (d.preset) {
    ({ skill, research } = scenarios[Number(d.preset)]);
    resetCandidates();
    openSpot(spot);
  } else if (b.id === 'clear') {
    resetCandidates();
    document.querySelectorAll('[data-access]').forEach((c) => (c.checked = true));
    distribution();
  }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.access) {
    if (t.checked) excludedSpecies.delete(t.dataset.access);
    else excludedSpecies.add(t.dataset.access);
    distribution();
  } else if (t.id === 'focus') {
    focus = Number(t.value);
    distribution();
    $('focus')?.focus({ preventScroll: true });
  } else if (['zone', 'origin', 'grade'].includes(t.id)) roster();
  else if (t.id === 'fixedArea') setFixed(currentArea());
  else if (t.id === 'fixedSpot')
    setFixed(
      currentArea(),
      currentArea().spots.find((s) => s.id === t.value),
    );
});
$('query').addEventListener('input', roster);
$('zone').innerHTML = opt('', '모든 지역') + areas.map((a) => opt(a.id, a.name)).join('');
$('grade').innerHTML =
  opt('', '모든 등급') + ['일반', '고급', '희귀', '영웅', '전설'].map((g) => opt(g, g)).join('');
$('fixedArea').innerHTML = current.map((a) => opt(a.id, a.name)).join('');
const initial = location.hash.slice(1);
openSpot(getSpot(initial) || getSpot('submarine-canyon'));
if (initial === 'list' || initial === 'new') listByRegion('', initial === 'new' ? 'new' : '');
if (initial === 'growth') {
  buildGrowth();
  show('growth');
}
if (initial === 'fixed' || initial.startsWith('fixed-')) {
  const id = initial.slice(6);
  const selected = current.find((a) => a.spots.some((s) => s.id === id)) || current[5];
  setFixed(
    selected,
    selected.spots.find((s) => s.id === id),
  );
  show('fixed');
}
