import {
  getBuildingById,
  getDinosaurById,
  getScoutMission,
  getTechnology,
  MARINE_AQUARIUM_TYPE_ID,
  MARINE_CARE_RESEARCH_ID,
  SECURITY_CENTER_LEVEL_ONE_STATS,
  SECURITY_CENTER_TYPE_ID,
} from '@dino-park/game-data';
import { DinosaurCategory, DinosaurSize } from '@dino-park/shared';
import type { Prisma } from '@prisma/client';
import {
  activeAt,
  admissionSnapshot,
  contains,
  dinosaurExhibitRiskPoints,
  type AdmissionWorld,
} from '../park/park-admission.logic';
import {
  GLACIER_STORY_MISSION_ID,
  LEGACY_STORY_CHAPTER_ID,
  LEWIS_STORY_CHAPTER_ID,
  REX_REPORT_MISSION_ID,
  REX_STORY_CHAPTER_ID,
} from './personal-story-definitions';
import { completedMainStoryScene } from './story-scene-progress';

export interface StoryRequirement {
  message: string;
  kind: 'research' | 'facility' | 'exploration' | 'operations';
  technologyId?: string;
  level?: number;
  facilityId?: string;
  missionId?: string;
}

export const MARINE_STORY_RESEARCH_ID = MARINE_CARE_RESEARCH_ID;
export const MARINE_OBSERVATION_FLAG = 'story-marine-observation-v1';
export const personalExhibitVisitPrefix = 'story-exhibit-paid:';
export const personalExhibitVisitFlag = (id: string) => `${personalExhibitVisitPrefix}${id}`;

type Snapshot = ReturnType<typeof admissionSnapshot>;

function securityAvailable(world: AdmissionWorld, at: number) {
  return world.buildings.some(
    (building) => building.typeId === SECURITY_CENTER_TYPE_ID && activeAt(building, at),
  );
}

function exceedsSecurity(world: AdmissionWorld, snapshot: Snapshot, at: number) {
  const visible = new Set(snapshot.exhibitedDinosaurIds);
  const required = world.dinosaurs.reduce(
    (points, dinosaur) =>
      points + (visible.has(dinosaur.id) ? dinosaurExhibitRiskPoints(dinosaur) : 0),
    0,
  );
  return (
    required > (securityAvailable(world, at) ? SECURITY_CENTER_LEVEL_ONE_STATS.riskCapacity : 0)
  );
}

function safeExhibits(world: AdmissionWorld, snapshot: Snapshot, at: number) {
  return world.buildings.flatMap((building) => {
    const exhibit = snapshot.exhibits.get(building.id);
    const capacity = getBuildingById(building.typeId)?.baseStats.capacity ?? 0;
    if (!exhibit) return [];
    const occupants = world.dinosaurs.filter(
      (dinosaur) =>
        dinosaur.isInPark &&
        dinosaur.createdAt.getTime() <= at &&
        contains(building, { x: dinosaur.positionX, y: dinosaur.positionY }),
    );
    const occupiedTiles = new Set(
      occupants.map(({ positionX, positionY }) => `${positionX},${positionY}`),
    );
    return occupants.length <= capacity &&
      occupants.length === exhibit.dinosaurIds.length &&
      occupiedTiles.size === occupants.length
      ? [{ building, occupants }]
      : [];
  });
}

export function qualifyingMarineExhibitIds(world: AdmissionWorld, snapshot: Snapshot, at: number) {
  const researchComplete = world.technologyResearch?.some(
    ({ technologyId, level = 1, completesAt }) =>
      technologyId === MARINE_STORY_RESEARCH_ID && level >= 1 && completesAt.getTime() <= at,
  );
  if (!researchComplete || !snapshot.admittingVisitors || exceedsSecurity(world, snapshot, at))
    return new Set<string>();

  return new Set(
    safeExhibits(world, snapshot, at).flatMap(({ building, occupants }) => {
      if (building.typeId !== MARINE_AQUARIUM_TYPE_ID) return [];
      const appropriate = occupants.every(({ speciesId }) => {
        const species = getDinosaurById(speciesId);
        return species?.category === DinosaurCategory.MARINE && species.size !== DinosaurSize.GIANT;
      });
      return appropriate ? [building.id] : [];
    }),
  );
}

export function qualifyingPersonalExhibitIds(
  world: AdmissionWorld,
  snapshot: Snapshot,
  at: number,
) {
  if (!snapshot.admittingVisitors || exceedsSecurity(world, snapshot, at)) return new Set<string>();
  return new Set(safeExhibits(world, snapshot, at).map(({ building }) => building.id));
}

