import { collectOnce, CollectionDto } from './park-collection';
import { PARK_ADMISSION } from '@dino-park/shared';
import { lateGuideDone, lateGuideProgress } from './late-guide-progress';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  GOLD_VAULT_ID,
  PARK_GUIDE_MISSIONS,
  PARK_LEVEL_SIX_GROWTH,
  RESEARCH_STORAGE_ID,
} from '@dino-park/game-data';
import {
  EARLY_SYNTHESIS_SAFETY_FLAG,
  type ParkGuideMission,
  type ParkGuideMissionResponse,
  type ParkGuideMissionView,
} from '@dino-park/shared';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { getStorageLimits } from '../economy/park-storage-limits';
import { IGUANODON_CARE_RECEIPT, parentCareReceipt } from '../exploration/expedition-state';
import { MARINE_OBSERVATION_FLAG } from '../story/story-scene-gates';
import { goalReceiptId, routeReceiptId } from './park-growth-evidence';
import { ParkOperationsService } from './park-operations.service';

type Tx = Prisma.TransactionClient;
const proofFlags = new Map([
  ['first-iguanodon', IGUANODON_CARE_RECEIPT],
  ['first-triceratops', parentCareReceipt('triceratops')],
  ['first-stegosaurus', parentCareReceipt('stegosaurus')],
  ['safety-inspection', EARLY_SYNTHESIS_SAFETY_FLAG],
  ['marine-observation', MARINE_OBSERVATION_FLAG],
]);
const supplyReceipt = (id: string) => `guide-supply-v1-${id}`;

type MissionEvidence = {
  level: number;
  firstVisitorsRewarded: boolean;
  firstSynthesis: { exhibitedAt: Date | null } | null;
};

function hasEvidence(
  mission: ParkGuideMission,
  park: MissionEvidence,
  goals: Set<string>,
  flags: Set<string>,
) {
  if (mission.id === 'milestone-50') {
    return (
      park.level >= 50 &&
      PARK_LEVEL_SIX_GROWTH.goalIds.filter((id) => goals.has(goalReceiptId(49, id))).length >= 2
    );
  }
  if (mission.id.startsWith('milestone-')) return goals.has(lateGuideDone(mission.level));
  if (mission.id === 'first-guests') return park.firstVisitorsRewarded;
  if (mission.id === 'first-hybrid-exhibit') return !!park.firstSynthesis?.exhibitedAt;
  const flag = proofFlags.get(mission.id);
  if (flag) return flags.has(flag);
  const stage = mission.level;
  if (mission.id !== `growth-${stage}`) return false;
  const anyField = PARK_LEVEL_SIX_GROWTH.goalIds.some((id) => goals.has(goalReceiptId(stage, id)));
  if (stage === 6 || stage === 7) {
    // Before routes existed, advancement used individual fields; those completed saves cannot choose a route now.
    return (
      goals.has(routeReceiptId(stage, 'operations')) ||
      goals.has(routeReceiptId(stage, 'exploration')) ||
      (park.level > stage && anyField)
    );
  }
  return anyField;
}

