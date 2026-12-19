import { PARK_LEADER_BENEFITS } from '@dino-park/shared';
import {
  reserveResearch,
  reservedLab,
  expediteReservedResearch,
} from '../research/research-reservation';
import { readResearch } from '../research/read-research';
import type { TechnologyPrerequisite } from '@dino-park/shared';
import { changeSupport, scheduleSupport } from '../great-figure/support-work';
import { profileAt, shortened, support } from '../great-figure/figure-support';
import {
  applyConstructionResearch,
  canAddViewingPlatform,
  researchAt,
  type ResearchHistory,
} from '@dino-park/game-data';
import { habitatMatchesSpecies } from '@dino-park/game-data';
import { markLocalBuild } from '../park/late-guide-progress';
import { recordParkActions } from '../park/late-guide-progress';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Building, BuildingStatus, type Prisma } from '@prisma/client';
import {
  BuildingCategory,
  FIRST_HYBRID_HABITAT_ID,
  FIRST_HYBRID_SPECIES_ID,
  ICE_CREAM_STALL_ID,
  MAX_BUILDING_LEVEL,
  PARK_ADMISSION,
  PARK_DINOSAUR_RIDES,
  PARK_RESORT,
  habitatCanExpand,
} from '@dino-park/shared';
import { ParkOperationsService } from '../park/park-operations.service';
import { assertNormalParkOperation } from '../park/park-recovery.state';
import { applyRecoveryLoanCredit, payRecoveryPurchase } from '../park/park-recovery-loan-plan';
import { checkpointFeedUpgrade } from '../resources/production-quote';
import { initializePassiveProduction } from '../resources/passive-production';
import { retainDemolishedGrowthFacility } from '../park/park-midgame-growth';
import { harborSnapshot } from '../park/park-harbor.logic';
import { resortHasGuests } from '../park/park-resort-settlement';
import { FIGURE_ACTIVITY, recordFigureActivities } from '../great-figure/great-figure-activity';
import { retainDemolishedConstructionGp } from '../great-figure/great-figure-gp';
import {
  completedFigureBuildingLevel,
  hasFigureRoadOrnament,
  syncFigureQualifications,
} from '../great-figure/great-figure-qualification';
import {
  activeAt,
  admissionAtTile,
  admissionResearch,
  giantPastureIssue,
  admissionSnapshot,
  buildingExtraTiles,
  contains,
  exhibitSafetyIssue,
  parkExhibitRiskPoints,
  parkSecurity,
  type AdmissionWorld,
  type Tile,
} from '../park/park-admission.logic';
import { readHabitatExpansion } from '../park/park-habitat-expansion.state';
import {
  describeExhibitPlacement,
  projectExhibitCrowd,
  projectedExhibitDinosaur,
} from '../park/exhibit-placement.logic';
import {
  GOLD_VAULT_ID,
  ORIGINAL_CONSTRUCTION_GOLD,
  FEED_FACTORY_TYPE_ID,
  passiveProductionMaterial,
  RESEARCH_STORAGE_ID,
  PARK_LEVEL_EIGHT_GROWTH,
  PARK_LEVEL_SEVEN_GROWTH,
  SECURITY_CENTER_LEVEL_TWO_UPGRADE,
  SECURITY_CENTER_TYPE_ID,
  AVIARY_ID,
  MARINE_AQUARIUM_TYPE_ID,
  exhibitFacilityPlan,
  exhibitFacilityRequirement,
  calculateMiraBuildingGold,
  calculateMiraBuildingSeconds,
  getBuildingById,
  getEarlyProductionRecipe,
  FEED_FACTORY_UNLOCK_LEVELS,
  getFeedFactoryLimit,
  getFeedFactoryUpgrade,
  getGenericBuildingUpgradeQuote,
  getParkEntranceUpgrade,
  getResearchFacilityUpgrade,
  getTechnology,
  getViewingPlatformUpgrade,
  growthFacilityHasCompletedLevel,
  isMiraBuildingEligible,
  resolveDinosaurSpecies,
} from '@dino-park/game-data';
import {
  habitatPlacementWelfare,
  welfareBlockReason,
} from '../dinosaur/dinosaur-welfare-placement.logic';
import { researchFacilityBlock } from '../research/research-facilities';
import { completedTechnologyLevels, RESEARCH_MATERIALS } from '../research/technology-progress';
import { ResourcesService } from '../resources/resources.service';
import { rideBuildingReceiptId } from '../park/park-rides.logic';
import { getViewingPlatformProgressBlock, hasClaimedFirstHero } from './building-upgrade.logic';
import {
  miraConstructionStartsAt,
  releaseMiraConstruction,
  miraFollowup,
  pendingMiraConstruction,
  saveMiraConstruction,
  scheduleMiraConstruction,
} from './mira-construction-queue';

const securityCenterUpgradeReceiptId = (buildingId: string) =>
  `building-upgrade:security-center:2:${buildingId}`;
const researchFacilityReceiptId = (buildingId: string, level: number) =>
  `research-facility:${buildingId}:${level}`;
const miraBuildingReceiptId = (buildingId: string, level: number) =>
  `mira-building:${buildingId}:${level}`;
const initialConstructionReceiptId = (buildingId: string) => `building-cost:${buildingId}:1`;

const BUILDING_PARK_DETAILS = {
  level: true,
  id: true,
  userId: true,
  leaderId: true,
  miraConstructionQueue: true,
} as const;

function researchFacilityMaterials(
  quote: NonNullable<ReturnType<typeof getResearchFacilityUpgrade>>,
) {
  return Object.fromEntries(
    RESEARCH_MATERIALS.filter((material) => quote.costs[material] > 0).map((material) => [
      material,
      quote.costs[material],
    ]),
  );
}

/**
 * 건물 보너스 계산
 * 레벨에 따라 보너스 증가
 */
function calculateBuildingBonus(baseBonus: number, level: number): number {
  return baseBonus * (1 + (level - 1) * 0.2); // 레벨당 20% 증가
}

function requiresExhibitionRoute(typeId: string) {
  return typeId === FIRST_HYBRID_HABITAT_ID || typeId === 'habitat-carnivore';
}

function constructionResearchIssue(requirement: { technologyId: string; level: number }) {
  const name = getTechnology(requirement.technologyId)?.name ?? requirement.technologyId;
  return `${name} Lv.${requirement.level} 연구를 먼저 완료하세요.`;
}

