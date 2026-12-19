import { BadRequestException } from '@nestjs/common';
import {
  getOwnedParkTiles,
  PARK_ADMISSION,
  type DesignWorkshopData,
  type DesignZone,
  type ParkDesign,
  type WorkshopPlan,
  type WorkshopReport,
  type WorkshopDraft,
  type WorkshopPreview,
  type HabitatEnrichmentPlacement as Plant,
} from '@dino-park/shared';
import { resolveDinosaurSpecies } from '@dino-park/game-data';
import {
  activeAt,
  admissionSnapshot,
  footprint,
  inBranch,
  contains,
  type Tile,
} from './park-admission.logic';
import { readBranch } from './park-branch-state';
import { safariConstructionReservedTiles } from './park-safari-state';
import { tileId, worldEnrichment, ENRICHMENT_PRICES } from './park-habitat-enrichment.logic';
import { position } from './policy-care-feed';
import type { PolicyContext } from './policy-types';
import { scheduleOptions, schedulePreview } from './park-design-workshop-jobs';
import { naturePreview, exchangePreview } from './park-design-workshop-nature';
import { tourPreview } from './park-design-workshop-tour';

const features = [27, 28, 29, 34, 36, 37, 39, 42, 43, 47, 48];
const invalid = (message = '지도에서 조건에 맞는 대상을 다시 골라 주세요.'): never => {
  throw new BadRequestException(message);
};
function coordinates(points: Tile[]) {
  const x = Math.min(...points.map((t) => t.x)),
    y = Math.min(...points.map((t) => t.y));
  return {
    x,
    y,
    relative: (p: Tile) => ({ x: p.x - x, y: p.y - y }),
    width: Math.max(...points.map((t) => t.x)) - x + 1,
  };
}
function terrain({ park, now }: PolicyContext) {
  const land = getOwnedParkTiles(
    park.gridSizeX,
    park.gridSizeY,
    park.earlyParcel,
    park.islandParcelIds,
  );
  const branch = readBranch(park.harborService);
  const main = admissionSnapshot(park, now);
  const snapshots = branch ? [main, admissionSnapshot(park, now, undefined, branch)] : [main];
  const roads = snapshots.flatMap((s) => s.pathTiles);
  const blocked = [
    ...snapshots.flatMap((s) => s.roadBlockedTiles),
    ...safariConstructionReservedTiles(park.safariLayout),
  ];
  const plots = park.buildings.map((b) => ({
    id: b.id,
    tiles: footprint(b),
    plants: worldEnrichment(b),
    habitat: b.typeId.startsWith('habitat-') && activeAt(b, now),
    branch: !!branch && inBranch(branch, { x: b.positionX, y: b.positionY }),
  }));
  const animals = park.dinosaurs
    .filter((d) => !d.isRelief)
    .map((d) => {
      const tile = d.isInPark ? position(d) : undefined;
      const home =
        tile &&
        park.buildings.find((b) => b.typeId.startsWith('habitat-') && contains(b, tile))?.id;
      return {
        id: d.id,
        name: d.nickname || resolveDinosaurSpecies(d)?.nameKo || d.speciesId,
        home,
        tile,
      };
    });
  // Reuse each site's current admission graph across all saved previews for this read only.
  const site = (id: string) => snapshots[plots.find((b) => b.id === id)?.branch ? 1 : 0];
  return { land, roads, blocked, plots, animals, site };
}
type Ground = ReturnType<typeof terrain>;
function planShape(zone: DesignZone, ground: Ground) {
  const plots = ground.plots.filter((p) => p.habitat && zone.buildings.includes(p.id));
  const signs = ground.animals
    .filter((a) => a.id === zone.sign && a.home && zone.buildings.includes(a.home) && a.tile)
    .map((a) => a.tile!);
  const tiles = plots.flatMap((p) => p.tiles);
  if (!tiles.length) invalid('구역에 전시를 먼저 추가하세요.');
  const { relative } = coordinates(tiles);
  const footprintIds = new Set(tiles.map(tileId));
  const roads = ground.roads.filter(({ x, y }) =>
    [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
    ].some(([dx, dy]) => footprintIds.has(tileId({ x: x + dx, y: y + dy }))),
  );
  return {
    homes: plots.map((p) => ({
      tiles: p.tiles.map(relative),
      plants: p.plants.map((t) => ({ ...relative(t), kind: t.kind })),
    })),
    roads: roads.map(relative),
    signs: signs.map(relative),
  };
}
function drawBlueprint(
  plan: Extract<WorkshopPlan, { feature: 47 }>,
  ground: Ground,
  ctx: PolicyContext,
): WorkshopPreview {
  const { shape, anchor } = plan;
  const move = (p: Tile) => ({ x: p.x + anchor.x, y: p.y + anchor.y });
  const homes = shape.homes.flatMap((h) => h.tiles.map(move)),
    roads = shape.roads.map(move);
  const points = [...homes, ...roads];
  const land = new Set(ground.land.map(tileId));
  const branch = readBranch(ctx.park.harborService);
  if (
    points.some(
      (p) => !land.has(tileId(p)) || (branch && inBranch(branch, anchor) !== inBranch(branch, p)),
    )
  )
    invalid('설계도가 보유한 땅을 벗어나거나 본점과 지점의 경계를 넘어요.');
  const roadIds = new Set(ground.roads.map(tileId));
  const blocked = new Set([...ground.blocked, ...ground.plots.flatMap((p) => p.tiles)].map(tileId));
  const collision = [
    ...homes.filter((p) => roadIds.has(tileId(p))),
    ...points.filter((p) => blocked.has(tileId(p))),
  ];
  return {
    feature: 47,
    zone: plan.zone,
    slot: plan.slot,
    title: '구역 설계도',
    points: homes,
    signs: shape.signs.map(move),
    plants: shape.homes.flatMap((h) => h.plants.map((t) => ({ ...move(t), kind: t.kind }))),
    path: roads,
    collision,
    lines: [
      '전시 ' +
        shape.homes.length +
        '곳 · 옆길 ' +
        roads.length +
        '칸 · 조경 ' +
        shape.homes.reduce((n, h) => n + h.plants.length, 0) +
        '개 · 안내판 ' +
        shape.signs.length +
        '개',
      collision.length
        ? '붉은 칸이 기존 시설이나 길과 겹쳐요.'
        : '이 자리에 윤곽이 들어가요. 공사 때 비용과 조건을 다시 확인해요.',
    ],
  };
}

