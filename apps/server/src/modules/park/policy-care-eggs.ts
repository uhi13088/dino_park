import {
  effectOf,
  expeditionEggHatchSeconds,
  experimentalHybridEnvironment,
  FIRST_EXPEDITION,
  getDinosaurById,
  getScoutSpot,
  researchAt,
} from '@dino-park/game-data';
import { getHatchingSlots } from '../exploration/expedition-state';
import { leaderHatchSeconds } from '../exploration/first-expedition.service';
import { support, teamOf, shortened } from '../great-figure/figure-support';
import { journal } from './park-outcomes';
import { pendingEgg, type inspectHousing } from './policy-care-housing';
import { eggRoutes, routeReading, speciesName, type reviewSurveys } from './policy-care-field';
import type { PolicyContext, PolicyReading } from './policy-types';

type Origin = {
  assignmentId?: string;
  sourceSpot?: string;
  speciesId?: string;
  hatchSeconds?: number;
};
export async function reviewEggs(
  ctx: PolicyContext,
  visible: Set<string>,
  preview: ReturnType<typeof inspectHousing>['preview'],
  field: Awaited<ReturnType<typeof reviewSurveys>>,
) {
  const { tx, park, now } = ctx;
  const rows: PolicyReading[] = [];
  const levels = researchAt(park.technologyResearch, now);
  const eggs = await tx.hatchingQueue.findMany({
    where: {
      userId: park.userId,
      OR: [
        { completed: false },
        { claimedDinosaurId: { in: [...visible] } },
        ...(ctx.target ? [{ speciesId: { in: field.targets } }] : []),
      ],
    },
    include: { sourceDrive: { select: { reward: true } } },
    orderBy: [{ startedAt: 'asc' }, { id: 'asc' }],
  });
  const ids = eggs.flatMap((e) => (e.sourceExplorationId ? [e.sourceExplorationId] : []));
  const early = ids.length
    ? await tx.exploration.findMany({
        where: { userId: park.userId, id: { in: ids } },
        select: { id: true, rewards: true },
      })
    : [];
  const sources = new Map(early.map((e) => [e.id, e.rewards]));
  const parts = eggs.map((e) => {
    const origin = (e.sourceDrive?.reward ??
      (e.sourceExplorationId && sources.get(e.sourceExplorationId))) as Origin | null;
    return { e, origin };
  });
  const slots = getHatchingSlots(park.buildings, eggs, effectOf(levels, 'care-hatch-capacity'));
  const busy = new Set(eggs.filter((e) => !e.completed && !e.readyToStart).map((e) => e.speciesId));
  const logged = new Set(park.dinosaurCollections.map((d) => d.speciesId));
  const plans = parts
    .flatMap(({ e, origin }) => {
      if (e.completed || !e.readyToStart || !e.speciesId) return [];
      const speciesId = e.speciesId;
      const base = e.sourceDriveId
        ? origin?.speciesId === speciesId && origin.hatchSeconds
          ? expeditionEggHatchSeconds(origin.hatchSeconds, levels)
          : 0
        : e.sourceExplorationId
          ? FIRST_EXPEDITION.hatchSeconds
          : 0;
      if (!base) return [];
      const seconds = shortened(
        leaderHatchSeconds(base, park.leaderId, speciesId),
        support(teamOf(park), 'hatch'),
      );
      return [{ id: e.id, speciesId, seconds }];
    })
    .sort(
      (a, b) =>
        a.seconds - b.seconds ||
        Number(b.speciesId === ctx.target) - Number(a.speciesId === ctx.target),
    );
  const fresh = plans.find((p) => !busy.has(p.speciesId) && !logged.has(p.speciesId));
  // Reserve at most one projected place. The next proposal re-checks occupancy after collection.
  const tried = new Set(busy);
  let ready: ((typeof plans)[number] & { places: number }) | undefined;
  for (const p of plans) {
    if (tried.has(p.speciesId)) continue;
    tried.add(p.speciesId);
    const places = preview(pendingEgg(p.id, p.speciesId, ctx)).filter((o) => o.safe).length;
    if (places) {
      ready = { ...p, places };
      break;
    }
  }
  for (const [id, p] of [
    [10, fresh],
    [15, ready],
  ] as const) {
    const free = slots.used < slots.total;
    rows.push({
      id,
      estimated: true,
      status: p ? (free ? 'ready' : 'blocked') : 'waiting',
      summary: p
        ? speciesName(p.speciesId) +
          ' · ' +
          (free ? '부화 ' + p.seconds + '초 예상' : '먼저 부화 자리를 비워주세요.')
        : id === 10
          ? '새로 등록할 종의 알을 기다려요.'
          : '지금 입주 가능한 알을 기다려요.',
      target: p?.id,
      metrics: [
        '부화 자리 ' + slots.used + '/' + slots.total,
        ...(id === 15 && ready ? ['기존 개체 악화 없는 집 ' + ready.places + '곳'] : []),
      ],
    });
  }
  const observed = new Set(park.dinosaurs.filter((d) => visible.has(d.id)).map((d) => d.speciesId));
  const origins = new Map<string, string>();
  for (const { e, origin } of parts) {
    if (
      !e.claimedDinosaurId ||
      !visible.has(e.claimedDinosaurId) ||
      !e.speciesId ||
      !origin?.sourceSpot ||
      !origin.assignmentId
    )
      continue;
    const spot = getScoutSpot(origin.sourceSpot);
    if (spot) origins.set(e.speciesId, spot.name);
  }
  rows.push({
    id: 28,
    status: origins.size ? 'done' : 'waiting',
    summary: '회수지를 확인한 전시종 ' + origins.size + ' / ' + observed.size + '종',
    metrics: [...origins].map(([id, name]) => speciesName(id) + ' · ' + name),
  });
  const j = journal(park.growthJournal);
  const pair = field.targets
    .flatMap((id) => {
      const s = getDinosaurById(id);
      if (!s) return [];
      const environment = experimentalHybridEnvironment(s);
      const own = eggs.filter(
        (e) => e.speciesId === id && (e.sourceExplorationId || e.sourceDriveId),
      );
      const collected = own.some((e) => e.claimedDinosaurId && e.completed);
      const count = collected
        ? Math.min(30, Math.max(j.counts?.['species:' + id] ?? 0, j.projects?.visits[id] ?? 0))
        : 0;
      return [
        { id, environment, count, stage: count >= 30 ? 3 : collected ? 2 : own.length ? 1 : 0 },
      ];
    })
    .sort((a, b) => a.stage - b.stage || a.count - b.count);
  if (!pair.some((s) => s.environment === 'land') || !pair.some((s) => s.environment === 'water'))
    rows.push({
      id: 49,
      status: 'waiting',
      summary: '목표에 육상종과 해양종을 한 종씩 정해주세요.',
    });
  else {
    const a = pair[0];
    const row: PolicyReading =
      a.stage === 0 && !field.pending.has(a.id)
        ? routeReading(49, eggRoutes(field.routes, (id) => id === a.id)[0], speciesName(a.id))
        : {
            id: 49,
            status: a.stage === 3 ? 'done' : 'ready',
            summary:
              a.stage === 3
                ? '두 종 모두 직접 회수하고 30명에게 공개했어요.'
                : speciesName(a.id) +
                  [' 보고서 수령', ' 부화·수령', ' 전시 공개'][a.stage] +
                  '부터 확인하세요.',
          };
    row.metrics = [
      ...(row.metrics ?? []),
      ...pair.map(
        (s) =>
          speciesName(s.id) +
          ' · ' +
          ['조사', '보유 알', '직접 수령', '공개'][s.stage] +
          ' · ' +
          s.count +
          '/30명',
      ),
    ];
    rows.push(row);
  }
  return rows;
}
