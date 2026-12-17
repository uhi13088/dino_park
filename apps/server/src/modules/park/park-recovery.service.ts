import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Dinosaur } from '@prisma/client';
import {
  getScoutFuelCost,
  getScoutMission,
  SCOUT_REGIONS,
  STARTER_PARK,
} from '@dino-park/game-data';
import {
  FEEDING_GOLD_COST,
  PARK_RECOVERY_REPAYMENT_PERCENT,
  type ParkRecoveryResponse,
  type ScoutReward,
} from '@dino-park/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { getExpeditionEnergy } from '../exploration/expedition-state';
import { scoutAbilities, scoutMissionBlock } from '../exploration/scout-mission.rules';
import { loadScoutWorld } from '../exploration/scout-world';
import { admissionSnapshot, type AdmissionDinosaur } from './park-admission.logic';
import { setFirstSailing } from './park-harbor.logic';
import { ParkOperationsService } from './park-operations.service';
import {
  STARTER_RECOVERY_FEED_FLAG,
  starterRecoveryFeedDinosaur,
} from './park-recovery-feed.logic';
import { quoteRecoveryPurchases } from './park-recovery-loan-plan';
import {
  closeRecoveryRepayment,
  readRecoveryLoan,
  readRecoveryOpening,
  type RecoveryOpening,
} from './park-recovery.state';
import { readParkRoadTiles, roadTileKey } from './park-road-state';
import { ParkService } from './park.service';
import {
  candidate,
  canSustain,
  ordinaryWorld,
  recoveryWorld,
  safeExhibit,
  usableHabitat,
} from './park-recovery-readiness.logic';

type Tx = Prisma.TransactionClient;