export async function changeWorkshop(
  raw: unknown,
  ctx: PolicyContext,
  zone: DesignZone,
  design: ParkDesign,
): Promise<DesignWorkshopData> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid();
  const v = raw as Record<string, unknown>;
  if (typeof v.feature !== 'number' || (v.slot !== undefined && typeof v.slot !== 'number'))
    return invalid();
  const feature = v.feature,
    slot = v.slot ?? 0;
  if (
    !features.includes(feature) ||
    feature > ctx.park.level ||
    !Number.isInteger(slot) ||
    slot < 0 ||
    slot >= ([27, 37, 43, 47].includes(feature) ? 2 : 1)
  )
    invalid('아직 쓸 수 없는 설계 도구예요.');
  const prior = design.workshop ?? { plans: [] };
  const match = (p: WorkshopPlan) =>
    p.feature === feature && p.slot === slot && (feature !== 27 || p.zone === zone.id);
  const old = prior.plans.find(match);
  const plans = prior.plans.filter((p) => !match(p));
  if (v.remove === true) return feature === 28 ? { plans } : { ...prior, plans };
  const g = terrain(ctx);
  const owned = new Set(g.land.map(tileId));
  const point = (r: unknown) => {
    const { x, y } = (r ?? {}) as Tile;
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || !owned.has(tileId({ x, y })))
      invalid('보유한 땅 안에서 위치를 골라 주세요.');
    return { x, y };
  };
  const points = (r: unknown, max: number) => {
    if (!Array.isArray(r) || r.length > max)
      return invalid('표시 가능한 칸 수는 최대 ' + max + '칸이에요.');
    return [
      ...new Map(
        r.map((t) => {
          const p = point(t);
          return [tileId(p), p];
        }),
      ).values(),
    ];
  };
  if (feature === 28) {
    const tiles = points(v.tiles, 1024);
    if (!tiles.length) invalid('남겨 둘 땅을 표시하세요.');
    return { plans, outline: { zone: zone.id, tiles } };
  }
  const home = (id: unknown) =>
    g.plots.find((p) => p.id === id && p.habitat)?.id ?? invalid('현재 전시를 골라 주세요.');
  const local = (id: unknown) =>
    zone.buildings.includes(home(id)) ? home(id) : invalid('이 구역에서 시작할 전시를 선택하세요.');
  const via = v.via ? point(v.via) : undefined;
  let draft: WorkshopDraft;
  switch (feature) {
    case 27: {
      const deck = v.deck
        ? (ctx.park.buildings.find(
            (b) =>
              b.id === v.deck && b.typeId === PARK_ADMISSION.platformTypeId && activeAt(b, ctx.now),
          )?.id ?? invalid())
        : undefined;
      let plants: Plant[] | undefined;
      if (v.plants !== undefined) {
        if (!Array.isArray(v.plants) || v.plants.length > 3) return invalid();
        plants = v.plants.map((p: Plant) => ({
          ...point(p),
          kind:
            typeof p.kind === 'string' && Object.hasOwn(ENRICHMENT_PRICES, p.kind)
              ? p.kind
              : invalid(),
        }));
        if (new Set(plants.map((p) => p.kind)).size !== plants.length) invalid();
      }
      const roads = points(v.roads ?? [], 512);
      const removed = points(v.removed ?? [], 512 - roads.length);
      const additions = new Set(roads.map(tileId));
      if (removed.some((t) => additions.has(tileId(t)))) invalid('더할 길과 지울 길이 겹쳐요.');
      draft = {
        feature,
        home: local(v.home),
        plants,
        deck,
        anchor: deck ? point(v.anchor) : undefined,
        roads,
        removed,
      };
      break;
    }
    case 29:
    case 39:
    case 43: {
      const first = local(v.first),
        last = feature === 43 && !v.last ? undefined : home(v.last);
      if (first === last) invalid('서로 다른 전시 두 곳을 선택하세요.');
      if (feature === 39 && !via) invalid('경유지를 선택하세요.');
      draft = { feature, first, last, via: feature === 29 ? undefined : via };
      break;
    }
    case 34: {
      const a = g.animals.find((a) => a.id === v.out && a.home && zone.buildings.includes(a.home));
      const b = g.animals.find(
        (d) => d.id === v.incoming && (!d.tile || (d.home && d.home !== a?.home)),
      );
      if (!a || !b) return invalid('다른 전시나 대기 중인 공룡을 선택하세요.');
      draft = { feature, out: a.id, incoming: b.id };
      break;
    }
    case 36:
    case 42: {
      const { jobs, figures } = scheduleOptions(ctx);
      if (
        !Array.isArray(v.jobs) ||
        !v.jobs.length ||
        v.jobs.length > 3 ||
        new Set(v.jobs).size !== v.jobs.length
      )
        return invalid('서로 다른 공사를 세 건까지 고르세요.');
      const selected = v.jobs.map(
        (id) =>
          jobs.find((j) => j.id === id)?.id ?? invalid('이미 결제했거나 할 수 없는 작업이에요.'),
      );
      const figure =
        feature === 42 && v.figure
          ? (figures.find((f) => f.id === v.figure) ?? invalid())
          : undefined;
      const post =
        figure && v.post ? (figure.posts.find((p) => p === v.post) ?? invalid()) : undefined;
      draft =
        feature === 36
          ? { feature, jobs: selected }
          : { feature, jobs: selected, figure: figure?.id, post };
      break;
    }
    case 37: {
      const target = home(v.home);
      if (v.reuse && old?.feature === 37) {
        draft = {
          feature,
          home: target,
          plants: old.plants,
          width: old.width,
          flip: v.flip === true,
        };
        break;
      }
      const source = local(v.source);
      const p = g.plots.find((p) => p.id === source)!;
      if (!p.plants.length) invalid('나무·바위·연못을 설치한 전시에서 본을 뜨세요.');
      const { relative, width } = coordinates(p.tiles);
      draft = {
        feature,
        home: target,
        plants: p.plants.map((t) => ({ ...relative(t), kind: t.kind })),
        flip: v.flip === true,
        width,
      };
      break;
    }
    case 47: {
      const shape = v.reuse && old?.feature === 47 ? old.shape : planShape(zone, g);
      draft = { feature, anchor: point(v.anchor), shape };
      drawBlueprint({ ...draft, zone: zone.id, slot }, g, ctx);
      break;
    }
    case 48:
      draft = {
        feature,
        first: local(v.first),
        via,
        incident: v.incident === 'bus' || v.incident === 'face' ? v.incident : invalid(),
      };
      break;
    default:
      return invalid();
  }
  return { ...prior, plans: [...plans, { ...draft, zone: zone.id, slot }] };
}

