import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  getNextParkRideSlotLevel,
  getParkRideSlotLimit,
  getRideSpecies,
} from '@dino-park/game-data';
import { BuildingStatus, type Building, type Prisma } from '@prisma/client';
import {
  isParkLeaderId,
  PARK_DINOSAUR_RIDES,
  type ParkLeaderId,
  type ParkRidesResponse,
} from '@dino-park/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { assertParkBuilderSlot } from '../building/building-upgrade.logic';
import { ResourcesService } from '../resources/resources.service';
import { policyPlan } from './policy-types';
import { rideWalkingEstimate, walkingGraph } from './policy-traffic-course';
import {
  activeAt,
  admissionDiagnosis,
  admissionResearch,
  admissionSnapshot,
} from './park-admission.logic';
import { ParkOperationsService } from './park-operations.service';
import { assertNormalParkOperation } from './park-recovery.state';
import {
  loadRideTraining,
  saveRideTraining,
  trainingView,
  type RideTraining,
} from './park-ride-training';
import {
  candidateForRide,
  hasRideVenueRoad,
  rideBuildingReceiptId,
  rideDinosaurIssue,
} from './park-rides.logic';

type Transaction = Prisma.TransactionClient;
type RideInput = { dinosaurId: string; positionX: number; positionY: number };
type RideChange = { dinosaurId?: string; enabled?: boolean };

