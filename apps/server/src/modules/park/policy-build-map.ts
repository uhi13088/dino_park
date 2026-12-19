import {
  applyConstructionResearch,
  calculateMiraBuildingGold,
  getViewingPlatformUpgrade,
  hasEditableHabitatFence,
} from '@dino-park/game-data';
import {
  getOwnedParkTiles,
  FIRST_HYBRID_HABITAT_ID,
  getPathDiagonalShoulders,
  leaderDiscountedAmount,
  PARK_LEADER_BENEFITS,
  PARK_HABITAT_VIEWING,
  type ParkHabitatViewingLevel,
} from '@dino-park/shared';
import {
  busyParkBuilderCount,
  getViewingPlatformProgressBlock,
} from '../building/building-upgrade.logic';
import {
  admissionDiagnosis,
  admissionSnapshot,
  buildingSize,
  entranceExit,
  type Tile,
} from './park-admission.logic';
import { readBranch } from './park-branch-state';
import { connectedViewingSpots, readExhibitViewing } from './park-exhibit-viewing.state';
import { suggestRoadRepair } from './park-operations.service';
import { roadTileKey as key, readParkRoadTiles } from './park-road-state';
import { safariConstructionReservedTiles } from './park-safari-state';
import type { PolicyContext, PolicyReading } from './policy-types';
import type { Plans, PolicyGoal } from './policy-build-investment';

type Snapshot = ReturnType<typeof admissionSnapshot>;
const neighbors = ({ x, y }: Tile) => [
  { x: x + 1, y },
  { x: x - 1, y },
  { x, y: y + 1 },
  { x, y: y - 1 },
];

export function compactPlacement(
  free: Tile[],
  width: number,
  height: number,
  reachable?: Set<string>,
) {
  const cells = new Map(free.map((t) => [key(t), t]));
  const sizes = new Map<string, number>();
  function largest(removed: Set<string>, initial = false) {
    const visited = new Set<string>(removed);
    let max = 0;
    for (const [id, tile] of cells) {
      if (visited.has(id)) continue;
      const queue = [tile];
      visited.add(id);
      for (let i = 0; i < queue.length; i++) {
        for (const next of neighbors(queue[i])) {
          const k = key(next);
          if (!cells.has(k) || visited.has(k)) continue;
          visited.add(k);
          queue.push(next);
        }
      }
      max = Math.max(max, queue.length);
      if (initial) for (const p of queue) sizes.set(key(p), queue.length);
      else if (cells.size - visited.size <= max) break;
    }
    return max;
  }
  const before = largest(new Set(), true);
  const choices: { tile: Tile; edge: number; upper: number; footprint: string[] }[] = [];
  for (const tile of free) {
    const footprint: string[] = [];
    let edge = 0;
    let connected = !reachable;
    for (let i = 0; i < width; i++)
      for (let j = 0; j < height; j++) {
        const t = { x: tile.x + i, y: tile.y + j };
        if (!cells.has(key(t))) continue;
        footprint.push(key(t));
        const around = neighbors(t);
        if (!connected && around.some((n) => reachable?.has(key(n)))) connected = true;
        edge += around.filter((n) => !cells.has(key(n))).length;
      }
    if (connected && footprint.length === width * height)
      choices.push({
        tile,
        edge,
        upper: Math.max(
          free.length - before,
          before - (sizes.get(key(tile)) === before ? width * height : 0),
        ),
        footprint,
      });
  }
  choices.sort(
    (a, b) => b.upper - a.upper || b.edge - a.edge || a.tile.x - b.tile.x || a.tile.y - b.tile.y,
  );
  let best: { tile: Tile; after: number } | undefined;
  let tested = 0;
  // Bound searches on islands with thousands of candidate anchors. Stop on a proven upper bound.
  for (const candidate of choices) {
    if ((best && best.after >= candidate.upper) || tested >= 24) break;
    const after = largest(new Set(candidate.footprint));
    tested++;
    if (!best || after > best.after) best = { tile: candidate.tile, after };
  }
  return { best, before, tested, total: choices.length };
}

