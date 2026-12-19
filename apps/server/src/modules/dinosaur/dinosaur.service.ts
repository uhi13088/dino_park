import { recoveryShift } from '../great-figure/field-training';
import { teamInclude, teamOf, support } from '../great-figure/figure-support';
import { earnSupport } from '../great-figure/support-work';
import { effectOf, researchAt, groupCareLimits } from '@dino-park/game-data';
import { ResourcesService } from '../resources/resources.service';
import { nextKeeperAppointment } from '../park/design-keeper';
import {
  AVIARY_ID,
  MARINE_AQUARIUM_TYPE_ID,
  MARINE_CARE_RESEARCH_ID,
  giantPastureLevel,
  habitatMatchesSpecies,
  minimumHabitatLevel,
} from '@dino-park/game-data';
import { recordParkActions } from '../park/late-guide-progress';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  MAX_DINOSAUR_LEVEL,
  MAX_HAPPINESS,
  MAX_INTIMACY,
  FEEDING_HAPPINESS_GAIN,
  FEEDING_HUNGER_REDUCE,
  FEEDING_GOLD_COST,
  FEEDING_INTIMACY_GAIN,
  BuildingCategory,
  DinosaurCategory,
  FIRST_HYBRID_SPECIES_ID,
  isProtectedFirstSynthesisResult,
  ownsParkTile,
  type HybridExhibitSelection,
} from '@dino-park/shared';
import {
  STARTER_PARK,
  getBuildingById,
  getChapterById,
  readExperimentalHybridIdentity,
  resolveDinosaurSpecies,
} from '@dino-park/game-data';
import { Prisma, type Dinosaur as PersistedDinosaur, type Building } from '@prisma/client';
import { getParkOccupancy, ParkOperationsService } from '../park/park-operations.service';
import {
  redistributedCrowdingImprovements,
  viewingImprovementGrowthFlag,
} from '../park/park-growth-operations.logic';
import { assertNormalParkOperation } from '../park/park-recovery.state';
import { payRecoveryPurchase } from '../park/park-recovery-loan-plan';
import { consumeFeed } from '../resources/feed-stock';
import { recordPolicyFeeding } from '../park/policy-care-feed';
import {
  STARTER_RECOVERY_FEED_FLAG,
  starterRecoveryFeedDinosaur,
} from '../park/park-recovery-feed.logic';
import { FIGURE_ACTIVITY, recordFigureActivities } from '../great-figure/great-figure-activity';
import { priorCareActivitiesBeforeRelease } from '../great-figure/great-figure-career-gp';
import { syncFigureQualifications } from '../great-figure/great-figure-qualification';
import {
  activeAt,
  admissionAtTile,
  completedOperatingLevel,
  admissionResearch,
  giantPastureIssue,
  admissionSnapshot,
  authoredRoadReservedTiles,
  careResearch,
  contains,
  currentDinosaurState,
  dinosaurCareCheckpoint,
  exhibitSafetyIssue,
  firstExhibitionSelection,
  type AdmissionDinosaur,
  type AdmissionWorld,
  type DinosaurCareWorld,
  type Tile,
  localBuildingFootprint,
} from '../park/park-admission.logic';
import { dinosaurCompetitiveStats } from './dinosaur-competitive-stats';
import {
  experimentalPlacementIssue,
  hybridPlacementIssue,
  previewHybridExhibit,
} from './hybrid-exhibit.logic';
import {
  describeExhibitPlacement,
  projectExhibitCrowd,
  projectedExhibitDinosaur,
} from '../park/exhibit-placement.logic';
import {
  readSafariState,
  safariContainsDinosaur,
  safariReservedTiles,
} from '../park/park-safari-state';
import { habitatFenceCuts, parkFenceCutTiles } from '../park/park-fence-state';
import { worldEnrichment } from '../park/park-habitat-enrichment.logic';
import {
  blockedDinosaurPlacement,
  habitatAt,
  habitatPlacementWelfare,
  welfareBlockReason,
} from './dinosaur-welfare-placement.logic';

const careContext = {
  ...teamInclude,
  buildings: true,
  technologyResearch: careResearch,
  firstSynthesis: firstExhibitionSelection,
} as const;

function parkFencePlacementIssue(value: unknown, habitat: Building | undefined, tile: Tile) {
  if (parkFenceCutTiles(value).some(({ x, y }) => x === tile.x && y === tile.y))
    return '파크 울타리 바깥에 공룡을 배치할 수 없어요.';
  if (
    habitat &&
    habitatFenceCuts(value, habitat.id).some(
      ({ tile: point }) =>
        point.x + habitat.positionX === tile.x && point.y + habitat.positionY === tile.y,
    )
  )
    return '울타리가 지나는 칸은 피해주세요.';
  return null;
}

function isParkTile(
  { x, y }: Tile,
  park: Pick<AdmissionWorld, 'gridSizeX' | 'gridSizeY' | 'earlyParcel' | 'islandParcelIds'>,
) {
  return ownsParkTile(park.gridSizeX, park.gridSizeY, park.earlyParcel, x, y, park.islandParcelIds);
}

function buildingPlacementObstacle(buildings: Building[], tile: Tile) {
  if (
    buildings.some(
      (building) =>
        getBuildingById(building.typeId)?.category !== BuildingCategory.DINOSAUR &&
        contains(building, tile),
    )
  )
    return '건물이 있는 칸에는 배치할 수 없습니다.';
  return null;
}

function naturalHabitatIssue(
  buildings: readonly Building[],
  dinosaur: Pick<PersistedDinosaur, 'speciesId'>,
  tile: Tile,
) {
  const habitat = habitatAt(buildings, tile);
  if (!habitat) return null;
  const species = resolveDinosaurSpecies(dinosaur);
  return species && !habitatMatchesSpecies(species, habitat)
    ? '이 공룡과 맞는 서식지를 선택해주세요.'
    : null;
}

