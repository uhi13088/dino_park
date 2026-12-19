import { BadRequestException } from '@nestjs/common';
import { walkingTime, type WorkshopPlan, type WorkshopPreview } from '@dino-park/shared';
import { safeConnectedExhibitIds } from '../story/story-scene-gates';
import { admissionAtTile, admissionDiagnosis, type Tile } from './park-admission.logic';
import { readBranch } from './park-branch-state';
import { tileId } from './park-habitat-enrichment.logic';
import { ParkGateQueue } from './park-gate-traffic';
import { parkPathDistance, readShuttleService } from './park-shuttle.logic';
import { exhibitCourses, step, viewingMs, type Course } from './policy-traffic-course';
import { readTraffic, type Traffic } from './policy-traffic-ledger';
import type { PolicyContext } from './policy-types';

type Snapshot = ReturnType<typeof admissionAtTile>;
type Plan = Extract<WorkshopPlan, { feature: 29 | 39 | 43 | 48 }>;
type Result = Omit<WorkshopPreview, 'feature' | 'slot' | 'zone'>;
const unpack = (key: string) => {
  const [x, y] = key.split(',').map(Number);
  return { x, y };
};
const walk = (path: Tile[]) => walkingTime(parkPathDistance(path)) * 1000;
const seconds = (ms: number) => Math.floor(ms / 1000) + '초';
// Same weighted links as walkingGraph. Keep predecessors so the player sees
// the actual corner turns rather than a line across buildings or fences.
function paths(s: Snapshot) {
  const graph = new Map<string, Map<string, number>>();
  for (const { from, to } of s.pathEdges) {
    const a = tileId(from),
      b = tileId(to),
      w = Math.hypot(from.x - to.x, from.y - to.y);
    if (!graph.has(a)) graph.set(a, new Map());
    if (!graph.has(b)) graph.set(b, new Map());
    graph.get(a)!.set(b, w);
    graph.get(b)!.set(a, w);
  }
  const prior = new Map<string, Map<string, string>>();
  return (a: string, b: string) => {
    if (!prior.has(a)) {
      const queue = [a],
        dist = new Map([[a, 0]]),
        pred = new Map<string, string>();
      for (let i = 0; i < queue.length; i++) {
        const u = queue[i];
        for (const [v, w] of graph.get(u) ?? []) {
          const d = dist.get(u)! + w;
          if (d >= (dist.get(v) ?? Infinity)) continue;
          dist.set(v, d);
          pred.set(v, u);
          queue.push(v);
        }
      }
      prior.set(a, pred);
    }
    const pred = prior.get(a)!;
    const path = [unpack(b)];
    while (b !== a) {
      const prev = pred.get(b);
      if (!prev)
        throw new BadRequestException('경유지까지 걸어갈 수 없어요. 이어진 관람길을 선택하세요.');
      b = prev;
      path.push(unpack(b));
    }
    return path.reverse();
  };
}
function free(data: Traffic, c: Course, at: number, duration: number) {
  let remaining = c.seats;
  for (const g of data.current) {
    if (g.interrupted || g.missed) continue;
    if (g.id === c.id && g.at < at + duration && at < g.leave) remaining--;
    for (const stop of [g.extra, g.lastStop])
      if (stop?.id === c.id && stop.at < at + duration && at < stop.at + viewingMs) remaining--;
  }
  return Math.max(0, remaining);
}
function courses(ctx: PolicyContext, s: Snapshot) {
  const { park, now } = ctx;
  return exhibitCourses(
    park,
    s,
    admissionDiagnosis(s, undefined, now).exhibits,
    safeConnectedExhibitIds(park, s, now),
    now,
  ).filter((c) => !ctx.manual?.includes(c.id));
}