export function selectedLegacyExhibit(effects: unknown): string | null {
  if (!effects || typeof effects !== 'object' || !('legacyExhibitId' in effects)) return null;
  return typeof effects.legacyExhibitId === 'string' ? effects.legacyExhibitId : null;
}

export async function legacyExhibitOptions(tx: Tx, userId: string, now = new Date()) {
  const park = await tx.park.findUnique({
    where: { userId },
    include: { buildings: true, dinosaurs: true, technologyResearch: true },
  });
  if (!park) return [];
  const at = now.getTime();
  const eligible = qualifyingPersonalExhibitIds(park, admissionSnapshot(park, at), at);
  const options = park.buildings.filter(({ id }) => eligible.has(id));
  if (!options.length) return [];
  const evidence = await tx.storyFlag.findMany({
    where: {
      userId,
      value: { equals: true },
      flagId: { in: options.map(({ id }) => personalExhibitVisitFlag(id)) },
    },
    select: { flagId: true },
  });
  const visited = new Set(evidence.map(({ flagId }) => flagId));
  return options.map(({ id, typeId, positionX, positionY }) => ({
    id,
    title: `${getBuildingById(typeId)?.nameKo ?? typeId} (${positionX + 1}, ${positionY + 1})`,
    visited: visited.has(personalExhibitVisitFlag(id)),
  }));
}

function researchRequirement(technologyId: string, level: number): StoryRequirement {
  const name = getTechnology(technologyId)?.name ?? technologyId;
  return {
    kind: 'research',
    technologyId,
    level,
    message: `${name} Lv.${level} 연구를 완료하세요.`,
  };
}

function facilityRequirement(facilityId: string): StoryRequirement {
  const name = getBuildingById(facilityId)?.nameKo ?? facilityId;
  return { kind: 'facility', facilityId, level: 1, message: `${name} Lv.1을 완공하세요.` };
}

type Tx = Prisma.TransactionClient;

export async function personalChapterRequirement(
  tx: Tx,
  userId: string,
  chapterId: string,
): Promise<StoryRequirement | undefined> {
  if (chapterId !== LEWIS_STORY_CHAPTER_ID && chapterId !== REX_STORY_CHAPTER_ID) return;
  const isRex = chapterId === REX_STORY_CHAPTER_ID;
  const mainChapterId = isRex ? 'chapter-4' : 'chapter-5';
  const progress = await tx.storyProgress.findUnique({
    where: { userId_chapterId: { userId, chapterId: mainChapterId } },
  });
  if (!completedMainStoryScene(progress, isRex ? 'ch4-scene-3' : 'ch5-scene-2')) {
    return {
      kind: 'operations',
      message: isRex
        ? '본편 4장 해저 동굴을 먼저 마치세요.'
        : '본편 5장 배신의 접근 기록을 먼저 확인하세요.',
    };
  }
  return isRex
    ? investigationRequirement(tx, userId, new Date(), [REX_REPORT_MISSION_ID])
    : undefined;
}

async function glacierRequirement(tx: Tx, userId: string): Promise<StoryRequirement | undefined> {
  const report = await tx.scoutAssignment.findFirst({
    where: {
      scout: { park: { userId } },
      missionId: GLACIER_STORY_MISSION_ID,
      claimedAt: { not: null },
    },
    select: { id: true },
  });
  if (!report)
    return {
      kind: 'exploration',
      missionId: GLACIER_STORY_MISSION_ID,
      message: '시즌 기록에서 빙하 동굴 입구에 탐험가를 파견하고 귀환 보고서를 수령하세요.',
    };
}

async function legacyExhibitRequirement(
  tx: Tx,
  userId: string,
  now: Date,
): Promise<StoryRequirement | undefined> {
  const progress = await tx.storyProgress.findUnique({
    where: { userId_chapterId: { userId, chapterId: LEGACY_STORY_CHAPTER_ID } },
    select: { effects: true },
  });
  const id = selectedLegacyExhibit(progress?.effects);
  if (
    id &&
    (await legacyExhibitOptions(tx, userId, now)).some(
      (option) => option.id === id && option.visited,
    )
  )
    return;
  return {
    kind: 'operations',
    message: '유료 입장 기록이 있는 연결 전시를 후일담에서 유산 계승 전시로 지정하세요.',
  };
}