@Injectable()
export class ParkGuideMissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
  ) {}

  private async read(tx: Tx, userId: string, now: Date) {
    const park = await tx.park.findUniqueOrThrow({
      where: { userId },
      select: {
        id: true,
        level: true,
        technologyResearch: {
          where: { technologyId: { in: ['ops-finance', 'ops-storage'] } },
          select: { technologyId: true, level: true, completesAt: true },
        },
        firstVisitorsRewarded: true,
        firstSynthesis: { select: { exhibitedAt: true } },
        growthClaims: { select: { goalId: true } },
        buildings: {
          where: { typeId: { in: [RESEARCH_STORAGE_ID, GOLD_VAULT_ID] } },
          select: { typeId: true, level: true, status: true, createdAt: true, completesAt: true },
        },
        resourceInventory: {
          where: { quality: 0, material: { in: ['feed', 'wood', 'stone', 'metal'] } },
          select: { material: true, amount: true },
        },
      },
    });
    const [currency, storyFlags] = await Promise.all([
      tx.currency.findUniqueOrThrow({ where: { userId }, select: { gold: true } }),
      tx.storyFlag.findMany({
        where: { userId, flagId: { in: [...proofFlags.values()] }, value: { equals: true } },
        select: { flagId: true },
      }),
    ]);
    const flags = new Set(storyFlags.map(({ flagId }) => flagId));
    const goals = new Set(park.growthClaims.map(({ goalId }) => goalId));
    const { goldCapacity, capacityPerMaterial } = getStorageLimits(
      park.buildings,
      now.getTime(),
      park.technologyResearch,
    );
    const stock = new Map(park.resourceInventory.map(({ material, amount }) => [material, amount]));
    const missions = PARK_GUIDE_MISSIONS.map((mission): ParkGuideMissionView => {
      const { kind, amount } = mission.reward;
      const room =
        kind === 'gold'
          ? goldCapacity - currency.gold
          : capacityPerMaterial - (stock.get(kind) ?? 0);
      let status: ParkGuideMissionView['status'] = 'incomplete';
      if (goals.has(supplyReceipt(mission.id))) status = 'claimed';
      else if (park.level < mission.level) status = 'locked';
      else if (hasEvidence(mission, park, goals, flags)) status = 'claimable';
      const progressLabel =
        status === 'incomplete' && mission.level >= 21
          ? lateGuideProgress(mission.level, goals)
          : undefined;
      return {
        ...mission,
        ...(progressLabel && { progressLabel }),
        status,
        ...(status === 'claimable' && room < amount && { missingRoom: amount - room }),
        storageBlocked: status === 'claimable' && room < amount,
      };
    });
    return { parkId: park.id, goldRoom: goldCapacity - currency.gold, state: { missions } };
  }

  async getState(userId: string): Promise<ParkGuideMissionResponse> {
    return this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId, true);
      return (await this.read(tx, userId, new Date())).state;
    });
  }

  async collect(userId: string, input: CollectionDto) {
    return this.prisma.$transaction(
      async (tx) => {
        const { settledAt: now } = await this.operations.settleInTransaction(tx, userId, true);
        const { parkId } = await this.read(tx, userId, now);
        return collectOnce(tx, userId, parkId, 'guide', input, async () => {
          const received: string[] = [],
            held: string[] = [];
          for (const id of input.ids) {
            const { state, goldRoom } = await this.read(tx, userId, now);
            const m = state.missions.find((row) => row.id === id);
            if (!m || m.status !== 'claimable') {
              held.push('이미 수령했거나 미완료');
              continue;
            }
            if (
              m.storageBlocked ||
              (m.reward.kind === 'gold' && goldRoom - m.reward.amount < PARK_ADMISSION.ticketPrice)
            ) {
              held.push(m.title + ' · 보관 공간 또는 다음 입장료 자리 부족');
              continue;
            }
            await this.grant(tx, userId, parkId, m);
            received.push(m.id);
          }
          return { received, held };
        });
      },
      { timeout: 15000 },
    );
  }
  private async grant(tx: Tx, userId: string, parkId: string, mission: ParkGuideMissionView) {
    const { kind, amount } = mission.reward;
    const receipt = await tx.parkGrowthClaim.createMany({
      data: { parkId, goalId: supplyReceipt(mission.id), xp: 0 },
      skipDuplicates: true,
    });
    if (receipt.count > 0) {
      if (kind === 'gold') {
        const balance = await tx.currency.update({
          where: { userId },
          data: { gold: { increment: amount } },
          select: { gold: true },
        });
        await tx.transaction.create({
          data: {
            userId,
            type: 'REWARD',
            currencyType: 'gold',
            amount,
            balanceAfter: balance.gold,
            reason: `가이드 미션 보급: ${mission.title}`,
          },
        });
      } else {
        await tx.resourceInventory.upsert({
          where: { parkId_material_quality: { parkId, material: kind, quality: 0 } },
          create: { parkId, material: kind, quality: 0, amount },
          update: { amount: { increment: amount } },
        });
      }
    }
  }
  async claim(userId: string, missionId: string): Promise<ParkGuideMissionResponse> {
    return this.prisma.$transaction(async (tx) => {
      // Settlement locks this player's park and currency until the grant and receipt commit together.
      await this.operations.settleInTransaction(tx, userId, true);
      const now = new Date();
      const { parkId, state } = await this.read(tx, userId, now);
      const mission = state.missions.find(({ id }) => id === missionId);
      if (!mission) throw new NotFoundException('가이드 미션을 찾을 수 없어요.');
      if (mission.status === 'claimed') return state;
      if (mission.status !== 'claimable')
        throw new BadRequestException('미션을 먼저 달성해주세요.');
      const { kind } = mission.reward;
      if (mission.storageBlocked)
        throw new BadRequestException(
          `${kind === 'gold' ? '금고' : '창고'}에 여유를 만든 뒤 보급을 받아주세요.`,
        );
      await this.grant(tx, userId, parkId, mission);
      return (await this.read(tx, userId, now)).state;
    });
  }
}