export function assessPlacement(
  world: AdmissionWorld,
  dinosaur: AdmissionDinosaur,
  tile: Tile,
  at: number,
  reserved?: Tile[],
) {
  if (dinosaur.isRelief) return blockedDinosaurPlacement('구호 파라는 복구 전시에 머물러요.');
  if (safariContainsDinosaur(world.safariLayout, dinosaur.id))
    return blockedDinosaurPlacement('사파리에서 이 공룡을 대기로 옮긴 뒤 배치해주세요.');
  if (safariReservedTiles(world.safariLayout).some(({ x, y }) => x === tile.x && y === tile.y))
    return blockedDinosaurPlacement('사파리 울타리와 지프길 바깥에 배치해주세요.');
  if (
    (reserved ?? authoredRoadReservedTiles(world, at)).some(
      ({ x, y }) => x === tile.x && y === tile.y,
    )
  )
    return blockedDinosaurPlacement('관람길이 지나는 칸을 비워주세요.');
  if (
    world.dinosaurs.some(
      (other) =>
        other.id !== dinosaur.id &&
        other.isInPark &&
        other.positionX === tile.x &&
        other.positionY === tile.y,
    )
  )
    return blockedDinosaurPlacement('다른 공룡이 있는 칸입니다.');
  const firstHybrid = dinosaur.speciesId === FIRST_HYBRID_SPECIES_ID;
  const hybrid = readExperimentalHybridIdentity(dinosaur.hybridSpecies);
  const habitat = habitatAt(world.buildings, tile);
  if (habitat && worldEnrichment(habitat).some(({ x, y }) => x === tile.x && y === tile.y))
    return blockedDinosaurPlacement('환경 오브젝트가 없는 칸을 골라주세요.');
  const species = resolveDinosaurSpecies(dinosaur);
  if (
    !hybrid &&
    (species?.category === DinosaurCategory.PTEROSAUR ||
      species?.category === DinosaurCategory.MARINE)
  ) {
    const marine = species.category === DinosaurCategory.MARINE;
    const facility = marine ? '해양관' : '익룡 돔';
    if (habitat?.typeId !== (marine ? MARINE_AQUARIUM_TYPE_ID : AVIARY_ID))
      return blockedDinosaurPlacement(`${facility} 안에 배치해주세요.`);
    const levels = researchAt(world.technologyResearch, at);
    if (!levels.get(marine ? MARINE_CARE_RESEARCH_ID : 'care-aerial'))
      return blockedDinosaurPlacement(
        `${marine ? '해양 생물' : '익룡'} 사육 Lv.1 연구를 먼저 완료하세요.`,
      );
    const required = minimumHabitatLevel(species, habitat.typeId);
    if (!required || completedOperatingLevel(habitat, at) < required) {
      return blockedDinosaurPlacement(
        required
          ? `${facility} 시설 Lv.${required} 이상이 필요해요.`
          : `이 종과 맞는 ${facility}을 선택해주세요.`,
      );
    }
  }
  const issue =
    parkFencePlacementIssue(world.fenceLayout, habitat, tile) ??
    buildingPlacementObstacle(world.buildings, tile) ??
    (firstHybrid
      ? hybridPlacementIssue(world, tile, at)
      : hybrid
        ? experimentalPlacementIssue(world, hybrid, tile, at)
        : (giantPastureIssue(world, resolveDinosaurSpecies(dinosaur), habitat, at) ??
          naturalHabitatIssue(world.buildings, dinosaur, tile))) ??
    exhibitSafetyIssue(world, dinosaur, tile, at);
  if (issue) return blockedDinosaurPlacement(issue);
  const welfare = habitatPlacementWelfare(
    habitat,
    world.dinosaurs.filter((resident) => !resident.isRelief),
    dinosaur,
    at,
    habitat ? habitatFenceCuts(world.fenceLayout, habitat.id) : [],
  );
  if (
    welfare?.status === 'warning' &&
    isProtectedFirstSynthesisResult(world.firstSynthesis, dinosaur.id)
  ) {
    const issue = welfare.issues.find(
      ({ code, speciesId }) => code === 'adequate-space' || speciesId === dinosaur.speciesId,
    );
    if (issue) return { ...welfare, status: 'blocked' as const, issues: [issue] };
  }
  return welfare;
}

/**
 * 공룡 레벨별 필요 경험치
 * 공식: 50 * level^1.5
 */
function getExpForDinoLevel(level: number): number {
  return Math.floor(50 * Math.pow(level, 1.5));
}

async function claimStarterRecoveryFeed(
  tx: Prisma.TransactionClient,
  userId: string,
  dinosaur: AdmissionDinosaur,
  at: number,
) {
  if (dinosaur.speciesId !== STARTER_PARK.dinosaur.speciesId || !dinosaur.isInPark) return false;
  const park = await tx.park.findUniqueOrThrow({
    where: { userId },
    include: { ...careContext, dinosaurs: true },
  });
  if (starterRecoveryFeedDinosaur(park, at)?.id !== dinosaur.id) return false;
  const receipt = await tx.storyFlag.createMany({
    data: { userId, flagId: STARTER_RECOVERY_FEED_FLAG, value: true },
    skipDuplicates: true,
  });
  return receipt.count === 1;
}

function remainingNursery(state: Prisma.JsonValue, now: Date) {
  const until = state && typeof state === 'object' && !Array.isArray(state) && state.nurseryUntil;
  return typeof until === 'number' && until > now.getTime()
    ? { nurseryUntil: until }
    : Prisma.DbNull;
}
export function happinessAfterCare(
  current: number,
  action: 'feed' | 'interact',
  levels: ReadonlyMap<string, number>,
) {
  const gain =
    action === 'feed'
      ? FEEDING_HAPPINESS_GAIN + effectOf(levels, 'care-nutrition')
      : 5 + effectOf(levels, 'care-interaction');
  return Math.min(MAX_HAPPINESS, current + gain);
}