function placement(ctx: PolicyContext, s: Snapshot, goal?: PolicyGoal): PolicyReading {
  const base = { id: 31, action: 'build', estimated: true };
  const { park } = ctx;
  if (
    !goal ||
    (!goal.id.startsWith('facility:') && !goal.id.startsWith('build:')) ||
    goal.level !== 1
  )
    return {
      ...base,
      status: 'waiting',
      summary: '새로 지을 서식지나 연구 시설을 목표로 고르면 남는 땅을 비교해요.',
    };
  const branch = readBranch(park.harborService);
  const exit = s.entrance && entranceExit(s.entrance, park);
  const blocked = new Set(
    [
      ...s.roadBlockedTiles,
      ...s.pathTiles,
      ...s.reservedRoad,
      ...s.pathEdges.flatMap((e) => getPathDiagonalShoulders(e.from, e.to)),
      ...safariConstructionReservedTiles(park.safariLayout),
      ...(exit ? [exit] : []),
    ].map(key),
  );
  const free = getOwnedParkTiles(
    park.gridSizeX,
    park.gridSizeY,
    park.earlyParcel,
    park.islandParcelIds.filter((id) => !branch?.parcelIds.includes(id)),
  ).filter((t) => !blocked.has(key(t)));
  const { width, height } = buildingSize({ typeId: goal.ref });
  const habitat = goal.id.startsWith('build:');
  const reachable = habitat ? new Set(s.connectedRoadTiles.map(key)) : undefined;
  if (
    [FIRST_HYBRID_HABITAT_ID, 'habitat-carnivore'].includes(goal.ref) &&
    !s.connectedPlatformIds.length
  )
    return { ...base, status: 'blocked', summary: '먼저 정문과 관람대를 관람길로 연결하세요.' };
  const { best, before, tested, total } = compactPlacement(free, width, height, reachable);
  if (!best)
    return {
      ...base,
      status: 'blocked',
      summary: goal.name + ' 자리가 없어요. 관람길을 남기고 본점 부지를 확보하세요.',
    };
  const { tile, after } = best;
  return {
    ...base,
    target: goal.ref,
    tile,
    status: goal.unavailable ? 'blocked' : 'ready',
    summary: `${goal.name} 후보 (${tile.x}, ${tile.y}) · 새 부지 매입 없이 관람길을 유지해요.`,
    metrics: [
      `가장 큰 빈 땅 ${before} → ${after}칸 · 남은 빈 땅 ${free.length - width * height}칸`,
      `배치 가능 ${total}곳 중 ${tested}곳 연결 검사 · ${goal.costs.gold}골드`,
      ...(goal.unavailable ? [goal.unavailable] : []),
    ],
  };
}

