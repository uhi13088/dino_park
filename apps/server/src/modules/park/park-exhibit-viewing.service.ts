import { leaderDiscountedAmount, PARK_LEADER_BENEFITS } from '@dino-park/shared';
import { recordParkActions } from './late-guide-progress';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { hasEditableHabitatFence } from '@dino-park/game-data';
import {
  PARK_ADMISSION,
  PARK_HABITAT_VIEWING,
  type ParkHabitatViewingLevel,
  type ParkHabitatViewingMetrics,
  type ParkHabitatViewingResponse,
} from '@dino-park/shared';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ResourcesService } from '../resources/resources.service';
import {
  admissionAtTile,
  admissionDiagnosis,
  admissionResearch,
  type admissionSnapshot,
} from './park-admission.logic';
import { connectedViewingSpots, readExhibitViewing } from './park-exhibit-viewing.state';
import {
  viewingCrowdingByExhibit,
  viewingImprovementGrowthFlag,
} from './park-growth-operations.logic';
import { getParkOccupancy, ParkOperationsService } from './park-operations.service';
import { assertNormalParkOperation } from './park-recovery.state';

type Tx = Prisma.TransactionClient;
type Snapshot = ReturnType<typeof admissionSnapshot>;

function metrics(
  snapshot: Snapshot,
  habitatId: string,
  at: number,
): ParkHabitatViewingMetrics | null {
  if (!snapshot.exhibits.has(habitatId)) return null;
  const guests = Math.round(
    (Math.min(snapshot.demand, snapshot.capacity) * snapshot.visitSeconds) / 60,
  );
  const exhibit = admissionDiagnosis(snapshot, undefined, at, guests).exhibits.find(
    ({ id }) => id === habitatId,
  );
  return exhibit
    ? {
        viewingCapacity: exhibit.viewingCapacity ?? PARK_ADMISSION.baseExhibitViewingCapacity,
        crowdingPercent: exhibit.crowdingPercent,
        satisfactionPercent: exhibit.satisfactionPercent,
      }
    : null;
}

@Injectable()
export class ParkExhibitViewingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
    private readonly resources: ResourcesService,
  ) {}

  get(userId: string, habitatId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.operations.settleInTransaction(tx, userId);
      return (await this.read(tx, userId, habitatId, settledAt.getTime())).state;
    });
  }

  upgrade(userId: string, habitatId: string, target: ParkHabitatViewingLevel) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt, recoveryOpening } = await this.operations.settleInTransaction(tx, userId);
      const now = settledAt.getTime();
      const { park, state, saved, snapshot } = await this.read(tx, userId, habitatId, now);
      if (target <= state.level) return state;
      assertNormalParkOperation({ recoveryOpening });
      if (target !== state.next?.level)
        throw new BadRequestException('다음 관람 공간 단계를 선택해주세요.');
      if (state.next.unavailableReason) throw new BadRequestException(state.next.unavailableReason);
      await this.resources.spendGold(tx, userId, state.next.gold, '전시 관람 공간 개선');
      saved.set(habitatId, target);
      const owned = new Set(park.buildings.map(({ id }) => id));
      await tx.park.update({
        where: { id: park.id },
        data: {
          exhibitViewing: Object.fromEntries([...saved].filter(([id]) => owned.has(id))),
        },
      });
      const after = await this.read(tx, userId, habitatId, now);
      const occupancy = snapshot.branchVisitors ?? getParkOccupancy(park.visitorDepartures, now);
      const previousCrowding = viewingCrowdingByExhibit(snapshot, now, occupancy).get(habitatId);
      const currentCrowding = viewingCrowdingByExhibit(after.snapshot, now, occupancy).get(
        habitatId,
      );
      if (
        previousCrowding !== undefined &&
        currentCrowding !== undefined &&
        currentCrowding < previousCrowding
      ) {
        await recordParkActions(tx, park, [{ kind: 'viewing' }]);
        await tx.storyFlag.createMany({
          data: { userId, flagId: viewingImprovementGrowthFlag(habitatId), value: true },
          skipDuplicates: true,
        });
      }
      return after.state;
    });
  }

  private async read(tx: Tx, userId: string, habitatId: string, at: number) {
    const park = await tx.park.findUniqueOrThrow({
      where: { userId },
      include: { buildings: true, dinosaurs: true, technologyResearch: admissionResearch },
    });
    const habitat = park.buildings.find(({ id }) => id === habitatId);
    if (!habitat || !hasEditableHabitatFence(habitat.typeId))
      throw new NotFoundException('내 야외 서식지를 찾을 수 없어요.');
    const { gold } = await tx.currency.findUniqueOrThrow({
      where: { userId },
      select: { gold: true },
    });
    const snapshot = admissionAtTile(
      park,
      at,
      { x: habitat.positionX, y: habitat.positionY },
      habitatId,
    );
    const saved = readExhibitViewing(park.exhibitViewing);
    const level = saved.get(habitatId) ?? 0;
    const current = snapshot.localViewing.get(habitatId);
    const state: ParkHabitatViewingResponse = {
      habitatId,
      level,
      gold,
      active: Boolean(current),
      effectiveLevel: current?.level ?? 0,
      spots: current?.spots ?? [],
      next: null,
    };
    if (level === 3) return { park, saved, state, snapshot };

    const target = (level + 1) as ParkHabitatViewingLevel;
    const basePrice = PARK_HABITAT_VIEWING.levels[target].gold;
    const price =
      park.leaderId === 'mira' && park.level >= PARK_HABITAT_VIEWING.unlockParkLevel
        ? leaderDiscountedAmount(basePrice, PARK_LEADER_BENEFITS.miraBuildingGoldPercent)
        : basePrice;
    const frontage = snapshot.viewingFrontages.get(habitatId);
    const spots = connectedViewingSpots(frontage, target);
    const projected = spots.length
      ? {
          ...snapshot,
          localViewing: new Map(snapshot.localViewing).set(habitatId, { level: target, spots }),
        }
      : null;
    let unavailableReason = null;
    if (park.level < PARK_HABITAT_VIEWING.unlockParkLevel) {
      unavailableReason = `파크 Lv.${PARK_HABITAT_VIEWING.unlockParkLevel}부터 관람 공간을 개선할 수 있어요.`;
    } else if (!frontage?.length) {
      unavailableReason = '공룡을 전시하고 정문에서 울타리까지 관람길을 이어주세요.';
    } else if (!spots.length) {
      unavailableReason = '울타리 두 면에 정문과 이어진 관람길을 놓아주세요.';
    } else if (gold < price) {
      unavailableReason = '골드가 부족해요.';
    }
    state.next = {
      level: target,
      gold: price,
      unavailableReason,
      before: metrics(snapshot, habitatId, at),
      after: projected ? metrics(projected, habitatId, at) : null,
    };
    return { park, saved, state, snapshot };
  }
}