@Injectable()
export class ParkRecoveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
    private readonly parks: ParkService,
  ) {}

  private async load(tx: Tx, userId: string) {
    const park = await tx.park.findUnique({ where: { userId }, include: recoveryWorld });
    if (!park) throw new NotFoundException('파크를 찾을 수 없어요.');
    return park;
  }

  private resumeStatus(park: Awaited<ReturnType<ParkRecoveryService['load']>>, at: number) {
    const world = ordinaryWorld(park);
    const snapshot = admissionSnapshot(world, at);
    if (!safeExhibit(world, snapshot, at) || !snapshot.canOpen)
      return {
        canResume: false,
        resumeReason: '관람길이 닿는 서식지에 내 공룡을 안전하게 전시해주세요.',
      };
    if (!canSustain(snapshot, park.level))
      return {
        canResume: false,
        resumeReason: '일반 운영의 예상 입장료가 유지비를 넘도록 전시를 준비해주세요.',
      };
    return { canResume: true };
  }

  private async status(tx: Tx, userId: string, at: number): Promise<ParkRecoveryResponse> {
    const park = await this.load(tx, userId);
    const recovery = readRecoveryOpening(park.recoveryOpening);
    const { principal } = readRecoveryLoan(park.recoveryLoan);
    if (recovery) {
      const animal = park.dinosaurs.find(({ id }) => id === recovery.dinosaurId);
      const { gold } = await tx.currency.findUniqueOrThrow({
        where: { userId },
        select: { gold: true },
      });
      const actions = await quoteRecoveryPurchases(tx, park, new Date(at), gold);
      const next = actions[0];
      return {
        status: 'active',
        ...this.resumeStatus(park, at),
        ...(animal?.isRelief && { rescueDinosaurId: animal.id }),
        temporaryHabitat: recovery.habitatId === null,
        usesOwnExhibit: Boolean(animal && !animal.isRelief),
        loan: { principal, repaymentPercent: PARK_RECOVERY_REPAYMENT_PERCENT, actions },
        ...(next && {
          action:
            next.kind === 'building'
              ? 'construction'
              : next.kind === 'dispatch'
                ? 'exploration'
                : 'dinosaur',
        }),
      };
    }
    const standingLoan =
      principal > 0
        ? {
            loan: { principal, repaymentPercent: PARK_RECOVERY_REPAYMENT_PERCENT, actions: [] },
          }
        : {};
    const unavailable = { status: 'unavailable', canResume: false, ...standingLoan } as const;
    const starter = await tx.storyFlag.findUnique({
      where: { userId_flagId: { userId, flagId: STARTER_PARK.receiptFlag } },
      select: { id: true },
    });
    if (!starter && !park.admissionCareCompleted && !park.totalVisitors) return unavailable;

    const world = ordinaryWorld(park);
    const snapshot = admissionSnapshot(world, at);
    const existing = safeExhibit(world, snapshot, at);
    const sustainable = canSustain(snapshot, park.level);
    if (existing && snapshot.canOpen && sustainable) return unavailable;
    const currency = await tx.currency.findUniqueOrThrow({ where: { userId } });
    if (existing) {
      const freeFeed =
        currency.gold < FEEDING_GOLD_COST &&
        starterRecoveryFeedDinosaur(world, at, snapshot) &&
        !(await tx.storyFlag.findUnique({
          where: { userId_flagId: { userId, flagId: STARTER_RECOVERY_FEED_FLAG } },
          select: { id: true },
        }));
      if (!freeFeed && currency.gold < FEEDING_GOLD_COST)
        return { status: 'available', canResume: false, usesOwnExhibit: true, ...standingLoan };
      return {
        ...unavailable,
        action: 'dinosaur',
        reason: freeFeed
          ? '초원에 전시한 파라에게 무료로 한 번 먹이를 줄 수 있어요.'
          : '전시 공룡을 돌보고 정상 개장을 준비할 수 있어요.',
      };
    }

    // Dirt paths can be restored without gold. Look for a real route past the existing facilities.
    const withRoadsRestored = { ...world, roadLayout: null };
    const accessible = admissionSnapshot(withRoadsRestored, at);
    const usable = (dinosaur: AdmissionDinosaur) =>
      usableHabitat(withRoadsRestored, accessible, dinosaur, at) !== undefined;
    if (world.dinosaurs.some(usable))
      return {
        ...unavailable,
        action: 'dinosaur',
        reason: '보유 공룡을 연결된 서식지에 전시해 다시 열 수 있어요.',
      };

    const scouting = await loadScoutWorld(tx, userId, new Date(at));
    const canPlaceSpecies = (speciesId: string) => usable(candidate(park.id, speciesId, at));
    if (scouting.eggs.some(({ speciesId }) => speciesId && canPlaceSpecies(speciesId)))
      return {
        ...unavailable,
        action: 'exploration',
        reason: '보유한 알을 부화해 전시할 수 있어요.',
      };
    const incoming = scouting.assignments.find(({ reward }) => {
      const entry = reward as ScoutReward;
      return entry.type === 'egg' && canPlaceSpecies(entry.speciesId);
    });
    if (incoming)
      return {
        ...unavailable,
        action: 'exploration',
        reason:
          incoming.completesAt.getTime() > at
            ? '전시할 공룡의 알을 조사 중이에요. 탐험 기지에서 귀환 시간을 볼 수 있어요.'
            : '전시할 공룡의 알이 도착했어요. 탐험 기지에서 보고서를 받아주세요.',
      };
    const fuel = getExpeditionEnergy(currency, new Date(at)).value;
    const scouts = scouting.park.scouts.filter(
      ({ id }) => !scouting.assignments.some(({ scoutId }) => scoutId === id),
    );
    const responseLevel = Math.max(
      1,
      ...scouts.map(({ experience }) => scoutAbilities(experience).responseLevel),
    );
    const canDispatch =
      scouts.length > 0 || (scouting.park.scouts.length === 0 && scouting.platformReady);
    if (
      canDispatch &&
      SCOUT_REGIONS.some(({ spots }) =>
        spots.some((spot) =>
          spot.missionIds.some((id) => {
            const mission = getScoutMission(id);
            return (
              mission?.reward.type === 'egg' &&
              mission.gold <= currency.gold &&
              getScoutFuelCost(spot.id, id) <= fuel &&
              !scoutMissionBlock(scouting, mission, responseLevel) &&
              canPlaceSpecies(mission.reward.speciesId)
            );
          }),
        ),
      )
    )
      return {
        ...unavailable,
        action: 'exploration',
        reason: '지금 보유한 골드로 전시할 공룡의 알을 조사할 수 있어요.',
      };

    return { status: 'available', canResume: false, ...standingLoan };
  }

  async get(userId: string) {
    return this.prisma.$transaction((tx) => this.status(tx, userId, Date.now()));
  }

  async start(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.operations.settleInTransaction(tx, userId, true);
      const at = settledAt.getTime();
      const status = await this.status(tx, userId, at);
      if (status.status === 'active') return status;
      if (status.status !== 'available')
        throw new BadRequestException(status.reason ?? '현재 파크는 복구 개장이 필요하지 않아요.');
      let park = await this.load(tx, userId);
      let opening: RecoveryOpening;
      if (status.usesOwnExhibit) {
        const world = ordinaryWorld(park);
        const exhibit = safeExhibit(world, admissionSnapshot(world, at), at);
        if (!exhibit) throw new BadRequestException('복구 개장에 쓸 안전한 전시를 확인해주세요.');
        opening = { ...exhibit, startedAt: at };
      } else {
        const entrance = this.parks.findLegacyEntrance(park);
        if (entrance) {
          const gate = await tx.building.create({
            data: {
              parkId: park.id,
              typeId: entrance.typeId,
              positionX: entrance.positionX,
              positionY: entrance.positionY,
              createdAt: settledAt,
            },
          });
          park = { ...park, buildings: [...park.buildings, gate] };
        }
        const relief = candidate(park.id, STARTER_PARK.dinosaur.speciesId, at);
        const placement = await this.restoreGrassland(tx, park, relief, at);
        const animal = await tx.dinosaur.create({
          data: {
            ...STARTER_PARK.dinosaur,
            parkId: park.id,
            nickname: '구호 파라',
            isRelief: true,
            isInPark: Boolean(placement),
            positionX: placement?.positionX ?? 0,
            positionY: placement?.positionY ?? 0,
            hunger: 0,
            happiness: 100,
            createdAt: settledAt,
            lastFedAt: settledAt,
          },
        });
        opening = { dinosaurId: animal.id, habitatId: placement?.habitatId ?? null, startedAt: at };
      }
      await tx.park.update({
        where: { id: park.id },
        data: {
          recoveryOpening: opening,
          harborService: setFirstSailing(park.harborService, null),
          ...(park.recoveryLoan !== null && {
            recoveryLoan: closeRecoveryRepayment(park.recoveryLoan),
          }),
          isOpen: true,
          admissionCareCompleted: true,
          visitorRemainder: 0,
          visitorDepartures: [],
          maintenanceRemainder: 0,
        },
      });
      return this.status(tx, userId, at);
    });
  }

  private async restoreGrassland(
    tx: Tx,
    park: Awaited<ReturnType<ParkRecoveryService['load']>>,
    relief: Dinosaur,
    at: number,
  ) {
    const world = ordinaryWorld(park);
    const existing = usableHabitat(world, admissionSnapshot(world, at), relief, at, true);
    if (existing) return existing;
    const unpaved = { ...world, roadLayout: null };
    const potential = admissionSnapshot(unpaved, at);
    const placement = usableHabitat(unpaved, potential, relief, at, true);
    if (!placement) return undefined;
    const restored = [
      ...(readParkRoadTiles(park.roadLayout) ?? []),
      ...(potential.visitorPaths.get(placement.habitatId) ?? []),
    ];
    const roadLayout = [...new Map(restored.map((tile) => [roadTileKey(tile), tile])).values()].map(
      ({ x, y }) => ({ x, y }),
    );
    if (
      !admissionSnapshot({ ...world, roadLayout }, at).connectedHabitatIds.includes(
        placement.habitatId,
      )
    )
      return undefined;
    await tx.park.update({ where: { id: park.id }, data: { roadLayout } });
    return placement;
  }

  async resume(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.operations.settleInTransaction(tx, userId, true);
      const at = settledAt.getTime();
      const park = await this.load(tx, userId);
      const recovery = readRecoveryOpening(park.recoveryOpening);
      if (!recovery) return this.status(tx, userId, at);
      const readiness = this.resumeStatus(park, at);
      if (!readiness.canResume) throw new BadRequestException(readiness.resumeReason);
      await tx.dinosaur.deleteMany({
        where: { id: recovery.dinosaurId, parkId: park.id, isRelief: true },
      });
      await tx.park.update({
        where: { id: park.id },
        data: {
          recoveryOpening: Prisma.DbNull,
          harborService: setFirstSailing(park.harborService, at),
          isOpen: true,
          visitorRemainder: 0,
          visitorDepartures: [],
          maintenanceRemainder: 0,
        },
      });
      return this.status(tx, userId, at);
    });
  }
}
