import { beginMiraFollowup, miraFollowup } from '../building/mira-construction-queue';
import { parkStaffTeams, readStaffAdvice } from './park-staff';
import { keeperMeals } from './park-keeper-meals';
import { KeeperSchedule } from './park-keeper-schedule';
import { mateoSchedule, runTrial } from './design-mateo';
import { BranchTransit, splitTraffic, suspendRoute } from './park-branch-transit';
import { branchExhibits } from './park-branch-exhibits';
import { readBranch, storeBranch } from './park-branch-state';
import { settleResearchReservation } from '../research/research-reservation';
import { teamInclude, teamOf, support } from '../great-figure/figure-support';
import { fieldTraining } from '../great-figure/field-training';
import { settleSupport } from '../great-figure/support-work';
import { researchAt, effectOf } from '@dino-park/game-data';
import {
  duties,
  requestDuty,
  startDuty,
  saveDuties,
  dutyOrder,
  type DutyRequest,
} from './park-duty';
import { sameCost, investmentCost } from './investment-goals';
import { projectBoundaries } from './park-projects';
import { GOLD_VAULT_ID } from '@dino-park/game-data';
import { journal, asJournalJson, OutcomeLedger } from './park-outcomes';
import {
  countGrowthExhibitAchievements,
  growthExhibitEvidencePrefixes,
} from './park-growth-evidence';
import { personalExhibitVisitPrefix } from '../story/story-scene-gates';
import {
  levelEntryId,
  levelEntryPrefix,
  recordParkActions,
  type GuideAction,
} from './late-guide-progress';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type ParkRideVenue } from '@prisma/client';
import {
  EARLY_RESOURCES,
  FEED_FACTORY_TYPE_ID,
  passiveProductionMaterial,
  PARK_GROWTH_CONNECTED_EXHIBIT_TARGETS,
  PARK_GROWTH_OPERATIONS_MILESTONES,
  getBuildingById,
  hasEditableHabitatFence,
} from '@dino-park/game-data';
import {
  BuildingCategory,
  FEEDING_GOLD_COST,
  FEEDING_HAPPINESS_GAIN,
  MAX_HAPPINESS,
  PARK_ADMISSION,
  PARK_RESORT,
  getBoundaryCornerCutsIssue,
  getBoundaryRectangleTiles,
  getOwnedParkTiles,
  getOfflineAdmissionRate,
  getOfflineMaintenanceRate,
  getParkLandBounds,
  getParkLevelExperience,
  ownsParkTile,
  readParkParcelBounds,
  resolveParkIslandLayout,
  type EditParkFenceRequest,
  type EditParkRoadsRequest,
  type ParkEntranceSide,
  type ParkHarborResponse,
  type ParkOperationsResponse,
} from '@dino-park/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { parkBuilderBlock } from '../building/building-upgrade.logic';
import { getStorageLimits } from '../economy/park-storage-limits';
import { checkpointFeedUpgrade } from '../resources/production-quote';
import { initializePassiveProduction } from '../resources/passive-production';
import { drawKeeperFeed } from './keeper-feed';
import {
  habitatPlacementWelfare,
  welfareBlockReason,
} from '../dinosaur/dinosaur-welfare-placement.logic';
import {
  MARINE_OBSERVATION_FLAG,
  MARINE_STORY_RESEARCH_ID,
  personalExhibitVisitFlag,
  qualifyingPersonalExhibitIds,
  qualifyingMarineExhibitIds,
} from '../story/story-scene-gates';
import {
  FIGURE_ACTIVITY,
  recordFigureActivities,
  type FigureActivity,
} from '../great-figure/great-figure-activity';
import { safeSecurityGpActivities } from '../great-figure/great-figure-career-gp';
import {
  hasFigureRoadOrnament,
  syncFigureQualifications,
} from '../great-figure/great-figure-qualification';
import {
  admissionDiagnosis,
  parkSecurity,
  parkExhibitRiskPoints,
  admissionResearch,
  admissionSnapshot,
  authoredRoadReservedTiles,
  activeAt,
  buildingExtraTiles,
  buildingSize,
  completionTime,
  contains,
  completedOperatingLevel,
  restoreAlexMood,
  dinosaurCareBoundaries,
  dinosaurCareCheckpoint,
  entranceExit,
  entranceSides,
  firstExhibitionSelection,
  footprint,
  localBuildingFootprint,
  sameParkArea,
  type AdmissionWorld,
} from './park-admission.logic';
import { readHabitatEnrichment, worldEnrichment } from './park-habitat-enrichment.logic';
import { safariConstructionReservedTiles, safariReservedTiles } from './park-safari-state';
import { ParkRideSettlement, RIDE_EVENT_EPSILON_MS } from './park-ride-settlement';
import { ParkResortSettlement } from './park-resort-settlement';
import { GuestFacilityVisits, type GuestFacilityStop } from './park-guest-facility-visits';
import { ParkIceCreamSettlement, type IceCreamRoute } from './park-ice-cream.logic';
import { ParkGateQueue } from './park-gate-traffic';
import { journey } from './design-journey';
import { TrafficLedger, readTraffic, type Boarding } from './policy-traffic-ledger';
import { recordPolicyFeeding } from './policy-care-feed';
import {
  harborRecord,
  readFirstSailing,
  readHarborUpgrade,
  setFirstSailing,
} from './park-harbor.logic';
import {
  assertNormalParkOperation,
  readRecoveryLoan,
  readRecoveryOpening,
} from './park-recovery.state';
import { ParkRecoveryRepayment } from './park-recovery-repayment';
import {
  connectedExhibitsGrowthFlag,
  exhibitUsesExpandedHabitat,
  EXPANDED_HABITAT_OBSERVATION_FLAG,
  growthPaidSpeciesFlag,
  growthPaidSpeciesPrefix,
  growthExpandedExhibitFlag,
  operationsVisitorTarget,
} from './park-growth-operations.logic';
import {
  STARTER_RECOVERY_FEED_FLAG,
  starterRecoveryFeedDinosaur,
} from './park-recovery-feed.logic';
import { advanceRideTraining, loadRideTraining, saveRideTraining } from './park-ride-training';
import { candidateForRide, hasRideVenueRoad, rideDinosaurIssue } from './park-rides.logic';
import { parkFenceCutTiles, parkFenceLayout, readBoundaryCornerCut } from './park-fence-state';
import {
  MAX_ROAD_EDIT_TILES,
  readParkRoadTiles,
  readRoadEditTiles,
  roadTileKey,
} from './park-road-state';

type Tx = Prisma.TransactionClient;
type OperationsWithHarbor = ParkOperationsResponse & { harbor: ParkHarborResponse };
type CareChange = { dinosaurIds: readonly string[] } | { buildingId: string };

const settlementResearch = {
  where: { OR: [...admissionResearch.where.OR, { technologyId: MARINE_STORY_RESEARCH_ID }] },
  select: admissionResearch.select,
};

const EVENT_EPSILON = 1e-9;
const DEPARTURE_EPSILON_MS = 0.001;
const RECOVERY_VISIT_WINDOW_MS = 8 * 3600_000;
const operationsMilestones = Object.values(PARK_GROWTH_OPERATIONS_MILESTONES);

function safariBlocksEntranceExit(
  world: AdmissionWorld,
  entrance: AdmissionWorld['buildings'][number],
) {
  const exit = entranceExit(entrance, world);
  return (
    !!exit &&
    safariReservedTiles(world.safariLayout).some(({ x, y }) => x === exit.x && y === exit.y)
  );
}

export function hasGoldRoomForTicket(gold: number, capacity: number, ticketPrice: number) {
  return ticketPrice === 0 || gold + ticketPrice <= capacity;
}

export function readDepartures(value: Prisma.JsonValue | undefined): number[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((at): at is number => typeof at === 'number' && Number.isFinite(at) && at > 0)
    .sort((a, b) => a - b);
}

export function getParkOccupancy(value: Prisma.JsonValue | undefined, at: number): number {
  return readDepartures(value).filter((departure) => departure > at).length;
}

export type AdmissionLedger = {
  firstBlockAt?: number;
  gold: number;
  ticketPrice: number;
  admissionGold: number;
  rideGold: number;
  resortGold: number;
  iceCreamSupplies: number;
  visitors: number;
  recoveryVisitors: number;
  maintenance: number;
  repayment?: ParkRecoveryRepayment;
  repaymentMovement: number;
  visitorCarry: number;
  upkeepCarry: number;
  departures: number[];
  departureHead: number;
};

export function bookOperatingGold(ledger: AdmissionLedger, amount: number) {
  const repaymentMovement = ledger.ticketPrice ? (ledger.repayment?.book(amount) ?? 0) : 0;
  ledger.repaymentMovement += repaymentMovement;
  ledger.gold += amount - repaymentMovement;
}

export function operatingRidePrices(
  park: AdmissionWorld,
  venues: readonly ParkRideVenue[],
  completed: readonly string[],
  snapshot: ReturnType<typeof admissionSnapshot>,
  at: number,
) {
  const prices = new Map<string, number>();
  if (!snapshot.admittingVisitors || snapshot.isRecovery) return prices;
  for (const venue of venues) {
    if (!venue.enabled || venue.createdAt.getTime() > at) continue;
    const building = park.buildings.find(({ id }) => id === venue.buildingId);
    if (!building || !activeAt(building, at) || !hasRideVenueRoad(building, snapshot)) continue;
    const dinosaur = park.dinosaurs.find(({ id }) => id === venue.dinosaurId);
    if (
      dinosaur?.speciesId !== venue.speciesId ||
      rideDinosaurIssue(park, snapshot, dinosaur, at, completed)
    )
      continue;
    const price = candidateForRide(dinosaur)?.ticketGold;
    if (price) prices.set(venue.id, price);
  }
  return prices;
}

function checkoutRides(
  ledger: AdmissionLedger,
  rides: ParkRideSettlement,
  at: number,
  cap: number,
) {
  const paid = rides.checkout(at, cap - ledger.gold);
  bookOperatingGold(ledger, paid);
  ledger.rideGold += paid;
  if (paid && !hasGoldRoomForTicket(ledger.gold, cap, ledger.ticketPrice)) ledger.visitorCarry = 0;
}

function checkoutResort(
  ledger: AdmissionLedger,
  resort: ParkResortSettlement,
  at: number,
  cap: number,
) {
  const paid = resort.checkout(at, ledger.ticketPrice ? cap - ledger.gold : 0);
  bookOperatingGold(ledger, paid);
  ledger.resortGold += paid;
  if (paid && !hasGoldRoomForTicket(ledger.gold, cap, ledger.ticketPrice)) ledger.visitorCarry = 0;
}

function clearDepartures(ledger: AdmissionLedger, at: number) {
  while ((ledger.departures[ledger.departureHead] ?? Infinity) <= at + DEPARTURE_EPSILON_MS) {
    ledger.departureHead++;
  }
  if (ledger.departureHead >= 1024 && ledger.departureHead * 2 >= ledger.departures.length) {
    ledger.departures.splice(0, ledger.departureHead);
    ledger.departureHead = 0;
  }
}

