import { Injectable, BadRequestException } from '@nestjs/common';
import {
  getDinosaurById,
  getDinosaurOrigin,
  getBuildingById,
  PARK_PROJECT_FIELDS,
  PARK_PROJECT_SUPPLIES,
  PARK_PROJECT_THEMES,
  SYNTHESIS_RECIPES,
} from '@dino-park/game-data';
import { PARK_ADMISSION } from '@dino-park/shared';
import type {
  ParkProjectsState,
  ProjectField,
  ProjectStep,
  ExperimentalHybridIdentity,
} from '@dino-park/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { loadScoutWorld } from '../exploration/scout-world';
import { getStorageLimits } from '../economy/park-storage-limits';
import { qualifyingPersonalExhibitIds } from '../story/story-scene-gates';
import { hybridHabitatOptions } from '../experimental-hybrid/hybrid-habitat-options';
import { getParkOccupancy, ParkOperationsService } from './park-operations.service';
import {
  admissionResearch,
  admissionSnapshot,
  firstExhibitionSelection,
} from './park-admission.logic';
import { OutcomeLedger, journal, asJournalJson } from './park-outcomes';
import { isGrowthSurvey } from './park-growth-evidence';
import { projectInvestment, projectExploration } from './park-project-advice';
import { startProjects, startTour, stopTour, weekAt, weekEnd, WEEK } from './park-projects';

const receipt = (end: number) => 'project-supply-v1-' + end;
const fields = Object.keys(PARK_PROJECT_FIELDS) as ProjectField[];
const bad = (message: string): never => {
  throw new BadRequestException(message);
};

