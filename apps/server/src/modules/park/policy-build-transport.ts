import {
  branchMinimumRiders,
  branchRoundTripSeconds,
  getSafariBarrierEdgeKey,
  getSafariBarrierGold,
  getSafariTour,
  inspectSafariContainment,
  inspectSafariLayout,
  isSafariRouteUsable,
  PARK_BRANCH,
  PARK_SAFARI,
  safariLegMilliseconds,
  suggestSafariSecondaryBarrier,
  type SafariLayout,
} from '@dino-park/shared';
import { safariExhibitSafetyIssue, type admissionSnapshot } from './park-admission.logic';
import { branchView } from './park-branch';
import { branchExhibits } from './park-branch-exhibits';
import { readBranch } from './park-branch-state';
import { splitTraffic } from './park-branch-transit';
import { getIslandParcelOffers } from './park-parcels.service';
import { parkSafariBounds, safariPlacementMap } from './park-safari-map';
import { readSafariState } from './park-safari-state';
import type { TripHistory } from './policy-build-tour';
import type { PolicyContext, PolicyReading } from './policy-types';

type Snapshot = ReturnType<typeof admissionSnapshot>;
function branchAdvice({ park, now }: PolicyContext, s: Snapshot): PolicyReading {
  const base = { id: 34, action: 'branch', estimated: true };
  if (park.level < PARK_BRANCH.unlockLevel)
    return {
      ...base,
      status: 'waiting',
      summary: `파크 Lv.${PARK_BRANCH.unlockLevel}부터 지점 후보를 비교해요.`,
    };
  const { site, offers } = branchView(park, now);
  const branch = readBranch(park.harborService);
  if (!branch || !site) {
    const parcels = getIslandParcelOffers(park).filter(
      (p) => p.status === 'unconnected' && !!offers[p.id],
    );
    const total = (p: (typeof parcels)[number]) => p.gold + offers[p.id].cost;
    const land = parcels.sort(
      (a, b) => total(a) - total(b) || offers[a.id].length - offers[b.id].length,
    )[0];
    if (!land)
      return { ...base, status: 'waiting', summary: '도로를 놓을 수 있는 독립 부지가 없어요.' };
    const road = offers[land.id];
    return {
      ...base,
      status: 'ready',
      cost: land.gold,
      target: land.id,
      summary: `${parcels.length}곳 중 부지와 도로 합계가 가장 낮은 곳은 ${land.name}이에요.`,
      metrics: [
        `부지 ${land.gold}골드 · 도로 ${road.length}칸 ${road.cost}골드 · ${road.seconds}초`,
        '부지 매입과 도로 착공은 별도예요. 전시와 차량 준비 후 개장할 수 있어요.',
      ],
    };
  }
  const { road } = site;
  const round = branchRoundTripSeconds(road.length);
  const metrics = [`연결도로 ${road.length}칸 · ${road.cost}골드 · 왕복 ${round}초`];
  if (site.status === 'owned')
    return {
      ...base,
      status: 'ready',
      cost: road.cost,
      metrics,
      summary: `지점 연결도로 공사에 ${road.seconds}초가 걸려요.`,
    };
  if (site.status === 'building')
    return {
      ...base,
      status: 'waiting',
      metrics,
      summary: `도로 완공까지 ${Math.ceil((site.completesAt! - now) / 1000)}초 남았어요.`,
    };
  if (
    !site.capacity ||
    !s.admittingVisitors ||
    !s.visitorsPerMinute ||
    (site.returnUntil && site.status !== 'open')
  )
    return {
      ...base,
      status: 'blocked',
      metrics,
      summary:
        site.unavailableReason ??
        '본점의 정상 영업과 지점 전시, 운행 중인 손님의 귀환을 확인하세요.',
    };
  const local = branchExhibits(park, branch, now);
  const vehicles = (['jeep', 'bus'] as const).map((vehicle) => {
    const stats = PARK_BRANCH.vehicles[vehicle];
    const { seats, goldPerTrip, name } = stats;
    const rate = splitTraffic(s, { ...branch, vehicle }, local, park.level, true).local;
    const count = Math.min(seats, local.capacity, Math.floor((rate * round) / 60));
    const minimum = branchMinimumRiders(goldPerTrip);
    const riders = count >= minimum ? count : 0;
    const price = branch.vehicles.includes(vehicle) ? 0 : stats.price;
    metrics.push(
      `${name} · 구매 ${price}골드 · 왕복 ${goldPerTrip}골드 · ${riders}/${seats}명 예상 · 최소 ${minimum}명`,
    );
    return { vehicle, name, price, riders, empty: seats - riders, goldPerTrip };
  });
  const best = vehicles.sort(
    (a, b) =>
      b.riders - a.riders ||
      a.empty - b.empty ||
      a.goldPerTrip - b.goldPerTrip ||
      a.price - b.price,
  )[0];
  if (!best.riders)
    return {
      ...base,
      metrics,
      status: 'waiting',
      summary: '접속 중 한 회차 수요가 최소 승차 인원에 못 미쳐요. 대기가 쌓이면 출발할 수 있어요.',
    };
  const same = best.vehicle === site.vehicle;
  return {
    ...base,
    metrics,
    status: same && branch.open ? 'done' : branch.open ? 'waiting' : 'ready',
    ...(!branch.open && !same && { cost: best.price }),
    summary:
      `접속 중 수요 기준 ${best.name} 우선 · ` +
      (same
        ? branch.open
          ? '배정을 유지하세요.'
          : '개장 조건을 확인하세요.'
        : branch.open
          ? '휴장 후 귀환을 확인하고 바꿀 수 있어요.'
          : '차량 배정 후 개장할 수 있어요.'),
  };
}