export function settleAdmissionInterval(
  ledger: AdmissionLedger,
  start: number,
  end: number,
  visitorsPerSecond: number,
  upkeepPerSecond: number,
  capacity: number,
  visitSeconds: number,
  goldCapacity: number,
  rides: ParkRideSettlement | null,
  previousMainAdmissions: number,
  resort: ParkResortSettlement | null,
  reserveResortRooms: boolean,
  iceCream: ParkIceCreamSettlement,
  stallRoute: IceCreamRoute | undefined,
  guestVisits: GuestFacilityVisits,
  stops: ReadonlyMap<string, GuestFacilityStop>,
  iceCreamRank: number,
  usedIceCream: (ticket: number, at: number, rank: number) => void,
  progress?: OutcomeLedger,
  sailing?: { queue: ParkGateQueue; harbor: ParkHarborResponse; forecast: number },
  branch?: BranchTransit,
) {
  // Local facilities serve only main-gate visitors, even on a shared ferry.
  let mainTicket = previousMainAdmissions;
  const choices = [...stops.values()].sort(
    (a, b) =>
      a.distance - b.distance ||
      a.tile.localeCompare(b.tile) ||
      a.type.localeCompare(b.type) ||
      a.building.localeCompare(b.building),
  );
  guestVisits.advance(stops, start);
  let openUntil = end;
  const duration = (end - start) / 1000;
  const { ticketPrice } = ledger;
  let elapsed = 0;
  clearDepartures(ledger, start);
  let peakOccupancy = ledger.departures.length - ledger.departureHead;
  // Event timestamps keep queue, receipts and occupancy independent of polling intervals.
  while (elapsed < duration) {
    const now = start + elapsed * 1000;
    branch?.advance(now, ledger.gold, goldCapacity);
    const serving =
      visitorsPerSecond > 0 && hasGoldRoomForTicket(ledger.gold, goldCapacity, ticketPrice);
    const ferry = serving ? sailing : undefined;
    ferry?.queue.dispatch(now, ferry.harbor, ferry.forecast, branch?.reserve);
    const routeChange = branch?.nextAt(now, ledger.gold, serving) ?? Infinity;
    const untilBranch = Math.max(0, (routeChange - now) / 1000);
    const untilFerry = ferry ? (ferry.queue.nextChangeAt(now) - start) / 1000 - elapsed : Infinity;
    const arrivalRate = serving && (!ferry || ferry.queue.ready(now)) ? visitorsPerSecond : 0;
    // A busy gate may hold a single completed check-in, never bank a stream of
    // tickets while the exhibits are full. A departure releases that guest.
    const vacancy = ledger.departures.length - ledger.departureHead < capacity;
    const untilArrival =
      arrivalRate > 0 && (vacancy || ledger.visitorCarry < 1 - EVENT_EPSILON)
        ? Math.max(0, 1 - ledger.visitorCarry) / arrivalRate
        : Infinity;
    // A full vault pauses gate operations and their upkeep. Keeping the full balance
    // available makes upgrades priced at exactly the vault limit purchasable.
    const upkeepRate = ledger.gold === goldCapacity ? 0 : upkeepPerSecond;
    const untilUpkeep = upkeepRate > 0 ? (1 - ledger.upkeepCarry) / upkeepRate : Infinity;
    const untilDeparture =
      ((ledger.departures[ledger.departureHead] ?? Infinity) - start) / 1000 - elapsed;
    const nextCheckout = rides?.nextCheckoutAt() ?? Infinity;
    const scheduledSnack = progress?.traffic?.nextSnack();
    const untilSnack = scheduledSnack
      ? Math.max(0, (scheduledSnack.snack! - now) / 1000)
      : Infinity;
    const untilResort = Math.max(
      0,
      ((resort?.nextCheckoutAt() ?? Infinity) - start) / 1000 - elapsed,
    );
    // Empty, closed parks settle elapsed upkeep phase without visiting every unpaid tick.
    if (!serving && !ledger.gold && nextCheckout === Infinity && untilResort === Infinity) {
      const carried = ledger.upkeepCarry + upkeepRate * (duration - elapsed);
      ledger.upkeepCarry = Math.max(0, carried - Math.floor(carried + EVENT_EPSILON));
      clearDepartures(ledger, end);
      break;
    }
    // A ride ending at a world-state boundary is checked against the new state.
    const untilRide =
      nextCheckout < end - RIDE_EVENT_EPSILON_MS
        ? Math.max(0, (nextCheckout - start) / 1000 - elapsed)
        : Infinity;
    const seconds = Math.min(
      duration - elapsed,
      untilArrival,
      untilFerry,
      untilBranch,
      untilUpkeep,
      untilDeparture,
      untilRide,
      untilResort,
      untilSnack,
    );
    ledger.visitorCarry = Math.min(1, ledger.visitorCarry + arrivalRate * seconds);
    ledger.upkeepCarry += upkeepRate * seconds;
    elapsed += seconds;
    const at = start + elapsed * 1000;
    // A visitor departing at the same time frees a seat for the incoming visitor.
    clearDepartures(ledger, at);

    if (ledger.upkeepCarry >= 1 - EVENT_EPSILON) {
      ledger.upkeepCarry = Math.max(0, ledger.upkeepCarry - 1);
      if (ledger.gold > 0) {
        bookOperatingGold(ledger, -1);
        ledger.maintenance++;
      }
    }
    const manifest: Boarding = {
      price: ticketPrice,
      online: start < (progress?.traffic?.onlineUntil ?? Infinity),
    };
    let paidAdmission = false;
    if (
      arrivalRate &&
      ledger.visitorCarry >= 1 - EVENT_EPSILON &&
      ledger.departures.length - ledger.departureHead < capacity
    ) {
      ledger.visitorCarry = 0;
      manifest.ferry = ferry?.queue.admit(at, at + visitSeconds * 1000, ticketPrice);
      if (ticketPrice) {
        bookOperatingGold(ledger, ticketPrice);
        ledger.admissionGold += ticketPrice;
        ledger.visitors++;
        mainTicket++;
        paidAdmission = true;
      } else {
        ledger.recoveryVisitors++;
      }
      ledger.departures.push(at + visitSeconds * 1000);
      peakOccupancy = Math.max(peakOccupancy, ledger.departures.length - ledger.departureHead);
    }
    branch?.advance(at, ledger.gold, goldCapacity);
    if (resort) {
      checkoutResort(ledger, resort, at, goldCapacity);
      if (paidAdmission && reserveResortRooms)
        manifest.room = resort.offerToPaidVisitor(at, visitSeconds);
    }
    if (rides) {
      if (at < end - RIDE_EVENT_EPSILON_MS) checkoutRides(ledger, rides, at, goldCapacity);
      if (paidAdmission && !progress?.traffic?.plan.active.includes(38)) {
        manifest.ride = rides.offerToPaidVisitor(mainTicket, at, visitSeconds);
      }
    }
    if (scheduledSnack && scheduledSnack.snack! <= at + DEPARTURE_EPSILON_MS && progress?.traffic) {
      const cost = progress.traffic.supplySnack(
        scheduledSnack,
        at,
        stallRoute,
        iceCream,
        ledger.gold,
      );
      if (cost) {
        bookOperatingGold(ledger, -cost);
        ledger.iceCreamSupplies += cost;
        usedIceCream(scheduledSnack.ticket, at, iceCreamRank);
      }
    }
    if (paidAdmission) {
      const ticket = mainTicket;
      const traffic = progress?.traffic;
      const visit = progress?.offer(ticket, at, visitSeconds, manifest);
      if (visit && traffic && rides && traffic.plan.active.includes(38))
        traffic.followRide(visit, rides);
      const picnic =
        traffic && visit && !traffic.manual.has(visit.base) && traffic.plan.active.includes(24);
      const cost =
        !visit?.afterRide && !visit?.extra && stallRoute?.bay
          ? iceCream.offer(
              stallRoute,
              at,
              ledger.gold,
              picnic && visit && traffic
                ? () => traffic.bookSnack(visit, stallRoute, iceCream)
                : undefined,
            )
          : 0;
      if (cost) {
        bookOperatingGold(ledger, -cost);
        ledger.iceCreamSupplies += cost;
        usedIceCream(ticket, at, iceCreamRank);
        if (visit) traffic?.snack(visit, cost);
      } else if (choices.length && !visit?.snack && !visit?.afterRide && !visit?.extra) {
        guestVisits.advance(stops, at);
        const schedule =
          picnic && visit && traffic ? traffic.facilityTimetable(visit, choices) : undefined;
        const scheduled = guestVisits.offer(choices, ticket, at, visitSeconds, schedule);
        if (scheduled && schedule && traffic && visit)
          traffic.followStop(visit, scheduled.stop.tile, scheduled.leaves);
      }
    }
    if (!hasGoldRoomForTicket(ledger.gold, goldCapacity, ticketPrice)) {
      ledger.firstBlockAt ??= at;
      openUntil = Math.min(openUntil, at);
      ledger.visitorCarry = 0;
    }
  }
  guestVisits.advance(stops, end);
  branch?.finishInterval(end);
  progress?.end(end, openUntil);
  return peakOccupancy;
}

@Injectable()
export class ParkOperationsService {
  constructor(private readonly prisma: PrismaService) {}