const rideParkInclude = {
  buildings: true,
  dinosaurs: true,
  technologyResearch: admissionResearch,
  rideVenues: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.ParkInclude;
type RidePark = Prisma.ParkGetPayload<{ include: typeof rideParkInclude }> & {
  training: RideTraining;
};

function assertMateo(park: RidePark) {
  if (park.leaderId !== 'mateo')
    throw new BadRequestException('마테오가 운영하는 파크에서 탑승 체험을 열 수 있어요.');
}

function rideConstructionGold(park: RidePark) {
  return park.leaderId === 'mateo' && !park.mateoFirstVenueBuilt && !park.rideVenues.length
    ? PARK_DINOSAUR_RIDES.firstConstructionGold
    : PARK_DINOSAUR_RIDES.constructionGold;
}

function venueUnavailableReason(
  active: boolean,
  hasRoad: boolean,
  dinosaur: { unavailableReason: string | null } | undefined,
  parkOpen: boolean,
) {
  if (!active) return '체험관을 건설하고 있어요.';
  if (!hasRoad) return '입구와 체험관 사이에 관람길을 이어주세요.';
  if (!dinosaur) return '체험을 맡을 공룡을 지정해주세요.';
  if (dinosaur.unavailableReason) return dinosaur.unavailableReason;
  return parkOpen ? null : '파크를 개장하면 체험할 수 있어요.';
}

@Injectable()
export class ParkRidesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
    private readonly resources: ResourcesService,
  ) {}

  get(userId: string) {
    return this.withPark(userId, (tx, park, now) => this.response(tx, park, now));
  }

  setLeader(userId: string, leaderId: ParkLeaderId) {
    return this.withPark(userId, async (tx, park, now) => {
      if (park.leaderId === leaderId) return this.response(tx, park, now);
      if (park.leaderId) throw new ConflictException('이 파크의 리더는 이미 선택했어요.');
      await tx.park.update({ where: { id: park.id }, data: { leaderId, leaderSelectedAt: now } });
      return this.response(tx, { ...park, leaderId, leaderSelectedAt: now }, now);
    });
  }

  train(userId: string, dinosaurId: string) {
    return this.withPark(userId, async (tx, park, now) => {
      assertMateo(park);
      const dinosaur = park.dinosaurs.find((d) => d.id === dinosaurId);
      if (!dinosaur) throw new NotFoundException('보유한 공룡을 골라주세요.');
      const state = park.training;
      if (state.completed.includes(dinosaurId) || state.active?.dinosaurId === dinosaurId)
        return this.response(tx, park, now);
      assertNormalParkOperation(park);
      const at = now.getTime();
      const plan = trainingView(park, admissionSnapshot(park, at), dinosaur, at, state);
      if (plan?.status !== 'available')
        throw new BadRequestException(plan?.reason ?? '훈련 대상이 아닌 공룡이에요.');
      await this.resources.spendGold(
        tx,
        userId,
        plan.gold,
        '체험관 탑승 훈련',
        'ride-train:' + dinosaurId,
      );
      state.active = { dinosaurId, remainingMs: plan.seconds * 1000 };
      await saveRideTraining(tx, park, state);
      return this.response(tx, park, now);
    });
  }

  construct(userId: string, { dinosaurId, positionX, positionY }: RideInput) {
    return this.withPark(userId, async (tx, park, now) => {
      assertMateo(park);
      const dinosaur = park.dinosaurs.find(({ id }) => id === dinosaurId);
      if (!dinosaur) throw new NotFoundException('보유한 공룡을 골라주세요.');
      const alreadyBuilt = park.rideVenues.find(
        ({ speciesId }) => speciesId === dinosaur.speciesId,
      );
      if (alreadyBuilt) {
        const building = park.buildings.find(({ id }) => id === alreadyBuilt.buildingId);
        if (
          alreadyBuilt.dinosaurId === dinosaurId &&
          building?.positionX === positionX &&
          building.positionY === positionY
        )
          return this.response(tx, park, now);
        throw new ConflictException('같은 종의 탑승 체험관은 한 곳만 운영할 수 있어요.');
      }
      assertNormalParkOperation(park);
      const limit = getParkRideSlotLimit(park.level);
      if (park.rideVenues.length >= limit)
        throw new BadRequestException('파크 레벨을 올려 탑승 체험관 자리를 더 열어주세요.');
      await assertParkBuilderSlot(tx, park, now.getTime());
      const { buildingTypeId, constructionSeconds } = PARK_DINOSAUR_RIDES;
      if (!this.operations.positionFree(park, null, positionX, positionY, buildingTypeId))
        throw new BadRequestException('시설·공룡·관람길과 겹치지 않는 빈 곳을 선택해주세요.');
      const preview: Building = {
        id: 'ride-preview',
        habitatTiles: null,
        habitatEnrichment: null,
        parkId: park.id,
        typeId: buildingTypeId,
        level: 1,
        positionX,
        positionY,
        entranceSide: null,
        isMirrored: false,
        status: BuildingStatus.ACTIVE,
        assignedGreatFigureId: null,
        recoveryLoanGold: 0,
        completesAt: null,
        createdAt: now,
        updatedAt: now,
      };
      const placedPark = { ...park, buildings: [...park.buildings, preview] };
      const snapshot = admissionSnapshot(placedPark, now.getTime());
      if (!hasRideVenueRoad(preview, snapshot))
        throw new BadRequestException('입구와 이어진 관람길의 옆 칸에 체험관을 지어주세요.');
      const issue = rideDinosaurIssue(
        placedPark,
        snapshot,
        dinosaur,
        now.getTime(),
        park.training.completed,
      );
      if (issue) throw new BadRequestException(issue);
      const building = await tx.building.create({
        data: {
          parkId: park.id,
          typeId: buildingTypeId,
          positionX,
          positionY,
          status: BuildingStatus.CONSTRUCTING,
          createdAt: now,
          completesAt: new Date(now.getTime() + constructionSeconds * 1000),
        },
      });
      await this.resources.spendGold(
        tx,
        userId,
        rideConstructionGold(park),
        '시설 건설 · 공룡 탑승 체험관',
        rideBuildingReceiptId(building.id),
      );
      const venue = await tx.parkRideVenue.create({
        data: {
          parkId: park.id,
          buildingId: building.id,
          dinosaurId,
          speciesId: dinosaur.speciesId,
        },
      });
      if (!park.mateoFirstVenueBuilt)
        await tx.park.update({ where: { id: park.id }, data: { mateoFirstVenueBuilt: true } });
      return this.response(
        tx,
        {
          ...park,
          mateoFirstVenueBuilt: true,
          buildings: [...park.buildings, building],
          rideVenues: [...park.rideVenues, venue],
        },
        now,
      );
    });
  }

  update(userId: string, venueId: string, { dinosaurId, enabled }: RideChange) {
    return this.withPark(userId, async (tx, park, now) => {
      assertMateo(park);
      const venue = park.rideVenues.find(({ id }) => id === venueId);
      if (!venue) throw new NotFoundException('내 파크의 탑승 체험관을 찾을 수 없어요.');
      if (dinosaurId === undefined && enabled === undefined)
        throw new BadRequestException('체험 공룡이나 운영 여부를 선택해주세요.');
      const nextDinosaurId = dinosaurId ?? venue.dinosaurId;
      const nextEnabled = enabled ?? venue.enabled;
      if (nextDinosaurId === venue.dinosaurId && nextEnabled === venue.enabled)
        return this.response(tx, park, now);
      if (dinosaurId !== undefined || nextEnabled) {
        const dinosaur = park.dinosaurs.find(({ id }) => id === nextDinosaurId);
        if (!dinosaur || dinosaur.speciesId !== venue.speciesId)
          throw new BadRequestException('이 체험관에 등록된 종과 같은 보유 공룡을 선택해주세요.');
        const at = now.getTime();
        const issue = rideDinosaurIssue(
          park,
          admissionSnapshot(park, at),
          dinosaur,
          at,
          park.training.completed,
        );
        if (issue) throw new BadRequestException(issue);
      }
      const updated = await tx.parkRideVenue.update({
        where: { id: venue.id },
        data: {
          dinosaurId: nextDinosaurId,
          enabled: nextEnabled,
          pendingReadyAt: null,
          pendingDinosaurId: null,
          pendingPrice: null,
          waitingUntil: null,
          waitingDinosaurId: null,
        },
      });
      return this.response(
        tx,
        {
          ...park,
          rideVenues: park.rideVenues.map((row) => (row.id === venue.id ? updated : row)),
        },
        now,
      );
    });
  }

  private withPark<T>(
    userId: string,
    use: (tx: Transaction, park: RidePark, now: Date) => Promise<T>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.operations.settleInTransaction(tx, userId, true);
      const park = await tx.park.findUniqueOrThrow({ where: { userId }, include: rideParkInclude });
      return use(tx, { ...park, training: await loadRideTraining(tx, park) }, settledAt);
    });
  }

  private async response(tx: Transaction, park: RidePark, now: Date): Promise<ParkRidesResponse> {
    const { gold } = await tx.currency.findUniqueOrThrow({
      where: { userId: park.userId },
      select: { gold: true },
    });
    const at = now.getTime();
    const snapshot = admissionSnapshot(park, at);
    const buildings = new Map(park.buildings.map((building) => [building.id, building]));
    const dinosaurs = park.dinosaurs.flatMap((dinosaur) => {
      const info = candidateForRide(dinosaur);
      if (!info) return [];
      return [
        {
          id: dinosaur.id,
          speciesId: dinosaur.speciesId,
          speciesName: info.name,
          name: dinosaur.nickname || info.name,
          ticketGold: info.ticketGold,
          training: trainingView(park, snapshot, dinosaur, at, park.training),
          unavailableReason: rideDinosaurIssue(
            park,
            snapshot,
            dinosaur,
            at,
            park.training.completed,
          ),
        },
      ];
    });
    const policy = policyPlan(park.growthJournal);
    const routing =
      policy.active.includes(38) && park.rideVenues.length
        ? {
            rows: admissionDiagnosis(snapshot, undefined, at).exhibits,
            graph: walkingGraph(snapshot),
          }
        : null;
    const venues = park.rideVenues.flatMap((venue) => {
      const building = buildings.get(venue.buildingId);
      if (!building) return [];
      const species = dinosaurs.find((d) => d.speciesId === venue.speciesId);
      const info = getRideSpecies(venue.speciesId) ?? {
        name: species?.speciesName ?? '미배정',
        ticketGold: species?.ticketGold ?? 0,
      };
      const dinosaur = dinosaurs.find(({ id }) => id === venue.dinosaurId);
      const active = activeAt(building, at);
      const unavailableReason = venueUnavailableReason(
        active,
        hasRideVenueRoad(building, snapshot),
        dinosaur,
        park.isOpen,
      );
      return [
        {
          id: venue.id,
          buildingId: building.id,
          speciesId: venue.speciesId,
          speciesName: info.name,
          dinosaurId: venue.dinosaurId,
          dinosaurName: dinosaur?.name ?? null,
          positionX: building.positionX,
          positionY: building.positionY,
          status: active ? ('ACTIVE' as const) : ('CONSTRUCTING' as const),
          enabled: venue.enabled,
          ...(routing &&
            active &&
            venue.enabled && {
              walkingRoute: rideWalkingEstimate(
                snapshot,
                routing.rows,
                routing.graph,
                building.id,
                policy.manual,
              ),
            }),
          unavailableReason,
          completesAt: active ? null : (building.completesAt?.toISOString() ?? null),
          nextAvailableAt: venue.nextAvailableAt?.toISOString() ?? null,
          currentRideEndsAt: venue.pendingReadyAt?.toISOString() ?? null,
          totalRiders: venue.totalRiders,
          totalGold: venue.totalGold,
          ticketGold: info.ticketGold,
        },
      ];
    });
    const { constructionSeconds, rideSeconds, restSeconds } = PARK_DINOSAUR_RIDES;
    return {
      leaderId: isParkLeaderId(park.leaderId) ? park.leaderId : null,
      parkLevel: park.level,
      interestedPerHour: snapshot.isRecovery
        ? 0
        : Math.floor((snapshot.visitorsPerMinute * 60 * PARK_DINOSAUR_RIDES.interestPercent) / 100),
      gold,
      venueLimit: getParkRideSlotLimit(park.level),
      nextVenueLevel: getNextParkRideSlotLevel(park.level),
      constructionGold: rideConstructionGold(park),
      constructionSeconds,
      rideSeconds,
      restSeconds,
      totalRiders: venues.reduce((sum, venue) => sum + venue.totalRiders, 0),
      totalGold: venues.reduce((sum, venue) => sum + venue.totalGold, 0),
      dinosaurs,
      venues,
    };
  }
}
