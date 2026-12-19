import { BadRequestException } from '@nestjs/common';
import { getDinosaurWelfareSpace } from '@dino-park/game-data';
import type { WorkshopPlan, WorkshopReport, WorkshopPreview } from '@dino-park/shared';
import { assessPlacement } from '../dinosaur/dinosaur.service';
import {
  placementWelfareProfile,
  welfareBlockReason,
} from '../dinosaur/dinosaur-welfare-placement.logic';
import {
  activeAt,
  admissionAtTile,
  admissionDiagnosis,
  clippedHabitatTiles,
  footprint,
  sameParkArea,
  type Tile,
} from './park-admission.logic';
import {
  ENRICHMENT_PRICES,
  measureHabitatEnrichment,
  readHabitatEnrichment,
  tileId,
  worldEnrichment,
} from './park-habitat-enrichment.logic';
import { loadRideTraining } from './park-ride-training';
import { readRecoveryOpening } from './park-recovery.state';
import { safariContainsDinosaur } from './park-safari-state';
import { homes, nameOf } from './policy-care-housing';
import { position, warning } from './policy-care-feed';
import type { PolicyContext } from './policy-types';

type Result = Omit<WorkshopPreview, 'feature' | 'slot' | 'zone'>;
function measure(ctx: PolicyContext, id: string, snapshot?: ReturnType<typeof admissionAtTile>) {
  const home = homes(ctx).find((h) => h.b.id === id);
  if (!home) throw new BadRequestException('서식지의 상태를 확인하세요.');
  const { b, current, gap, unit } = home;
  const snap = snapshot ?? admissionAtTile(ctx.park, ctx.now, { x: b.positionX, y: b.positionY });
  const green =
    snap.enrichment.get(id) ??
    measureHabitatEnrichment(
      footprint(b),
      worldEnrichment(b),
      home.residents,
      snap.access.get(id) ?? [],
      clippedHabitatTiles(b, ctx.park.fenceLayout).size,
    );
  const row = admissionDiagnosis(snap, undefined, ctx.now).exhibits.find((r) => r.id === id);
  const count =
    current?.occupants.filter((o) => warning(o, snap.enrichment.get(id)?.stress)).length ?? 0;
  return [
    nameOf(b),
    green ? '시야 ' + green.visibleSpots + '/' + green.totalSpots : undefined,
    '관람 ' + (row?.viewingCapacity ?? 0) + '석',
    '적정 공간 부족 ' + Math.max(0, gap) + unit,
    '주의 ' + count + '마리',
  ]
    .filter(Boolean)
    .join(' · ');
}
export function naturePreview(
  ctx: PolicyContext,
  p: Extract<WorkshopPlan, { feature: 27 | 37 }>,
  g: Pick<WorkshopReport, 'land' | 'roads' | 'blocked'>,
  snapshot: ReturnType<typeof admissionAtTile>,
): Result {
  const { park, now } = ctx;
  const target = homes(ctx).find((h) => h.b.id === p.home);
  if (!target) throw new BadRequestException('대상 서식지를 다시 선택하세요.');
  const { b, residents } = target;
  const tiles = footprint(b);
  const minX = Math.min(...tiles.map((t) => t.x)),
    minY = Math.min(...tiles.map((t) => t.y));
  const plants =
    p.feature === 37
      ? p.plants.map((t) => ({
          x: minX + (p.flip ? p.width - t.x - 1 : t.x),
          y: minY + t.y,
          kind: t.kind,
        }))
      : (p.plants ?? worldEnrichment(b));
  const prev = readHabitatEnrichment(b);
  const cuts = clippedHabitatTiles(b, park.fenceLayout);
  const allowed = new Set(tiles.filter((t) => !cuts.has(tileId(t))).map(tileId));
  const occupied = new Set(residents.map((d) => tileId(position(d))));
  const collision: Tile[] = plants.filter(
    (t, i) =>
      !allowed.has(tileId(t)) ||
      occupied.has(tileId(t)) ||
      plants.findIndex((o) => tileId(o) === tileId(t)) !== i,
  );
  const issues: string[] = [];
  if (b.typeId !== 'habitat-grassland' && plants.length)
    issues.push('조경은 초원에서만 설치할 수 있어요.');
  if (plants.length) {
    const minimum = residents.reduce((sum, d) => {
      const profile = placementWelfareProfile(d);
      return sum + (profile ? getDinosaurWelfareSpace(profile.size, 'land').minimum : 0);
    }, 0);
    if (tiles.length - cuts.size / 2 - plants.filter((t) => t.kind !== 'tree').length < minimum)
      issues.push('조경을 두면 최소 사육 공간이 부족해요.');
  }
  const payment = plants
    .filter((t) => !prev?.owned.includes(t.kind))
    .reduce(
      (a, t) => {
        const { gold, materials } = ENRICHMENT_PRICES[t.kind];
        return {
          gold: a.gold + gold,
          wood: a.wood + materials.wood,
          stone: a.stone + materials.stone,
        };
      },
      { gold: 0, wood: 0, stone: 0 },
    );
  const enough = (key: string, n: number) =>
    !n || park.resourceInventory.some((r) => r.material === key && !r.quality && r.amount >= n);
  if (payment.gold > ctx.gold || !enough('wood', payment.wood) || !enough('stone', payment.stone))
    issues.push('조경을 구매할 골드나 자재가 부족해요.');
  const roads = p.feature === 27 ? p.roads : [];
  const deck =
    p.feature === 27 && p.deck
      ? park.buildings.find((o) => o.id === p.deck && activeAt(o, now))
      : undefined;
  if (p.feature === 27 && p.deck && !deck)
    throw new BadRequestException('관람대를 다시 선택하세요.');
  const moved =
    p.feature === 27 && p.anchor && deck
      ? { ...deck, positionX: p.anchor.x, positionY: p.anchor.y }
      : undefined;
  const floor = moved ? footprint(moved) : [];
  const freed = new Set(deck ? footprint(deck).map(tileId) : []);
  const deny = new Set(g.blocked.map(tileId).filter((t) => !freed.has(t)));
  const removed = p.feature === 27 ? (p.removed ?? []) : [];
  const erased = new Set(removed.map(tileId));
  const allRoads = [...g.roads.filter((t) => !erased.has(tileId(t))), ...roads];
  const land = new Set(g.land.map(tileId));
  const paved = new Set(allRoads.map(tileId));
  collision.push(
    ...floor.filter((t) => deny.has(tileId(t)) || paved.has(tileId(t)) || !land.has(tileId(t))),
    ...roads.filter((t) => deny.has(tileId(t)) || !land.has(tileId(t))),
  );
  if (
    !sameParkArea(park, [
      tiles[0],
      ...roads,
      ...removed,
      ...floor,
      ...(deck ? footprint(deck) : []),
    ])
  )
    issues.push('본점과 지점의 경계를 넘길 수 없어요.');
  if (collision.length) issues.push('붉은 칸의 시설·공룡·경계를 확인하세요.');
  const props = plants.map((t) => ({ ...t, x: t.x - b.positionX, y: t.y - b.positionY }));
  const buildings = park.buildings.map((o) =>
    o.id === b.id && b.typeId === 'habitat-grassland'
      ? { ...o, habitatEnrichment: { revision: 0, owned: prev?.owned ?? [], props } }
      : o.id === deck?.id && moved
        ? moved
        : o,
  );
  const world = {
    ...park,
    buildings,
    roadLayout:
      roads.length || removed.length ? allRoads.map((t) => ({ x: t.x, y: t.y })) : park.roadLayout,
  };
  const lines = ['현재 ' + measure(ctx, b.id, snapshot)];
  if (!collision.length) {
    const after = admissionAtTile(world, now, tiles[0]);
    const connected = new Set(after.connectedRoadTiles.map(tileId));
    const lost = [...snapshot.exhibits.keys()].filter((id) => !after.exhibits.has(id)).length;
    if (lost) issues.push('기존 전시 ' + lost + '곳에 손님이 닿지 않아요.');
    if (roads.some((r) => !connected.has(tileId(r))))
      issues.push('정문에서 이어지지 않는 길이 있어요.');
    if (
      moved &&
      !floor.some(({ x, y }) =>
        [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].some(([dx, dy]) => connected.has(tileId({ x: x + dx, y: y + dy }))),
      )
    )
      issues.push('관람대는 정문에서 이어진 길 옆으로 옮기세요.');
    lines.push('설계 ' + measure({ ...ctx, park: world }, b.id, after));
  }
  lines.push(
    '추가 비용 ' +
      payment.gold.toLocaleString('ko-KR') +
      '골드 · 목재 ' +
      payment.wood +
      ' · 석재 ' +
      payment.stone,
  );
  return {
    title: p.feature === 27 ? '배치 비교' : '풍경 복사',
    points: [...plants, ...floor, ...roads],
    plants,
    removed,
    collision,
    lines,
    issue: issues.join(' ') || undefined,
  };
}