function roads(ctx: PolicyContext, s: Snapshot): PolicyReading[] {
  const { park, now } = ctx;
  const action = 'roads';
  const repair = suggestRoadRepair(park, now, s);
  const current = readParkRoadTiles(park.roadLayout) ?? s.pathTiles;
  const restored =
    repair && admissionSnapshot({ ...park, roadLayout: [...current, ...repair.tiles] }, now);
  const after = restored ?? s;
  const count = after.exhibits.size - s.exhibits.size;
  const link: PolicyReading =
    repair && count > 0
      ? {
          id: 3,
          status: 'ready',
          action,
          estimated: true,
          target: repair.dinosaurId,
          tile: repair.tiles[0],
          roadAdditions: repair.tiles,
          summary: `관람길 ${repair.tiles.length}칸을 이으면 전시 ${count}곳이 다시 열려요.`,
          metrics: [`기존 전시 ${s.exhibits.size}곳 유지 · 0골드`],
        }
      : {
          id: 3,
          status: s.entranceConnected ? 'done' : 'waiting',
          action,
          summary: s.entranceConnected
            ? '현재 길에서 복구할 추가 전시를 찾지 못했어요.'
            : '정문과 공룡이 있는 전시가 필요해요.',
        };
  const base = { id: 21, action, estimated: true };
  if (!s.exhibits.size)
    return [
      link,
      { ...base, status: 'waiting', summary: '운영 전시가 열리면 공사 중 끊길 길을 점검해요.' },
    ];
  // Test a real interruption at the shared interior segment, excluding the immutable gate.
  const visits = new Map<string, number>();
  for (const id of s.exhibits.keys())
    for (const tile of s.visitorPaths.get(id)?.slice(1) ?? [])
      visits.set(key(tile), (visits.get(key(tile)) ?? 0) + 1);
  const segment = [...visits].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!segment)
    return [link, { ...base, status: 'waiting', summary: '비교할 관람길 구간이 없어요.' }];
  const interrupted = (tiles: Tile[]) => {
    const candidate = admissionSnapshot(
      { ...park, roadLayout: tiles.filter((t) => key(t) !== segment) },
      now,
    );
    return [...s.exhibits.keys()].filter((id) => !candidate.exhibits.has(id)).length;
  };
  const loss = interrupted(current);
  const focus = current.find((t) => key(t) === segment);
  const newTiles = repair ? [...current, ...repair.tiles] : current;
  let remaining = repair ? interrupted(newTiles) : loss;
  let additions = repair?.tiles ?? [];
  if (remaining && ctx.active.includes(21)) {
    const cut = newTiles.filter((t) => key(t) !== segment);
    const tile = newTiles.find((t) => key(t) === segment);
    const banned = new Set([...newTiles, ...s.roadBlockedTiles, ...s.reservedRoad].map(key));
    const allowed = new Set(
      getOwnedParkTiles(
        park.gridSizeX,
        park.gridSizeY,
        park.earlyParcel,
        park.islandParcelIds.filter(
          (id) => !readBranch(park.harborService)?.parcelIds.includes(id),
        ),
      ).map(key),
    );
    if (tile) {
      const ring = neighbors(tile)
        .flatMap((n) => [n, ...neighbors(n)])
        .filter((t) => Math.abs(t.x - tile.x) <= 1 && Math.abs(t.y - tile.y) <= 1);
      const bypass = [...new Map(ring.map((t) => [key(t), t])).values()].filter(
        (t) => allowed.has(key(t)) && !banned.has(key(t)),
      );
      const step = admissionSnapshot({ ...park, roadLayout: [...newTiles, ...bypass] }, now);
      if (
        bypass.length &&
        [...s.exhibits.keys()].every((id) => step.exhibits.has(id)) &&
        !interrupted([...cut, ...bypass])
      ) {
        remaining = 0;
        additions = [...additions, ...bypass];
      }
    }
  }
  return [
    link,
    {
      ...base,
      tile: focus,
      ...(loss && !remaining && { roadAdditions: additions }),
      status: remaining ? 'blocked' : loss ? 'ready' : 'done',
      summary: remaining
        ? '이 길을 막으면 관람이 끊겨요. 공사 전에 우회로를 확보하세요.'
        : loss
          ? `먼저 우회로 ${additions.length}칸을 놓으면 공사 중에도 기존 전시가 열려요.`
          : '이 구간을 막아도 기존 전시를 관람할 수 있어요.',
      metrics: [`관람길 (${segment}) 한 칸 차단 가정 · 중단 전시 ${loss}곳 → ${remaining}곳`],
    },
  ];
}

