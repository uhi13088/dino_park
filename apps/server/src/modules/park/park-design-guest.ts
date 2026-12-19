import { BadRequestException } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { resolveDinosaurSpecies } from '@dino-park/game-data';
import type {
  GuestPlan,
  GuestProgram,
  GuestReport,
  DesignZone,
  ParkDesign,
} from '@dino-park/shared';
import type { PolicyContext } from './policy-types';
import { admissionDiagnosis, admissionSnapshot } from './park-admission.logic';
import { homes } from './policy-care-housing';
import { mealSites, mealRecord, warning, type MealRecord } from './policy-care-feed';
import { readTraffic } from './policy-traffic-ledger';
import { tileId, canSeeResident, worldEnrichment } from './park-habitat-enrichment.logic';
import { rideWalkingEstimate, walkingGraph } from './policy-traffic-course';
import { nextKeeperAppointment } from './design-keeper';
import { loadRideTraining } from './park-ride-training';
import { rideDinosaurIssue } from './park-rides.logic';
import { trialSeconds } from './design-mateo';
import { adjacent } from './design-guest-runtime';

function fail(message: string): never {
  throw new BadRequestException(message);
}
export function validateGuestProgram(
  raw: unknown,
  ctx: PolicyContext,
  zone: DesignZone,
  design: ParkDesign,
): GuestProgram {
  const p = raw as GuestProgram;
  const { park, now } = ctx;
  const { level } = park;
  if (
    !p ||
    typeof p !== 'object' ||
    level < 25 ||
    !['alex', 'mira', 'mateo', 'sora'].includes(p.kind) ||
    p.kind !== park.leaderId ||
    !Array.isArray(p.plans) ||
    !p.plans.length ||
    p.plans.length > (level >= 45 ? 2 : 1) ||
    !Number.isInteger(p.slot) ||
    !p.plans[p.slot]
  )
    fail('현재 리더와 레벨에 맞는 운영안을 골라주세요.');
  const groups = homes(ctx);
  const snap = admissionSnapshot(park, now);
  const find = (id: string) => groups.find((g) => g.b.id === id);
  const inZone = (id: string) =>
    zone.buildings.includes(id) ||
    (level >= 40 &&
      design.link?.includes(zone.id) &&
      design.zones.some((z) => design.link?.includes(z.id) && z.buildings.includes(id)));
  const allowed = (id: string) => !!find(id) && inZone(id) && !ctx.manual?.includes(id);
  const venue = (id: string) => park.rideVenues.find((v) => v.buildingId === id);
  const plans = p.plans.map((a): GuestPlan => {
    if (
      !a ||
      typeof a !== 'object' ||
      typeof a.primary !== 'string' ||
      !zone.buildings.includes(a.primary) ||
      ctx.manual?.includes(a.primary)
    )
      fail('이 구역 안에서 직접 관리 중이 아닌 시설을 골라주세요.');
    const { primary, secondary, mode } = a;
    const g = find(primary);
    if (p.kind !== 'mateo' && !g) fail('현재 사용하고 있는 전시를 골라주세요.');
    if (secondary !== undefined && (!allowed(secondary) || secondary === primary))
      fail('같은 구역이나 연결한 구역의 다른 전시를 골라주세요.');
    if (p.kind === 'alex') {
      if (!g || !(mode === 'quiet' || (mode === 'watch' && level >= 30)) || (a.first && level < 40))
        fail('아침 관찰은 Lv.30, 순회 순서 지정은 Lv.40부터 가능해요.');
      const sites = g.residents[0]
        ? mealSites(park, g.b, g.residents[0], now, snap.access.get(primary) ?? [])
        : [];
      const via = a.via ?? [];
      if (
        !Array.isArray(via) ||
        new Set(via).size !== via.length ||
        via.length > (level >= 35 ? 3 : 0) ||
        via.includes(a.bowl!) ||
        (a.bowl !== undefined && (level < 30 || sites.length < 2)) ||
        [...via, ...(a.bowl === undefined ? [] : [a.bowl])].some(
          (t) => !sites.some((s) => tileId(s) === t),
        )
      )
        fail('지금 접근 가능한 먹이터와 서로 다른 경유지를 선택하세요.');
      if (
        a.first &&
        design.zones.some(
          (z) =>
            z.id !== zone.id &&
            z.program?.kind === 'alex' &&
            z.program.plans[z.program.slot]?.first,
        )
      )
        fail('먼저 방문할 전시는 한 곳만 고를 수 있어요.');
      return {
        primary,
        mode,
        ...(a.bowl && { bowl: a.bowl }),
        ...(via.length && { via }),
        ...(a.first === true && { first: true }),
      };
    }
    if (p.kind === 'mira') {
      if (
        !['wide', 'forest'].includes(mode) ||
        (mode === 'forest' && level < 30) ||
        ![30, 40, 50, 60, 70].includes(a.share ?? 50) ||
        (a.closed !== undefined && (level < 35 || !['left', 'right'].includes(a.closed)))
      )
        fail('현재 열 수 있는 관람면과 좌석 비율을 선택하세요.');
      if (secondary && !adjacent(primary, secondary, snap.access))
        fail('관람길이 맞닿은 두 전시를 골라주세요.');
      if (!secondary && a.closed && (snap.access.get(primary)?.length ?? 0) < 2)
        fail('한 면을 닫으려면 관람 자리가 두 곳 이상 필요해요.');
      if (
        a.third !== undefined &&
        (level < 40 || !allowed(a.third) || [primary, secondary].includes(a.third))
      )
        fail('회랑 끝에 있는 다른 전시를 선택하세요.');
      const previously = design.zones
        .filter((z) => z.id !== zone.id)
        .flatMap((z) => {
          if (z.program?.kind !== 'mira') return [];
          const old = z.program.plans[z.program.slot];
          return [old.primary, old.secondary];
        });
      if (previously.includes(primary) || (secondary && previously.includes(secondary)))
        fail('한 관람동의 자리는 한 번만 나눌 수 있어요.');
      return {
        primary,
        mode,
        share: a.share ?? 50,
        ...(secondary && { secondary }),
        ...(a.closed && { closed: a.closed }),
        ...(a.third && { third: a.third }),
      };
    }
    if (p.kind === 'sora') {
      const holds = (id: string, s: string) => find(id)?.residents.some((d) => d.speciesId === s);
      if (
        !(mode === 'alternate' || (mode === 'focus' && level >= 45)) ||
        (a.retry && level < 40) ||
        (a.species !== undefined && !holds(primary, a.species)) ||
        (a.otherSpecies !== undefined && !holds(secondary ?? primary, a.otherSpecies))
      )
        fail('간판 종은 해당 전시에 실제로 있는 공룡만 선택할 수 있어요.');
      return {
        primary,
        mode,
        ...(secondary && { secondary }),
        ...(a.species && { species: a.species }),
        ...(a.otherSpecies && { otherSpecies: a.otherSpecies }),
        ...(a.retry === true && { retry: true }),
      };
    }
    const entrants = a.entrants ?? [];
    if (
      !['ride', 'observe', 'trial'].includes(mode) ||
      (mode === 'observe' && level < 30) ||
      (secondary && level < 40) ||
      !Array.isArray(entrants) ||
      entrants.length > (level >= 50 ? 4 : level >= 35 ? 2 : 1) ||
      new Set([primary, ...entrants]).size !== entrants.length + 1 ||
      [primary, ...entrants].some(
        (id) => !venue(id)?.dinosaurId || !inZone(id) || ctx.manual?.includes(id),
      )
    )
      fail('배정된 공룡이 있는 서로 다른 체험관을 선택하세요.');
    return {
      primary,
      mode,
      ...(secondary && { secondary }),
      ...(mode === 'trial' && entrants.length && { entrants }),
    };
  });
  const selected = plans[p.slot];
  const herd = find(selected.primary)?.residents.map((d) => d.id) ?? [];
  const mounts = [selected.primary, ...(selected.entrants ?? [])].flatMap(
    (id) => venue(id)?.dinosaurId ?? [],
  );
  const old = zone.program;
  const same =
    old?.kind === p.kind && old.slot === p.slot && isDeepStrictEqual(old.plans[old.slot], selected);
  const repeat =
    (raw as { repeat?: boolean }).repeat === true &&
    p.kind === 'mateo' &&
    selected.mode === 'trial' &&
    same;
  if (
    repeat &&
    old?.since &&
    now < old.since + 30000 + (selected.entrants?.length ?? 0) * (level >= 35 ? 45000 : 0)
  )
    fail('예약한 마지막 출전 시각까지 기다려 주세요.');
  if (p.kind === 'mateo' && selected.mode === 'trial') {
    const others = design.zones.flatMap((z) => {
      const program = z.program;
      if (z.id === zone.id || program?.kind !== 'mateo') return [];
      const other = program.plans[program.slot];
      return other.mode === 'trial' ? [other.primary, ...(other.entrants ?? [])] : [];
    });
    if (
      [selected.primary, ...(selected.entrants ?? [])].some((id) => others.includes(id)) ||
      others.length + 1 + (selected.entrants?.length ?? 0) > (level >= 50 ? 5 : level >= 35 ? 3 : 2)
    )
      fail('다른 구역 출전과 겹치지 않도록 체험관 수를 조정하세요.');
  }
  // Saving the inactive draft never resets a voyage or rest clock.
  return {
    kind: p.kind,
    slot: p.slot,
    plans,
    since: same && !repeat ? old.since : now,
    ...(p.kind === 'alex' && { herd: same ? old.herd : herd }),
    ...(p.kind === 'mateo' && { mounts: same && !repeat ? old.mounts : mounts }),
  };
}

