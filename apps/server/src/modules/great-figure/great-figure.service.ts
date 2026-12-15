import { interruptPrevention, readTraining, admissionProgress } from './field-training';
import { getBuildingById } from '@dino-park/game-data';
import { changeSupport } from './support-work';
import { trainingPreview, profileAt, relationships, accepts, XP_STEPS } from './figure-support';
import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import type { Prisma, UserGreatFigure } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { GREAT_FIGURE_DATA, getGreatFigureById } from '@dino-park/game-data';
import {
  CurrencyType,
  GREAT_FIGURE_GP_TRACK_LABELS,
  getGreatFigurePointTrack,
} from '@dino-park/shared';
import { ParkOperationsService } from '../park/park-operations.service';
import {
  allocateLegacyGreatFigurePoints,
  figurePointBalances,
  figurePointField,
  figurePointSelect,
  syncGreatFigurePoints,
} from './great-figure-gp';
import { FIGURE_REQUIREMENT_LABELS, syncFigureQualifications } from './great-figure-qualification';

// 레벨업 경험치 테이블
const LEVEL_EXP_TABLE = XP_STEPS;
const MAX_LEVEL = 10;

@Injectable()
export class GreatFigureService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
  ) {}

  // ================================================================
  // 조회
  // ================================================================

  /**
   * 유저의 모든 위인 조회
   */
  async getByUserId(userId: string) {
    return this.withSettledPark(userId, async (tx, park) => {
      const team = await tx.userGreatFigure.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      });
      const facilities = await tx.building.findMany({
        where: { parkId: park.id, status: 'ACTIVE' },
        orderBy: { createdAt: 'asc' },
      });
      const active = relationships(team);
      const activity = team.some((m) => m.level < 10)
        ? await readTraining(tx, userId, team)
        : undefined;
      return team.map((f) => {
        const owned = this.ownedFigure(f);
        return {
          ...owned,
          admissionProgress:
            activity && f.level < 10 ? admissionProgress(activity, f.figureId) : undefined,
          trainingPreview: trainingPreview(
            team,
            f,
            facilities.find((b) => b.id === f.assignedBuildingId)?.typeId,
          ),
          activeSynergies: active.filter((x) => x.ids.includes(f.figureId)),
          facilities: facilities
            .filter(
              (b) =>
                accepts(f.figureId, b.typeId) &&
                (owned.support.key !== 'stress' || b.habitatEnrichment) &&
                (!b.assignedGreatFigureId || f.assignedBuildingId === b.id),
            )
            .map((b) => ({
              id: b.id,
              name:
                (getBuildingById(b.typeId)?.nameKo ?? b.typeId) +
                ' Lv.' +
                b.level +
                ' (' +
                b.positionX +
                ', ' +
                b.positionY +
                ')',
            })),
        };
      });
    });
  }

  /**
   * 특정 위인 상세 조회
   */
  async getById(userId: string, figureId: string) {
    const userFigure = await this.prisma.userGreatFigure.findUnique({
      where: { userId_figureId: { userId, figureId } },
    });

    if (!userFigure) {
      throw new NotFoundException('보유하지 않은 위인입니다.');
    }

    // 현재 적용 중인 시너지 계산
    const activeSynergies = await this.calculateActiveSynergies(userId, figureId);

    return {
      ...this.ownedFigure(userFigure),
      activeSynergies,
    };
  }

  /**
   * 영입 가능한 위인 목록 조회
   */
  async getAvailableFigures(userId: string) {
    return this.withSettledPark(userId, async (tx, park) => {
      const [wallet, qualified, ownedFigures] = await Promise.all([
        syncGreatFigurePoints(tx, userId, park),
        syncFigureQualifications(tx, userId),
        tx.userGreatFigure.findMany({ where: { userId }, select: { figureId: true } }),
      ]);
      const ownedIds = new Set(ownedFigures.map(({ figureId }) => figureId));
      return GREAT_FIGURE_DATA.map((figure) => {
        const isOwned = ownedIds.has(figure.id);
        const isUnlocked = isOwned || qualified.has(figure.id);
        const pointTrack = getGreatFigurePointTrack(figure.job);
        return {
          ...this.catalogueData(figure.id),
          support: profileAt({ figureId: figure.id, level: 1, assignedBuildingId: null }),
          isOwned,
          isUnlocked,
          pointTrack,
          canRecruit: !isOwned && isUnlocked && wallet.balances[pointTrack] >= figure.recruitCost,
          unlockRequirement: FIGURE_REQUIREMENT_LABELS[figure.id],
        };
      });
    });
  }

  async getPoints(userId: string) {
    return this.withSettledPark(userId, (tx, park) => this.pointsResponse(tx, userId, park));
  }

  async allocatePoints(userId: string, allocations: unknown) {
    return this.withSettledPark(userId, async (tx, park) => {
      await allocateLegacyGreatFigurePoints(tx, userId, allocations);
      return this.pointsResponse(tx, userId, park);
    });
  }

  // ================================================================
  // 영입
  // ================================================================

  /**
   * 위인 영입
   */
  async recruit(userId: string, figureId: string) {
    const figureData = getGreatFigureById(figureId);
    if (!figureData) {
      throw new NotFoundException('존재하지 않는 위인입니다.');
    }

    const pointTrack = getGreatFigurePointTrack(figureData.job);
    const pointLabel = GREAT_FIGURE_GP_TRACK_LABELS[pointTrack];
    const result = await this.withSettledPark(userId, async (tx, park) => {
      const wallet = await syncGreatFigurePoints(tx, userId, park);
      const where = { userId_figureId: { userId, figureId } };
      const existing = await tx.userGreatFigure.findUnique({ where });
      if (existing) return { userFigure: existing, balances: wallet.balances };

      const qualified = await syncFigureQualifications(tx, userId);
      if (!qualified.has(figureId)) {
        return { error: `영입 조건을 충족하지 않았습니다. ${FIGURE_REQUIREMENT_LABELS[figureId]}` };
      }
      const cost = figureData.recruitCost;
      if (wallet.balances[pointTrack] < cost)
        return {
          error: `위인 포인트가 부족합니다. 필요 ${cost.toLocaleString('ko-KR')} ${pointLabel}`,
        };

      const currency = await tx.currency.update({
        where: { userId },
        data: { [figurePointField[pointTrack]]: { decrement: cost } },
        select: figurePointSelect,
      });
      const balances = figurePointBalances(currency);
      const userFigure = await tx.userGreatFigure.create({ data: { userId, figureId } });
      await tx.transaction.create({
        data: {
          userId,
          type: 'SPEND',
          currencyType: CurrencyType.GREAT_FIGURE_POINT,
          amount: -cost,
          reason: `위인 영입 · ${figureData.nameKo} (${pointLabel})`,
          balanceAfter: balances[pointTrack],
        },
      });
      return { userFigure, balances };
    });

    // Eligibility and earned GP stay recorded even when a recruit request cannot proceed.
    if (!result.userFigure) throw new BadRequestException(result.error);
    return {
      greatFigure: this.ownedFigure(result.userFigure),
      userFigure: result.userFigure,
      figureData: this.catalogueData(figureId),
      points: result.balances.general,
      balances: result.balances,
      pointTrack,
      message: `${figureData.nameKo}을(를) 영입했습니다!`,
    };
  }

  // ================================================================
  // 건물 배정
  // ================================================================

  /**
   * 위인을 건물에 배정
   */
  async assignToBuilding(userId: string, figureId: string, buildingId: string) {
    return this.withSettledPark(userId, (tx) =>
      changeSupport(tx, userId, { figureId, buildingId }, true),
    );
  }
  async unassignFromBuilding(userId: string, figureId: string) {
    return this.withSettledPark(userId, async (tx) => {
      const result = await changeSupport(tx, userId, { figureId }, false);
      if (profileAt(result).key === 'medical') await interruptPrevention(tx, userId);
      return result;
    });
  }

  async getAssignedFigures(userId: string) {
    const assignedFigures = await this.prisma.userGreatFigure.findMany({
      where: {
        userId,
        assignedBuildingId: { not: null },
      },
    });

    return Promise.all(
      assignedFigures.map(async (uf: UserGreatFigure) => {
        const building = await this.prisma.building.findUnique({
          where: { id: uf.assignedBuildingId! },
        });
        return {
          figure: uf,
          figureData: this.catalogueData(uf.figureId),
          building,
        };
      }),
    );
  }

  // ================================================================
  // 레벨업
  // ================================================================

  /**
   * 경험치 추가
   */
  async levelUpWithGold(userId: string, figureId: string, expectedLevel?: number) {
    return this.withSettledPark(userId, async (tx) => {
      const where = { userId_figureId: { userId, figureId } };
      const userFigure = await tx.userGreatFigure.findUnique({ where });
      if (!userFigure) throw new NotFoundException('보유하지 않은 위인입니다.');
      if (userFigure.level >= MAX_LEVEL) throw new BadRequestException('이미 최대 레벨입니다.');

      if (expectedLevel !== undefined && expectedLevel !== userFigure.level)
        throw new BadRequestException(
          '지원 경험치로 레벨이 달라졌어요. 훈련비를 다시 확인해 주세요.',
        );
      const exp = this.getExpForLevel(userFigure.level + 1);
      const goldSpent = Math.max(0, exp - userFigure.exp) * 10;
      const currency = await tx.currency.findUniqueOrThrow({
        where: { userId },
        select: { gold: true },
      });
      if (currency.gold < goldSpent)
        throw new BadRequestException(`골드가 부족합니다. (필요: ${goldSpent})`);

      if (goldSpent > 0) {
        const updatedCurrency = await tx.currency.update({
          where: { userId },
          data: { gold: { decrement: goldSpent } },
          select: { gold: true },
        });
        await tx.transaction.create({
          data: {
            userId,
            type: 'SPEND',
            currencyType: 'gold',
            amount: -goldSpent,
            reason: '위인 훈련',
            balanceAfter: updatedCurrency.gold,
          },
        });
      }

      const updated = await tx.userGreatFigure.update({
        where,
        data: { level: userFigure.level + 1, exp: Math.max(exp, userFigure.exp) },
      });
      const figure = this.ownedFigure(updated);
      return {
        ...figure,
        figure: updated,
        goldSpent,
        message: `${figure.nameKo}이(가) 레벨 ${updated.level}로 성장했습니다!`,
      };
    });
  }

  // ================================================================
  // 시너지 계산
  // ================================================================

  /**
   * 특정 위인의 활성화된 시너지 계산
   */
  async calculateActiveSynergies(userId: string, figureId: string) {
    return relationships(await this.prisma.userGreatFigure.findMany({ where: { userId } })).filter(
      (p) => p.ids.includes(figureId),
    );
  }
  async calculateBuildingBonuses(userId: string, buildingId: string) {
    const member = await this.prisma.userGreatFigure.findFirst({
      where: { userId, assignedBuildingId: buildingId },
    });
    if (!member) return { bonuses: {}, figureAbilities: [] };
    return {
      figureData: this.catalogueData(member.figureId),
      figureLevel: member.level,
      support: profileAt(member),
      activeSynergies: await this.calculateActiveSynergies(userId, member.figureId),
    };
  }
  private catalogueData(id: string) {
    const f = getGreatFigureById(id)!;
    return { ...f, abilities: [], synergies: [] };
  }

  private async pointsResponse(
    tx: Prisma.TransactionClient,
    userId: string,
    park: Parameters<typeof syncGreatFigurePoints>[2],
  ) {
    const wallet = await syncGreatFigurePoints(tx, userId, park);
    return {
      ...wallet,
      availablePoints: wallet.points,
      totalAvailable: GREAT_FIGURE_DATA.length,
      totalFigures: await tx.userGreatFigure.count({ where: { userId } }),
    };
  }

  private async withSettledPark<T>(
    userId: string,
    action: (
      tx: Prisma.TransactionClient,
      park: { id: string; totalVisitors: number },
    ) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        // Admission settlement takes the park and currency locks in that order.
        await this.operations.settleInTransaction(tx, userId);
        const park = await tx.park.findUniqueOrThrow({
          where: { userId },
          select: { id: true, totalVisitors: true },
        });
        return action(tx, park);
      },
      { timeout: 15_000 },
    );
  }

  private ownedFigure(userFigure: UserGreatFigure) {
    const figureData = this.catalogueData(userFigure.figureId);
    return {
      ...figureData,
      ...userFigure,
      figureData,
      support: profileAt(userFigure),
      nextSupport:
        userFigure.level >= 10 ? null : profileAt({ ...userFigure, level: userFigure.level + 1 }),
      trainingGold:
        userFigure.level >= 10 ? 0 : Math.max(0, XP_STEPS[userFigure.level] - userFigure.exp) * 10,
      nextLevelExp: this.getExpForLevel(userFigure.level + 1),
      currentLevelExp: this.getExpForLevel(userFigure.level),
    };
  }

  /**
   * 레벨에 필요한 경험치
   */
  private getExpForLevel(level: number): number {
    if (level <= 1) return 0;
    if (level > MAX_LEVEL) return Infinity;
    return LEVEL_EXP_TABLE[level - 1] || Infinity;
  }

  // ================================================================
  // 통계
  // ================================================================

  /**
   * 위인 통계
   */
  async getStats(userId: string) {
    const figures = await this.prisma.userGreatFigure.findMany({
      where: { userId },
    });

    const totalFigures = GREAT_FIGURE_DATA.length;
    const ownedCount = figures.length;
    const assignedCount = figures.filter((f: UserGreatFigure) => f.assignedBuildingId).length;
    const totalLevel = figures.reduce((sum: number, f: UserGreatFigure) => sum + f.level, 0);
    const maxLevelCount = figures.filter((f: UserGreatFigure) => f.level >= MAX_LEVEL).length;

    return {
      totalAvailable: totalFigures,
      owned: ownedCount,
      assigned: assignedCount,
      unassigned: ownedCount - assignedCount,
      collectionRate: Math.round((ownedCount / totalFigures) * 100),
      averageLevel: ownedCount > 0 ? Math.round((totalLevel / ownedCount) * 10) / 10 : 0,
      maxLevelFigures: maxLevelCount,
    };
  }
}