  /** All demand-changing writes use this park lock before touching animals/currency. */
  async dutyState(userId: string, input?: DutyRequest) {
    return this.prisma.$transaction(async (tx) => {
      await this.settleInTransaction(tx, userId, !!input);
      const list = input ? await requestDuty(tx, userId, input) : await duties(tx, userId);
      return list.sort(dutyOrder);
    });
  }
  async settleInTransaction(
    tx: Tx,
    userId: string,
    heartbeat = false,
    now?: Date,
    careChange?: CareChange,
  ) {
    const locked = await tx.$queryRaw<
      { id: string; miraConstructionQueue: Prisma.JsonValue }[]
    >`SELECT id, "miraConstructionQueue" FROM parks WHERE "userId" = ${userId} FOR UPDATE`;
    const chain = miraFollowup(locked?.[0]?.miraConstructionQueue);
    const orders = await duties(tx, userId);
    const wallTime = now ?? new Date();
    const due = orders
      .filter((d) => d.status === 'pending' && d.due <= wallTime.getTime())
      .sort(dutyOrder);
    const boundaries = new Set(due.map((d) => d.due));
    if (chain && chain.starts <= wallTime.getTime()) boundaries.add(chain.starts);
    if (!boundaries.size) return this.settleSegment(tx, userId, heartbeat, wallTime, careChange);
    // Bill at the actual shift boundary. A long absence cannot borrow from later sales.
    const parts = [];
    for (const at of [...boundaries].sort((a, b) => a - b)) {
      const part = await this.settleSegment(tx, userId, false, new Date(at));
      parts.push(part);
      if (chain?.starts === at) await beginMiraFollowup(tx, locked[0].id, chain, part.settledAt);
      for (const row of due.filter((d) => d.due === at))
        await startDuty(tx, userId, row, part.settledAt);
    }
    if (due.length) await saveDuties(tx, userId, orders);
    const last = await this.settleSegment(tx, userId, heartbeat, wallTime, careChange);
    for (const part of parts)
      for (const key of [
        'visitors',
        'gross',
        'rideGold',
        'resortGold',
        'maintenance',
        'offlineHours',
      ] as const)
        last[key] += part[key];
    return last;
  }
  private async settleSegment(
    tx: Tx,
    userId: string,
    heartbeat = false,
    now?: Date,
    careChange?: CareChange,
  ) {
    const park = await tx.park.findUnique({
      where: { userId },
      include: {
        ...teamInclude,
        buildings: true,
        dinosaurs: true,
        technologyResearch: settlementResearch,
        growthClaims: {
          where: { goalId: { startsWith: levelEntryPrefix } },
          orderBy: { goalId: 'desc' },
          take: 1,
          select: { goalId: true, claimedAt: true },
        },
        firstSynthesis: firstExhibitionSelection,
        rideVenues: true,
      },
    });
    if (!park) throw new NotFoundException('파크를 찾을 수 없습니다.');
    const recoveryOpening = readRecoveryOpening(park.recoveryOpening);
    await tx.$queryRaw`SELECT id FROM currencies WHERE "userId" = ${userId} FOR UPDATE`;
    const currency = await tx.currency.findUniqueOrThrow({ where: { userId } });
    const wallTime = now ?? new Date();
    const from = park.economySettledAt?.getTime() ?? wallTime.getTime();
    const end = Math.max(from, wallTime.getTime());
    if (park.researchReservation) {
      const started = await settleResearchReservation(tx, park, userId, end);
      if (started) park.technologyResearch.push(started);
    }
    // Promotion settles the previous level before granting XP. The last settlement is
    // also a safe lower bound for existing saves that predate per-level activity.
    if (
      park.level >= 20 &&
      park.level < 50 &&
      park.growthClaims?.[0]?.goalId !== levelEntryId(park.level)
    )
      await tx.parkGrowthClaim.createMany({
        data: [
          { parkId: park.id, goalId: levelEntryId(park.level), claimedAt: new Date(from), xp: 0 },
        ],
        skipDuplicates: true,
      });
    const roster = new KeeperSchedule(park, from);
    const onlineUntil = park.onlineUntil?.getTime() ?? from;
    const traffic = new TrafficLedger(park.harborService, park.growthJournal, onlineUntil);
    const recoveryVisitEnd = recoveryOpening ? onlineUntil + RECOVERY_VISIT_WINDOW_MS : null;
    const recoveryAt = (at: number) => recoveryOpening && recoveryOpening.startedAt <= at;
    const admissionPriceAt = (at: number) => {
      if (recoveryAt(at)) return 0;
      return at < onlineUntil ? PARK_ADMISSION.ticketPrice : PARK_ADMISSION.offlineTicketPrice;
    };
    const site = structuredClone(readBranch(park.harborService));
    const branchStartGuests = site?.totalVisitors ?? 0;
    const branchStartFees = site?.operatingGold ?? 0;
    const savedLoan = readRecoveryLoan(park.recoveryLoan);
    const repayment = savedLoan.principal ? new ParkRecoveryRepayment(savedLoan) : undefined;
    if (!recoveryAt(from)) repayment?.begin(from);
    const openingLimits = getStorageLimits(park.buildings, from, park.technologyResearch);
    const initialTicketPrice = admissionPriceAt(from);
    const ledger: AdmissionLedger = {
      gold: currency.gold,
      ticketPrice: initialTicketPrice,
      admissionGold: 0,
      rideGold: 0,
      resortGold: 0,
      iceCreamSupplies: 0,
      visitors: 0,
      recoveryVisitors: 0,
      maintenance: 0,
      repayment,
      repaymentMovement: 0,
      visitorCarry: hasGoldRoomForTicket(
        currency.gold,
        openingLimits.goldCapacity,
        initialTicketPrice,
      )
        ? park.visitorRemainder
        : 0,
      upkeepCarry: park.maintenanceRemainder,
      departures: readDepartures(park.visitorDepartures),
      departureHead: 0,
    };
    const queue =
      park.isOpen && !recoveryOpening
        ? new ParkGateQueue(park.harborService, from, ledger.departures)
        : undefined;
    // An already-open save predating the manifest has a crossing in progress.
    // Even if the vault is full the passengers can still disembark and wait.
    if (queue && !harborRecord(park.harborService).gate) {
      const opening = admissionSnapshot(park, from);
      queue.dispatch(from, opening.harbor, opening.visitorsPerMinute);
    }
    // Resolve generated roads once before scheduling paid walks. Their saved
    // graph may prefer a different route than the initial construction search.
    const automaticRoads =
      readParkRoadTiles(park.roadLayout) === null && park.buildings.length >= 2;
    const startRoads =
      automaticRoads && !park.buildings.some((b) => b.status === 'CONSTRUCTING')
        ? admissionSnapshot(park, from)
        : undefined;
    const seeded =
      startRoads?.boundaryReady && startRoads.connectedHabitatIds.length
        ? startRoads.pathTiles
        : undefined;
    let afterCare = seeded ? { ...park, roadLayout: seeded as Prisma.JsonValue } : park;
    const keeperHarvests = new Set<string>();
    let keeperFeedGold = 0;
    const careEvents = new Set<number>();
    const settleKeeperRound = async (at: number) => {
      while (roster.nextAt() <= at) {
        const settledRoundAt = roster.nextAt();
        for (const job of roster.take(afterCare, settledRoundAt)) {
          const managedHabitat = job.home;
          const { keeper } = job.state;
          const { selected, uncovered } = keeperMeals(
            afterCare.dinosaurs.filter((d) =>
              contains(managedHabitat, { x: d.positionX, y: d.positionY }),
            ),
            keeper,
            settledRoundAt,
            afterCare,
            job.assigned,
          );
          let spent = 0;
          const protection = keeper.goal;
          const valid =
            !protection ||
            (!recoveryAt(settledRoundAt) &&
              sameCost(
                protection,
                await investmentCost(tx, userId, new Date(settledRoundAt), protection.key),
              ));
          ledger.ticketPrice = admissionPriceAt(settledRoundAt);
          if (!recoveryAt(settledRoundAt)) repayment?.closeDue(settledRoundAt);
          const fed = new Map<string, (typeof park.dinosaurs)[number]>();
          const useStock = keeper.employed || keeper.usesSharedFeed;
          const { feedSpent, factoryFeedSpent, harvested } = useStock
            ? await drawKeeperFeed(tx, park, settledRoundAt, selected.length)
            : { feedSpent: 0, factoryFeedSpent: 0, harvested: [] };
          for (const draw of harvested) keeperHarvests.add(draw.buildingId);
          for (const animal of selected) {
            const id = animal.id;
            if (useStock && fed.size >= feedSpent) {
              if (
                keeper.employed ||
                !valid ||
                ledger.gold < FEEDING_GOLD_COST + (protection?.gold ?? 0) ||
                spent + FEEDING_GOLD_COST > (keeper.allowance ?? Infinity)
              )
                break;
              spent += FEEDING_GOLD_COST;
              bookOperatingGold(ledger, -FEEDING_GOLD_COST);
              keeperFeedGold += FEEDING_GOLD_COST;
            }
            const dinosaur = {
              ...animal,
              lastFedAt: new Date(settledRoundAt),
              happiness: Math.min(
                MAX_HAPPINESS,
                animal.happiness +
                  FEEDING_HAPPINESS_GAIN +
                  effectOf(researchAt(park.technologyResearch, settledRoundAt), 'care-nutrition'),
              ),
              hunger: 0,
              careProgress: null,
            };
            fed.set(id, dinosaur);
            await recordPolicyFeeding(
              tx,
              {
                ...afterCare,
                harborService: { ...harborRecord(park.harborService), traffic: traffic.data },
              },
              dinosaur,
              new Date(settledRoundAt),
            );
            await tx.dinosaur.update({
              where: { id },
              data: {
                lastFedAt: dinosaur.lastFedAt,
                happiness: dinosaur.happiness,
                hunger: dinosaur.hunger,
                careProgress: Prisma.DbNull,
              },
            });
          }
          if (fed.size)
            afterCare = {
              ...afterCare,
              dinosaurs: afterCare.dinosaurs.map((dino) => fed.get(dino.id) ?? dino),
            };
          for (const dino of fed.values()) {
            for (const point of dinosaurCareBoundaries(dino, afterCare, settledRoundAt, end))
              careEvents.add(point);
          }
          roster.complete(job, {
            fed: fed.size,
            completedAt: new Date(settledRoundAt).toISOString(),
            ...(useStock && {
              feedSpent,
              ...(factoryFeedSpent && { factoryFeedSpent }),
              goldSpent: spent,
              unfed: selected.length - fed.size,
              ...(uncovered.length > 0 && { uncovered: uncovered.length }),
            }),
          });
        }
      }
    };
    const achievedMilestones = new Set<string>();
    const paidGuideExhibits = new Map<string, boolean>();
    const guideActions: GuideAction[] = [];
    const training = end > from ? await fieldTraining(tx, userId, teamOf(park)) : undefined;
    const doctorId = training && support(teamOf(park), 'medical').figureId;
    const doctor = doctorId && teamOf(park).find((m) => m.figureId === doctorId && m.level < 10);
    const securityActivities = new Map<string, FigureActivity>();
    let forestAdmission = false;
    let themedAdmission = false;
    const rideTraining = await loadRideTraining(tx, park);
    let trainingChanged = false;
    const rideVenues = park.rideVenues ?? [];
    const scheduledRides = mateoSchedule(park, rideVenues, from);
    const rides =
      park.leaderId === 'mateo' && rideVenues.length > 0
        ? new ParkRideSettlement(rideVenues, onlineUntil, (id, due, amount) =>
            traffic.payRide(id, due, amount),
          )
        : null;
    if (rides) {
      traffic.rideSchedule = rides;
      rides.observation = scheduledRides.observe;
      rides.trials = scheduledRides.entries.filter((r) => r.at >= from);
    }
    const resort =
      park.resortService ||
      park.buildings.some(({ typeId }) => typeId === PARK_RESORT.buildingTypeId)
        ? new ParkResortSettlement(park.resortService, (due) => traffic.payRoom(due))
        : null;
    const iceCream = new ParkIceCreamSettlement(park.iceCreamService);
    let progress: OutcomeLedger | undefined;
    if (park.level >= 20) {
      const j = journal(park.growthJournal);
      if (!park.growthJournal || ((j.policy || j.staff) && !j.legacyInitialized)) {
        j.legacyInitialized = true;
        const flags = await tx.storyFlag.findMany({
          where: {
            userId,
            OR: growthExhibitEvidencePrefixes.map((startsWith) => ({ flagId: { startsWith } })),
          },
          select: { flagId: true },
        });
        const names = new Set(flags.map((f) => f.flagId));
        j.baseline = countGrowthExhibitAchievements(names);
        const used = await tx.parkGrowthClaim.findMany({
          where: { parkId: park.id, goalId: { startsWith: 'growth-amenity-used:' } },
          select: { goalId: true },
        });
        for (const { goalId } of used)
          j.earned[
            'legacyService:' + goalId.slice('growth-amenity-used:'.length).split(/[|:]/)[0]
          ] = -1;
        for (const flag of names) {
          if (flag.startsWith(growthExpandedExhibitFlag('')))
            j.earned['legacyExpansion:' + flag.slice(growthExpandedExhibitFlag('').length)] = -1;
          if (flag.startsWith(growthPaidSpeciesPrefix))
            j.earned['species:' + flag.slice(growthPaidSpeciesPrefix.length)] = -1;
          if (flag.startsWith(personalExhibitVisitPrefix))
            j.earned['exhibit:' + flag.slice(personalExhibitVisitPrefix.length)] = -1;
        }
      }
      const current = park.growthClaims?.[0];
      progress = new OutcomeLedger(
        j,
        park.level,
        j.projects?.since ??
          (current?.goalId === levelEntryId(park.level) ? current.claimedAt.getTime() : from),
        traffic,
      );
    }
    // Younger parks also use actual walking arrivals, without granting late-game goals.
    const visits = progress ?? new OutcomeLedger(journal(null), park.level, from, traffic);
    if (!progress) visits.data.walk = traffic.data.walk;
    if (doctor && visits && training) {
      visits.monitorDoctor = true;
      if (!progress && !visits.data.walk.length) visits.data.walk = training.worker.data.walk ?? [];
    }
    const guestVisits = new GuestFacilityVisits(
      park.guestFacilityVisits,
      progress?.data.turns,
      (use) => progress?.service(use),
    );
    if ((park.admissionCareCompleted || recoveryOpening) && end > from) {
      const points = new Set([from, end]);
      if (progress?.data.projects) projectBoundaries(progress.data.projects, points, from, end);
      repayment?.addBoundaries(points, from, Math.min(end, recoveryOpening?.startedAt ?? end));
      for (const point of [
        onlineUntil,
        recoveryVisitEnd,
        recoveryOpening?.startedAt ?? null,
        ...park.buildings.map((b) => readHabitatEnrichment(b)?.keeper?.prepaidUntil ?? null),
        iceCream.legacyEnd() ?? null,
        ...(journey(park.shuttleService, from)?.trips.flatMap((t) => [t.depart, t.end]) ?? []),
        readHarborUpgrade(park.harborService)?.completesAt ?? null,
        ...park.buildings.map(completionTime),
        ...park.buildings.map((b) => b.createdAt.getTime()),
        ...park.dinosaurs.map((d) => d.createdAt.getTime()),
        ...rideVenues.map((venue) => venue.createdAt.getTime()),
        ...scheduledRides.entries.map((r) => r.at),
        ...(park.technologyResearch ?? []).map((research) => research.completesAt.getTime()),
      ]) {
        if (point !== null && point > from && point < end) points.add(point);
      }
      // Integrate each state interval exactly, independent of polling partitions.
      for (const dino of park.dinosaurs) {
        for (const point of dinosaurCareBoundaries(dino, park, from, end)) points.add(point);
      }
      if (park.leaderId === 'alex' && progress?.data.recoveryCare) {
        for (const row of Object.values(progress.data.recoveryCare)) {
          const due = from + 3_600_000 - row.comfortableMs;
          if (row.warned && due > from && due < end) points.add(due);
        }
      }
      const sorted = [...points].sort((a, b) => a - b);
      let next = 1;
      for (let a = from, b = end; a < end; a = b) {
        if (roster.nextAt() <= a) await settleKeeperRound(a);
        // A successful meal resets the resident's timeline. Insert new
        // hunger/mood boundaries only after we know who really ate.
        for (const event of careEvents) {
          if (event <= a || points.has(event)) continue;
          points.add(event);
          let low = next,
            high = sorted.length;
          while (low < high) {
            const mid = (low + high) >>> 1;
            if (sorted[mid] < event) low = mid + 1;
            else high = mid;
          }
          sorted.splice(low, 0, event);
        }
        careEvents.clear();
        while (sorted[next] <= a) next++;
        b = Math.min(sorted[next], roster.nextAt());
        if (rideTraining.active && advanceRideTraining(rideTraining, afterCare, a, b))
          trainingChanged = true;
        if (!park.admissionCareCompleted && (recoveryOpening?.startedAt ?? Infinity) > a) continue;
        if (recoveryVisitEnd !== null && a >= recoveryVisitEnd) continue;
        const goldCapacity = getStorageLimits(
          park.buildings,
          a,
          park.technologyResearch,
        ).goldCapacity;
        ledger.ticketPrice = admissionPriceAt(a);
        if (resort) checkoutResort(ledger, resort, a, goldCapacity);
        // A completed vault keeps its operating pause through care and world-state transitions.
        if (
          ledger.ticketPrice &&
          ledger.gold === goldCapacity &&
          !rides?.hasPendingRide() &&
          !traffic.data.current.length
        ) {
          // A local time trial has no paid tickets. A full vault suspends
          // admissions without losing an approved start or its rest period.
          if (rides && scheduledRides.entries.some((r) => r.at === a)) {
            rides.setOperatingVenuePrices(
              operatingRidePrices(
                afterCare,
                rideVenues,
                rideTraining.completed,
                admissionSnapshot(afterCare, a),
                a,
              ),
            );
            runTrial(rides, scheduledRides.entries, traffic.data.races, a);
          }
          if (site) suspendRoute(site, b);
          visits.pause(a);
          traffic.advance(b);
          repayment?.closeDue(a);
          clearDepartures(ledger, b);
          continue;
        }
        const snapshot = admissionSnapshot(afterCare, a);
        if (rides) {
          rides.setOperatingVenuePrices(
            operatingRidePrices(afterCare, rideVenues, rideTraining.completed, snapshot, a),
          );
          checkoutRides(ledger, rides, a, goldCapacity);
          runTrial(rides, scheduledRides.entries, traffic.data.races, a);
        }
        if (!snapshot.isRecovery) repayment?.closeDue(a);
        const upkeepRate = snapshot.isRecovery
          ? 0
          : a < onlineUntil
            ? 1
            : getOfflineMaintenanceRate(park.level);
        let visitorRate =
          a < onlineUntil
            ? snapshot.visitorsPerMinute
            : getOfflineAdmissionRate(
                snapshot.visitorsPerMinute,
                park.level,
                snapshot.isRecovery,
                snapshot.offlineBoost,
              );
        let forecast = snapshot.visitorsPerMinute;
        let transit: BranchTransit | undefined;
        if (site) {
          const branchLedger = new TrafficLedger(site, park.growthJournal, onlineUntil);
          // The next-ten ticket trial is scoped to the main gate.
          delete branchLedger.plan.once;
          delete branchLedger.plan.throughTicket;
          const local =
            site.open &&
            site.vehicle &&
            queue &&
            visitorRate > 0 &&
            snapshot.admittingVisitors &&
            !snapshot.isRecovery
              ? branchExhibits(afterCare, site, a, branchLedger)
              : null;
          if (local?.capacity && local.demandPerMinute > 0) {
            const rates = splitTraffic(snapshot, site, local, park.level, a < onlineUntil);
            visitorRate = rates.main;
            forecast = rates.forecast;
            site.traffic = branchLedger.data;
            transit = new BranchTransit(
              site,
              local,
              rates.local,
              snapshot.visitSeconds,
              (amount) => {
                bookOperatingGold(ledger, amount);
                if (amount > 0) {
                  ledger.admissionGold += amount;
                  ledger.visitors++;
                } else ledger.maintenance -= amount;
              },
              (id, species, at) => {
                progress?.recordExhibitArrival(id, species, at);
                achievedMilestones.add(personalExhibitVisitFlag(id));
                for (const s of species) achievedMilestones.add(growthPaidSpeciesFlag(s));
                if (park.level >= 20) paidGuideExhibits.set(id, false);
              },
              branchLedger,
            );
          } else suspendRoute(site, b);
        }
        const previouslyPaid = ledger.visitors;
        const previousBranch = site?.totalVisitors ?? 0;
        const trading = () =>
          ledger.admissionGold +
          ledger.rideGold +
          ledger.resortGold -
          ledger.maintenance -
          ledger.iceCreamSupplies;
        const prior = trading();
        const opening = progress?.data.projects?.opening;
        const countNet = opening && !opening.completed;
        const iceCreamShop =
          snapshot.stallRoute &&
          park.buildings.find((b) => b.id === snapshot.stallRoute?.buildingId);
        if (visits) {
          const context = afterCare;
          visits.begin(
            context,
            snapshot,
            a,
            ledger.departures.length - ledger.departureHead,
            qualifyingPersonalExhibitIds(context, snapshot, a),
            hasGoldRoomForTicket(ledger.gold, goldCapacity, ledger.ticketPrice),
          );
        }
        const peakOccupancy = settleAdmissionInterval(
          ledger,
          a,
          b,
          visitorRate / 60,
          (snapshot.hourlyMaintenance * upkeepRate) / 3600,
          snapshot.occupancyCapacity,
          snapshot.visitSeconds,
          goldCapacity,
          rides,
          park.totalVisitors + previouslyPaid - previousBranch,
          resort,
          snapshot.harbor.level === 3 && !!snapshot.resortPath,
          iceCream,
          snapshot.admittingVisitors ? snapshot.stallRoute : undefined,
          guestVisits,
          snapshot.guestStops,
          iceCreamShop ? completedOperatingLevel(iceCreamShop, a) : 0,
          (ticket, at, rank) => {
            if (!iceCreamShop || park.level < 20 || snapshot.isRecovery) return;
            const key = iceCreamShop.id + ':' + rank;
            progress?.service({
              kind: 'facility-use',
              building: iceCreamShop.id,
              type: iceCreamShop.typeId,
              rank,
              ticket,
              at,
            });
            if (!guestVisits.uses.has(key))
              guestVisits.uses.set(key, {
                kind: 'facility-use',
                building: iceCreamShop.id,
                type: iceCreamShop.typeId,
                rank,
                ticket,
                at,
              });
          },
          visits,
          queue && { queue, harbor: snapshot.harbor, forecast },
          transit,
        );
        if (progress && park.leaderId === 'alex') {
          for (const id of progress.recoveredResidents()) {
            const dino = afterCare.dinosaurs.find((d) => d.id === id);
            if (!dino) continue;
            const careProgress = restoreAlexMood(dino, afterCare, b);
            await tx.dinosaur.update({ where: { id }, data: { careProgress } });
            dino.careProgress = careProgress;
          }
        }
        if (
          doctor &&
          visits &&
          training &&
          snapshot.admittingVisitors &&
          !snapshot.isRecovery &&
          park.buildings.some((b) => b.id === doctor.assignedBuildingId && activeAt(b, a))
        ) {
          training.worker.observe(
            doctor.figureId,
            a,
            visits.openUntil,
            visits.healthyExhibits,
            visits.doctorArrivals,
          );
        }
        if (snapshot.admittingVisitors && !snapshot.isRecovery) {
          const mainPaid =
            ledger.visitors - previouslyPaid - ((site?.totalVisitors ?? 0) - previousBranch);
          if (countNet && progress && progress.projectAreas.length >= 3)
            opening.net += trading() - prior;
          if (training && mainPaid > 0) {
            for (const id of snapshot.fieldStaff) {
              training.worker.admit(id, mainPaid);
            }
          }
          if (mainPaid > 0 || visits.intervalArrivals.size) {
            // A sale is not evidence of a visit. A walk can also finish in a
            // later interval with no new sales, so consume the arrivals here.
            const watched = [...snapshot.exhibits.values()].filter(({ id }) =>
              visits.intervalArrivals.has(id),
            );
            const safeExhibits = qualifyingPersonalExhibitIds(park, snapshot, a);
            if (mainPaid > 0)
              for (const target of PARK_GROWTH_CONNECTED_EXHIBIT_TARGETS)
                if (safeExhibits.size >= target)
                  achievedMilestones.add(connectedExhibitsGrowthFlag(target));
            const marineExhibits = qualifyingMarineExhibitIds(park, snapshot, a);
            const flowerBeds = park.buildings.filter(
              (building) => building.typeId === 'decoration-flower-bed' && activeAt(building, a),
            ).length;
            if (watched.some(({ id }) => marineExhibits.has(id)))
              achievedMilestones.add(MARINE_OBSERVATION_FLAG);
            const watchedSafeDinosaurIds = new Set<string>();
            for (const { id } of watched) {
              if (!safeExhibits.has(id)) continue;
              achievedMilestones.add(personalExhibitVisitFlag(id));
              if (park.level >= 20 && !paidGuideExhibits.has(id)) paidGuideExhibits.set(id, false);
              if (exhibitUsesExpandedHabitat(park, snapshot, id)) {
                achievedMilestones.add(EXPANDED_HABITAT_OBSERVATION_FLAG);
                achievedMilestones.add(growthExpandedExhibitFlag(id));
                if (park.level >= 20) paidGuideExhibits.set(id, true);
              }
              for (const dinosaurId of snapshot.exhibits.get(id)?.dinosaurIds ?? [])
                watchedSafeDinosaurIds.add(dinosaurId);
              if (
                flowerBeds >= 3 &&
                park.buildings.some(
                  (building) => building.id === id && building.typeId === 'habitat-forest',
                )
              )
                forestAdmission = true;
            }
            for (const dinosaur of park.dinosaurs) {
              if (watchedSafeDinosaurIds.has(dinosaur.id))
                achievedMilestones.add(growthPaidSpeciesFlag(dinosaur.speciesId));
            }
            for (const evidence of safeSecurityGpActivities(
              park,
              watchedSafeDinosaurIds,
              new Date(a),
            ))
              securityActivities.set(`${evidence.key}:${evidence.subjectId}`, evidence);
            themedAdmission ||= watched.length > 0 && snapshot.themedExhibition.active;
          }
          for (const milestone of operationsMilestones) {
            if (
              snapshot.exhibits.size >= milestone.exhibits &&
              peakOccupancy >= operationsVisitorTarget(milestone.visitors, snapshot.visitSeconds)
            )
              achievedMilestones.add(milestone.flagId);
          }
        }
      }
    }
    if (trainingChanged) await saveRideTraining(tx, park, rideTraining);
    await settleKeeperRound(end);
    await roster.flush(tx);
    ledger.ticketPrice = admissionPriceAt(end);
    if (resort)
      checkoutResort(
        ledger,
        resort,
        end,
        getStorageLimits(park.buildings, end, park.technologyResearch).goldCapacity,
      );
    if (rides) {
      if (rides.hasPendingRide() || scheduledRides.entries.some((r) => r.at === end)) {
        const prices = park.admissionCareCompleted
          ? operatingRidePrices(
              afterCare,
              rideVenues,
              rideTraining.completed,
              admissionSnapshot(afterCare, end),
              end,
            )
          : new Map<string, number>();
        rides.setOperatingVenuePrices(prices);
        checkoutRides(
          ledger,
          rides,
          end,
          getStorageLimits(park.buildings, end, park.technologyResearch).goldCapacity,
        );
        runTrial(rides, scheduledRides.entries, traffic.data.races, end);
      }
      for (const r of rides.paid) progress?.ride(r.species, r.at);
      for (const { id, data } of rides.updates()) {
        await tx.parkRideVenue.update({ where: { id }, data });
      }
    }
    if (teamOf(park).length) {
      await settleSupport(tx, userId, new Date(end));
      if (doctor && visits && !progress && training) training.worker.data.walk = visits.data.walk;
      await training?.save();
    }
    if (!recoveryAt(end)) repayment?.closeDue(end);
    await recordFigureActivities(tx, userId, [
      ...securityActivities.values(),
      ...(forestAdmission ? [{ key: FIGURE_ACTIVITY.forestAdmission, subjectId: 'first' }] : []),
      ...(themedAdmission ? [{ key: FIGURE_ACTIVITY.themedAdmission, subjectId: 'first' }] : []),
    ]);
    if (achievedMilestones.size) {
      // Keep these achievements independent of the route used to earn the level's XP.
      const recorded = await tx.storyFlag.findMany({
        where: { userId, flagId: { in: [...achievedMilestones] } },
        select: { flagId: true },
      });
      for (const { flagId } of recorded) achievedMilestones.delete(flagId);
      if (
        park.level >= 20 &&
        [...achievedMilestones].some((flag) => flag.startsWith(growthPaidSpeciesPrefix))
      )
        guideActions.push({ kind: 'new-species-view' });
      for (const [building, expanded] of paidGuideExhibits) {
        guideActions.push({
          kind: 'paid',
          building,
          expanded,
          firstVisit: achievedMilestones.has(personalExhibitVisitFlag(building)),
          firstExpansion: achievedMilestones.has(growthExpandedExhibitFlag(building)),
        });
      }
      if (achievedMilestones.size) {
        await tx.storyFlag.createMany({
          data: [...achievedMilestones].map((flagId) => ({ userId, flagId, value: true })),
          skipDuplicates: true,
        });
      }
    }
    iceCream.advance(end);
    // Departures still happen after the vault fills or the park closes.
    clearDepartures(ledger, end);
    const {
      visitors,
      recoveryVisitors,
      maintenance,
      rideGold,
      resortGold,
      iceCreamSupplies,
      admissionGold: gross,
      repaymentMovement,
    } = ledger;
    const priorRecoveryIntro = park.recoveryIntroVisitors ?? 0;
    const remainingIntro = park.firstVisitorsRewarded
      ? 0
      : Math.max(0, PARK_ADMISSION.firstVisitorsTarget - park.totalVisitors - priorRecoveryIntro);
    const recoveryIntroVisitors = priorRecoveryIntro + Math.min(remainingIntro, recoveryVisitors);
    let level = park.level,
      exp = park.exp;
    const reward =
      !park.firstVisitorsRewarded &&
      park.totalVisitors + visitors + recoveryIntroVisitors >= PARK_ADMISSION.firstVisitorsTarget;
    if (reward) {
      exp += PARK_ADMISSION.firstVisitorsXp;
      while (level < 50 && exp >= getParkLevelExperience(level)) {
        exp -= getParkLevelExperience(level);
        level++;
      }
    }
    const initialRoads = automaticRoads && !seeded ? admissionSnapshot(afterCare, end) : undefined;
    const seedRoads =
      seeded ??
      (initialRoads?.boundaryReady && initialRoads.connectedHabitatIds.length
        ? initialRoads.pathTiles
        : undefined);
    const routeGold = (site?.operatingGold ?? 0) - branchStartFees;
    const branchIncome =
      ((site?.totalVisitors ?? 0) - branchStartGuests) * PARK_ADMISSION.ticketPrice;
    const harborWithBranch = site
      ? (storeBranch(park.harborService, site) as Prisma.JsonObject)
      : park.harborService;
    traffic.advance(end);
    traffic.data.walk = progress ? [] : visits.data.walk;
    const resortUpdate = resort?.update();
    const iceCreamUpdate = iceCream.update();
    await tx.park.update({
      where: { id: park.id },
      data: {
        economySettledAt: new Date(end),
        ...(heartbeat
          ? { onlineUntil: new Date(end + PARK_ADMISSION.onlineGraceSeconds * 1000) }
          : {}),
        ...((queue || site || harborRecord(park.harborService).traffic) && {
          harborService: {
            ...(queue?.save(harborWithBranch, end) ?? harborRecord(harborWithBranch)),
            traffic: traffic.data as unknown as Prisma.InputJsonObject,
          },
        }),
        visitorRemainder: ledger.visitorCarry,
        visitorDepartures: ledger.departures.slice(ledger.departureHead),
        maintenanceRemainder: ledger.upkeepCarry,
        totalVisitors: { increment: visitors },
        totalAdmissionGold: { increment: gross },
        ...(recoveryIntroVisitors !== priorRecoveryIntro && {
          recoveryIntroVisitors,
        }),
        ...(repayment && { recoveryLoan: repayment.state }),
        ...(resortUpdate ? { resortService: resortUpdate } : {}),
        ...(progress && { growthJournal: asJournalJson(progress.data) }),
        ...(guestVisits.changed && {
          guestFacilityVisits: guestVisits.save() as unknown as Prisma.InputJsonValue,
        }),
        ...(iceCreamUpdate
          ? { iceCreamService: iceCreamUpdate as unknown as Prisma.InputJsonValue }
          : {}),
        ...(seedRoads?.length ? { roadLayout: seedRoads } : {}),
        ...(reward ? { firstVisitorsRewarded: true, level, exp } : {}),
      },
    });
    if (
      gross ||
      maintenance ||
      rideGold ||
      resortGold ||
      iceCreamSupplies ||
      keeperFeedGold ||
      repaymentMovement
    ) {
      const earnedGold = gross + rideGold + resortGold;
      const operatingCosts = maintenance + iceCreamSupplies + keeperFeedGold;
      const grossBalance = currency.gold + earnedGold;
      // Receipts are aggregates. Post upkeep first if it already fits the opening
      // balance and avoids showing a temporary aggregate above the vault limit.
      const upkeepFirst =
        grossBalance >
          getStorageLimits(park.buildings, end, park.technologyResearch).goldCapacity &&
        operatingCosts + Math.max(0, repaymentMovement) <= currency.gold;
      const credits = [
        { amount: gross - branchIncome, reason: '방문객 입장료' },
        { amount: branchIncome, reason: '지점 입장료' },
        { amount: rideGold, reason: '공룡 탑승료' },
        { amount: resortGold, reason: '리조트 숙박료' },
      ];
      const upkeep = { amount: -maintenance + routeGold, reason: '파크 운영 유지비' };
      const transport = { amount: -routeGold, reason: '지점 차량 운행비' };
      const stall = { amount: -iceCreamSupplies, reason: '아이스크림 가게 운영비' };
      const feed = { amount: -keeperFeedGold, reason: '사육사 사료비' };
      const bank = {
        amount: -repaymentMovement,
        reason: repaymentMovement > 0 ? '복구 대출 상환' : '복구 대출 상환 조정',
      };
      let balanceAfter = currency.gold;
      await tx.currency.update({
        where: { userId },
        data: { gold: { increment: earnedGold - operatingCosts - repaymentMovement } },
      });
      const receipts = upkeepFirst
        ? [
            upkeep,
            transport,
            stall,
            feed,
            ...(repaymentMovement > 0 ? [bank, ...credits] : [...credits, bank]),
          ]
        : [...credits, upkeep, transport, stall, feed, bank];
      for (const { amount, reason } of receipts) {
        if (!amount) continue;
        balanceAfter += amount;
        await tx.transaction.create({
          data: {
            userId,
            type: amount > 0 ? 'EARN' : 'SPEND',
            currencyType: 'gold',
            amount,
            reason,
            balanceAfter,
          },
        });
      }
    }
    const finished = park.buildings.filter(
      (b) => b.status !== 'ACTIVE' && (completionTime(b) ?? Infinity) <= end,
    );
    for (const building of finished) {
      if (passiveProductionMaterial(building.typeId) && building.status === 'CONSTRUCTING')
        await initializePassiveProduction(tx, building.id, new Date(completionTime(building)!));
      else if (building.typeId === FEED_FACTORY_TYPE_ID && building.status === 'UPGRADING')
        await checkpointFeedUpgrade(tx, building, new Date(completionTime(building)!));
    }
    if (park.level >= 20) {
      if (park.level >= 20 && from < end) {
        const completedResearch = await tx.parkTechnologyResearch.findMany({
          where: { parkId: park.id, completesAt: { gt: new Date(from), lte: new Date(end) } },
          orderBy: [{ completesAt: 'asc' }, { technologyId: 'asc' }],
          select: { technologyId: true, level: true, completesAt: true },
        });
        for (const row of completedResearch) {
          guideActions.push({ kind: 'research', technology: row.technologyId });
          const uses = await tx.parkGrowthClaim.findMany({
            where: {
              parkId: park.id,
              goalId: { startsWith: 'research-use:' + row.technologyId + ':' + row.level + '|' },
            },
            select: { goalId: true },
          });
          if (uses.length)
            guideActions.push({
              kind: 'application',
              proofs: uses.map((u) => u.goalId.split('|')[1]),
              label: '연구 기술 첫 활용',
              at: row.completesAt.getTime(),
            });
        }
      }
      for (const building of finished)
        guideActions.push({
          kind: 'facility',
          building: building.id,
          type: building.typeId,
          rank: building.level,
          upgrade: building.status === 'UPGRADING',
        });
      for (const building of keeperHarvests) guideActions.push({ kind: 'harvest', building });
      if (progress) {
        for (const u of guestVisits.uses.values())
          guideActions.push({ kind: 'building-use', building: u.building, rank: u.rank, at: u.at });
        for (const b of park.buildings) {
          let usedAt = progress.visits.get(b.id);
          if (visitors > 0 && b.typeId === PARK_ADMISSION.entranceTypeId) usedAt = end;
          if (visitors > 0 && b.typeId === GOLD_VAULT_ID && activeAt(b, end)) {
            const rank = completedOperatingLevel(b, end);
            const prior = park.buildings.map((other) =>
              other.id === b.id ? { ...b, level: rank - 1, status: 'ACTIVE' as const } : other,
            );
            if (ledger.gold > getStorageLimits(prior, end, park.technologyResearch).goldCapacity)
              usedAt = end;
          }
          if (usedAt !== undefined && activeAt(b, usedAt))
            guideActions.push({
              kind: 'building-use',
              building: b.id,
              rank: completedOperatingLevel(b, usedAt),
              at: usedAt,
            });
        }
        guideActions.push(...progress.actions.sort((a, b) => a.at - b.at));
      }
      await recordParkActions(tx, park, guideActions);
    }
    const changedHabitats = [...finished];
    if (careChange && 'buildingId' in careChange) {
      const building = park.buildings.find(({ id }) => id === careChange.buildingId);
      if (building) changedHabitats.push(building);
    }
    const habitats = changedHabitats.filter(
      ({ typeId }) => getBuildingById(typeId)?.category === BuildingCategory.DINOSAUR,
    );
    const dinosaurIds = careChange && 'dinosaurIds' in careChange ? careChange.dinosaurIds : [];
    for (const dinosaur of afterCare.dinosaurs) {
      const inChangedHabitat =
        dinosaur.isInPark &&
        habitats.some((habitat) =>
          contains(habitat, { x: dinosaur.positionX, y: dinosaur.positionY }),
        );
      if (!dinosaurIds.includes(dinosaur.id) && !inChangedHabitat) continue;
      // Natural completion clears completesAt, so retain the exact accrued care phase first.
      const careProgress = dinosaurCareCheckpoint(dinosaur, afterCare, end);
      if (careProgress)
        await tx.dinosaur.update({ where: { id: dinosaur.id }, data: { careProgress } });
    }
    if (finished.length)
      await tx.building.updateMany({
        where: { id: { in: finished.map(({ id }) => id) } },
        data: { status: 'ACTIVE', completesAt: null },
      });
    return {
      visitors,
      gross,
      rideGold,
      resortGold,
      maintenance,
      offlineHours: Math.max(0, end - Math.max(from, onlineUntil)) / 3600000,
      settledAt: new Date(end),
      recoveryOpening,
    };
  }