function safariAdvice(
  { park, now }: PolicyContext,
  s: Snapshot,
  trips: TripHistory,
): PolicyReading[] {
  const saved = readSafariState(park.safariLayout);
  const { layout, path } = saved;
  const zone = layout.zones.carnivore;
  const metrics = [
    `안전 귀환 ${trips.returns}/${trips.departures}회 · 귀환한 투어의 관찰 가능 정차 ${trips.observedStops}곳`,
  ];
  const viewing = { id: 43, action: 'safari', metrics };
  const fence = { id: 40, action: 'safari', estimated: true };
  const unavailable =
    park.level < PARK_SAFARI.unlockParkLevel
      ? `파크 Lv.${PARK_SAFARI.unlockParkLevel}부터 사파리를 열어요.`
      : !zone.tiles.length
        ? '사파리 육식 우리와 정차 지점을 준비하세요.'
        : safariExhibitSafetyIssue(park, zone.dinosaurIds, now);
  if (unavailable)
    return [fence, viewing].map((base) => ({ ...base, status: 'waiting', summary: unavailable }));
  const bounds = parkSafariBounds(park);
  const map = safariPlacementMap(park, now, s);
  const review = (candidate: SafariLayout) =>
    inspectSafariLayout(candidate, bounds, map.blockedTiles, {
      existingCarnivoreTiles: zone.tiles,
      existingCarnivoreCuts: zone.cornerCuts,
    });
  const valid = (candidate: SafariLayout) =>
    isSafariRouteUsable(candidate, bounds, map.blockedTiles, path);
  const exposed = (candidate: SafariLayout, route = path) =>
    inspectSafariContainment(candidate, bounds, { ...map, route }).exposedBreaches.length;
  const before = exposed(layout);
  const closed = (layout.secondaryBarrier ?? []).map((b) =>
    b.kind === 'gate' ? { ...b, open: false } : b,
  );
  const used = new Set(closed.map(getSafariBarrierEdgeKey));
  const additions = suggestSafariSecondaryBarrier(layout, bounds, {
    ...map,
    route: path,
  }).segments.filter((b) => !used.has(getSafariBarrierEdgeKey(b)));
  const options = before
    ? [closed, [...closed, ...additions]].flatMap((secondaryBarrier) => {
        const candidate = { ...layout, secondaryBarrier };
        if (review(candidate).issue || (path.length && !valid(candidate))) return [];
        const after = exposed(candidate);
        if (after >= before) return [];
        return [
          {
            after,
            length: secondaryBarrier.length - closed.length,
            cost: getSafariBarrierGold(candidate, layout),
          },
        ];
      })
    : [];
  const best = options.sort(
    (a, b) => a.after - b.after || a.length - b.length || a.cost - b.cost,
  )[0];
  const protection: PolicyReading = !before
    ? { ...fence, status: 'done', summary: '가상 파손으로 외부에 노출되는 구간이 없어요.' }
    : !best
      ? {
          ...fence,
          status: 'blocked',
          summary: `노출 ${before}구간 · 지프길을 보존하며 개선할 수 있는 차단선이 없어요. 수동 점검하세요.`,
        }
      : {
          ...fence,
          status: 'ready',
          cost: best.cost,
          summary: `격리문을 닫고 ${best.length}구간 추가 시 노출 ${before} → ${best.after}구간`,
          metrics: [`${best.cost}골드 · 관람길 또는 파크 바깥까지 연결되는 파손 경계`],
        };
  if (!valid(layout) || review(layout).issue)
    return [
      protection,
      {
        ...viewing,
        status: 'blocked',
        summary: '전용문을 거쳐 우리 안에 정차하고 돌아올 수 있게 두 지점을 연결하세요.',
      },
    ];
  const visible = (candidate: SafariLayout, route = path) =>
    getSafariTour(candidate, route)?.views.filter((v) => v.sightings.length).length ?? 0;
  const current = visible(layout);
  const duration = safariLegMilliseconds(path) * 2;
  let top = { count: current, duration, stop: layout.stops[1] };
  let compared = 0;
  const tiles = zone.tiles;
  for (let i = 0; i < Math.min(8, tiles.length); i++) {
    const stop = tiles[Math.floor((i * tiles.length) / Math.min(8, tiles.length))];
    const candidate = { ...layout, stops: [layout.stops[0], stop] };
    const result = review(candidate);
    if (
      result.issue ||
      !isSafariRouteUsable(candidate, bounds, map.blockedTiles, result.path) ||
      exposed(candidate, result.path) > before
    )
      continue;
    compared++;
    const count = visible(candidate, result.path);
    const ms = safariLegMilliseconds(result.path) * 2;
    if (count > top.count || (count === top.count && ms < top.duration))
      top = { count, duration: ms, stop };
  }
  metrics.push(
    `정차점 대안 ${compared}곳 · 예상 관찰 지점 ${current} → ${top.count}곳 · 왕복 이동 ${duration / 1000} → ${top.duration / 1000}초`,
  );
  const changed = top.count > 0 && (top.count > current || top.duration < duration);
  return [
    protection,
    {
      ...viewing,
      status: changed ? 'ready' : current ? 'done' : 'waiting',
      tile: top.stop,
      estimated: true,
      summary: changed
        ? `육식 정차 후보 (${top.stop.x}, ${top.stop.y})를 확인하세요.`
        : current
          ? '현재 코스를 유지해도 좋아요.'
          : '먼저 관찰 가능한 공룡과 수풀 위치를 확인하세요.',
    },
  ];
}

export function transportAdvice(ctx: PolicyContext, s: Snapshot, trips: TripHistory) {
  return [branchAdvice(ctx, s), ...safariAdvice(ctx, s, trips)];
}