export async function exchangePreview(
  ctx: PolicyContext,
  p: Extract<WorkshopPlan, { feature: 34 }>,
): Promise<Result> {
  const { park, now } = ctx;
  const list = homes(ctx);
  const a = park.dinosaurs.find((d) => d.id === p.out),
    b = park.dinosaurs.find((d) => d.id === p.incoming);
  const left = list.find((h) => h.residents.some((d) => d.id === p.out)),
    right = list.find((h) => h.residents.some((d) => d.id === p.incoming));
  if (!a || !b || !left || right === left || (b.isInPark && !right))
    throw new BadRequestException('교대할 개체의 현재 전시를 다시 확인하세요.');
  const lines = [left, ...(right ? [right] : [])].map((h) => '현재 ' + measure(ctx, h.b.id));
  const block = (issue: string): Result => ({ title: '교대 보류', lines, issue });
  const training = await loadRideTraining(ctx.tx, park);
  for (const d of [a, b]) {
    if (
      d.isRelief ||
      safariContainsDinosaur(park.safariLayout, d.id) ||
      readRecoveryOpening(park.recoveryOpening)?.dinosaurId === d.id
    )
      return block('구호나 사파리 전시에 있는 개체예요.');
    if (
      park.rideVenues.some((v) =>
        [v.pendingDinosaurId, v.waitingDinosaurId, v.dinosaurId].includes(d.id),
      ) ||
      training.active?.dinosaurId === d.id ||
      park.experimentalHybridJobs.some((j) => j.activeSlot && j.parentIds.includes(d.id))
    )
      return block('탑승·훈련이나 실험 일정이 끝난 뒤 다시 확인하세요.');
  }
  const parkCopy = {
    ...park,
    dinosaurs: park.dinosaurs.map((d) => (d === a || d === b ? { ...d, isInPark: false } : d)),
  };
  const changes = [{ d: b, t: position(a) }, ...(right ? [{ d: a, t: position(b) }] : [])];
  for (const { d, t } of changes) {
    const why = welfareBlockReason(assessPlacement(parkCopy, { ...d, isInPark: false }, t, now));
    if (why) return block(why);
    parkCopy.dinosaurs = parkCopy.dinosaurs.map((o) =>
      o.id === d.id ? { ...o, isInPark: true, positionX: t.x, positionY: t.y } : o,
    );
  }
  for (const h of [left, ...(right ? [right] : [])])
    lines.push('교대 후 ' + measure({ ...ctx, park: parkCopy }, h.b.id));
  if (!right) lines.push('지금 전시 중인 공룡은 대기로 옮겨요.');
  return { title: '교대 후 무리', lines, points: changes.map((c) => c.t) };
}