  async getOperations(userId: string, heartbeat = true): Promise<OperationsWithHarbor> {
    return this.prisma.$transaction(async (tx) => {
      await this.settleInTransaction(tx, userId, heartbeat);
      return this.readOperationsInTransaction(tx, userId);
    });
  }

  async getTheme(userId: string) {
    const park = await this.prisma.park.findUniqueOrThrow({
      where: { userId },
      include: {
        ...teamInclude,
        buildings: true,
        dinosaurs: true,
        technologyResearch: admissionResearch,
      },
    });
    return admissionSnapshot(park, Date.now()).themedExhibition;
  }

  async setTheme(
    userId: string,
    enabled: boolean,
    program: 'herbivore-friends' | 'giant-footprints' = 'herbivore-friends',
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt, recoveryOpening } = await this.settleInTransaction(tx, userId, true);
      if (enabled) assertNormalParkOperation({ recoveryOpening });
      const park = await tx.park.findUniqueOrThrow({
        where: { userId },
        include: {
          ...teamInclude,
          buildings: true,
          dinosaurs: true,
          technologyResearch: admissionResearch,
        },
      });
      const at = settledAt.getTime();
      if (enabled && !admissionSnapshot(park, at).themedExhibition.unlocked)
        throw new BadRequestException('테마 전시 기획 Lv.1을 먼저 완료해주세요.');
      if (
        enabled &&
        program === 'giant-footprints' &&
        !admissionSnapshot(park, at).themedExhibition.giants
      )
        throw new BadRequestException('테마 전시 기획 Lv.2를 먼저 완료해주세요.');
      const themedExhibition = enabled ? program : null;
      await tx.park.update({ where: { id: park.id }, data: { themedExhibition } });
      return admissionSnapshot({ ...park, themedExhibition }, at).themedExhibition;
    });
  }

  async readOperationsInTransaction(tx: Tx, userId: string): Promise<OperationsWithHarbor> {
    const park = await tx.park.findUniqueOrThrow({
      where: { userId },
      include: {
        ...teamInclude,
        buildings: true,
        dinosaurs: true,
        technologyResearch: admissionResearch,
      },
    });
    const currency = await tx.currency.findUniqueOrThrow({ where: { userId } });
    const at = Date.now();
    const snapshot = admissionSnapshot(park, at);
    const roadSuggestion = suggestRoadRepair(park, at, snapshot);
    const feedCandidate =
      currency.gold < FEEDING_GOLD_COST && starterRecoveryFeedDinosaur(park, at, snapshot);
    const starterFeed =
      feedCandidate &&
      !(await tx.storyFlag.findUnique({
        where: { userId_flagId: { userId, flagId: STARTER_RECOVERY_FEED_FLAG } },
        select: { id: true },
      }));
    const occupancy = getParkOccupancy(park.visitorDepartures, at);
    const entrance = snapshot.entrance;
    const platform = park.buildings.find((b) => b.typeId === PARK_ADMISSION.platformTypeId);
    const { goldCapacity, capacityPerMaterial } = getStorageLimits(
      park.buildings,
      at,
      park.technologyResearch,
    );
    const ticketPrice = snapshot.isRecovery ? 0 : PARK_ADMISSION.ticketPrice;
    const admissionPaused = !hasGoldRoomForTicket(currency.gold, goldCapacity, ticketPrice);
    const harbor = snapshot.harbor;
    if (!snapshot.isRecovery) {
      const settled = park.economySettledAt?.getTime() ?? at;
      const departures = readDepartures(park.visitorDepartures);
      const queue = new ParkGateQueue(park.harborService, settled, departures);
      const rate = admissionPaused ? 0 : snapshot.visitorsPerMinute;
      if (rate) queue.dispatch(settled, harbor, rate);
      const vacancyAt =
        departures.length >= snapshot.occupancyCapacity
          ? (departures[departures.length - snapshot.occupancyCapacity] ?? Infinity)
          : settled;
      harbor.traffic = queue.snapshot(settled, rate, park.visitorRemainder, vacancyAt);
      // Match a passenger by voyage and seat, including after reconnect. Never
      // feed display data back into the manifest or assign the same guest twice.
      const stops = new Map(
        readTraffic(park.harborService).current.map((g) => [g.departAt + ':' + g.seat, g]),
      );
      harbor.traffic.visits = harbor.traffic.visits.map((v) => {
        const g = stops.get(v.departAt + ':' + v.seat);
        if (!g) return v;
        return {
          ...v,
          firstStop:
            g.id && !g.interrupted ? { exhibitId: g.id, arrivesAt: g.at, busAt: g.bus } : null,
        };
      });
    }
    const firstSailingAt =
      park.isOpen && !snapshot.isRecovery ? readFirstSailing(park.harborService, at) : null;
    if (firstSailingAt !== null && at - firstSailingAt < 60_000)
      harbor.openingElapsedSeconds = (at - firstSailingAt) / 1000;
    const managedHabitat = park.buildings.find((building) => readHabitatEnrichment(building));
    const resortBuilding = park.buildings.find(
      ({ typeId }) => typeId === PARK_RESORT.buildingTypeId,
    );
    const resortUnlocked = harbor.level === 3;
    const resortStatus = !resortUnlocked
      ? 'locked'
      : !resortBuilding
        ? 'available'
        : !activeAt(resortBuilding, at)
          ? 'constructing'
          : !snapshot.resortPath
            ? 'disconnected'
            : snapshot.visitorsPerMinute > 0
              ? 'open'
              : 'closed';
    const upgrade = harbor.upgrade;
    if (upgrade && !upgrade.completesAt && !upgrade.unavailableReason) {
      const { gold, ...materials } = upgrade.costs;
      if (currency.gold < gold) {
        upgrade.unavailableReason =
          gold > goldCapacity
            ? `파크 금고를 강화해 ${gold.toLocaleString('ko-KR')}골드를 보관하세요.`
            : '골드가 부족해요.';
      } else {
        const stock = await tx.resourceInventory.findMany({
          where: { parkId: park.id, quality: 0, material: { in: Object.keys(materials) } },
          select: { material: true, amount: true },
        });
        const available = new Map(stock.map(({ material, amount }) => [material, amount]));
        const capacityIssue = Object.entries(materials).find(
          ([material, amount]) =>
            amount > capacityPerMaterial && (available.get(material) ?? 0) < amount,
        );
        const missing = Object.entries(materials).flatMap(([material, amount]) => {
          const shortage = amount - (available.get(material) ?? 0);
          const name = EARLY_RESOURCES.find(({ id }) => id === material)?.name ?? material;
          return shortage > 0 ? [`${name} ${shortage}개`] : [];
        });
        if (capacityIssue) {
          const [material, amount] = capacityIssue;
          const name = EARLY_RESOURCES.find(({ id }) => id === material)?.name ?? material;
          upgrade.unavailableReason = `창고를 강화해 ${name} ${amount}개를 보관하세요.`;
        } else if (missing.length) upgrade.unavailableReason = `${missing.join(' · ')} 부족해요.`;
      }
      if (!upgrade.unavailableReason)
        upgrade.unavailableReason = await parkBuilderBlock(tx, park, at);
    }
    const staffTeams = parkStaffTeams(park, at, snapshot);
    const staffAdvice = await readStaffAdvice(tx, park, at, staffTeams);
    return {
      isOpen: park.isOpen,
      ...(starterFeed && feedCandidate ? { starterFeedDinosaurId: feedCandidate.id } : {}),
      earlyParcel: readParkParcelBounds(park.earlyParcel),
      islandParcelIds: park.islandParcelIds,
      islandLayout: resolveParkIslandLayout(
        park.gridSizeX,
        park.gridSizeY,
        readParkParcelBounds(park.earlyParcel),
      ),
      ...(snapshot.iceCream && {
        iceCream: {
          ...snapshot.iceCream,
          cleaner: {
            ...snapshot.iceCream.cleaner,
            legacyBooking:
              !!snapshot.iceCream.cleaner.activeUntil &&
              (await duties(tx, userId)).some(
                (row) => row.id === snapshot.iceCream?.buildingId && row.status === 'pending',
              ),
          },
        },
      }),
      habitatEnrichments: park.buildings
        .filter((b) => readHabitatEnrichment(b))
        .map((b) => ({ habitatId: b.id, props: worldEnrichment(b) })),
      ...(managedHabitat && {
        habitatEnrichment: { habitatId: managedHabitat.id, props: worldEnrichment(managedHabitat) },
      }),
      canOpen: snapshot.canOpen,
      openingRequirements: snapshot.requirements,
      ticketPrice,
      visitorsPerMinute: snapshot.visitorsPerMinute,
      offlineVisitorsPerMinute: getOfflineAdmissionRate(
        snapshot.visitorsPerMinute,
        park.level,
        snapshot.isRecovery,
        snapshot.offlineBoost,
      ),
      demandPerMinute: snapshot.demand,
      capacity: snapshot.capacity,
      occupancy: {
        current: occupancy,
        capacity: snapshot.occupancyCapacity,
        visitSeconds: snapshot.visitSeconds,
      },
      admission: admissionDiagnosis(
        snapshot,
        platform,
        at,
        occupancy,
        park.level === 50 &&
          snapshot.admittingVisitors &&
          !admissionPaused &&
          !snapshot.isRecovery &&
          (journal(park.growthJournal).projects?.tour?.end ?? 0) > at
          ? journal(park.growthJournal).projects?.tour?.id
          : undefined,
      ),
      harbor,
      resort: {
        unlocked: resortUnlocked,
        buildingId: resortBuilding?.id ?? null,
        status: resortStatus,
        roomCapacity: PARK_RESORT.roomCapacity,
        staySeconds: PARK_RESORT.staySeconds,
        ticketGold: PARK_RESORT.ticketGold,
        ...new ParkResortSettlement(park.resortService).summary(at),
        ...(snapshot.resortPath ? { visitorPath: snapshot.resortPath } : {}),
      },
      shuttle: snapshot.shuttle.state,
      totalVisitors: park.totalVisitors,
      totalAdmissionGold: park.totalAdmissionGold,
      hourlyMaintenance: snapshot.isRecovery ? 0 : snapshot.hourlyMaintenance,
      staffHourlyGold: snapshot.staffHourlyGold,
      staffTeams,
      staffAdvice,
      gold: currency.gold,
      goldVault: {
        capacity: goldCapacity,
        admissionPaused,
      },
      security: {
        used: parkExhibitRiskPoints(park, at),
        capacity: parkSecurity(park.buildings, at)?.riskCapacity ?? 0,
      },
      parkLevel: park.level,
      firstVisitorsGoal: {
        current: Math.min(
          park.totalVisitors + (park.recoveryIntroVisitors ?? 0),
          PARK_ADMISSION.firstVisitorsTarget,
        ),
        target: PARK_ADMISSION.firstVisitorsTarget,
        rewarded: park.firstVisitorsRewarded,
      },
      pathTiles: snapshot.pathTiles,
      ...(roadSuggestion && { roadSuggestion }),
      roadsAuthored: snapshot.roadsAuthored,
      roadBlockedTiles: snapshot.roadBlockedTiles,
      fenceLayout: parkFenceLayout(park.fenceLayout),
      pathEdges: snapshot.pathEdges,
      entrance: entrance
        ? {
            id: entrance.id,
            x: entrance.positionX,
            y: entrance.positionY,
            ...buildingSize(entrance),
            onBoundary: snapshot.entranceSide !== null,
            side: snapshot.entranceSide,
            level: snapshot.entranceLevel ?? entrance.level,
            visitorsPerMinute: snapshot.entranceRate,
            connected: snapshot.entranceConnected,
          }
        : null,
      suggestedEntrance:
        entrance && snapshot.entranceSide === null ? this.suggestEntrance(park, entrance.id) : null,
      viewingPlatform: platform
        ? {
            id: platform.id,
            level: platform.level,
            status: platform.status,
            completesAt: platform.completesAt?.toISOString() ?? null,
          }
        : null,
    };
  }

  private suggestEntrance(world: AdmissionWorld, entranceId: string) {
    const entrance = world.buildings.find((b) => b.id === entranceId)!;
    const { width, height } = buildingSize(entrance);
    const candidates = [];
    for (let x = 0; x <= world.gridSizeX - width; x++)
      candidates.push({ x, y: world.gridSizeY - height });
    for (let y = 0; y <= world.gridSizeY - height; y++)
      candidates.push({ x: world.gridSizeX - width, y });
    const land = getParkLandBounds(
      world.gridSizeX,
      world.gridSizeY,
      world.earlyParcel,
      world.islandParcelIds,
    );
    if (land.width > world.gridSizeX)
      for (let y = 0; y <= land.height - height; y++) candidates.push({ x: land.width - width, y });
    const roadReservations = authoredRoadReservedTiles(world);
    for (const point of candidates.sort(
      (a, b) =>
        Math.abs(a.x - entrance.positionX) +
        Math.abs(a.y - entrance.positionY) -
        Math.abs(b.x - entrance.positionX) -
        Math.abs(b.y - entrance.positionY),
    )) {
      if (!this.positionFree(world, entranceId, point.x, point.y, undefined, roadReservations))
        continue;
      const gate = { ...entrance, positionX: point.x, positionY: point.y };
      if (entranceSides(gate, world).length && !safariBlocksEntranceExit(world, gate)) return point;
    }
    return null;
  }

  positionFree(
    world: AdmissionWorld,
    excludedId: string | null,
    x: number,
    y: number,
    typeId?: string,
    roadReservations = authoredRoadReservedTiles(world),
  ) {
    const source = world.buildings.find((b) => b.id === excludedId);
    const size = getBuildingById(typeId ?? '')?.size ?? { width: 1, height: 1 };
    const proposed = source
      ? footprint({ ...source, positionX: x, positionY: y })
      : getBoundaryRectangleTiles({ x, y, ...size });
    if (
      !sameParkArea(world, proposed) ||
      !proposed.every((tile) =>
        ownsParkTile(
          world.gridSizeX,
          world.gridSizeY,
          world.earlyParcel,
          tile.x,
          tile.y,
          world.islandParcelIds,
        ),
      )
    )
      return false;
    const occupied = new Set(
      world.buildings
        .filter((b) => b.id !== excludedId)
        .flatMap(footprint)
        .map((t) => `${t.x},${t.y}`),
    );
    safariConstructionReservedTiles(world.safariLayout).forEach(({ x, y }) =>
      occupied.add(`${x},${y}`),
    );
    parkFenceCutTiles(world.fenceLayout).forEach(({ x, y }) => occupied.add(`${x},${y}`));
    roadReservations.forEach((tile) => occupied.add(roadTileKey(tile)));
    world.dinosaurs
      .filter((d) => d.isInPark)
      .forEach((d) => occupied.add(`${d.positionX},${d.positionY}`));
    return proposed.every((tile) => !occupied.has(roadTileKey(tile)));
  }

  async setOpen(userId: string, isOpen: boolean) {
    return this.prisma.$transaction(async (tx) => {
      const { recoveryOpening, settledAt } = await this.settleInTransaction(tx, userId, true);
      if (recoveryOpening) {
        if (!isOpen) assertNormalParkOperation({ recoveryOpening });
        return this.readOperationsInTransaction(tx, userId);
      }
      const park = await tx.park.findUniqueOrThrow({
        where: { userId },
        include: {
          ...teamInclude,
          buildings: true,
          dinosaurs: true,
          technologyResearch: admissionResearch,
        },
      });
      const at = settledAt.getTime();
      const snapshot = admissionSnapshot(park, at);
      if (isOpen && !snapshot.canOpen)
        throw new BadRequestException(snapshot.requirements.join(' '));
      const queue = new ParkGateQueue(
        park.harborService,
        at,
        readDepartures(park.visitorDepartures),
      );
      queue.reset(at);
      const site = structuredClone(readBranch(park.harborService));
      if (site && !isOpen) suspendRoute(site, at);
      if (isOpen) {
        const opening = admissionSnapshot({ ...park, isOpen: true }, at);
        queue.dispatch(at, opening.harbor, opening.visitorsPerMinute);
      }
      const nextHarbor = setFirstSailing(park.harborService, isOpen ? at : null);
      if (site) nextHarbor.branch = site as unknown as Prisma.JsonObject;
      await tx.park.update({
        where: { id: park.id },
        data: {
          isOpen,
          ...(isOpen && { admissionCareCompleted: true }),
          ...(park.isOpen !== isOpen && {
            visitorRemainder: 0,
            harborService: queue.save(nextHarbor, at),
          }),
        },
      });
      return this.readOperationsInTransaction(tx, userId);
    });
  }

  async editRoads(userId: string, request: EditParkRoadsRequest): Promise<ParkOperationsResponse> {
    const added = readRoadEditTiles(request.add);
    const removed = readRoadEditTiles(request.remove);
    if (!added || !removed || added.length + removed.length > MAX_ROAD_EDIT_TILES)
      throw new BadRequestException('관람길을 놓거나 지울 칸을 확인해주세요.');
    const removeKeys = new Set(removed.map(roadTileKey));
    if (added.some((tile) => removeKeys.has(roadTileKey(tile))))
      throw new BadRequestException('같은 칸에 관람길을 놓고 지울 수 없어요.');
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.settleInTransaction(tx, userId, true);
      const park = await tx.park.findUniqueOrThrow({
        where: { userId },
        include: {
          ...teamInclude,
          buildings: true,
          dinosaurs: true,
          technologyResearch: admissionResearch,
        },
      });
      if (!park.buildings.length)
        throw new BadRequestException('파크의 기본 시설을 준비한 뒤 관람길을 놓아주세요.');
      if (
        ![...added, ...removed].every(({ x, y }) =>
          ownsParkTile(
            park.gridSizeX,
            park.gridSizeY,
            park.earlyParcel,
            x,
            y,
            park.islandParcelIds,
          ),
        )
      )
        throw new BadRequestException('보유 부지 안에서 관람길을 편집해주세요.');
      const snapshot = admissionSnapshot(park, settledAt.getTime());
      const branch = readBranch(park.harborService);
      if (branch && removeKeys.has(roadTileKey(branch.gate)))
        throw new BadRequestException('지점 매표소는 관람길의 시작점이라 지울 수 없어요.');
      const blocked = new Set(snapshot.roadBlockedTiles.map(roadTileKey));
      for (const tile of branch?.road.tiles ?? []) blocked.add(roadTileKey(tile));
      const current = readParkRoadTiles(park.roadLayout) ?? snapshot.pathTiles;
      const next = new Map(current.map((tile) => [roadTileKey(tile), tile]));
      let changed = false;
      for (const id of removeKeys) if (next.delete(id)) changed = true;
      for (const tile of added) {
        const id = roadTileKey(tile);
        if (next.has(id)) continue;
        if (blocked.has(id))
          throw new BadRequestException('시설·공룡·울타리·지프길과 겹치지 않는 곳에 놓아주세요.');
        next.set(id, tile);
        changed = true;
      }
      if (changed) {
        if (hasFigureRoadOrnament(park.buildings)) await syncFigureQualifications(tx, userId);
        await tx.park.update({
          where: { id: park.id },
          data: { roadLayout: [...next.values()].map(({ x, y }) => ({ x, y })) },
        });
      }
      return this.readOperationsInTransaction(tx, userId);
    });
  }

  async editFence(userId: string, request: EditParkFenceRequest) {
    const cut = readBoundaryCornerCut(request.cut);
    if (!cut) throw new BadRequestException('울타리 모서리를 다시 선택해주세요.');
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.settleInTransaction(tx, userId, true);
      const at = settledAt.getTime();
      const park = await tx.park.findUniqueOrThrow({
        where: { userId },
        include: { buildings: true, dinosaurs: true },
      });
      const habitat = park.buildings.find(({ id }) => id === request.habitatId);
      if (
        request.habitatId &&
        (!habitat || !activeAt(habitat, at) || !hasEditableHabitatFence(habitat.typeId))
      ) {
        throw new BadRequestException('완공된 야외 서식지의 울타리를 골라주세요.');
      }

      const layout = parkFenceLayout(park.fenceLayout);
      const savedHabitatCuts = layout.habitats ?? {};
      const current = habitat ? (savedHabitatCuts[habitat.id] ?? []) : (layout.perimeter ?? []);
      const matching = ({ tile, corner }: typeof cut) =>
        tile.x === cut.tile.x && tile.y === cut.tile.y && corner === cut.corner;
      if (current.some(matching) === !request.remove)
        return this.readOperationsInTransaction(tx, userId);
      const next = request.remove ? current.filter((entry) => !matching(entry)) : [...current, cut];
      if (!request.remove) {
        const origin = { x: habitat?.positionX ?? 0, y: habitat?.positionY ?? 0 };
        const fenceTiles = habitat
          ? localBuildingFootprint(habitat)
          : getOwnedParkTiles(
              park.gridSizeX,
              park.gridSizeY,
              park.earlyParcel,
              park.islandParcelIds,
            );
        const residents = park.dinosaurs
          .filter(({ isInPark }) => isInPark)
          .map(({ positionX, positionY }) => ({ x: positionX, y: positionY }));
        const occupied = habitat
          ? [...residents, ...worldEnrichment(habitat)].map(({ x, y }) => ({
              x: x - origin.x,
              y: y - origin.y,
            }))
          : [
              ...park.buildings.flatMap(footprint),
              ...residents,
              ...safariConstructionReservedTiles(park.safariLayout),
              ...authoredRoadReservedTiles(park, at),
            ];
        const issue = getBoundaryCornerCutsIssue(next, fenceTiles, occupied);
        if (issue) throw new BadRequestException(issue);
        if (habitat && (buildingExtraTiles(habitat).length || readHabitatEnrichment(habitat))) {
          const resident = park.dinosaurs.find(
            (dinosaur) =>
              dinosaur.isInPark &&
              contains(habitat, { x: dinosaur.positionX, y: dinosaur.positionY }),
          );
          const welfare =
            resident && habitatPlacementWelfare(habitat, park.dinosaurs, resident, at, next);
          const welfareIssue = welfareBlockReason(welfare);
          if (welfareIssue) throw new BadRequestException(welfareIssue);
        }
      }

      const updated = habitat
        ? { ...layout, habitats: { ...savedHabitatCuts, [habitat.id]: next } }
        : { ...layout, perimeter: next };
      if (hasFigureRoadOrnament(park.buildings)) await syncFigureQualifications(tx, userId);
      await tx.park.update({
        where: { id: park.id },
        data: { fenceLayout: updated as unknown as Prisma.InputJsonValue },
      });
      return this.readOperationsInTransaction(tx, userId);
    });
  }

  async moveEntrance(
    userId: string,
    positionX: number,
    positionY: number,
    side?: ParkEntranceSide,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.settleInTransaction(tx, userId, true);
      const park = await tx.park.findUniqueOrThrow({
        where: { userId },
        include: {
          ...teamInclude,
          buildings: true,
          dinosaurs: true,
          technologyResearch: admissionResearch,
        },
      });
      const entrance = park.buildings.find((b) => b.typeId === PARK_ADMISSION.entranceTypeId);
      if (!entrance) throw new BadRequestException('입구 게이트가 없습니다.');
      const sides = entranceSides({ ...entrance, positionX, positionY }, park);
      if (
        !sides.length ||
        !this.positionFree(
          park,
          entrance.id,
          positionX,
          positionY,
          undefined,
          authoredRoadReservedTiles(park, settledAt.getTime()),
        )
      ) {
        throw new BadRequestException('다른 시설·공룡과 겹치지 않는 파크 테두리를 선택해주세요.');
      }
      const entranceSide =
        side === undefined
          ? (sides.find((candidate) => candidate === entrance.entranceSide) ?? sides[0])
          : sides.find((candidate) => candidate === side);
      if (!entranceSide) throw new BadRequestException('선택한 방향이 파크 테두리에 닿지 않아요.');
      const position = { positionX, positionY, entranceSide };
      if (safariBlocksEntranceExit(park, { ...entrance, ...position }))
        throw new BadRequestException('입구 안쪽 통로는 사파리 울타리와 지프길을 피해주세요.');
      const next = {
        ...park,
        buildings: park.buildings.map((b) => (b.id === entrance.id ? { ...b, ...position } : b)),
      };
      if (park.isOpen && !admissionSnapshot(next, settledAt.getTime()).canOpen)
        throw new BadRequestException('방문객 길이 이어지는 위치로 옮겨주세요.');
      if (hasFigureRoadOrnament(park.buildings)) await syncFigureQualifications(tx, userId);
      await tx.building.update({ where: { id: entrance.id }, data: position });
      return this.readOperationsInTransaction(tx, userId);
    });
  }
}