function isRestorationBuilding(typeId: string) {
  return (
    typeId.startsWith('habitat-') ||
    [
      PARK_ADMISSION.entranceTypeId,
      PARK_ADMISSION.platformTypeId,
      GOLD_VAULT_ID,
      RESEARCH_STORAGE_ID,
      SECURITY_CENTER_TYPE_ID,
    ].includes(typeId)
  );
}

function hasExhibitionRoute(snapshot: ReturnType<typeof admissionSnapshot>, buildingId: string) {
  return (
    snapshot.connectedPlatformIds.length > 0 && snapshot.connectedHabitatIds.includes(buildingId)
  );
}

@Injectable()
export class BuildingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
    private readonly resources: ResourcesService,
  ) {}

  private assertExhibitionRoute(park: AdmissionWorld, buildingId: string, now: number) {
    const building = park.buildings.find((b) => b.id === buildingId)!;
    const tile = { x: building.positionX, y: building.positionY };
    if (!hasExhibitionRoute(admissionAtTile(park, now, tile), buildingId))
      throw new BadRequestException(
        '입구에서 관람대와 서식지까지 길이 이어지는 곳을 선택해주세요.',
      );
  }

  async getExhibitPlacementPreview(
    userId: string,
    typeId: string,
    tile: Tile,
    dinosaurId?: string,
  ) {
    const type = getBuildingById(typeId);
    if (type?.category !== BuildingCategory.DINOSAUR)
      throw new BadRequestException('미리 볼 서식지를 선택해주세요.');
    const research = type.unlockCondition.research;
    const park = await this.prisma.park.findUniqueOrThrow({
      where: { userId },
      include: {
        buildings: true,
        dinosaurs: true,
        technologyResearch: research
          ? {
              ...admissionResearch,
              where: {
                OR: [...admissionResearch.where.OR, { technologyId: research.technologyId }],
              },
            }
          : admissionResearch,
      },
    });
    const at = Date.now();
    const before = admissionAtTile(park, at, tile);
    if (park.level < type.unlockCondition.parkLevel)
      return describeExhibitPlacement(
        before,
        null,
        `파크 Lv.${type.unlockCondition.parkLevel}부터 지을 수 있어요.`,
      );
    if (
      research &&
      (completedTechnologyLevels(park.technologyResearch, new Date(at)).get(
        research.technologyId,
      ) ?? 0) < research.level
    )
      return describeExhibitPlacement(before, null, constructionResearchIssue(research));
    if (!this.operations.positionFree(park, null, tile.x, tile.y, typeId))
      return describeExhibitPlacement(before, null, '시설·공룡과 겹치지 않는 칸을 골라주세요.');

    const building = {
      id: 'exhibit-placement-preview',
      habitatTiles: null,
      habitatEnrichment: null,
      parkId: park.id,
      typeId,
      level: 1,
      positionX: tile.x,
      positionY: tile.y,
      entranceSide: null,
      isMirrored: false,
      status: BuildingStatus.ACTIVE,
      assignedGreatFigureId: null,
      recoveryLoanGold: 0,
      completesAt: null,
      createdAt: new Date(at),
      updatedAt: new Date(at),
    };
    const buildings = [...park.buildings, building];
    const empty = admissionAtTile({ ...park, buildings }, at, tile);
    if (requiresExhibitionRoute(typeId) && !hasExhibitionRoute(empty, building.id))
      return describeExhibitPlacement(
        before,
        null,
        '입구에서 관람대와 서식지까지 길을 이어주세요.',
      );
    if ((type.unlockCondition.cost.materials || research) && before.canOpen && !empty.canOpen)
      return describeExhibitPlacement(before, null, '기존 관람길을 막지 않는 위치에 놓아주세요.');

    if (!empty.connectedHabitatIds.includes(building.id))
      return describeExhibitPlacement(before, empty, '이 위치는 입구에서 관람길이 닿지 않아요.');
    if (!dinosaurId)
      return describeExhibitPlacement(
        before,
        empty,
        empty.exhibits.size < before.exhibits.size
          ? '관람길은 닿지만 기존 전시 일부가 연결을 잃어요.'
          : '관람길이 닿아요. 완공한 곳에 공룡을 배치하면 전시가 열려요.',
      );

    const dinosaur = park.dinosaurs.find(({ id }) => id === dinosaurId);
    const pastureIssue =
      dinosaur && giantPastureIssue(park, resolveDinosaurSpecies(dinosaur), building, at);
    if (pastureIssue) return describeExhibitPlacement(before, null, pastureIssue);
    const compatible =
      dinosaur && habitatMatchesSpecies(resolveDinosaurSpecies(dinosaur), building);
    if (!compatible)
      return describeExhibitPlacement(before, null, '이 서식지에 맞는 보유 공룡을 선택해주세요.');
    if (dinosaur.speciesId === FIRST_HYBRID_SPECIES_ID && !park.isOpen && !empty.isBranch)
      return describeExhibitPlacement(before, null, '파크를 개장한 뒤 이 공룡을 전시할 수 있어요.');
    const safetyIssue = exhibitSafetyIssue({ ...park, buildings }, dinosaur, tile, at);
    if (safetyIssue) return describeExhibitPlacement(before, null, safetyIssue);
    const welfare = habitatPlacementWelfare(building, park.dinosaurs, dinosaur, at);
    const welfareIssue = welfareBlockReason(welfare);
    if (welfareIssue) return { ...describeExhibitPlacement(before, null, welfareIssue), welfare };

    const dinosaurs = park.dinosaurs.map((other) =>
      other.id === dinosaurId ? projectedExhibitDinosaur(other, park, tile, at) : other,
    );
    const after = admissionAtTile({ ...park, buildings, dinosaurs }, at, tile);
    return {
      ...describeExhibitPlacement(before, after),
      exhibit: projectExhibitCrowd(before, after, building.id, at),
      welfare,
    };
  }

  /**
   * 유저의 건물 목록 조회
   */
  async getByUserId(userId: string) {
    const park = await this.prisma.park.findUnique({
      where: { userId },
      include: { technologyResearch: admissionResearch },
    });

    if (!park) {
      throw new NotFoundException('파크를 찾을 수 없습니다.');
    }

    const buildings = await this.prisma.building.findMany({
      where: { parkId: park.id },
      orderBy: { createdAt: 'desc' },
    });

    return buildings.map((building: Building) => this.enrichBuildingData(building, park));
  }

  /**
   * 건물 상세 조회
   */
  async getById(id: string, userId?: string) {
    const building = await this.prisma.building.findUnique({
      where: { id },
      include: {
        park: {
          select: BUILDING_PARK_DETAILS,
        },
      },
    });

    if (!building) {
      throw new NotFoundException('건물을 찾을 수 없습니다.');
    }

    if (userId && building.park.userId !== userId) {
      throw new ForbiddenException('이 건물에 접근할 권한이 없습니다.');
    }

    return this.enrichBuildingData(building, building.park);
  }

  /**
   * 건물 건설
   */
  async construct(
    userId: string,
    typeId: string,
    positionX: number,
    positionY: number,
    isMirrored?: boolean,
    reserve?: boolean,
  ) {
    const type = getBuildingById(typeId);
    if (!type) throw new BadRequestException('알 수 없는 시설입니다.');
    if (typeId === PARK_DINOSAUR_RIDES.buildingTypeId)
      throw new BadRequestException('탑승 체험 메뉴에서 공룡을 고른 뒤 체험관을 지어주세요.');
    const facility = getResearchFacilityUpgrade(typeId, 1);
    const freeVault = typeId === GOLD_VAULT_ID && facility?.durationSeconds === 0;
    if (typeId === PARK_ADMISSION.entranceTypeId && isMirrored !== undefined)
      throw new BadRequestException('입구 방향은 파크 편집에서 변경해주세요.');
    return this.prisma.$transaction(async (tx) => {
      const { settledAt, recoveryOpening } = await this.operations.settleInTransaction(tx, userId);
      if (!isRestorationBuilding(typeId)) assertNormalParkOperation({ recoveryOpening });
      const park = await tx.park.findUnique({
        where: { userId },
        include: { buildings: true, dinosaurs: true, technologyResearch: admissionResearch },
      });
      if (!park) throw new NotFoundException('파크를 찾을 수 없습니다.');
      if (park.level < type.unlockCondition.parkLevel)
        throw new BadRequestException(
          `파크 Lv.${type.unlockCondition.parkLevel}부터 지을 수 있어요.`,
        );
      const research = type.unlockCondition.research;
      if (
        research &&
        !(await tx.parkTechnologyResearch.findFirst({
          where: {
            parkId: park.id,
            technologyId: research.technologyId,
            level: { gte: research.level },
            completesAt: { lte: settledAt },
          },
          select: { level: true },
        }))
      )
        throw new BadRequestException(constructionResearchIssue(research));
      if (
        typeId === ICE_CREAM_STALL_ID &&
        park.buildings.some((building) => building.typeId === typeId)
      )
        throw new BadRequestException('아이스크림 가게는 파크에 한 곳만 운영할 수 있어요.');
      if (
        typeId === PARK_ADMISSION.entranceTypeId &&
        park.buildings.some((building) => building.typeId === typeId)
      )
        throw new BadRequestException('정문은 한 곳만 지을 수 있어요.');
      const claimedFirstHero = type.unlockCondition.requiresFirstHero
        ? await hasClaimedFirstHero(tx, park.id)
        : undefined;
      if (claimedFirstHero === false)
        throw new BadRequestException('첫 스테고케라톱스를 수령한 뒤 지을 수 있어요.');
      if (typeId === PARK_RESORT.buildingTypeId) {
        if (harborSnapshot(park.harborService, park.level, settledAt.getTime()).level !== 3)
          throw new BadRequestException('선착장 Lv.3 강화를 완료하면 지을 수 있어요.');
        if (park.buildings.some((building) => building.typeId === typeId))
          throw new BadRequestException('소형 리조트는 파크에 한 곳만 지을 수 있어요.');
      }
      const levels = researchAt(park.technologyResearch, settledAt.getTime());
      if (facility && park.buildings.some((building) => building.typeId === typeId))
        throw new BadRequestException('이 시설은 파크에 하나만 배치할 수 있어요.');
      if (
        typeId === PARK_ADMISSION.platformTypeId &&
        !canAddViewingPlatform(levels, park.buildings.filter((b) => b.typeId === typeId).length)
      )
        throw new BadRequestException(
          '관람시설 설계를 연구하면 관람대를 최대 4곳까지 지을 수 있어요.',
        );
      if (typeId === FEED_FACTORY_TYPE_ID) {
        const limit = getFeedFactoryLimit(park.level);
        if (park.buildings.filter((b) => b.typeId === typeId).length >= limit) {
          const next = FEED_FACTORY_UNLOCK_LEVELS[limit];
          throw new BadRequestException(
            next
              ? `파크 Lv.${next}부터 사료 공장을 ${limit + 1}곳까지 지을 수 있어요.`
              : `사료 공장은 파크에 최대 ${limit}곳까지 지을 수 있어요.`,
          );
        }
      } else if (
        getEarlyProductionRecipe(typeId) &&
        park.buildings.some((building) => building.typeId === typeId)
      )
        throw new BadRequestException(
          '이 생산 시설은 이미 준비돼 있어요. 기존 시설에서 생산을 시작해주세요.',
        );
      const startsAt =
        freeVault && !reserve
          ? settledAt
          : await scheduleMiraConstruction(tx, park, typeId, settledAt, reserve, claimedFirstHero);
      if (!this.operations.positionFree(park, null, positionX, positionY, typeId))
        throw new BadRequestException(
          '파크 안에서 다른 시설·공룡과 겹치지 않는 칸을 선택해주세요.',
        );
      const baseGold = facility?.costs.gold ?? type.baseCost ?? type.unlockCondition.cost.gold;
      const {
        gold: cost,
        seconds: baseSeconds,
        materials,
      } = applyConstructionResearch(
        levels,
        calculateMiraBuildingGold(typeId, park.leaderId, baseGold),
        facility?.durationSeconds ?? type.constructionTime ?? 60,
        facility ? researchFacilityMaterials(facility) : type.unlockCondition.cost.materials,
      );
      const builder = support(
        (await tx.userGreatFigure?.findMany?.({ where: { userId } })) ?? [],
        'build',
      );
      const buildSeconds = calculateMiraBuildingSeconds(
        typeId,
        park,
        baseSeconds,
        facility?.minimumDurationSeconds,
      );
      const seconds = shortened(buildSeconds, builder, facility?.minimumDurationSeconds);
      const completesAt = freeVault ? null : new Date(startsAt.getTime() + seconds * 1000);
      const now = settledAt.getTime();
      const proposed = {
        id: 'construction-placement-preview',
        habitatTiles: null,
        habitatEnrichment: null,
        parkId: park.id,
        typeId,
        level: 1,
        positionX,
        positionY,
        entranceSide: null,
        isMirrored: false,
        status: BuildingStatus.ACTIVE,
        assignedGreatFigureId: null,
        recoveryLoanGold: 0,
        completesAt: null,
        createdAt: settledAt,
        updatedAt: settledAt,
      };
      const preview = { ...park, buildings: [...park.buildings, proposed] };
      const tile = { x: positionX, y: positionY };
      if (typeId === PARK_ADMISSION.platformTypeId) {
        const after = admissionAtTile(preview, now, tile);
        // A remote park may start with a platform, then build its first high-security habitat.
        if (
          (!after.canOpen && !after.isBranch) ||
          !after.connectedPlatformIds.includes(proposed.id)
        )
          throw new BadRequestException('입구와 서식지에 방문객 길이 이어지는 곳에 지어주세요.');
      }
      if (getEarlyProductionRecipe(typeId) || facility || materials || research) {
        const before = admissionAtTile(park, now, tile);
        if (requiresExhibitionRoute(typeId)) this.assertExhibitionRoute(preview, proposed.id, now);
        if (before.canOpen && !admissionAtTile(preview, now, tile).canOpen)
          throw new BadRequestException('방문객 길을 막지 않는 위치에 시설을 놓아주세요.');
      }
      const localStock =
        materials && Object.keys(materials).length > 0
          ? await this.resources.consumeMaterials(tx, park.id, materials)
          : 0;
      let walletSpent = cost;
      let loanSpent = 0;
      if (!freeVault) {
        const debit = await tx.currency.updateMany({
          where: { userId, gold: { gte: cost } },
          data: { gold: { decrement: cost } },
        });
        if (!debit.count) {
          if (!recoveryOpening) throw new BadRequestException('골드가 부족합니다.');
          if (
            type.category === BuildingCategory.DINOSAUR &&
            !admissionSnapshot(preview, now).connectedHabitatIds.includes(proposed.id)
          )
            throw new BadRequestException(
              '복구할 서식지는 정문과 관람길이 이어지는 곳에 지어주세요.',
            );
          ({ walletSpent, loanSpent } = await payRecoveryPurchase(
            tx,
            userId,
            settledAt,
            { kind: 'building', id: typeId },
            cost,
          ));
        }
      }
      const building = await tx.building.create({
        data: {
          parkId: park.id,
          typeId,
          positionX,
          positionY,
          isMirrored: isMirrored ?? false,
          status: freeVault ? BuildingStatus.ACTIVE : BuildingStatus.CONSTRUCTING,
          completesAt,
          ...(loanSpent > 0 && { recoveryLoanGold: loanSpent }),
        },
      });
      if (completesAt && seconds < buildSeconds)
        await scheduleSupport(tx, userId, builder, 'build:' + building.id, completesAt);
      if (park.level >= 20 && localStock >= 20)
        await markLocalBuild(tx, park.id, building.id, typeId, 1);
      if (freeVault) {
        await recordParkActions(tx, park, [
          { kind: 'facility', building: building.id, type: typeId, rank: 1, upgrade: false },
        ]);
      }
      if (!freeVault) {
        const currency = await tx.currency.findUniqueOrThrow({ where: { userId } });
        await tx.transaction.create({
          data: {
            ...(facility || typeId === FEED_FACTORY_TYPE_ID || typeId === AVIARY_ID
              ? { id: researchFacilityReceiptId(building.id, 1) }
              : cost !== baseGold
                ? { id: miraBuildingReceiptId(building.id, 1) }
                : ORIGINAL_CONSTRUCTION_GOLD[typeId] !== undefined
                  ? { id: initialConstructionReceiptId(building.id) }
                  : {}),
            userId,
            type: 'SPEND',
            currencyType: 'gold',
            amount: -walletSpent,
            reason: `시설 건설: ${type.nameKo}`,
            balanceAfter: currency.gold,
          },
        });
      }
      const queue = await saveMiraConstruction(tx, park.id, building.id, settledAt, startsAt);
      return {
        ...this.enrichBuildingData(building, { ...park, miraConstructionQueue: queue }),
        goldSpent: walletSpent,
        ...(loanSpent > 0 && { loanSpent }),
        constructionTime: seconds,
        completesAt,
      };
    });
  }

  /**
   * 건설/업그레이드 완료 체크
   */
  async checkCompletion(buildingId: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId);
      const building = await tx.building.findUnique({
        where: { id: buildingId },
        include: { park: { select: BUILDING_PARK_DETAILS } },
      });
      if (!building) throw new NotFoundException('건물을 찾을 수 없습니다.');
      if (building.park.userId !== userId)
        throw new ForbiddenException('이 건물에 접근할 권한이 없습니다.');
      return {
        completed: building.status === BuildingStatus.ACTIVE,
        building: this.enrichBuildingData(building, building.park),
        remainingSeconds: building.completesAt
          ? Math.max(0, Math.ceil((building.completesAt.getTime() - Date.now()) / 1000))
          : 0,
      };
    });
  }

  /**
   * 건물 즉시 완료 (다이아 사용)
   */
  async instantComplete(buildingId: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.operations.settleInTransaction(
        tx,
        userId,
        false,
        undefined,
        { buildingId },
      );
      const building = await tx.building.findUnique({
        where: { id: buildingId },
        include: { park: { select: { ...BUILDING_PARK_DETAILS, researchReservation: true } } },
      });
      if (!building) throw new NotFoundException('건물을 찾을 수 없습니다.');
      if (building.park.userId !== userId)
        throw new ForbiddenException('이 건물에 접근할 권한이 없습니다.');
      if (building.status === BuildingStatus.ACTIVE)
        return this.enrichBuildingData(building, building.park);
      if (
        miraConstructionStartsAt(
          building.park.miraConstructionQueue,
          buildingId,
          settledAt.getTime(),
        )
      )
        throw new BadRequestException('예약한 공사가 시작되면 즉시 완료할 수 있어요.');
      if (
        building.status === BuildingStatus.UPGRADING &&
        (getResearchFacilityUpgrade(building.typeId, building.level)?.minimumDurationSeconds ??
          exhibitFacilityPlan(building.typeId, building.level)?.minimumDurationSeconds ??
          (building.typeId === FEED_FACTORY_TYPE_ID
            ? getFeedFactoryUpgrade(building.level)?.minimumDurationSeconds
            : undefined) ??
          0) > 0
      )
        throw new BadRequestException('이 강화는 공사 시간이 지나면 완공돼요.');
      if (
        building.typeId === PARK_ADMISSION.platformTypeId &&
        building.status === BuildingStatus.UPGRADING &&
        getViewingPlatformUpgrade(building.level)?.materials.metal
      )
        throw new BadRequestException('관람대 Lv.3 이상은 공사 시간이 지나면 완공돼요.');
      const debit = await tx.currency.updateMany({
        where: { userId, diamond: { gte: 10 } },
        data: { diamond: { decrement: 10 } },
      });
      if (!debit.count) throw new BadRequestException('다이아가 부족합니다.');
      const updated = await tx.building.update({
        where: { id: buildingId },
        data: { status: BuildingStatus.ACTIVE, completesAt: null },
      });
      if (
        passiveProductionMaterial(building.typeId) &&
        building.status === BuildingStatus.CONSTRUCTING
      )
        await initializePassiveProduction(tx, building.id, settledAt);
      else if (
        building.typeId === FEED_FACTORY_TYPE_ID &&
        building.status === BuildingStatus.UPGRADING
      )
        await checkpointFeedUpgrade(tx, building, settledAt);
      await expediteReservedResearch(tx, building.park, userId, buildingId, settledAt);
      await releaseMiraConstruction(tx, building.park, building, settledAt);
      await recordParkActions(tx, building.park, [
        {
          kind: 'facility',
          building: building.id,
          type: building.typeId,
          rank: building.level,
          upgrade: building.status === BuildingStatus.UPGRADING,
        },
      ]);
      const advanced = miraFollowup(building.park.miraConstructionQueue)?.buildingId === buildingId;
      return {
        ...this.enrichBuildingData(
          advanced ? await tx.building.findUniqueOrThrow({ where: { id: buildingId } }) : updated,
          {
            ...building.park,
            miraConstructionQueue: advanced ? null : building.park.miraConstructionQueue,
          },
        ),
        diamondSpent: 10,
      };
    });
  }

  /**
   * 건물 업그레이드
   */
  async upgrade(
    buildingId: string,
    userId: string,
    targetLevel?: number,
    reserve?: boolean,
    research?: TechnologyPrerequisite,
  ) {
    if (research && !targetLevel)
      throw new BadRequestException('예약할 연구소의 강화 단계를 확인해주세요.');
    return this.prisma.$transaction(async (tx) => {
      const { settledAt, recoveryOpening } = await this.operations.settleInTransaction(
        tx,
        userId,
        false,
        undefined,
        { buildingId },
      );
      const building = await tx.building.findUnique({
        where: { id: buildingId },
        include: { park: { include: { buildings: true, technologyResearch: admissionResearch } } },
      });
      if (!building) throw new NotFoundException('건물을 찾을 수 없습니다.');
      if (building.park.userId !== userId)
        throw new ForbiddenException('이 건물에 접근할 권한이 없습니다.');
      const nextLevel = building.level + 1;
      if (targetLevel !== undefined) {
        if (targetLevel <= building.level)
          return { ...this.enrichBuildingData(building, building.park), goldSpent: 0 };
        if (targetLevel !== nextLevel)
          throw new BadRequestException('현재 시설의 다음 레벨을 확인해주세요.');
      }
      if (!isRestorationBuilding(building.typeId)) assertNormalParkOperation({ recoveryOpening });
      const queued = miraFollowup(building.park.miraConstructionQueue);
      if (reserve && queued?.buildingId === buildingId && queued.chainLevel === targetLevel)
        return { ...this.enrichBuildingData(building, building.park), goldSpent: 0 };
      const chaining =
        reserve &&
        !research &&
        targetLevel === nextLevel &&
        building.park.leaderId === 'mira' &&
        building.park.level >= PARK_LEADER_BENEFITS.miraChainLevel &&
        isMiraBuildingEligible(building.typeId) &&
        (building.status === 'UPGRADING' || building.status === 'CONSTRUCTING') &&
        building.completesAt &&
        building.completesAt > settledAt;
      if (
        chaining &&
        pendingMiraConstruction(building.park.miraConstructionQueue, settledAt.getTime())
      )
        throw new BadRequestException('예정된 공사가 시작되면 다음 공사를 예약할 수 있어요.');
      if (!chaining && building.status !== BuildingStatus.ACTIVE)
        throw new BadRequestException('완공된 시설을 선택해주세요.');
      const type = getBuildingById(building.typeId);
      const maximumLevel = type?.maxLevel ?? MAX_BUILDING_LEVEL;
      if (building.level >= maximumLevel)
        throw new BadRequestException('현재 준비된 최대 레벨입니다.');
      const isPlatform = building.typeId === PARK_ADMISSION.platformTypeId;
      const platformUpgrade = isPlatform ? getViewingPlatformUpgrade(nextLevel) : undefined;
      const exhibitPlan = exhibitFacilityPlan(building.typeId, nextLevel);
      const securityUpgrade = building.typeId === SECURITY_CENTER_TYPE_ID && nextLevel === 2;
      const entranceUpgrade =
        building.typeId === PARK_ADMISSION.entranceTypeId
          ? getParkEntranceUpgrade(nextLevel)
          : undefined;
      if (entranceUpgrade && building.park.level < entranceUpgrade.parkLevel)
        throw new BadRequestException(`파크 Lv.${entranceUpgrade.parkLevel}부터 강화할 수 있어요.`);
      const feedUpgrade =
        building.typeId === FEED_FACTORY_TYPE_ID ? getFeedFactoryUpgrade(nextLevel) : undefined;
      const configuredUpgrade = platformUpgrade ?? exhibitPlan ?? entranceUpgrade ?? feedUpgrade;
      const facility = getResearchFacilityUpgrade(building.typeId, nextLevel);
      const claimedFirstHero =
        platformUpgrade?.materials.metal ||
        feedUpgrade?.materials.metal ||
        facility?.afterFirstHero ||
        exhibitPlan?.afterFirstHero
          ? await hasClaimedFirstHero(tx, building.parkId)
          : undefined;
      if (feedUpgrade?.materials.metal && !claimedFirstHero)
        throw new BadRequestException('첫 스테고케라톱스를 수령하세요.');
      if (exhibitPlan) {
        if (exhibitPlan.afterFirstHero && !claimedFirstHero)
          throw new BadRequestException('첫 스테고케라톱스를 수령하세요.');
        const required = exhibitFacilityRequirement(nextLevel);
        const levels = researchAt(building.park.technologyResearch, settledAt.getTime());
        if ((levels.get('ops-engineering') ?? 0) < required)
          throw new BadRequestException('시설 고도화 Lv.' + required + ' 연구를 먼저 완료하세요.');
      }
      const minimumSeconds =
        facility?.minimumDurationSeconds ??
        exhibitPlan?.minimumDurationSeconds ??
        feedUpgrade?.minimumDurationSeconds;
      if (platformUpgrade) {
        const block = getViewingPlatformProgressBlock(
          building.park.level,
          Boolean(claimedFirstHero),
          platformUpgrade,
        );
        if (block) throw new BadRequestException(block);
      }
      if (facility) {
        const now = new Date();
        const research = facility.prerequisite
          ? await tx.parkTechnologyResearch.findMany({
              where: { parkId: building.parkId, technologyId: facility.prerequisite.technologyId },
              select: { technologyId: true, level: true, completesAt: true },
            })
          : [];
        const block = researchFacilityBlock(
          facility,
          building.park.level,
          Boolean(claimedFirstHero),
          completedTechnologyLevels(research, now),
        );
        if (block) throw new BadRequestException(block);
      }
      const startsAt = chaining
        ? building.completesAt!
        : await scheduleMiraConstruction(
            tx,
            building.park,
            building.typeId,
            settledAt,
            reserve,
            claimedFirstHero,
          );
      const genericUpgrade = getGenericBuildingUpgradeQuote(building.typeId, nextLevel);
      const baseGold = facility?.costs.gold ?? configuredUpgrade?.gold ?? genericUpgrade.gold;
      const {
        gold: upgradeCost,
        seconds: baseUpgradeTime,
        materials,
      } = applyConstructionResearch(
        researchAt(building.park.technologyResearch, settledAt.getTime()),
        calculateMiraBuildingGold(building.typeId, building.park.leaderId, baseGold),
        facility?.durationSeconds ?? configuredUpgrade?.seconds ?? genericUpgrade.seconds,
        facility
          ? researchFacilityMaterials(facility)
          : feedUpgrade
            ? Object.fromEntries(
                Object.entries(feedUpgrade.materials).filter(([, amount]) => amount > 0),
              )
            : configuredUpgrade?.materials,
        minimumSeconds,
      );
      const localStock = materials
        ? await this.resources.consumeMaterials(tx, building.park.id, materials)
        : 0;
      if (building.park.level >= 20 && localStock >= 20)
        await markLocalBuild(
          tx,
          building.park.id,
          building.id,
          building.typeId,
          building.level + 1,
        );
      const debit = await tx.currency.updateMany({
        where: { userId, gold: { gte: upgradeCost } },
        data: { gold: { decrement: upgradeCost } },
      });
      if (!debit.count) throw new BadRequestException('골드가 부족합니다.');
      const builder = support(
        (await tx.userGreatFigure?.findMany?.({ where: { userId } })) ?? [],
        'build',
      );
      const miraSeconds = calculateMiraBuildingSeconds(
        building.typeId,
        building.park,
        baseUpgradeTime,
        minimumSeconds,
      );
      const upgradeTime = shortened(miraSeconds, builder, minimumSeconds);
      const completesAt = new Date(startsAt.getTime() + upgradeTime * 1000);
      if (upgradeTime < miraSeconds)
        await scheduleSupport(
          tx,
          userId,
          builder,
          'upgrade:' + buildingId + ':' + nextLevel,
          completesAt,
        );
      const updated = chaining
        ? building
        : await tx.building.update({
            where: { id: buildingId },
            data: { status: BuildingStatus.UPGRADING, level: { increment: 1 }, completesAt },
          });
      const currency = await tx.currency.findUniqueOrThrow({ where: { userId } });
      await tx.transaction.create({
        data: {
          ...(facility || feedUpgrade || (exhibitPlan && !securityUpgrade)
            ? { id: researchFacilityReceiptId(buildingId, nextLevel) }
            : securityUpgrade
              ? { id: securityCenterUpgradeReceiptId(buildingId) }
              : upgradeCost !== baseGold
                ? { id: miraBuildingReceiptId(buildingId, nextLevel) }
                : {}),
          userId,
          type: 'SPEND',
          currencyType: 'gold',
          amount: -upgradeCost,
          reason: `시설 확장: ${type?.nameKo ?? building.typeId}`,
          balanceAfter: currency.gold,
        },
      });
      if (research) {
        const world = await readResearch(tx, userId, settledAt);
        await reserveResearch(tx, this.resources, world, updated, completesAt, research);
      }
      const queue = await saveMiraConstruction(
        tx,
        building.parkId,
        buildingId,
        settledAt,
        startsAt,
        chaining ? { chainLevel: nextLevel, durationSeconds: upgradeTime } : undefined,
      );
      return {
        ...this.enrichBuildingData(updated, { ...building.park, miraConstructionQueue: queue }),
        goldSpent: upgradeCost,
        upgradeTime,
        completesAt: chaining ? building.completesAt : completesAt,
      };
    });
  }

  /**
   * 위인 배치
   */
  async assignGreatFigure(buildingId: string, userId: string, greatFigureId: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId);
      await changeSupport(tx, userId, { buildingId, figureId: greatFigureId }, true);
    });
    return this.getById(buildingId, userId);
  }
  async unassignGreatFigure(buildingId: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId);
      await changeSupport(tx, userId, { buildingId }, false);
    });
    return this.getById(buildingId, userId);
  }

  async move(
    buildingId: string,
    userId: string,
    positionX: number,
    positionY: number,
    isMirrored?: boolean,
  ) {
    const owned = await this.getById(buildingId, userId);
    if (owned.typeId === PARK_ADMISSION.entranceTypeId) {
      if (isMirrored !== undefined)
        throw new BadRequestException('입구 방향은 파크 편집에서 변경해주세요.');
      await this.operations.moveEntrance(userId, positionX, positionY);
      return this.getById(buildingId, userId);
    }
    return this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId, false, undefined, { buildingId });
      const park = await tx.park.findUnique({
        where: { userId },
        include: { buildings: true, dinosaurs: true },
      });
      if (!park) throw new NotFoundException('파크를 찾을 수 없습니다.');
      const building = park.buildings.find((b) => b.id === buildingId);
      if (!building) throw new ForbiddenException('이 건물에 접근할 권한이 없습니다.');
      if (
        isMirrored !== undefined &&
        building.positionX === positionX &&
        building.positionY === positionY
      ) {
        const updated = await tx.building.update({
          where: { id: buildingId },
          data: { isMirrored },
        });
        return this.enrichBuildingData(updated, park);
      }
      if (
        (building.typeId === FIRST_HYBRID_HABITAT_ID ||
          building.typeId === AVIARY_ID ||
          building.typeId === MARINE_AQUARIUM_TYPE_ID ||
          buildingExtraTiles(building).length > 0) &&
        park.dinosaurs.some(
          (dinosaur) =>
            dinosaur.isInPark &&
            contains(building, { x: dinosaur.positionX, y: dinosaur.positionY }),
        )
      )
        throw new BadRequestException('서식지에 있는 공룡을 먼저 배치 대기로 옮겨주세요.');
      if (!this.operations.positionFree(park, buildingId, positionX, positionY))
        throw new BadRequestException('다른 시설·공룡과 겹치지 않는 파크 안의 칸을 선택해주세요.');
      if (requiresExhibitionRoute(building.typeId)) {
        const preview = park.buildings.map((candidate) =>
          candidate.id === buildingId
            ? { ...candidate, positionX, positionY, status: BuildingStatus.ACTIVE }
            : candidate,
        );
        this.assertExhibitionRoute({ ...park, buildings: preview }, buildingId, Date.now());
      }
      if (hasFigureRoadOrnament(park.buildings)) await syncFigureQualifications(tx, userId);
      const updated = await tx.building.update({
        where: { id: buildingId },
        data: { positionX, positionY, ...(isMirrored === undefined ? {} : { isMirrored }) },
      });
      if (
        habitatCanExpand(building.typeId) &&
        (positionX !== building.positionX || positionY !== building.positionY)
      ) {
        const state = readHabitatExpansion(park.habitatExpansion);
        await tx.park.update({
          where: { id: park.id },
          data: { habitatExpansion: { ...state, revision: state.revision + 1 } },
        });
      }
      return this.enrichBuildingData(updated, park);
    });
  }

  /**
   * 건물 철거
   */
  async demolish(buildingId: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.operations.settleInTransaction(
        tx,
        userId,
        false,
        undefined,
        {
          buildingId,
        },
      );
      const building = await tx.building.findUnique({
        where: { id: buildingId },
        include: {
          park: {
            select: { ...BUILDING_PARK_DETAILS, resortService: true, researchReservation: true },
          },
        },
      });
      if (!building) throw new NotFoundException('건물을 찾을 수 없습니다.');
      if (building.park.userId !== userId)
        throw new ForbiddenException('이 건물에 접근할 권한이 없습니다.');
      if (miraFollowup(building.park.miraConstructionQueue)?.buildingId === building.id)
        throw new BadRequestException('예약한 연속 강화가 시작된 뒤에 철거할 수 있어요.');
      if (reservedLab(building.park.researchReservation) === buildingId)
        throw new BadRequestException('연구 예약을 먼저 해제해주세요.');
      if ([PARK_ADMISSION.entranceTypeId, 'habitat-grassland'].includes(building.typeId))
        throw new BadRequestException(
          '기본 입구와 초원은 철거할 수 없어요. 무료 이동을 이용해주세요.',
        );
      if (building.typeId === GOLD_VAULT_ID)
        throw new BadRequestException('파크 금고는 무료 이동으로 위치를 바꿀 수 있어요.');
      const at = settledAt.getTime();
      if (
        building.typeId === PARK_RESORT.buildingTypeId &&
        resortHasGuests(building.park.resortService, at)
      )
        throw new BadRequestException('파크를 휴장하고 투숙객이 체크아웃한 뒤 철거해주세요.');
      if (building.typeId === SECURITY_CENTER_TYPE_ID && activeAt(building, at)) {
        const park = await tx.park.findUniqueOrThrow({
          where: { id: building.parkId },
          select: { buildings: true, dinosaurs: true, safariLayout: true },
        });
        const remaining = parkSecurity(
          park.buildings.filter((other) => other.id !== buildingId),
          at,
        );
        if (parkExhibitRiskPoints(park, at) > (remaining?.riskCapacity ?? 0))
          throw new BadRequestException('위험 공룡을 먼저 배치 대기로 옮겨주세요.');
      }
      if (
        getEarlyProductionRecipe(building.typeId) &&
        (await tx.productionJob.findUnique({ where: { activeSlot: building.id } }))
      )
        throw new BadRequestException('생산품을 먼저 수령한 뒤 시설을 철거해주세요.');
      if (
        building.typeId === FIRST_HYBRID_HABITAT_ID ||
        building.typeId === AVIARY_ID ||
        building.typeId === MARINE_AQUARIUM_TYPE_ID ||
        buildingExtraTiles(building).length > 0
      ) {
        const dinosaurs = await tx.dinosaur.findMany({
          where: { parkId: building.parkId, isInPark: true },
        });
        if (
          dinosaurs.some((dinosaur) =>
            contains(building, { x: dinosaur.positionX, y: dinosaur.positionY }),
          )
        )
          throw new BadRequestException('서식지에 있는 공룡을 먼저 배치 대기로 옮겨주세요.');
      }
      const synthesis = await tx.firstSynthesisJob.findFirst({
        where: { parkId: building.parkId, labId: building.id, claimedAt: null },
        select: { parkId: true },
      });
      if (synthesis) throw new BadRequestException('합성 결과를 수령한 뒤 연구소를 철거해주세요.');
      if (building.assignedGreatFigureId) await changeSupport(tx, userId, { buildingId }, false);
      // Older security centers used the generic price. Use the actual receipt for newer ones.
      const securityUpgradeReceipt =
        building.typeId === SECURITY_CENTER_TYPE_ID &&
        building.level >= SECURITY_CENTER_LEVEL_TWO_UPGRADE.targetLevel
          ? await tx.transaction.findUnique({
              where: { id: securityCenterUpgradeReceiptId(buildingId), userId },
              select: { amount: true },
            })
          : null;
      const facilityReceipts =
        building.typeId === FEED_FACTORY_TYPE_ID ||
        getResearchFacilityUpgrade(building.typeId, 1) ||
        building.typeId === AVIARY_ID ||
        building.typeId === MARINE_AQUARIUM_TYPE_ID ||
        (building.typeId === SECURITY_CENTER_TYPE_ID && building.level >= 3)
          ? await tx.transaction.findMany({
              where: {
                userId,
                id: {
                  in: Array.from({ length: building.level }, (_, index) =>
                    researchFacilityReceiptId(buildingId, index + 1),
                  ),
                },
              },
              select: { id: true, amount: true },
            })
          : [];
      const facilityPaid = new Map(facilityReceipts.map(({ id, amount }) => [id, -amount]));
      const miraReceipts =
        building.park.leaderId === 'mira' && isMiraBuildingEligible(building.typeId)
          ? await tx.transaction.findMany({
              where: {
                userId,
                id: {
                  in: Array.from({ length: building.level }, (_, index) =>
                    miraBuildingReceiptId(buildingId, index + 1),
                  ),
                },
              },
              select: { id: true, amount: true },
            })
          : [];
      const miraPaid = new Map(miraReceipts.map(({ id, amount }) => [id, -amount]));
      const financedConstruction = building.recoveryLoanGold ?? 0;
      const originalPrice = ORIGINAL_CONSTRUCTION_GOLD[building.typeId];
      const initialReceipt =
        originalPrice === undefined
          ? null
          : await tx.transaction.findUnique({
              where: { id: initialConstructionReceiptId(buildingId), userId },
              select: { amount: true },
            });
      const initialInvestment = initialReceipt
        ? -initialReceipt.amount + financedConstruction
        : originalPrice;
      for (const [receipts, id] of [
        [facilityPaid, researchFacilityReceiptId(buildingId, 1)],
        [miraPaid, miraBuildingReceiptId(buildingId, 1)],
      ] as const) {
        const walletPaid = receipts.get(id);
        if (walletPaid !== undefined && financedConstruction)
          receipts.set(id, walletPaid + financedConstruction);
      }
      const rideReceipt =
        building.typeId === PARK_DINOSAUR_RIDES.buildingTypeId
          ? await tx.transaction.findUnique({
              where: { id: rideBuildingReceiptId(buildingId), userId },
              select: { amount: true },
            })
          : null;
      let invested = 0;
      for (let level = 1; level <= building.level; level++) {
        const stepPrice =
          building.typeId === PARK_ADMISSION.platformTypeId
            ? getViewingPlatformUpgrade(level)?.gold
            : securityUpgradeReceipt && level === SECURITY_CENTER_LEVEL_TWO_UPGRADE.targetLevel
              ? -securityUpgradeReceipt.amount
              : facilityPaid.get(researchFacilityReceiptId(buildingId, level));
        invested +=
          miraPaid.get(miraBuildingReceiptId(buildingId, level)) ??
          (rideReceipt && level === 1 ? -rideReceipt.amount : undefined) ??
          (level === 1 ? initialInvestment : undefined) ??
          stepPrice ??
          // Before the level table, unreceipted feed upgrades used the generic 1.5x price.
          (building.typeId === FEED_FACTORY_TYPE_ID && level >= 2 && level <= 20
            ? Math.floor(4000 * Math.pow(1.5, level - 1))
            : undefined) ??
          getGenericBuildingUpgradeQuote(building.typeId, level).gold;
      }
      const refund = Math.floor(Math.max(0, invested - financedConstruction) * 0.5);
      const loanCredit = Math.floor(invested * 0.5) - refund;
      const readyLevelFlag =
        building.typeId === PARK_ADMISSION.platformTypeId &&
        growthFacilityHasCompletedLevel(building, PARK_LEVEL_SEVEN_GROWTH.platformLevel)
          ? PARK_LEVEL_SEVEN_GROWTH.completedPlatformFlagId
          : building.typeId === SECURITY_CENTER_TYPE_ID &&
              growthFacilityHasCompletedLevel(
                building,
                SECURITY_CENTER_LEVEL_TWO_UPGRADE.targetLevel,
              )
            ? PARK_LEVEL_EIGHT_GROWTH.completedSecurityCenterFlagId
            : null;
      if (readyLevelFlag) {
        await tx.storyFlag.createMany({
          data: { userId, flagId: readyLevelFlag, value: true },
          skipDuplicates: true,
        });
      }
      await retainDemolishedGrowthFacility(tx, userId, building);
      await retainDemolishedConstructionGp(tx, userId, building, settledAt);
      if (completedFigureBuildingLevel(building, settledAt) > 0) {
        await recordFigureActivities(tx, userId, [
          { key: FIGURE_ACTIVITY.builtFacility, subjectId: building.id },
        ]);
        await syncFigureQualifications(tx, userId);
      }
      await tx.building.delete({ where: { id: buildingId } });
      await releaseMiraConstruction(tx, building.park, building, settledAt);
      if (loanCredit > 0) await applyRecoveryLoanCredit(tx, building.parkId, loanCredit);
      await tx.currency.update({ where: { userId }, data: { gold: { increment: refund } } });
      return { demolished: true, goldRefund: refund };
    });
  }

  /**
   * 건물 보너스 계산
   */
  async calculateBonus(buildingId: string) {
    const building = await this.prisma.building.findUnique({
      where: { id: buildingId },
    });

    if (!building) {
      throw new NotFoundException('건물을 찾을 수 없습니다.');
    }

    // game-data에서 건물 보너스 정보 가져오기
    const buildingData = getBuildingById(building.typeId);
    const baseBonus = buildingData?.baseBonus || 5;

    const bonus = calculateBuildingBonus(baseBonus, building.level);
    const member = building.assignedGreatFigureId
      ? await this.prisma.userGreatFigure.findFirst({ where: { assignedBuildingId: building.id } })
      : null;
    return {
      support: member ? profileAt(member) : null,
      buildingId,
      typeId: building.typeId,
      level: building.level,
      baseBonus,
      totalBonus: Math.floor(bonus),
      hasGreatFigure: !!building.assignedGreatFigureId,
    };
  }

  /**
   * 건물 데이터 보강 (추가 정보 계산)
   */
  private enrichBuildingData(
    building: Building,
    park?: {
      leaderId: string | null;
      miraConstructionQueue: Prisma.JsonValue;
      technologyResearch?: ResearchHistory;
    },
  ) {
    // game-data에서 건물 정보 가져오기
    const buildingData = getBuildingById(building.typeId);
    const baseBonus = buildingData?.baseBonus || 5;

    const maximumLevel = buildingData?.maxLevel ?? MAX_BUILDING_LEVEL;
    const nextLevel = building.level + 1;
    const nextLevelCost =
      building.level < maximumLevel
        ? building.typeId === PARK_ADMISSION.platformTypeId
          ? (getViewingPlatformUpgrade(nextLevel)?.gold ?? null)
          : (getResearchFacilityUpgrade(building.typeId, nextLevel)?.costs.gold ??
            exhibitFacilityPlan(building.typeId, nextLevel)?.gold ??
            getGenericBuildingUpgradeQuote(building.typeId, nextLevel).gold)
        : null;

    const currentBonus = calculateBuildingBonus(baseBonus, building.level);

    return {
      ...building,
      currentBonus: Math.floor(currentBonus),
      reservedUpgradeLevel:
        miraFollowup(park?.miraConstructionQueue)?.buildingId === building.id ? nextLevel : null,
      nextLevelCost:
        nextLevelCost === null
          ? null
          : applyConstructionResearch(
              researchAt(park?.technologyResearch),
              calculateMiraBuildingGold(building.typeId, park?.leaderId, nextLevelCost),
              0,
            ).gold,
      startsAt: miraConstructionStartsAt(park?.miraConstructionQueue, building.id),
      maxLevel: maximumLevel,
      isMaxLevel: building.level >= maximumLevel,
    };
  }
}