export async function guestReport(ctx: PolicyContext, design: ParkDesign): Promise<GuestReport> {
  const { park, now } = ctx;
  const main = admissionSnapshot(park, now);
  const rows = admissionDiagnosis(main, undefined, now).exhibits;
  const traffic = readTraffic(park.harborService);
  const graph = walkingGraph(main);
  const training = await loadRideTraining(ctx.tx, park);
  const approved =
    park.leaderId === 'sora' && ctx.active.includes(12) && ctx.target
      ? park.dinosaurs.find((d) => d.speciesId === ctx.target)
      : undefined;
  // #38 is a request after an exhibit. Show why an eligible animal may get
  // no bookings, using the same road graph and return deadline as followRide.
  const routes =
    park.leaderId === 'mateo' && ctx.active.includes(38)
      ? park.rideVenues.flatMap((v) => {
          const animal = park.dinosaurs.find((d) => d.id === v.dinosaurId);
          if (!animal || !v.enabled) return [];
          const route = rideWalkingEstimate(main, rows, graph, v.buildingId, ctx.manual);
          if (!route || route.shortest === null) return [];
          const label = resolveDinosaurSpecies(animal)?.nameKo ?? v.speciesId;
          return [
            label +
              ' · 최단 ' +
              route.shortest +
              '초 · 가능한 전시 ' +
              route.feasible +
              '/' +
              route.total +
              '곳.' +
              (!route.feasible ? ' 체험관을 정문 가까이 옮기거나 길을 줄여 보세요.' : ''),
          ];
        })
      : [];
  const records =
    park.leaderId === 'alex'
      ? (
          await ctx.tx.storyFlag.findMany({
            where: { userId: park.userId, flagId: { in: [mealRecord + 2, mealRecord + 37] } },
            select: { value: true },
          })
        )
          .map((r) => r.value as unknown as MealRecord)
          .sort((a, b) => b.at - a.at)
      : [];
  const groups = homes(ctx).filter((g) => design.zones.some((z) => z.buildings.includes(g.b.id)));
  return {
    homes: groups.map((g) => {
      const id = g.b.id;
      const species = Array.from(
        new Map(
          g.residents.map((d) => [
            d.speciesId,
            { id: d.speciesId, name: resolveDinosaurSpecies(d)?.nameKo ?? d.speciesId },
          ]),
        ).values(),
      );
      const stop = main.visitorPaths.get(id)?.at(-1);
      const opaque = new Set(
        worldEnrichment(g.b)
          .filter((prop) => prop.kind !== 'pond')
          .map(tileId),
      );
      const fronts = (main.viewingFrontages.get(id) ?? [])
        .map(({ tile }) => ({
          point: tileId(tile),
          visible: g.residents.filter((d) =>
            canSeeResident(tile, { x: d.positionX, y: d.positionY }, opaque),
          ).length,
          walk: stop ? Math.round(graph(tileId(stop), tileId(tile)) / 1000) : Infinity,
        }))
        .filter((f) => Number.isFinite(f.walk));
      const d = g.residents[0];
      const bowls =
        park.leaderId === 'alex' && d
          ? mealSites(park, g.b, d, now, main.access.get(id) ?? []).map((b) => ({
              point: tileId(b),
              visible: b.visible,
              walk: b.walk,
            }))
          : [];
      const scheduled = nextKeeperAppointment(park, g.b, now);
      const recent = records.find((r) => r.home === id && r.bowl);
      return {
        id,
        species,
        fronts,
        bowls,
        seats: rows.find((x) => x.id === id)?.viewingCapacity ?? 0,
        adjacent: groups.filter((t) => adjacent(id, t.b.id, main.access)).map((t) => t.b.id),
        warning:
          !g.current ||
          g.current.status === 'blocked' ||
          g.current.occupants.some((o) => warning(o, main.enrichment.get(id)?.stress)),
        ...(scheduled && { keeper: true, round: scheduled.at }),
        ...(recent && {
          recent:
            (recent.adapting ? '적응 중 · ' : recent.sheltered ? '보호 우선 · ' : '') +
            '급식 1회 · 경유 ' +
            (recent.via?.length ?? 0) +
            '곳 · 이동 ' +
            recent.walk +
            '칸',
        }),
        closed: traffic.shows.closed[id] ?? 0,
        featured: traffic.shows.seen[id] ?? 0,
      };
    }),
    rides: park.rideVenues.map((v) => {
      const animal = park.dinosaurs.find((d) => d.id === v.dinosaurId);
      const times = traffic.races
        .filter((r) => !r.skipped && r.finish <= now && r.dinosaur === v.dinosaurId)
        .map((r) => (r.finish - r.at) / 1000);
      const reason = !v.enabled
        ? '체험관 운영을 켜주세요.'
        : !main.connectedRideVenueIds.includes(v.buildingId)
          ? '관람길 연결이 필요해요.'
          : rideDinosaurIssue(park, main, animal, now, training.completed);
      return {
        id: v.buildingId,
        name: animal ? (resolveDinosaurSpecies(animal)?.nameKo ?? v.speciesId) : '배정 전',
        riders: v.totalRiders,
        ...(reason && { reason }),
        ...(animal && { seconds: trialSeconds(animal) }),
        ...(times.length && { best: Math.min(...times) }),
        ...(v.nextAvailableAt && { ready: v.nextAvailableAt.getTime() }),
      };
    }),
    races: traffic.races.slice(-5),
    manual: ctx.manual ?? [],
    cards: ctx.active,
    paused: !!ctx.paused,
    ...(approved && {
      message:
        '12번에서 고른 종은 ‘' +
        (resolveDinosaurSpecies(approved)?.nameKo ?? approved.speciesId) +
        '’입니다. 이 종을 간판 종이나 다음 배편에 넣어야 다른 종과 번갈아 소개해요.',
    }),
    ...(routes.length && {
      message:
        '38번 · 체류 ' +
        main.visitSeconds +
        '초 안에 첫 관람, 탑승, 정문 귀환까지 마쳐야 해요. 도보 기준으로 대기 시간을 뺀 예상이에요. ' +
        routes.join(' '),
    }),
    wave: traffic.shows.wave,
  };
}