export function suggestRoadRepair(
  park: AdmissionWorld,
  at: number,
  snapshot: ReturnType<typeof admissionSnapshot>,
) {
  // Only offer an additive preview if the normal authored-road solver confirms it.
  let roadSuggestion: ParkOperationsResponse['roadSuggestion'];
  if (
    snapshot.roadsAuthored &&
    snapshot.boundaryReady &&
    !snapshot.isRecovery &&
    park.dinosaurs.some(
      (d) => d.isInPark && !d.isRelief && !snapshot.exhibitedDinosaurIds.includes(d.id),
    )
  ) {
    const automatic = admissionSnapshot({ ...park, roadLayout: null }, at);
    const existing = new Set(snapshot.pathTiles.map(roadTileKey));
    const blocked = new Set(snapshot.roadBlockedTiles.map(roadTileKey));
    for (const [id, exhibit] of automatic.exhibits) {
      if (snapshot.exhibits.has(id)) continue;
      const tiles = automatic.visitorPaths.get(id)?.filter((t) => !existing.has(roadTileKey(t)));
      if (
        !tiles?.length ||
        tiles.length > MAX_ROAD_EDIT_TILES ||
        tiles.some(
          (t) =>
            blocked.has(roadTileKey(t)) ||
            !ownsParkTile(
              park.gridSizeX,
              park.gridSizeY,
              park.earlyParcel,
              t.x,
              t.y,
              park.islandParcelIds,
            ),
        )
      )
        continue;
      // Prefer repairing a single missing link in the player's road before adding a new route.
      const candidates = [tiles];
      if (tiles.length > 1) {
        const reachable = new Set(snapshot.connectedRoadTiles.map(roadTileKey));
        const directions = [
          [0, 1],
          [1, 0],
          [0, -1],
          [-1, 0],
        ];
        outer: for (const t of snapshot.connectedRoadTiles)
          for (const [dx, dy] of directions) {
            const middle = { x: t.x + dx, y: t.y + dy };
            const opposite = roadTileKey({ x: t.x + 2 * dx, y: t.y + 2 * dy });
            if (
              existing.has(opposite) &&
              !reachable.has(opposite) &&
              !existing.has(roadTileKey(middle)) &&
              !blocked.has(roadTileKey(middle)) &&
              ownsParkTile(
                park.gridSizeX,
                park.gridSizeY,
                park.earlyParcel,
                middle.x,
                middle.y,
                park.islandParcelIds,
              )
            ) {
              candidates.unshift([middle]);
              break outer;
            }
          }
      }
      for (const additions of candidates) {
        const preview = admissionSnapshot(
          { ...park, roadLayout: [...snapshot.pathTiles, ...additions] },
          at,
        );
        if (
          preview.exhibits.has(id) &&
          snapshot.connectedHabitatIds.every((key) => preview.connectedHabitatIds.includes(key)) &&
          snapshot.connectedPlatformIds.every((key) =>
            preview.connectedPlatformIds.includes(key),
          ) &&
          snapshot.connectedRideVenueIds.every((key) =>
            preview.connectedRideVenueIds.includes(key),
          ) &&
          (!snapshot.resortPath || preview.resortPath)
        ) {
          const added = new Set(additions.map(roadTileKey));
          const edges = preview.pathEdges.filter(
            ({ from, to }) => added.has(roadTileKey(from)) || added.has(roadTileKey(to)),
          );
          roadSuggestion = { dinosaurId: exhibit.dinosaurIds[0], tiles: additions, edges };
          break;
        }
      }
      break;
    }
  }
  return roadSuggestion;
}
