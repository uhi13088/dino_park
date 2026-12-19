import { getDinosaurById } from '@dino-park/game-data';
import { PARK_ADMISSION, PARK_SHUTTLE, type PolicyState } from '@dino-park/shared';
import { getStorageLimits } from '../economy/park-storage-limits';
import { qualifyingPersonalExhibitIds } from '../story/story-scene-gates';
import { admissionSnapshot, admissionDiagnosis } from './park-admission.logic';
import { ParkGateQueue } from './park-gate-traffic';
import { firstGateBlock } from './policy-build-vault';
import { exhibitCourses, findFamily, step, type Course } from './policy-traffic-course';
import { readBranch } from './park-branch-state';
import { readTraffic } from './policy-traffic-ledger';
import { viewingReports } from './policy-viewing';
import { ratio } from './policy-traffic-windows';
import type { PolicyContext, PolicyResult, PolicyReading } from './policy-types';

function percentile(values: number[], p: number) {
  return values.length
    ? [...values].sort((a, b) => a - b)[Math.ceil(p * values.length) - 1] + '초'
    : '집계 전';
}
const name = (c: Course) => getDinosaurById(c.species[0])?.nameKo ?? '하이브리드';

export async function trafficPolicies(
  ctx: PolicyContext,
): Promise<PolicyResult & Pick<PolicyState, 'viewing'>> {
  const { park, now, gold } = ctx;
  const d = readTraffic(park.harborService);
  const branch = readBranch(park.harborService);
  const local = readTraffic(branch);
  const earned: number[] = [];
  if (Object.values(d.arrivalsByExhibit).filter((visits) => visits > 0).length >= 2) earned.push(5);
  if (d.walks >= 30) earned.push(6);
  if (
    new Set(
      [d, local].flatMap((x) =>
        Object.entries(x.arrivalsByExhibit)
          .filter(([, n]) => n >= 30)
          .map(([id]) => id),
      ),
    ).size >= 2
  )
    earned.push(38);
  if (d.secured || local.secured) earned.push(40);
  if (d.multiSide || local.multiSide) earned.push(44);
  const snap = admissionSnapshot(park, now);
  const diagnosis = admissionDiagnosis(snap, undefined, now);
  const safe = qualifyingPersonalExhibitIds(park, snap, now);
  const manual = new Set(ctx.manual);
  const list = exhibitCourses(park, snap, diagnosis.exhibits, safe, now).filter(
    (c) => !manual.has(c.id),
  );
  const rows: PolicyReading[] = [];
  const room = getStorageLimits(park.buildings, now, park.technologyResearch).goldCapacity - gold;
  const ready = !snap.isRecovery && snap.admittingVisitors && safe.size > 0;
  const add = (
    id: number,
    status: PolicyReading['status'],
    summary: string,
    metrics: string[] = [],
    estimated = false,
    target?: string,
  ) => {
    const manualOnly = !list.length && ready && id !== 47 && id !== 19;
    const hold = (!ready && id !== 47) || manualOnly;
    rows.push({
      id,
      status: hold ? 'waiting' : status,
      summary: manualOnly
        ? '모든 전시를 직접 운영하고 있어요.'
        : hold
          ? '안전한 전시로 정상 개장하면 확인해요.'
          : summary,
      metrics,
      estimated,
      target,
      action: 'admission',
    });
  };
  const settled = d.online.settled + d.offline.settled;
  const missed = d.online.missed + d.offline.missed;
  const upcoming = list.map((c) => {
    const route = step(
      c,
      now,
      now + snap.visitSeconds * 1000,
      ctx.active,
      (t) => d.current.filter((g) => g.id === c.id && g.bus === t && !g.interrupted).length,
    );
    const space =
      c.seats -
      d.current.filter(
        (g) =>
          !g.interrupted &&
          ((g.id === c.id && g.at < route.at + 15000 && route.at < g.leave) ||
            (g.extra?.id === c.id &&
              g.extra.at < route.at + 15000 &&
              route.at < g.extra.at + 3000)),
      ).length;
    return { c, ...route, space: Math.max(0, space), seconds: Math.ceil((route.at - now) / 1000) };
  });
  const feasible = upcoming
    .filter((x) => x.space && x.seconds + 3 <= snap.visitSeconds && x.c.seen.length)
    .sort((a, b) => a.seconds - b.seconds);
  const near = feasible[0],
    fresh = feasible.length >= 2 && near.seconds < feasible.at(-1)!.seconds;
  const selected = feasible.find((x) => ctx.target && x.c.seen.includes(ctx.target));
  const primary = selected ?? [...feasible].sort((a, b) => b.c.interest - a.c.interest)[0];
  const requested = ctx.target && getDinosaurById(ctx.target)?.nameKo;
  const unavailableTarget =
    requested && !selected ? requested + ' 관람이 가능한 빈자리가 없어요. ' : '';
  const timings = [
    `최근 ${d.first.length}명 · 중앙값 ${percentile(d.first, 0.5)} · 상위 10% 경계 ${percentile(d.first, 0.9)}`,
    `첫 전시 미도착 ${missed}/${settled}명 · 경로 변경 ${d.routed}명`,
  ];
  add(
    5,
    fresh ? 'ready' : 'waiting',
    fresh
      ? `${name(near.c)} 전시가 가장 빨라요. 지금 출발하면 약 ${near.seconds}초 걸려요.`
      : '시간 차이가 있는 두 전시에 자리가 날 때 비교해요.',
    timings,
    true,
    near?.c.id,
  );
  const walking = feasible.filter(
    (x) => x.c.walk <= x.seconds * 1000 + 10000 && snap.visitSeconds * 1000 - x.c.walk >= 30000,
  );
  const buses = [`도보 도착 ${d.walks}명 · 셔틀 도착 ${d.boardings}/${d.bookedBus}명`];
  const choice = walking.find((x) => x.c.shuttle);
  add(
    6,
    choice ? 'ready' : 'waiting',
    !feasible.some((x) => x.c.shuttle)
      ? '관람할 수 있는 전시에 셔틀을 연결하면 걷는 시간과 비교해요.'
      : choice
        ? `${name(choice.c)}까지 걸어도 관람 시간이 30초 이상 남아요.`
        : '셔틀보다 10초 이내로 늦고 관람 시간이 30초 이상 남는 길을 찾아요.',
    [...buses, `도보 여유 ${walking.length}곳`],
    true,
    choice?.c.id,
  );
  add(
    12,
    primary && list.length > 1 ? 'ready' : 'waiting',
    primary && list.length > 1
      ? unavailableTarget +
          (unavailableTarget ? '대신 ' : '') +
          `${selected && requested ? requested : name(primary.c)} 전시를 먼저 소개할 수 있어요.`
      : unavailableTarget + '비교 가능한 전시와 관람 자리가 필요해요.',
    primary
      ? [
          `예상 첫 방문 비중 ${(primary.c.weight * 100).toFixed(1)}% · 도착 예정 시각 여유 ${primary.space}석`,
          `누적 첫 도착 ${d.arrivalsByExhibit[primary.c.id] ?? 0}명`,
        ]
      : [],
    true,
    primary?.c.id,
  );
  const samples = list
    .flatMap((c) => [
      { c, w: d.windows[c.id], source: '접속' },
      { c, w: d.offlineWindows[c.id], source: '비접속' },
    ])
    .filter((x) => x.w && now - x.w.start < 7 * 86400000)
    .sort(
      (a, b) =>
        Number(b.w.quota > 0) - Number(a.w.quota > 0) ||
        ratio(a.w.last ?? a.w) - ratio(b.w.last ?? b.w),
    );
  const target =
    samples.find((x) => x.w.quota || x.w.status === 'low') ??
    samples.find((x) => x.w.status === 'access' || x.w.status === 'missed') ??
    samples[0];
  const w = target?.w;
  const sample = w?.last ?? w;
  const label = target ? name(target.c) : '';
  const brief = sample
    ? [
        `${target.source} 유효 첫 선택 ${sample.n}명 · 기대 ${sample.expected.toFixed(1)}명 · 실제 ${sample.actual}명`,
        `접근 손실 ${sample.lost.toFixed(1)}/${sample.base.toFixed(1)}명 · 추가 소개 ${d.featured}명`,
      ]
    : [];
  const why = w?.status;
  const excluded = ctx.active.includes(5) || ctx.active.includes(12) || !!ctx.once;
  if (excluded)
    brief.push('빠른 관람·간판 공룡 안내와 10명 체험 중에는 자유 선택 표본이 쌓이지 않아요.');

  const eligible =
    !!w && (!!w.quota || why === 'low') && feasible.some((x) => x.c.id === target.c.id);
  add(
    13,
    eligible
      ? 'ready'
      : why === 'missed' || why === 'access'
        ? 'blocked'
        : why === 'recovered'
          ? 'done'
          : 'waiting',
    eligible
      ? w.quota
        ? `${label}에 다음 배부터 최대 ${w.quota}명을 더 소개할 수 있어요.`
        : `${label}의 첫 도착이 기대의 60% 이하여서 한 번 더 확인해요.`
      : why === 'access'
        ? `${label}의 접근 기회를 20% 이상 놓쳤어요. 길과 빈자리를 확인하세요.`
        : why === 'missed'
          ? '첫 관람을 놓치는 손님이 10%를 넘어요. 이동부터 점검하세요.'
          : why === 'recovered'
            ? `${label}의 도착이 기대의 85% 이상으로 돌아왔어요.`
            : why === 'stop'
              ? '두 구간 안에 회복되지 않아 소개를 멈췄어요.'
              : why === 'normal'
                ? '기대보다 뚜렷하게 적은 전시가 없어요.'
                : excluded
                  ? '손님이 자유롭게 전시를 고를 때 방문이 적은 곳을 찾아요.'
                  : '두 곳 이상에서 첫 선택 100명과 전시별 기대 20명을 확인해요.',
    brief,
    false,
    target?.c.id,
  );
  const obstruction = list.find((c) => d.obscured[c.id] > 0 && c.stops.some((s) => !s.seen.length));
  const clear = obstruction?.stops.filter((s) => s.seen.length) ?? [];
  add(
    18,
    obstruction ? (clear.length ? 'ready' : 'blocked') : 'waiting',
    obstruction
      ? clear.length
        ? `${name(obstruction)}의 가리지 않는 관람 지점 ${clear.length}곳을 먼저 확인하세요.`
        : '모든 관람 지점에서 시야가 막혀 조경과 연결을 먼저 확인하세요.'
      : '3초 동안 공룡이 보이지 않는 관람 지점을 기록해요.',
    obstruction
      ? [
          `시야 확보 ${clear.length}/${obstruction.stops.length}곳 · 미목격 도착 ${d.obscured[obstruction.id]}명`,
        ]
      : [],
    true,
    obstruction?.id,
  );
  const cap = [
    ['수요', snap.demand],
    ['여객선', snap.harbor.visitorsPerMinute],
    ['정문', snap.gateCapacity],
    ['전시 회전', snap.exhibitCapacity],
  ] as const;
  const limit = Math.min(...cap.map(([, v]) => v));
  const joint = cap.filter(([, v]) => Math.abs(v - limit) < 1e-7).map(([key]) => key);
  const queueState = new ParkGateQueue(park.harborService, now, []);
  const gate = queueState.snapshot(now, snap.visitorsPerMinute, 0, now);
  const full = room < PARK_ADMISSION.ticketPrice;
  const forecast: string[] = [];
  let expectedWait = false;
  // Reuse the vault's non-persistent settlement instead of assuming the
  // entire ship reaches an empty gate at once. Never forecast into a closure.
  if (ready && !full && ctx.active.includes(19)) {
    const interval = (snap.harbor.roundTripSeconds * 1000) / snap.harbor.shipCount;
    const departure = queueState.nextDepartureAt(now);
    const times = [departure + interval - 1, departure + 2 * interval - 1];
    let previous = 0;
    const block = await firstGateBlock(ctx, snap, times[1], {
      times,
      observe: (_at, waiting, count) => {
        if (waiting > 0) expectedWait = true;
        forecast.push(
          '다음 ' +
            (forecast.length + 1) +
            '회차 말 · 정문 대기 ' +
            waiting +
            '명 · 구간 수속 ' +
            (count - previous) +
            '명 예상',
        );
        previous = count;
      },
    });
    if (block !== undefined) forecast.push('금고가 차면 이후 수속 예측은 멈춰요.');
  }
  const queue = gate.waiting > 0 || expectedWait;
  add(
    19,
    full ? 'blocked' : queue ? 'ready' : 'waiting',
    full
      ? '한 명분 입장료도 금고에 들어가지 않아요. 금고를 먼저 확인하세요.'
      : queue
        ? `${joint.join('·')} 한도에서 입장이 제한돼요.${joint.length > 1 ? ' 한 곳만 늘리면 처리량이 같아요.' : ''}`
        : '정문 앞에 대기열이 없어요.',
    [
      `대기 ${gate.waiting}명 · 정문 수속 상위 10% 경계 ${percentile(d.gate, 0.9)}`,
      cap.map(([key, n]) => key + ' ' + n.toFixed(1)).join(' · ') + '명/분',
      ...forecast,
    ],
    true,
  );
  const stops = snap.guestStops.size + Number(!!snap.stallRoute?.bay);
  add(
    24,
    stops ? 'ready' : 'waiting',
    stops
      ? '첫 관람 뒤 이용과 귀환 시간이 충분한 손님만 안내해요.'
      : '동선에 연결된 가게나 편의시설이 필요해요.',
    [
      `편의시설 ${stops}곳 · 아이스크림 ${d.snackServed}명 · 시간·자리 부족 등으로 생략 ${d.snackMissed}명`,
    ],
  );
  const express = feasible.find((x) => x.bus !== undefined);
  add(
    25,
    express ? 'ready' : 'waiting',
    express
      ? `${name(express.c)}까지 셔틀이 지금 걸어가는 것보다 빨라요.`
      : '운행 중이고 도보보다 빠른 빈자리가 있는지 확인해요.',
    [
      ...buses,
      ...(express
        ? [
            `도보 ${express.c.walk / 1000}초 · 대기 포함 셔틀 ${express.seconds}초 · 회당 ${PARK_SHUTTLE.seats}석`,
          ]
        : []),
    ],
    true,
    express?.c.id,
  );
  const relatives = list.find((x) => list.some((y) => x.id !== y.id && findFamily(x, y)));
  add(
    36,
    relatives ? 'ready' : 'waiting',
    relatives
      ? '부모 종과 자손 전시를 묶어 관람할 수 있어요.'
      : '계보가 확인된 부모 종과 자손을 서로 다른 전시에 두세요.',
    [`두 전시 완주 ${d.paired}/${d.pairs}명`],
    false,
    relatives?.id,
  );
  const extra = list.find((x) =>
    x.stops.some((p) => p.face !== x.face && p.seen.some((s) => x.seen.includes(s))),
  );
  add(
    38,
    extra || park.rideVenues.some((r) => r.enabled) ? 'ready' : 'waiting',
    extra
      ? '같은 종을 다른 관람면에서 한 번 더 볼 수 있어요.'
      : '다른 관람면이나 안전한 탑승 회차를 찾아요.',
    [
      `추가 관람 ${d.extra}명 · 시간·자리 부족 ${d.skips}명 · 체험 시간 확보 ${d.rideBookings}/${d.rideRequests}명`,
    ],
    false,
    extra?.id,
  );
  const rooms = snap.harbor.level === 3 && !!snap.resortPath;
  add(
    39,
    rooms ? 'ready' : 'waiting',
    rooms
      ? '예약한 손님이 숙소에 도착할 시간을 먼저 남겨 둬요.'
      : '선착장 Lv.3과 연결된 리조트가 필요해요.',
    [
      `누적 예약 ${d.overnight}명 · 숙소 도착 확인 ${d.checkedIn}명 · 미수납 예약 ${d.rooms.length}건`,
    ],
  );
  const unavailable = upcoming.filter((x) => !x.space);
  add(
    44,
    unavailable.length ? 'ready' : 'waiting',
    unavailable.length
      ? '받을 자리가 없는 전시의 추가 안내를 제한해요.'
      : '예정 도착 시각에 맞춰 잔여석을 확인해요.',
    [`만석 ${unavailable.length}/${list.length}곳 · 대체 안내 ${d.restrained}명`],
    true,
  );
  const outstanding = new Set(
    gate.voyages.filter((v) => v.processed < v.count).map((v) => v.departAt),
  );
  const voyages = d.voyages.filter(
    (v) =>
      !outstanding.has(v.departure) &&
      v.departure >= 0 &&
      v.closed === v.paid &&
      v.paid > 0 &&
      v.pending === 0 &&
      v.departure + snap.harbor.roundTripSeconds * 1000 <= now,
  );
  const last = voyages.at(-1);
  add(
    47,
    last ? 'done' : 'waiting',
    last
      ? '마지막으로 수납이 끝난 본점 배편이에요. 공용 유지비와 지점은 별도로 봐요.'
      : '관람 종료와 숙박·탑승 정산을 기다려요.',
    last
      ? [
          `완료 ${last.closed}명 · 직접 순액 ${last.gate + last.resort + last.ride - last.shop}골드`,
          `입장 ${last.gate} · 숙박 ${last.resort} · 탑승 ${last.ride} · 재료비 −${last.shop}`,
        ]
      : [],
  );
  if (branch) {
    const localDone = local.online.settled + local.offline.settled;
    const localArrived = local.online.arrived + local.offline.arrived;
    const together = settled + localDone;
    const results = rows.find((r) => r.id === 47)!;
    results.metrics = [
      ...(results.metrics ?? []),
      '지점 누적 입장 ' + branch.admissionGold + ' · 차량비 −' + branch.operatingGold + '골드',
      '본점 첫 도착 ' +
        (settled - missed) +
        '/' +
        settled +
        '명 · 지점 ' +
        localArrived +
        '/' +
        localDone +
        '명',
      together
        ? '기록된 종료 표 전체 도착률 ' +
          (((settled - missed + localArrived) * 100) / together).toFixed(1) +
          '%'
        : '종료 표 집계 전',
    ];
    const directions = rows.find((r) => r.id === 13)!;
    directions.metrics = [
      ...(directions.metrics ?? []),
      '지점 집중 소개 ' + local.featured + '명 · 지점에서 따로 판정',
    ];
  }
  const viewing = [
    ...viewingReports(d.viewing, '본점', now),
    ...(branch ? viewingReports(local.viewing, '지점', now) : []),
  ];
  return { rows, earned, viewing };
}