function viewing(ctx: PolicyContext, s: Snapshot, plans: Plans): PolicyReading {
  const { park, now } = ctx;
  const base = { id: 7, action: 'viewing', estimated: true };
  const guests = Math.round((Math.min(s.capacity, s.demand) * s.visitSeconds) / 60);
  const measure = (candidate: Snapshot) =>
    admissionDiagnosis(candidate, undefined, now, guests).exhibits;
  const initial = measure(s);
  const over = (list: typeof initial) =>
    list.reduce((n, e) => n + Math.max(0, (e.visitors ?? 0) - (e.viewingCapacity ?? 0)), 0);
  const before = over(initial);
  if (!before)
    return {
      ...base,
      status: initial.length ? 'done' : 'waiting',
      summary: initial.length
        ? '예상 관람 인원이 좌석 안에 들어와요. 증설을 보류해요.'
        : '전시가 열리면 좌석을 확인해요.',
    };
  const options: { label: string; id: string; cost: number; after: number; free: number }[] = [];
  function compare(label: string, id: string, cost: number, candidate: Snapshot) {
    if (cost > ctx.gold) return;
    const result = measure(candidate);
    const after = over(result);
    if (after < before)
      options.push({
        label,
        id,
        cost,
        after,
        free: result.reduce(
          (n, e) => n + Math.max(0, (e.viewingCapacity ?? 0) - (e.visitors ?? 0)),
          0,
        ),
      });
  }
  const levels = readExhibitViewing(park.exhibitViewing);
  if (park.level >= PARK_HABITAT_VIEWING.unlockParkLevel)
    for (const e of initial) {
      if ((e.visitors ?? 0) <= (e.viewingCapacity ?? 0)) continue;
      const b = park.buildings.find((b) => b.id === e.id);
      if (!b || !hasEditableHabitatFence(b.typeId)) continue;
      const level = ((levels.get(e.id) ?? 0) + 1) as ParkHabitatViewingLevel;
      if (level > 3) continue;
      const spots = connectedViewingSpots(s.viewingFrontages.get(e.id), level);
      if (!spots.length) continue;
      const amount = PARK_HABITAT_VIEWING.levels[level].gold;
      const cost =
        park.leaderId === 'mira'
          ? leaderDiscountedAmount(amount, PARK_LEADER_BENEFITS.miraBuildingGoldPercent)
          : amount;
      compare(`관람 공간 Lv.${level} (${b.positionX}, ${b.positionY})`, e.id, cost, {
        ...s,
        localViewing: new Map(s.localViewing).set(e.id, { level, spots }),
      });
    }
  if (busyParkBuilderCount(park, now) < (plans.context.firstHero ? 2 : 1))
    for (const b of s.platforms) {
      const upgrade = getViewingPlatformUpgrade(b.level + 1);
      if (
        b.status !== 'ACTIVE' ||
        !upgrade ||
        getViewingPlatformProgressBlock(park.level, plans.context.firstHero, upgrade)
      )
        continue;
      const quote = applyConstructionResearch(
        plans.context.completed,
        calculateMiraBuildingGold(b.typeId, park.leaderId, upgrade.gold),
        upgrade.seconds,
        upgrade.materials,
      );
      if (
        Object.entries(quote.materials ?? {}).some(
          ([k, v]) => plans.stock[k as keyof typeof plans.stock] < v,
        )
      )
        continue;
      compare(`관람대 Lv.${b.level + 1} (${b.positionX}, ${b.positionY})`, b.id, quote.gold, {
        ...s,
        platforms: s.platforms.map((d) => (d.id === b.id ? { ...d, level: d.level + 1 } : d)),
      });
    }
  const best = options.sort((a, b) => a.after - b.after || a.cost - b.cost)[0];
  return best
    ? {
        ...base,
        status: 'ready',
        cost: best.cost,
        target: best.id,
        summary: `${best.label} 개선 시 초과 인원 ${before} → ${best.after}명`,
        metrics: [`예상 ${guests}명 기준 · 여유 ${best.free}석 · ${best.cost}골드`],
      }
    : {
        ...base,
        status: 'blocked',
        summary: `${before}명이 넘치지만 지금 가능한 증설로는 줄지 않아요.`,
      };
}

export function mapAdvice(
  ctx: PolicyContext,
  s: Snapshot,
  plans: Plans,
  goal?: PolicyGoal,
): PolicyReading[] {
  return [...roads(ctx, s), viewing(ctx, s, plans), placement(ctx, s, goal)];
}