async function marineRequirement(
  tx: Tx,
  userId: string,
  now: Date,
): Promise<StoryRequirement | undefined> {
  const evidence = await tx.storyFlag.findUnique({
    where: { userId_flagId: { userId, flagId: MARINE_OBSERVATION_FLAG } },
    select: { value: true },
  });
  if (evidence?.value === true) return undefined;

  const park = await tx.park.findUnique({
    where: { userId },
    select: {
      buildings: { where: { typeId: MARINE_AQUARIUM_TYPE_ID } },
      technologyResearch: {
        where: {
          technologyId: MARINE_STORY_RESEARCH_ID,
          level: { gte: 1 },
          completesAt: { lte: now },
        },
        select: { level: true },
      },
    },
  });
  if (!park?.technologyResearch.length) return researchRequirement(MARINE_STORY_RESEARCH_ID, 1);
  if (!park.buildings.some((building) => activeAt(building, now.getTime()))) {
    const plan = getBuildingById(MARINE_AQUARIUM_TYPE_ID)!;
    return {
      ...facilityRequirement(MARINE_AQUARIUM_TYPE_ID),
      message: `파크 Lv.${plan.unlockCondition.parkLevel}에서 해양관을 완공하세요. 건설비 ${plan.unlockCondition.cost.gold.toLocaleString('ko-KR')}골드.`,
    };
  }
  return {
    kind: 'operations',
    message:
      '이크티오사우루스 같은 호환 해양종을 부화해 배치하세요. 보안센터와 정문에서 이어지는 관람길을 갖추고 해양관의 첫 유료 관람을 받으세요.',
  };
}

async function investigationRequirement(
  tx: Tx,
  userId: string,
  now: Date,
  missionIds: [string, ...string[]],
): Promise<StoryRequirement | undefined> {
  const [missionId] = missionIds;
  const mission = getScoutMission(missionId);
  if (!mission) throw new Error(`Missing story scout mission: ${missionId}`);
  const report = await tx.scoutAssignment.findFirst({
    where: { scout: { park: { userId } }, missionId: { in: missionIds }, claimedAt: { not: null } },
    select: { id: true },
  });
  if (report) return;

  const research = mission.gate?.research;
  if (research) {
    const park = await tx.park.findUnique({
      where: { userId },
      select: {
        technologyResearch: {
          where: {
            technologyId: research.id,
            level: { gte: research.level },
            completesAt: { lte: now },
          },
          select: { level: true },
        },
      },
    });
    if (!park?.technologyResearch.length) return researchRequirement(research.id, research.level);
  }
  return {
    kind: 'exploration',
    missionId,
    message: `${mission.title}에 파견한 뒤 귀환 보고서를 수령하세요.`,
  };
}

async function operationsRequirement(
  tx: Tx,
  userId: string,
  now: Date,
): Promise<StoryRequirement | undefined> {
  const park = await tx.park.findUnique({
    where: { userId },
    include: { buildings: true, dinosaurs: true },
  });
  const at = now.getTime();
  if (!park || !securityAvailable(park, at)) return facilityRequirement(SECURITY_CENTER_TYPE_ID);
  const snapshot = admissionSnapshot(park, at);
  if (!snapshot.exhibits.size || !snapshot.connectedPlatformIds.length)
    return {
      kind: 'operations',
      message: '입구에서 관람대와 공룡을 전시한 서식지까지 관람길을 이으세요.',
    };
  if (
    safeExhibits(park, snapshot, at).length < snapshot.exhibits.size ||
    exceedsSecurity(park, snapshot, at)
  )
    return { kind: 'operations', message: '현재 전시의 서식지 수용량과 보안 점수를 확인하세요.' };
  return undefined;
}

export function storySceneRequirement(tx: Tx, userId: string, sceneId: string, now = new Date()) {
  switch (sceneId) {
    case 's3-1-dispatch':
      return glacierRequirement(tx, userId);
    case 'side-true-successor-exhibit':
      return legacyExhibitRequirement(tx, userId, now);
    case 'ch4-scene-2':
      return marineRequirement(tx, userId, now);
    case 'ch4-scene-3':
      return investigationRequirement(tx, userId, now, [
        'mission.primal-swamp.basic-culture.v1',
        'mission.primal-swamp.watermark-compare.v1',
      ]);
    case 'ch5-scene-1':
    case 'ch5-scene-3':
      return operationsRequirement(tx, userId, now);
    case 'ch6-scene-1':
      return investigationRequirement(tx, userId, now, [
        'mission.mutation-crater.basic-mutation-cell.v1',
        'mission.mutation-crater.thermal-pattern.v1',
      ]);
    default:
      return Promise.resolve(undefined);
  }
}