export async function workshopReport(
  ctx: PolicyContext,
  design: ParkDesign,
): Promise<WorkshopReport> {
  if (ctx.park.level < 27)
    return {
      land: [],
      plots: [],
      roads: [],
      blocked: [],
      animals: [],
      jobs: [],
      figures: [],
      previews: [],
    };
  const g = terrain(ctx);
  const { site, ...map } = g;
  const options = ctx.park.level >= 36 ? scheduleOptions(ctx) : undefined;
  const previews: WorkshopPreview[] = [];
  for (const p of design.workshop?.plans ?? []) {
    if (p.feature > ctx.park.level) continue;
    try {
      const key = { feature: p.feature, slot: p.slot, zone: p.zone };
      switch (p.feature) {
        case 27:
        case 37:
          previews.push({ ...key, ...naturePreview(ctx, p, g, site(p.home)) });
          break;
        case 34:
          previews.push({ ...key, ...(await exchangePreview(ctx, p)) });
          break;
        case 36:
        case 42:
          previews.push({ ...key, ...(await schedulePreview(ctx, p, options!)) });
          break;
        case 47:
          previews.push(drawBlueprint(p, g, ctx));
          break;
        case 28:
          break;
        default:
          previews.push({ ...key, ...tourPreview(ctx, p, site(p.first)) });
      }
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      previews.push({
        feature: p.feature,
        slot: p.slot,
        zone: p.zone,
        title: '선택을 다시 확인해 주세요.',
        issue: error.message,
        lines: [],
      });
    }
  }
  return {
    ...map,
    jobs: options?.jobs ?? [],
    figures: ctx.park.level >= 42 ? (options?.figures ?? []) : [],
    previews,
  };
}