@Injectable()
export class ParkProjectsService {
  constructor(
    private prisma: PrismaService,
    private operations: ParkOperationsService,
  ) {}
  read(userId: string, action = 'read', choice = '', end?: number): Promise<ParkProjectsState> {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.operations.settleInTransaction(tx, userId, true);
      const now = settledAt.getTime();
      const park = await tx.park.findUniqueOrThrow({
        where: { userId },
        include: {
          buildings: true,
          dinosaurs: true,
          technologyResearch: admissionResearch,
          firstSynthesis: firstExhibitionSelection,
          resourceInventory: true,
          growthClaims: {
            where: { goalId: { startsWith: 'project-supply-v1-' } },
            select: { goalId: true },
          },
        },
      });
      if (park.level !== 50) return bad('파크 Lv.50부터 재건 목표를 확인할 수 있어요.');
      const j = journal(park.growthJournal);
      const p = (j.projects ??= startProjects(now));
      const parkId = park.id;
      const world = await loadScoutWorld(tx, userId, settledAt);
      const limits = {
        ...getStorageLimits(park.buildings, now, park.technologyResearch),
        stock: new Map(
          park.resourceInventory.filter((i) => i.quality === 0).map((i) => [i.material, i.amount]),
        ),
      };
      const room = world.currency.gold + PARK_ADMISSION.ticketPrice <= limits.goldCapacity;
      const snap = admissionSnapshot(park, now);
      // Preview must not seed layout improvements or mutate pending visitors.
      const preview = new OutcomeLedger(structuredClone(j), 50, p.since);
      preview.begin(
        park,
        snap,
        now,
        getParkOccupancy(park.visitorDepartures, now),
        qualifyingPersonalExhibitIds(park, snap, now),
        room,
        true,
      );
      const areas = preview.projectAreas;
      if (preview.data.projects?.tour) p.tour = preview.data.projects.tour;
      const [hatched, experimental, repeats, reports] = await Promise.all([
        tx.hatchingQueue.findMany({
          where: {
            userId,
            completed: true,
            claimedDinosaurId: { not: null },
            OR: [{ sourceDriveId: { not: null } }, { sourceExplorationId: { not: null } }],
          },
          select: { speciesId: true },
        }),
        tx.experimentalHybridJob.findMany({
          where: { parkId, claimedAt: { not: null }, cancelledAt: null },
          select: { lineageId: true, success: true, readyAt: true, resultDinosaurId: true },
        }),
        tx.repeatSynthesisJob.findMany({
          where: { parkId, claimedAt: { not: null } },
          select: { recipeId: true, success: true, readyAt: true, resultDinosaurId: true },
        }),
        tx.scoutAssignment.findMany({
          where: {
            scout: { parkId },
            claimedAt: { not: null },
            completesAt: { gte: new Date(p.since), lte: settledAt },
          },
          select: { missionId: true, spotId: true, completesAt: true },
          orderBy: { completesAt: 'asc' },
        }),
      ]);
      const natural = new Set(hatched.flatMap((h) => (h.speciesId ? [h.speciesId] : [])));
      const direct = new Set<string>();
      if (park.firstSynthesis?.claimedAt && park.firstSynthesis.resultDinosaurId)
        direct.add('stegoceratops');
      for (const job of [...experimental, ...repeats]) {
        const at = job.readyAt.getTime();
        if (at >= p.since && at <= now) weekAt(p, at).result = true;
        if (!job.success || !job.resultDinosaurId) continue;
        const id =
          'lineageId' in job
            ? job.lineageId
            : SYNTHESIS_RECIPES.find((r) => r.id === job.recipeId)?.resultSpeciesId;
        if (id) direct.add(id);
      }
      const current = weekAt(p, now),
        due = weekEnd(p, now);
      const weeklySurvey = projectExploration(world, limits, current.surveys ?? [], false, true);
      const byWeek = new Map<number, string[]>();
      for (const r of reports) {
        if (!isGrowthSurvey(r.missionId, r.spotId)) continue;
        const bucket = weekEnd(p, r.completesAt.getTime());
        const list = byWeek.get(bucket) ?? [];
        if (
          list.length < 2 &&
          (!list.includes(r.missionId) || (bucket === due && weeklySurvey.count < 2))
        )
          list.push(r.missionId);
        byWeek.set(bucket, list);
        const w = weekAt(p, r.completesAt.getTime());
        if ((w.surveys?.length ?? 0) < list.length) w.surveys = list;
      }
      const geneticVisits = (w: typeof current) =>
        Math.max(0, ...[...direct].map((id) => w.visits[id] ?? 0));
      const done = (w: typeof current): ProjectField[] => {
        const a: ProjectField[] = [];
        if (w.operations) a.push('operations');
        if (w.care) a.push('care');
        if ((w.surveys?.length ?? 0) >= 2) a.push('field');
        if (w.result || geneticVisits(w) >= 60) a.push('genetics');
        return a;
      };
      const completed = Object.entries(p.weeks)
        .filter(([, w]) => done(w).length >= 2)
        .map(([key]) => Number(key))
        .sort((a, b) => a - b);
      const claimed = new Set(park.growthClaims.map((c) => c.goalId));
      const plaqueBalance = () => Math.floor(completed.length / 2) - Object.keys(p.plaques).length;
      const supplies = PARK_PROJECT_SUPPLIES.map((gift) => {
        const stock =
          park.resourceInventory.find(
            (x) => x.material === gift.material && x.quality === gift.quality,
          )?.amount ?? 0;
        return {
          ...gift,
          missingRoom: gift.quality
            ? 0
            : Math.max(0, stock + gift.amount - limits.capacityPerMaterial),
        };
      });
      if (action === 'claim') {
        if (!end || !completed.includes(end)) return bad('서로 다른 두 분야를 완료하세요.');
        const gift = supplies.find((x) => x.material === choice);
        if (!gift) return bad('보급 품목을 선택하세요.');
        const goalId = receipt(end);
        if (!claimed.has(goalId)) {
          if (gift.missingRoom) return bad('창고를 비운 뒤 다시 받아주세요. 보급은 보관돼요.');
          const row = await tx.parkGrowthClaim.createMany({
            data: { parkId, goalId, xp: 0, claimedAt: settledAt },
            skipDuplicates: true,
          });
          const key = { parkId, material: gift.material, quality: gift.quality };
          if (row.count)
            await tx.resourceInventory.upsert({
              where: { parkId_material_quality: key },
              create: { ...key, amount: gift.amount },
              update: { amount: { increment: gift.amount } },
            });
          claimed.add(goalId);
        }
      } else if (action === 'pin') {
        if (!fields.some((id) => id === choice)) return bad('재건 목표를 골라주세요.');
        p.pin = choice;
      } else if (action === 'plaque') {
        const a = areas.find((a) => a.id === choice);
        if (!a || p.plaques[a.id] || plaqueBalance() < 1)
          return bad('기념 표찰을 달 수 있는 전시를 선택하세요.');
        p.plaques[a.id] = a.name;
      } else if (action === 'tour') {
        if (choice === 'stop') stopTour(p, now, '안내 종료');
        else {
          const a = areas.find((a) => a.id === choice);
          if (!a || areas.length < 2 || a.tourBlock || !room)
            return bad(a?.tourBlock || '관람 가능한 전시 두 곳이 필요해요.');
          if (p.tour && p.tour.end > now) return bad('진행 중인 특별 관람이 있어요.');
          startTour(p, areas, a, now);
        }
      } else if (action !== 'read') return bad('알 수 없는 요청이에요.');
      await tx.park.update({ where: { id: parkId }, data: { growthJournal: asJournalJson(j) } });
      const seen = (id: string) =>
        Math.min(30, Math.max(j.counts['species:' + id] ?? 0, p.visits[id] ?? 0));
      const publicSpecies = [...natural].filter((id) => seen(id) >= 30);
      const sea = publicSpecies.some((id) => getDinosaurById(id)?.category === 'marine');
      const land = publicSpecies.some((id) =>
        ['herbivore', 'carnivore'].includes(getDinosaurById(id)?.category ?? ''),
      );
      const hybrids = [...direct].filter((id) => {
        const def = getDinosaurById(id);
        return !def || getDinosaurOrigin(def) === 'hybrid';
      });
      const published = hybrids.filter((id) => seen(id) >= 30).length;
      const candidate = park.dinosaurs
        .filter((d) => !d.isRelief && hybrids.includes(d.speciesId) && seen(d.speciesId) < 30)
        .sort(
          (a, b) =>
            Number(b.isInPark) - Number(a.isInPark) ||
            Number(!!b.hybridSpecies) - Number(!!a.hybridSpecies),
        )[0];
      const legacy = park.dinosaurs.filter(
        (d) =>
          !d.isRelief &&
          !natural.has(d.speciesId) &&
          !direct.has(d.speciesId) &&
          (p.visits[d.speciesId] ?? 0) >= 30,
      );
      const lab = projectInvestment(world, limits);
      const pin =
        fields.find((id) => id === p.pin) ??
        (candidate ? 'genetics' : !land || !sea ? 'field' : 'operations');
      const blocked: ProjectStep | undefined =
        !snap.admittingVisitors || snap.isRecovery || !areas.length
          ? {
              panel: 'operations',
              label: '입장 진단',
              reason: '정상 개장과 전시 연결을 먼저 확인하세요.',
            }
          : !room
            ? {
                ...(lab ?? { panel: 'exploration', label: '원정 준비' }),
                reason:
                  '금고가 가득 찼어요. ' +
                  (lab?.reason ?? '파견 준비비를 쓰거나 시설에 투자하면 손님을 다시 받아요.'),
              }
            : undefined;
      const count = areas.filter((a) => p.opening.visitors[a.id] >= 30).length;
      const closest = areas
        .filter((a) => p.opening.visitors[a.id] > 0 && p.opening.visitors[a.id] < 30)
        .sort((a, b) => (p.opening.visitors[b.id] ?? 0) - (p.opening.visitors[a.id] ?? 0))[0];
      const focus =
        closest && count < 3 && !p.opening.completed
          ? preview.data.display.find((s) => s.id === closest.id)?.feedId
          : undefined;
      const habitats = Object.keys(p.environments);
      const needed = (speciesId: string) => {
        const category = getDinosaurById(speciesId)?.category;
        return category === 'marine'
          ? !sea
          : !land && (category === 'herbivore' || category === 'carnivore');
      };
      const exhibit = park.dinosaurs.find(
        (d) => !d.isRelief && natural.has(d.speciesId) && needed(d.speciesId),
      );
      const egg = world.eggs.find(
        (e) => e.speciesId && (e.sourceDriveId || e.sourceExplorationId) && needed(e.speciesId),
      );
      const recommendation: ProjectStep = exhibit
        ? {
            dinosaur: exhibit.id,
            label: exhibit.isInPark ? '전시 확인' : '전시 준비',
            reason:
              getDinosaurById(exhibit.speciesId)?.nameKo +
              ' · 유료 관람 ' +
              seen(exhibit.speciesId) +
              '/30명',
          }
        : egg?.speciesId
          ? {
              panel: 'hatch',
              hatch: egg.speciesId,
              label: '부화실 열기',
              reason:
                getDinosaurById(egg.speciesId)?.nameKo +
                ' 알을 회수했어요. 부화 후 전시에 배치하세요.',
            }
          : projectExploration(world, limits, [], !sea).step;
      const seenSurveys = current.surveys ?? [];
      const surveyStep =
        seenSurveys.length === 0
          ? weeklySurvey.step
          : seenSurveys.length === 1
            ? projectExploration(world, limits, seenSurveys, false, true).step
            : undefined;
      const identity = candidate?.hybridSpecies as unknown as
        | ExperimentalHybridIdentity
        | undefined;
      const option =
        candidate && !candidate.isInPark && identity?.species
          ? hybridHabitatOptions(park, identity, now, candidate)[0]
          : undefined;
      const path = (id: ProjectField, done: boolean, detail: string, step: ProjectStep) => ({
        id,
        title: PARK_PROJECT_FIELDS[id],
        done,
        detail,
        step: blocked ?? step,
      });
      const paths = [
        path(
          'operations',
          !!p.opening.completed,
          '정상 영업 ' +
            Math.min(60, Math.floor(p.opening.ms / 60000)) +
            '/60분 · 30명이 다녀간 전시 ' +
            (p.opening.completed ? 3 : Math.min(3, count)) +
            '/3곳',
          {
            panel: 'operations',
            label: areas.length < 3 ? '입장 진단' : focus ? '전시 보기' : '',
            dinosaur: areas.length >= 3 ? focus : undefined,
            reason: p.opening.completed
              ? '기념 개장일을 달성했어요.'
              : areas.length < 3
                ? '연결된 전시 ' +
                  areas.length +
                  '곳 · ' +
                  (3 - areas.length) +
                  '곳을 더 연결하세요.'
                : '전시 ' +
                  areas.length +
                  '곳이 연결됐어요. 영업 중에 자동으로 기록돼요.' +
                  (closest && count < 3
                    ? ' ' +
                      closest.name +
                      '에 ' +
                      (30 - (p.opening.visitors[closest.id] ?? 0)) +
                      '명 더 도착하면 한 곳이 채워져요.'
                    : ''),
          },
        ),
        path(
          'care',
          habitats.length >= 2,
          '환경 ' +
            Math.min(2, habitats.length) +
            '/2종 · ' +
            (habitats.map((t) => getBuildingById(t)?.nameKo ?? t).join(' · ') ||
              '돌본 전시에서 시작'),
          {
            panel: 'care',
            label: '전시별 돌봄',
            reason: '서로 다른 환경에서 쾌적 관람 또는 안정 운영을 달성하세요.',
          },
        ),
        path(
          'field',
          land && sea,
          '직접 부화 후 30명 · 육상 ' +
            (land ? '완료' : '진행 중') +
            ' · 해양 ' +
            (sea ? '완료' : '진행 중'),
          recommendation,
        ),
        path(
          'genetics',
          published > 0,
          '직접 합성 후 30명 · 공개 ' + published + '계통',
          candidate
            ? {
                label: '첫 공개 준비',
                dinosaur: candidate.id,
                reason:
                  (identity?.species?.nameKo ??
                    getDinosaurById(candidate.speciesId)?.nameKo ??
                    '새 계통') +
                  ' ' +
                  seen(candidate.speciesId) +
                  '/30명 · ' +
                  (candidate.isInPark
                    ? '관람길과 입장을 확인하세요.'
                    : (option?.reason ??
                      (option
                        ? option.name + '에 배치 가능'
                        : identity
                          ? '맞는 서식지를 준비하세요.'
                          : '공룡 상세에서 전시 공간을 확인하세요.'))),
              }
            : {
                panel: 'hybrid',
                label: '합성 연구',
                reason: '직접 만든 계통을 전시하고 유료 관람객을 맞으세요.',
              },
        ),
      ];
      const [title, description] = PARK_PROJECT_THEMES[((due - p.firstEnd) / WEEK) % 4];
      return {
        now,
        pin,
        paths,
        lab,
        week: {
          end: due,
          title,
          description,
          completed: done(current),
          surveys: seenSurveys.length,
          surveyStep,
          genetics: geneticVisits(current),
          claimed: claimed.has(receipt(due)),
        },
        supplies,
        pending: completed.filter((k) => !claimed.has(receipt(k))),
        completedWeeks: completed.length,
        plaques: plaqueBalance(),
        areas: areas.map((a) => {
          const m = current.areas[(current.operations ? 'c:' : 'o:') + a.id];
          const feedId = preview.data.display.find((s) => s.id === a.id)?.feedId;
          return {
            ...a,
            type: getBuildingById(a.type)?.nameKo ?? a.type,
            feedId,
            plaque: p.plaques[a.id],
            visits: m?.guests ?? 0,
            minutes: Math.floor((m?.ms ?? 0) / 60000),
            quiet: m?.quiet ?? 0,
            quietMinutes: Math.floor((m?.quietMs ?? 0) / 60000),
          };
        }),
        tour: p.tour,
        openingNet: p.opening.net,
        legacy: [
          ...new Set(legacy.map((d) => getDinosaurById(d.speciesId)?.nameKo ?? '보유 계통')),
        ],
      };
    });
  }
}