function rehearsal(
  ctx: PolicyContext,
  p: Extract<Plan, { feature: 48 }>,
  s: Snapshot,
  c: Course,
  data: Traffic,
  gate: string,
): Result {
  const { now, park } = ctx;
  const path = paths(s);
  const records = s.isBranch
    ? []
    : new ParkGateQueue(park.harborService, now, []).snapshot(now, s.visitorsPerMinute, 0, now)
        .voyages;
  const pending = new Set(records.filter((v) => v.processed < v.count).map((v) => v.departAt));
  const last = s.isBranch
    ? undefined
    : data.voyages
        .filter(
          (v) =>
            !pending.has(v.departure) &&
            v.departure >= 0 &&
            v.closed === v.paid &&
            v.paid > 0 &&
            v.pending === 0 &&
            v.departure + s.harbor.roundTripSeconds * 1000 <= now,
        )
        .at(-1);
  const n =
    last?.paid ??
    Math.min(s.occupancyCapacity, Math.ceil((s.visitorsPerMinute * s.visitSeconds) / 60));
  if (!n) throw new BadRequestException('전시와 입장 조건을 먼저 확인하세요.');
  let alternate = { ...c };
  if (p.incident === 'bus') {
    if (!c.shuttle) throw new BadRequestException('셔틀이 다니는 전시에서 시험하세요.');
    const fleet = readShuttleService(park.shuttleService);
    const routes = fleet.routes
      .map((r) => ({ ...r, busCount: r.busCount - Number(r.exhibitId === c.id) }))
      .filter((r) => r.busCount > 0);
    const location = unpack(c.point);
    const revised = admissionAtTile(
      { ...park, shuttleService: { requestIds: fleet.requestIds, routes } },
      now,
      location,
    );
    alternate.shuttle = courses(ctx, revised).find((x) => x.id === c.id)?.shuttle ?? null;
  } else {
    const stops = c.stops.filter((o) => o.face !== c.face && o.seen.length);
    const next = stops.sort((a, b) => walk(path(gate, a.key)) - walk(path(gate, b.key)))[0];
    if (!next)
      return {
        title: '관람 한 면 폐쇄',
        lines: [
          (last ? '최근 완료 배편 ' : '예상 손님 ') + n + '명',
          '다른 면에서 보이는 자리가 없어요.',
        ],
        issue: '전시 반대편에도 관람길을 연결하세요.',
        path: path(gate, c.point),
      };
    alternate = {
      ...c,
      point: next.key,
      walk: walk(path(gate, next.key)),
      seats: Math.floor((c.seats * stops.length) / c.stops.length),
      shuttle: null,
    };
  }
  const via = p.via && tileId(p.via);
  const graph = (point: string, stop?: string) =>
    stop ? [...path(gate, stop), ...path(stop, point).slice(1)] : path(gate, point);
  if (via) alternate = { ...alternate, shuttle: null, walk: walk(graph(alternate.point, via)) };
  const simulate = (target: Course) => {
    const back = walk(path(target.point, gate)),
      buses = new Map<number, number>(),
      occupied: { start: number; end: number }[] = [];
    let seen = 0,
      turned = 0,
      full = 0,
      bus = 0;
    for (let i = 0; i < n; i++) {
      const start = now + Math.floor((60000 * i) / Math.max(s.visitorsPerMinute, 1)),
        until = start + s.visitSeconds * 1000;
      const { at, bus: dep } = step(
        target,
        start,
        until,
        ctx.active,
        (t) =>
          (buses.get(t) ?? 0) +
          data.current.filter((g) => g.id === c.id && g.bus === t && !g.interrupted).length,
      );
      if (dep !== undefined) {
        bus++;
        buses.set(dep, (buses.get(dep) ?? 0) + 1);
      }
      if (at + viewingMs + back > until) {
        turned++;
        continue;
      }
      const duration = Math.min(15000, until - at - back);
      if (
        free(data, target, at, duration) <=
        occupied.filter((r) => r.start < at + duration && at < r.end).length
      ) {
        full++;
        continue;
      }
      occupied.push({ start: at, end: at + duration });
      seen++;
    }
    return (
      '관람 ' + seen + '명 · 만석 ' + full + '명 · 시간 부족 ' + turned + '명 · 버스 ' + bus + '명'
    );
  };
  return {
    title: p.incident === 'face' ? '관람 한 면 폐쇄' : '버스 한 대 운휴',
    path: graph(alternate.point, via),
    lines: [
      (last ? '최근 완료 배편 ' : '정원 안의 예상 손님 ') + n + '명이 모두 이 전시를 찾을 때',
      '현재 ' + simulate(c),
      '변경 ' + simulate(alternate),
      p.incident === 'face'
        ? '다른 면의 시야가 트인 길 비율만큼 관람석을 남겨 추정했어요.'
        : via
          ? '경유지를 지나는 대체 길은 도보로 계산해요.'
          : '남은 버스와 도보 경로를 비교해요.',
    ],
  };
}
export function tourPreview(ctx: PolicyContext, p: Plan, s: Snapshot): Result {
  const { park, now } = ctx;
  const b = park.buildings.find((b) => b.id === p.first);
  if (!b) throw new BadRequestException('출발 전시를 다시 선택하세요.');

  const data = readTraffic(s.isBranch ? readBranch(park.harborService) : park.harborService);
  const available = courses(ctx, s);
  const first = available.find((c) => c.id === p.first);
  const start = s.visitorPaths.get(p.first)?.[0];
  if (!first || !start)
    throw new BadRequestException('첫 전시의 길·안전·직접 관리 설정을 확인하세요.');
  const gate = tileId(start);
  if (p.feature === 48) return rehearsal(ctx, p, s, first, data, gate);
  if (
    p.feature === 43 &&
    s.shuttle.state.destinations.some(
      (d) => d.exhibitId === p.first && d.route && d.route.status !== 'running',
    )
  )
    throw new BadRequestException('해당 전시의 셔틀이 운휴 중이라 이 길은 추천하지 않아요.');
  const last = p.last && available.find((c) => c.id === p.last);
  if (p.last && !last)
    throw new BadRequestException(
      '두 번째 전시가 같은 입구에 연결돼 있는지, 안전과 직접 관리 설정을 확인하세요.',
    );
  const route = paths(s);
  const path = [start],
    steps = [{ at: 0, label: '입구 출발', point: start }];
  const lines: string[] = [];
  let point = gate,
    at = now,
    issue: string | undefined;
  const end = now + s.visitSeconds * 1000;
  const visit = (key: string, label: string, duration: number, c?: Course) => {
    if (issue) return;
    const part = route(point, key);
    const reach = at + walk(part);
    const back = walk(route(key, gate));
    const spare = end - reach - back;
    if (spare < Math.min(duration, viewingMs) || (!c && spare < duration)) {
      issue = label + ' 전 돌아가야 해요. 남은 시간으로는 귀환이 어려워요.';
      return;
    }
    duration = Math.min(duration, spare);
    if (c && (!c.seen.length || !free(data, c, reach, duration))) {
      issue = label + (c.seen.length ? ' 도착 때 만석이에요.' : '에서 공룡이 보이지 않아요.');
      return;
    }
    at = reach + duration;
    point = key;
    path.push(...part.slice(1));
    steps.push({ at: (reach - now) / 1000, label, point: unpack(key) });
    lines.push(
      label +
        ' ' +
        seconds(reach - now) +
        ' 도착 · 머무름 ' +
        seconds(duration) +
        ' · 귀환 여유 ' +
        seconds(end - at - back),
    );
  };
  visit(first.point, '첫 전시', 15000, first);
  if (p.via) {
    const key = tileId(p.via),
      stall = s.stallRoute?.path.at(-1);
    const snack = !!stall && tileId(stall) === key && s.iceCream?.connected;
    const rest = [...s.guestStops.values()].some((o) => o.tile === key);
    visit(key, snack ? '매점' : rest ? '쉼터' : '경유지', snack ? 25000 : rest ? 12000 : 0);
  }
  if (last) visit(last.point, '다음 전시', viewingMs, last);
  const back = route(point, gate);
  path.push(...back.slice(1));
  lines.push('입구 복귀 ' + seconds(at - now + walk(back)) + ' / ' + s.visitSeconds + '초');
  if (p.feature === 43 && (!s.admittingVisitors || s.isRecovery))
    issue = '정상 영업 중에 다시 확인하세요.';
  return {
    title: p.feature === 43 ? '관람길 출발 표식' : '도보 답사',
    path,
    steps,
    points: steps.map((o) => o.point),
    lines,
    issue,
  };
}