@Injectable()
export class DinosaurService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
    private readonly resources?: ResourcesService,
  ) {}

  /**
   * 유저 ID로 공룡 목록 조회 (상태 업데이트 포함)
   */
  async getByUserId(userId: string) {
    const park = await this.prisma.park.findUnique({
      where: { userId },
      include: careContext,
    });

    if (!park) {
      throw new NotFoundException('파크를 찾을 수 없습니다.');
    }

    const dinosaurs = await this.prisma.dinosaur.findMany({
      where: { parkId: park.id },
      orderBy: { createdAt: 'desc' },
    });

    // 상태 계산 후 반환 (실제 DB 업데이트는 하지 않음 - 조회 성능)
    const at = Date.now();
    return dinosaurs.map((dino) => {
      const habitat =
        dino.isInPark && habitatAt(park.buildings ?? [], { x: dino.positionX, y: dino.positionY });
      const round = habitat && nextKeeperAppointment({ ...park, dinosaurs }, habitat, at)?.at;
      return {
        ...this.calculateCurrentState(dino, park, at),
        ...(round && round > at && { keeperRound: round }),
      };
    });
  }

  /**
   * ID로 공룡 상세 조회
   */
  async getById(id: string, userId?: string) {
    const dinosaur = await this.prisma.dinosaur.findUnique({
      where: { id },
      include: {
        park: {
          select: { userId: true, leaderId: true, leaderSelectedAt: true, ...careContext },
        },
      },
    });

    if (!dinosaur) {
      throw new NotFoundException('공룡을 찾을 수 없습니다.');
    }

    // 소유권 확인 (userId가 제공된 경우)
    if (userId && dinosaur.park.userId !== userId) {
      throw new ForbiddenException('이 공룡에 접근할 권한이 없습니다.');
    }

    const { park, ...ownedDinosaur } = dinosaur;
    return { ...this.calculateCurrentState(ownedDinosaur, park), park: { userId: park.userId } };
  }

  /**
   * 공룡 생성 (부화 완료 시 호출)
   */
  async create(
    userId: string,
    speciesId: string,
    positionX: number,
    positionY: number,
    nickname?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId);
      const park = await tx.park.findUnique({ where: { userId } });
      if (!park) throw new NotFoundException('파크를 찾을 수 없습니다.');
      if (!isParkTile({ x: positionX, y: positionY }, park))
        throw new BadRequestException('유효하지 않은 위치입니다.');
      if (
        safariReservedTiles(park.safariLayout).some(
          ({ x, y }) => x === positionX && y === positionY,
        )
      )
        throw new BadRequestException('사파리 울타리와 지프길 바깥에 배치해주세요.');
      const buildings = await tx.building.findMany({ where: { parkId: park.id } });
      const tile = { x: positionX, y: positionY };
      if (Array.isArray(park.roadLayout) && park.roadLayout.length) {
        const dinosaurs = await tx.dinosaur.findMany({
          where: { parkId: park.id, isInPark: true },
        });
        if (
          authoredRoadReservedTiles({ ...park, buildings, dinosaurs }).some(
            ({ x, y }) => x === tile.x && y === tile.y,
          )
        )
          throw new BadRequestException('관람길이 지나는 칸을 비워주세요.');
      }
      const fenceIssue = parkFencePlacementIssue(
        park.fenceLayout,
        habitatAt(buildings, tile),
        tile,
      );
      if (fenceIssue) throw new BadRequestException(fenceIssue);
      const species = resolveDinosaurSpecies({ speciesId });
      if (giantPastureLevel(species)) {
        const loaded = await tx.park.findUniqueOrThrow({
          where: { id: park.id },
          include: { dinosaurs: true, technologyResearch: admissionResearch },
        });
        const now = Date.now();
        const target = habitatAt(buildings, tile);
        const issue = giantPastureIssue(loaded, species, target, now);
        if (issue || !target) throw new BadRequestException(issue ?? '초원 서식지를 골라주세요.');
        const welfare = habitatPlacementWelfare(
          target,
          loaded.dinosaurs,
          { id: 'pending', speciesId, hybridSpecies: null },
          now,
          habitatFenceCuts(loaded.fenceLayout, target.id),
        );
        const blocked = welfareBlockReason(welfare);
        if (blocked) throw new BadRequestException(blocked);
      }
      const habitatIssue = naturalHabitatIssue(
        buildings,
        { speciesId },
        {
          x: positionX,
          y: positionY,
        },
      );
      if (habitatIssue) throw new BadRequestException(habitatIssue);
      const dinosaur = await tx.dinosaur.create({
        data: {
          parkId: park.id,
          speciesId,
          nickname,
          positionX,
          positionY,
          happiness: MAX_HAPPINESS,
          hunger: 0,
          intimacy: 0,
        },
      });
      await tx.dinosaurCollection.upsert({
        where: { parkId_speciesId: { parkId: park.id, speciesId } },
        create: { parkId: park.id, speciesId, firstCollectedAt: dinosaur.createdAt },
        update: {},
      });
      return dinosaur;
    });
  }

  /**
   * 공룡 닉네임 변경
   */
  async updateNickname(dinosaurId: string, userId: string, nickname: string) {
    await this.getById(dinosaurId, userId);

    if (nickname && (nickname.length < 1 || nickname.length > 12)) {
      throw new BadRequestException('닉네임은 1~12자여야 합니다.');
    }

    return this.prisma.dinosaur.update({
      where: { id: dinosaurId },
      data: { nickname: nickname || null },
    });
  }

  /**
   * 공룡 위치 이동
   */
  async move(dinosaurId: string, userId: string, positionX: number, positionY: number) {
    return this.updatePosition(dinosaurId, userId, positionX, positionY, false);
  }

  /**
   * 공룡에게 먹이주기
   * - 사료 우선 사용
   * - 행복도 증가, 배고픔 감소
   * - 친밀도 소량 증가
   */
  async feed(dinosaurId: string, userId: string, stockOnly = false) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt: now, recoveryOpening } = await this.operations.settleInTransaction(
        tx,
        userId,
      );
      return this.feedOnce(
        tx,
        userId,
        dinosaurId,
        now,
        recoveryOpening,
        stockOnly ? 'stock' : undefined,
      );
    });
  }

  private async positionOnce(
    tx: Prisma.TransactionClient,
    userId: string,
    dinosaurId: string,
    positionX: number,
    positionY: number,
    place: boolean,
    now: Date,
    recoveryId?: string,
  ) {
    const park = await tx.park.findUnique({
      where: { userId },
      include: {
        technologyResearch: admissionResearch,
        firstSynthesis: firstExhibitionSelection,
      },
    });
    if (!park) throw new NotFoundException('파크를 찾을 수 없습니다.');
    // Serialize placement in the same park before checking occupied cells.
    await tx.park.update({ where: { id: park.id }, data: { updatedAt: new Date() } });
    const dinosaur = await tx.dinosaur.findUnique({ where: { id: dinosaurId } });
    if (!dinosaur) throw new NotFoundException('공룡을 찾을 수 없습니다.');
    if (dinosaur.parkId !== park.id) {
      throw new ForbiddenException('이 공룡에 접근할 권한이 없습니다.');
    }
    if (dinosaur.isRelief) throw new BadRequestException('구호 파라는 복구 전시에 머물러요.');
    if (dinosaurId === recoveryId)
      throw new BadRequestException('복구 전시의 공룡은 일반 운영을 재개한 뒤 옮길 수 있어요.');
    const tile = { x: positionX, y: positionY };
    if (!isParkTile(tile, park)) throw new BadRequestException('파크 안의 잔디 칸을 선택해주세요.');

    const willBeInPark = place || dinosaur.isInPark;
    const firstExhibit =
      willBeInPark &&
      dinosaur.speciesId === FIRST_HYBRID_SPECIES_ID &&
      isProtectedFirstSynthesisResult(park.firstSynthesis, dinosaurId);
    let buildings: Building[] = [];
    let exhibited: PersistedDinosaur[] = [];
    let targetStress: number | undefined;
    if (willBeInPark) {
      const safariIds = park.safariLayout
        ? readSafariState(park.safariLayout).layout.zones.carnivore.dinosaurIds
        : [];
      const [parkBuildings, dinosaurs] = await Promise.all([
        tx.building.findMany({ where: { parkId: park.id } }),
        tx.dinosaur.findMany({
          where: {
            parkId: park.id,
            ...(safariIds.length
              ? { OR: [{ isInPark: true }, { id: { in: safariIds } }] }
              : { isInPark: true }),
          },
        }),
      ]);
      buildings = parkBuildings;
      exhibited = dinosaurs;
      const welfare = assessPlacement(
        { ...park, buildings, dinosaurs },
        dinosaur,
        tile,
        now.getTime(),
      );
      const issue = welfareBlockReason(welfare);
      if (issue) throw new BadRequestException(issue);
      targetStress = welfare?.occupants.find((occupant) =>
        occupant.dinosaurId
          ? occupant.dinosaurId === dinosaurId
          : occupant.speciesId === dinosaur.speciesId,
      )?.targetStress;
    }
    // Resume the care clock from this placement without counting the wait as a feeding.
    const careProgress = firstExhibit
      ? dinosaurCareCheckpoint(dinosaur, { ...park, buildings }, now.getTime())
      : undefined;
    const updated = await tx.dinosaur.update({
      where: { id: dinosaurId },
      data: {
        positionX,
        positionY,
        ...(place ? { isInPark: true } : {}),
        ...(careProgress && { careProgress }),
      },
    });
    if (willBeInPark)
      await this.recordRedistribution(
        tx,
        userId,
        { ...park, buildings, dinosaurs: exhibited },
        [updated],
        now,
      );
    if (updated.isInPark && targetStress === 0)
      await recordFigureActivities(tx, userId, [
        { key: FIGURE_ACTIVITY.stressFree, subjectId: dinosaurId },
        { key: FIGURE_ACTIVITY.careerStressFreeSpecies, subjectId: dinosaur.speciesId },
      ]);
    if (firstExhibit) {
      await tx.firstSynthesisJob.update({
        where: { parkId: park.id },
        data: { exhibitedAt: now },
      });
      const chapterId = 'chapter-3';
      const finalScene = getChapterById(chapterId)?.scenes.at(-1);
      if (finalScene)
        await tx.storyProgress.updateMany({
          where: { userId, chapterId, sceneId: finalScene.id, completed: false },
          data: { completed: true, sceneId: null },
        });
    }
    return this.calculateCurrentState(
      updated,
      { ...park, buildings, firstSynthesis: firstExhibit ? undefined : park.firstSynthesis },
      now.getTime(),
    );
  }
  private async interactOnce(
    tx: Prisma.TransactionClient,
    userId: string,
    dinosaurId: string,
    now: Date,
  ) {
    const dinosaur = await tx.dinosaur.findUnique({
      where: { id: dinosaurId },
      include: { park: { select: { userId: true, ...careContext } } },
    });
    if (!dinosaur) throw new NotFoundException('공룡을 찾을 수 없습니다.');
    if (dinosaur.park.userId !== userId)
      throw new ForbiddenException('이 공룡에 접근할 권한이 없습니다.');
    if (dinosaur.isRelief) throw new BadRequestException('구호 파라는 구조팀이 돌봐요.');
    const minutesSinceInteraction = (now.getTime() - dinosaur.lastFedAt.getTime()) / 60000;
    if (minutesSinceInteraction < 5)
      throw new BadRequestException(
        `아직 쿨타임 중입니다. ${Math.ceil((5 - minutesSinceInteraction) * 60)}초 후에 다시 시도해주세요.`,
      );
    const current = this.calculateCurrentState(dinosaur, dinosaur.park, now.getTime());
    const newHappiness = happinessAfterCare(
      current.happiness,
      'interact',
      researchAt(dinosaur.park.technologyResearch, now.getTime()),
    );
    const placed = dinosaur.isInPark
      ? habitatAt(dinosaur.park.buildings ?? [], { x: dinosaur.positionX, y: dinosaur.positionY })
      : undefined;
    const bond = support(teamOf(dinosaur.park), 'bond', {
      typeId: placed?.typeId,
      habitatId: placed?.id,
    });
    const newIntimacy = Math.min(
      MAX_INTIMACY,
      current.intimacy + 10 + Math.ceil((10 * bond.percent) / 100),
    );
    const expGain = Math.floor(10 + current.intimacy / 100);
    const updated = await tx.dinosaur.update({
      where: { id: dinosaurId },
      data: {
        happiness: newHappiness,
        hunger: current.hunger,
        intimacy: newIntimacy,
        exp: { increment: expGain },
        lastFedAt: now,
        careProgress: remainingNursery(dinosaur.careProgress, now),
      },
    });
    if (newIntimacy > current.intimacy) await earnSupport(tx, userId, bond.figureId, 10);
    if (newHappiness > current.happiness || newIntimacy > current.intimacy)
      await recordFigureActivities(tx, userId, [
        { key: FIGURE_ACTIVITY.interact, subjectId: dinosaurId },
        { key: FIGURE_ACTIVITY.careerInteractedSpecies, subjectId: dinosaur.speciesId },
      ]);
    return {
      updated: this.calculateCurrentState(updated, dinosaur.park, now.getTime()),
      expGain,
      happinessGain: newHappiness - current.happiness,
      intimacyGain: newIntimacy - current.intimacy,
    };
  }
  async groupCare(
    userId: string,
    input: { kind: 'feed' | 'interact' | 'transfer'; ids: string[]; habitatId?: string },
  ) {
    const { kind, ids, habitatId } = input;
    await this.prisma.$transaction(
      async (tx) => {
        const { settledAt: now, recoveryOpening } = await this.operations.settleInTransaction(
          tx,
          userId,
          false,
          undefined,
          { dinosaurIds: ids },
        );
        assertNormalParkOperation({ recoveryOpening });
        const park = await tx.park.findUniqueOrThrow({
          where: { userId },
          include: {
            technologyResearch: admissionResearch,
            buildings: true,
            dinosaurs: { where: { isInPark: true } },
            firstSynthesis: firstExhibitionSelection,
          },
        });
        const limit = groupCareLimits(researchAt(park.technologyResearch, now.getTime()))[kind];
        if (!ids.length || ids.length > limit || new Set(ids).size !== ids.length)
          throw new BadRequestException(
            '현재 연구로 한 번에 ' + limit + '마리까지 선택할 수 있어요.',
          );
        const destination = park.buildings.find((row) => row.id === habitatId);
        for (const id of ids) {
          const animal = park.dinosaurs.find((row) => row.id === id && !row.isRelief);
          if (!animal) throw new BadRequestException('직접 전시한 공룡을 선택하세요.');
          if (kind === 'feed') await this.feedOnce(tx, userId, id, now, null, 'stock');
          else if (kind === 'interact') await this.interactOnce(tx, userId, id, now);
          else {
            if (
              !destination ||
              !activeAt(destination, now.getTime()) ||
              habitatAt(park.buildings, { x: animal.positionX, y: animal.positionY })?.id ===
                habitatId
            )
              throw new BadRequestException('완공된 다른 서식지를 선택하세요.');
            const tile = localBuildingFootprint(destination)
              .map(({ x, y }) => ({ x: x + destination.positionX, y: y + destination.positionY }))
              .find(
                (point) =>
                  habitatAt(park.buildings, point)?.id === destination.id &&
                  habitatMatchesSpecies(resolveDinosaurSpecies(animal), destination) &&
                  !welfareBlockReason(assessPlacement(park, animal, point, now.getTime())),
              );
            if (!tile)
              throw new BadRequestException(
                '이 무리가 함께 지낼 수 있는 빈자리가 부족해요. 모두 원래 자리에 있어요.',
              );
            await this.positionOnce(tx, userId, id, tile.x, tile.y, true, now);
            animal.positionX = tile.x;
            animal.positionY = tile.y;
          }
        }
      },
      { timeout: 15000 },
    );
    if (kind === 'interact') for (const id of ids) await this.checkLevelUp(id);
    return { count: ids.length };
  }
  async routine(
    userId: string,
    input: {
      requestId: string;
      kind: 'stock' | 'extra' | 'harvest';
      targets: string[];
      jobs: string[];
      maxGold: number;
    },
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        const { settledAt: now, recoveryOpening } = await this.operations.settleInTransaction(
          tx,
          userId,
          true,
        );
        const park = await tx.park.findUniqueOrThrow({
          where: { userId },
          include: { ...careContext, dinosaurs: true },
        });
        const flagId = 'park-routine:' + park.id + ':' + input.requestId;
        const receipt = await tx.storyFlag.findUnique({
          where: { userId_flagId: { userId, flagId } },
        });
        const signature = JSON.stringify([input.kind, input.targets, input.jobs, input.maxGold]);
        if (receipt) {
          const saved = receipt.value as { signature: string; result: Prisma.JsonValue };
          if (saved.signature !== signature)
            throw new BadRequestException('요청한 대상이 달라졌어요.');
          return saved.result;
        }
        if (recoveryOpening || !this.resources)
          throw new BadRequestException('일반 운영에서 사용할 수 있어요.');
        const extra = input.kind === 'extra';
        const harvest = input.kind === 'harvest';
        if (
          extra &&
          (input.maxGold !== input.targets.length * FEEDING_GOLD_COST || input.jobs.length)
        )
          throw new BadRequestException('급식 견적을 다시 확인해주세요.');
        const targets = new Set(input.targets);
        const eligible = park.dinosaurs
          .filter(
            (animal) =>
              animal.isInPark &&
              !animal.isRelief &&
              targets.has(animal.id + ':' + animal.lastFedAt.getTime()) &&
              this.calculateCurrentState(animal, park, now.getTime()).hunger >= 20,
          )
          .sort(
            (a, b) =>
              input.targets.indexOf(a.id + ':' + a.lastFedAt.getTime()) -
              input.targets.indexOf(b.id + ':' + b.lastFedAt.getTime()),
          );
        if (
          !harvest &&
          (!park.admissionCareCompleted ||
            !eligible.length ||
            (extra && eligible.length !== input.targets.length))
        )
          throw new BadRequestException('급식 대상이 바뀌었어요. 다시 확인해주세요.');
        const gains = await this.resources.harvestSelected(tx, userId, input.jobs, !harvest);
        const fed: string[] = [];
        let gold = 0;
        if (!harvest) {
          const stock = await tx.resourceInventory.findFirst({
            where: { parkId: park.id, material: 'feed', quality: 0 },
          });
          if (extra && stock?.amount)
            throw new BadRequestException('창고에 사료가 있어요. 사료로 먼저 급식하세요.');
          for (const animal of eligible.slice(0, extra ? eligible.length : (stock?.amount ?? 0))) {
            const meal = await this.feedOnce(
              tx,
              userId,
              animal.id,
              now,
              null,
              extra ? 'extra' : 'stock',
            );
            fed.push(animal.id);
            gold += meal.goldSpent;
          }
        }
        const result = { gains, fed, gold, waiting: harvest ? 0 : eligible.length - fed.length };
        await tx.storyFlag.create({ data: { userId, flagId, value: { signature, result } } });
        return result;
      },
      { timeout: 15000 },
    );
  }

  private async feedOnce(
    tx: Prisma.TransactionClient,
    userId: string,
    dinosaurId: string,
    now: Date,
    recoveryOpening: unknown,
    mode?: 'stock' | 'extra',
  ) {
    // Lock the owned dinosaur before reading hunger, so two requests cannot feed it twice.
    const locked = await tx.dinosaur.updateMany({
      where: { id: dinosaurId, park: { userId } },
      data: { updatedAt: new Date() },
    });
    if (!locked.count) {
      const existing = await tx.dinosaur.findUnique({ where: { id: dinosaurId } });
      if (!existing) throw new NotFoundException('공룡을 찾을 수 없습니다.');
      throw new ForbiddenException('이 공룡에 접근할 권한이 없습니다.');
    }
    const dinosaur = await tx.dinosaur.findUniqueOrThrow({
      where: { id: dinosaurId },
      include: { park: { include: { ...careContext, dinosaurs: { where: { isInPark: true } } } } },
    });
    if (dinosaur.isRelief) throw new BadRequestException('구호 파라는 구조팀이 돌봐요.');
    const currentState = this.calculateCurrentState(dinosaur, dinosaur.park, now.getTime());
    if (currentState.hunger === 0) {
      throw new BadRequestException('이미 배부른 상태입니다.');
    }

    const usedFeed = await consumeFeed(tx, dinosaur.parkId);
    let goldSpent = 0;
    let loanSpent = 0;
    if (!usedFeed) {
      if (mode === 'stock') throw new BadRequestException('사료 재고가 바뀌었어요.');
      const debit = await tx.currency.updateMany({
        where: { userId, gold: { gte: FEEDING_GOLD_COST } },
        data: { gold: { decrement: FEEDING_GOLD_COST } },
      });
      goldSpent = debit.count ? FEEDING_GOLD_COST : 0;
      if (!goldSpent && mode) throw new BadRequestException('급식비가 부족해요.');
      if (!goldSpent && !(await claimStarterRecoveryFeed(tx, userId, dinosaur, now.getTime()))) {
        if (!recoveryOpening) throw new BadRequestException('골드가 부족합니다.');
        ({ walletSpent: goldSpent, loanSpent } = await payRecoveryPurchase(
          tx,
          userId,
          now,
          { kind: 'feed', id: dinosaurId },
          FEEDING_GOLD_COST,
        ));
      }
    }

    const placed = dinosaur.isInPark
      ? habitatAt(dinosaur.park.buildings ?? [], { x: dinosaur.positionX, y: dinosaur.positionY })
      : undefined;
    const subject = { typeId: placed?.typeId, habitatId: placed?.id };
    const team = teamOf(dinosaur.park);
    const care = support(team, 'feed', subject);
    const medical = currentState.happiness <= 50 ? support(team, 'medical', subject) : undefined;
    const specialist = medical && medical.percent > care.percent ? medical : care;
    const base = happinessAfterCare(
      currentState.happiness,
      'feed',
      researchAt(dinosaur.park.technologyResearch, now.getTime()),
    );
    const happiness = Math.min(
      MAX_HAPPINESS,
      base + Math.ceil(((base - currentState.happiness) * specialist.percent) / 100),
    );
    if (happiness > currentState.happiness) {
      if (
        specialist.figureId &&
        (specialist !== medical || (await recoveryShift(tx, userId, now.getTime())))
      ) {
        await earnSupport(tx, userId, specialist.figureId, 10);
      }
    }
    const updated = await tx.dinosaur.update({
      where: { id: dinosaurId },
      data: {
        happiness,
        hunger: Math.max(0, currentState.hunger - FEEDING_HUNGER_REDUCE),
        intimacy: Math.min(MAX_INTIMACY, currentState.intimacy + FEEDING_INTIMACY_GAIN),
        lastFedAt: now,
        careProgress: remainingNursery(dinosaur.careProgress, now),
      },
    });
    const species = resolveDinosaurSpecies(dinosaur);
    const habitat = dinosaur.isInPark
      ? habitatAt(dinosaur.park.buildings, { x: dinosaur.positionX, y: dinosaur.positionY })
      : undefined;
    const fedHerbivore =
      species?.category === DinosaurCategory.HERBIVORE &&
      habitat &&
      activeAt(habitat, now.getTime()) &&
      habitatMatchesSpecies(species, habitat);
    await recordPolicyFeeding(tx, dinosaur.park, dinosaur, now);
    await recordFigureActivities(tx, userId, [
      { key: FIGURE_ACTIVITY.feed, subjectId: dinosaurId },
      { key: FIGURE_ACTIVITY.careerFedSpecies, subjectId: dinosaur.speciesId },
      ...(fedHerbivore ? [{ key: FIGURE_ACTIVITY.herbivoreFeed, subjectId: dinosaurId }] : []),
    ]);
    if (goldSpent) {
      const currency = await tx.currency.findUniqueOrThrow({ where: { userId } });
      await tx.transaction.create({
        data: {
          userId,
          type: 'SPEND',
          currencyType: 'gold',
          amount: -goldSpent,
          reason: `공룡 먹이주기: ${dinosaur.nickname || dinosaur.speciesId}`,
          balanceAfter: currency.gold,
        },
      });
    }
    return {
      ...this.calculateCurrentState(updated, dinosaur.park, now.getTime()),
      goldSpent,
      ...(usedFeed && { feedSpent: 1 }),
      ...(loanSpent > 0 && { loanSpent }),
      happinessGain: updated.happiness - currentState.happiness,
      hungerReduce: currentState.hunger - updated.hunger,
      intimacyGain: updated.intimacy - currentState.intimacy,
    };
  }

  /**
   * 공룡 쓰다듬기/놀아주기
   * - 친밀도 증가
   * - 행복도 소량 증가
   * - 쿨타임 있음 (5분)
   */
  async interact(dinosaurId: string, userId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      const { settledAt: now } = await this.operations.settleInTransaction(tx, userId);
      return this.interactOnce(tx, userId, dinosaurId, now);
    });
    const levelUp = await this.checkLevelUp(dinosaurId);
    return {
      ...result.updated,
      expGain: result.expGain,
      happinessGain: result.happinessGain,
      intimacyGain: result.intimacyGain,
      leveledUp: levelUp?.leveledUp || false,
      newLevel: levelUp?.newLevel,
    };
  }

  /**
   * 레벨업 체크 및 처리
   */
  async checkLevelUp(dinosaurId: string) {
    const dinosaur = await this.prisma.dinosaur.findUnique({
      where: { id: dinosaurId },
    });

    if (!dinosaur) return null;

    let currentExp = dinosaur.exp;
    let currentLevel = dinosaur.level;
    let leveledUp = false;

    while (currentLevel < MAX_DINOSAUR_LEVEL) {
      const expNeeded = getExpForDinoLevel(currentLevel);
      if (currentExp >= expNeeded) {
        currentExp -= expNeeded;
        currentLevel++;
        leveledUp = true;
      } else {
        break;
      }
    }

    if (leveledUp) {
      await this.prisma.dinosaur.update({
        where: { id: dinosaurId },
        data: {
          level: currentLevel,
          exp: currentExp,
        },
      });

      return { leveledUp: true, newLevel: currentLevel };
    }

    return { leveledUp: false };
  }

  /**
   * 공룡 파크에서 제거 (창고로)
   */
  async removeFromPark(dinosaurId: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt: now, recoveryOpening } = await this.operations.settleInTransaction(
        tx,
        userId,
        false,
        undefined,
        { dinosaurIds: [dinosaurId] },
      );
      const dinosaur = await tx.dinosaur.findUnique({
        where: { id: dinosaurId },
        include: { park: { select: { userId: true, safariLayout: true, ...careContext } } },
      });
      if (!dinosaur) throw new NotFoundException('공룡을 찾을 수 없습니다.');
      if (dinosaur.park.userId !== userId)
        throw new ForbiddenException('이 공룡에 접근할 권한이 없습니다.');
      if (dinosaur.isRelief) throw new BadRequestException('구호 파라는 복구 전시에 머물러요.');
      if (dinosaurId === recoveryOpening?.dinosaurId)
        throw new BadRequestException('복구 전시의 공룡은 일반 운영을 재개한 뒤 옮길 수 있어요.');
      if (safariContainsDinosaur(dinosaur.park.safariLayout, dinosaurId))
        throw new BadRequestException('사파리 관리에서 이 공룡을 대기로 옮겨주세요.');
      const updated = await tx.dinosaur.update({
        where: { id: dinosaurId },
        data: { isInPark: false },
      });
      return this.calculateCurrentState(updated, dinosaur.park, now.getTime());
    });
  }

  /**
   * 공룡 파크에 배치
   */
  async placeInPark(dinosaurId: string, userId: string, positionX: number, positionY: number) {
    return this.updatePosition(dinosaurId, userId, positionX, positionY, true);
  }

  async getHybridExhibitPreview(userId: string, selection: HybridExhibitSelection) {
    const park = await this.prisma.park.findUnique({
      where: { userId },
      include: {
        buildings: true,
        dinosaurs: true,
        technologyResearch: admissionResearch,
        firstSynthesis: firstExhibitionSelection,
      },
    });
    if (!park) throw new NotFoundException('파크를 찾을 수 없습니다.');
    if (!park.firstSynthesis?.exhibitedAt)
      throw new BadRequestException('첫 스테고케라톱스 전시를 마친 뒤 비교할 수 있어요.');
    return previewHybridExhibit(park, selection, Date.now()).preview;
  }

  async getExhibitPlacementPreview(userId: string, dinosaurId: string, tile: Tile) {
    const park = await this.prisma.park.findUniqueOrThrow({
      where: { userId },
      include: {
        buildings: true,
        dinosaurs: true,
        technologyResearch: admissionResearch,
        firstSynthesis: firstExhibitionSelection,
      },
    });
    const dinosaur = park.dinosaurs.find(({ id }) => id === dinosaurId);
    if (!dinosaur) throw new NotFoundException('보유한 공룡을 찾을 수 없어요.');
    const at = Date.now();
    const world = { ...park, recoveryOpening: null };
    const before = admissionAtTile(world, at, tile);
    const welfare = isParkTile(tile, world)
      ? assessPlacement(world, dinosaur, tile, at)
      : blockedDinosaurPlacement('파크 안의 잔디 칸을 선택해주세요.');
    const issue = welfareBlockReason(welfare);
    if (issue) return { ...describeExhibitPlacement(before, null, issue), welfare };

    const dinosaurs = park.dinosaurs.map((other) =>
      other.id === dinosaurId ? projectedExhibitDinosaur(dinosaur, park, tile, at) : other,
    );
    const after = admissionAtTile({ ...world, dinosaurs }, at, tile);
    const habitat = habitatAt(park.buildings, tile);
    let explanation: string | null = null;
    if (!after.exhibitedDinosaurIds.includes(dinosaurId)) {
      const compatible =
        habitat && habitatMatchesSpecies(resolveDinosaurSpecies(dinosaur), habitat);
      if (!habitat || !compatible)
        explanation = '이 공룡과 맞는 서식지에 배치해야 손님이 볼 수 있어요.';
      else if (!activeAt(habitat, at))
        explanation = '서식지를 완공하면 이 공룡을 전시할 수 있어요.';
      else if (!after.connectedHabitatIds.includes(habitat.id))
        explanation = '입구에서 이 서식지까지 이어지는 관람길이 필요해요.';
    }
    return {
      ...describeExhibitPlacement(before, after, explanation),
      exhibit: habitat ? projectExhibitCrowd(before, after, habitat.id, at) : undefined,
      welfare,
    };
  }

  async replaceHybridExhibit(userId: string, selection: HybridExhibitSelection) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt: now, recoveryOpening } = await this.operations.settleInTransaction(
        tx,
        userId,
        false,
        undefined,
        {
          dinosaurIds: [selection.currentId, selection.candidateId],
        },
      );
      assertNormalParkOperation({ recoveryOpening });
      const park = await tx.park.findUnique({
        where: { userId },
        include: {
          buildings: true,
          dinosaurs: true,
          technologyResearch: admissionResearch,
          firstSynthesis: firstExhibitionSelection,
        },
      });
      if (!park) throw new NotFoundException('파크를 찾을 수 없습니다.');
      if (!park.firstSynthesis?.exhibitedAt)
        throw new BadRequestException('첫 스테고케라톱스 전시를 마친 뒤 교체할 수 있어요.');
      const { preview, destination } = previewHybridExhibit(park, selection, now.getTime());
      if (!destination)
        throw new BadRequestException(preview.unavailableReason ?? '전시를 교체할 수 없어요.');
      const withdrawn = await tx.dinosaur.update({
        where: { id: selection.currentId },
        data: { isInPark: false },
      });
      const placed = await tx.dinosaur.update({
        where: { id: selection.candidateId },
        data: { positionX: destination.x, positionY: destination.y, isInPark: true },
      });
      await this.recordRedistribution(tx, userId, park, [withdrawn, placed], now);
      return preview;
    });
  }

  private async recordRedistribution(
    tx: Prisma.TransactionClient,
    userId: string,
    park: AdmissionWorld & { id: string; level: number; visitorDepartures: Prisma.JsonValue },
    changed: readonly PersistedDinosaur[],
    now: Date,
  ) {
    if (!park.isOpen || (park.level ?? 0) < 10) return;
    const at = now.getTime();
    const occupancy = getParkOccupancy(park.visitorDepartures, at);
    if (!occupancy) return;
    const after = new Map(park.dinosaurs.map((dinosaur) => [dinosaur.id, dinosaur]));
    for (const dinosaur of changed) after.set(dinosaur.id, dinosaur);
    const improvements = redistributedCrowdingImprovements(
      admissionSnapshot(park, at),
      admissionSnapshot({ ...park, dinosaurs: [...after.values()] }, at),
      at,
      occupancy,
    );
    if (improvements.length) {
      await recordParkActions(tx, park, [{ kind: 'redistribution' }]);
      await tx.storyFlag.createMany({
        data: improvements.map((id) => ({
          userId,
          flagId: viewingImprovementGrowthFlag(id),
          value: true,
        })),
        skipDuplicates: true,
      });
    }
  }

  private async updatePosition(
    dinosaurId: string,
    userId: string,
    positionX: number,
    positionY: number,
    place: boolean,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt: now, recoveryOpening } = await this.operations.settleInTransaction(
        tx,
        userId,
        false,
        undefined,
        { dinosaurIds: [dinosaurId] },
      );
      return this.positionOnce(
        tx,
        userId,
        dinosaurId,
        positionX,
        positionY,
        place,
        now,
        recoveryOpening?.dinosaurId,
      );
    });
  }

  /**
   * 공룡 삭제 (방생)
   */
  async release(dinosaurId: string, userId: string) {
    const dinosaur = await this.getById(dinosaurId, userId);

    await this.prisma.$transaction(async (tx) => {
      const { recoveryOpening } = await this.operations.settleInTransaction(tx, userId);
      const stillOwned = await tx.dinosaur.findUnique({
        where: { id: dinosaurId },
        include: { park: { select: { safariLayout: true } } },
      });
      if (!stillOwned || stillOwned.parkId !== dinosaur.parkId)
        throw new BadRequestException('이미 방생한 공룡입니다.');
      if (stillOwned.isRelief)
        throw new BadRequestException('구호 파라는 일반 운영을 재개하면 구조팀에 돌아가요.');
      if (dinosaurId === recoveryOpening?.dinosaurId)
        throw new BadRequestException('복구 전시의 공룡은 일반 운영을 재개한 뒤 옮길 수 있어요.');
      if (safariContainsDinosaur(stillOwned.park?.safariLayout, dinosaurId))
        throw new BadRequestException('사파리에서 이 공룡을 대기로 옮긴 뒤 방생해주세요.');
      const where = {
        parkId: stillOwned.parkId,
        claimedAt: null,
        parentIds: { has: dinosaurId },
      };
      const [first, repeat, experiment] = await Promise.all([
        tx.firstSynthesisJob.findFirst({ where, select: { parkId: true } }),
        tx.repeatSynthesisJob.findFirst({ where, select: { parkId: true } }),
        tx.experimentalHybridJob.findFirst({ where, select: { parkId: true } }),
      ]);
      if (first || repeat || experiment)
        throw new BadRequestException('합성 결과를 수령한 뒤 원종을 방생할 수 있어요.');
      if (stillOwned.speciesId === FIRST_HYBRID_SPECIES_ID) {
        const synthesis = await tx.firstSynthesisJob.findFirst({
          where: { parkId: stillOwned.parkId, resultDinosaurId: dinosaurId, exhibitedAt: null },
          select: { parkId: true },
        });
        if (synthesis)
          throw new BadRequestException('첫 전시를 마친 뒤 이 공룡을 방생할 수 있어요.');
      }
      const category = resolveDinosaurSpecies(stillOwned)?.category;
      if (category && category !== DinosaurCategory.HERBIVORE)
        await syncFigureQualifications(tx, userId);
      await tx.dinosaurCollection.upsert({
        where: { parkId_speciesId: { parkId: dinosaur.parkId, speciesId: dinosaur.speciesId } },
        create: {
          parkId: dinosaur.parkId,
          speciesId: dinosaur.speciesId,
          firstCollectedAt: dinosaur.createdAt,
        },
        update: {},
      });
      await recordFigureActivities(
        tx,
        userId,
        await priorCareActivitiesBeforeRelease(tx, userId, stillOwned),
      );
      await tx.dinosaur.delete({ where: { id: dinosaurId } });
    });

    return { released: true, dnaReward: 0 };
  }

  /**
   * 공룡 수익 계산
   */
  async calculateRevenue(dinosaurId: string) {
    const dinosaur = await this.prisma.dinosaur.findUnique({
      where: { id: dinosaurId },
      include: { park: { select: careContext } },
    });

    if (!dinosaur) {
      throw new NotFoundException('공룡을 찾을 수 없습니다.');
    }

    const currentState = this.calculateCurrentState(dinosaur, dinosaur.park);

    // A dinosaur attracts paying visitors; it never mints gold by itself.
    return {
      hourlyRevenue: 0,
      minuteRevenue: 0,
      popularity: resolveDinosaurSpecies(dinosaur)?.stats.popularity ?? 0,
      level: currentState.level,
      happiness: currentState.happiness,
      happinessMultiplier: Math.floor((0.5 + currentState.happiness / 200) * 100),
    };
  }

  /**
   * 시간에 따른 상태 변화 계산 (실제 DB 업데이트 X)
   */
  private calculateCurrentState(
    dinosaur: PersistedDinosaur,
    world?: DinosaurCareWorld,
    at = Date.now(),
  ) {
    const { careProgress, hybridSpecies, ...publicState } = dinosaur;
    const hybrid = readExperimentalHybridIdentity(hybridSpecies);
    const { happiness: currentHappiness, hunger: currentHunger } = currentDinosaurState(
      { ...publicState, careProgress, hybridSpecies },
      at,
      world,
    );

    // 경험치 필요량
    const expForNextLevel = getExpForDinoLevel(dinosaur.level);

    return {
      ...publicState,
      ...(hybrid ? { hybrid } : {}),
      competitiveStats: dinosaurCompetitiveStats(dinosaur),
      happiness: currentHappiness,
      hunger: currentHunger,
      expForNextLevel,
      // 상태 표시용
      happinessStatus:
        currentHappiness >= 80
          ? 'happy'
          : currentHappiness >= 50
            ? 'normal'
            : currentHappiness >= 20
              ? 'sad'
              : 'depressed',
      hungerStatus:
        currentHunger <= 20
          ? 'full'
          : currentHunger <= 50
            ? 'normal'
            : currentHunger <= 80
              ? 'hungry'
              : 'starving',
    };
  }
}
