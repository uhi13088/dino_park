import { GOLD_VAULT_ID } from '@dino-park/game-data';
import {
  PARK_ADMISSION,
  PARK_RESORT,
  getOfflineAdmissionRate,
  getOfflineMaintenanceRate,
} from '@dino-park/shared';
import { admissionSnapshot, completionTime, dinosaurCareBoundaries } from './park-admission.logic';
import { readHarborUpgrade } from './park-harbor.logic';
import { branchExhibits } from './park-branch-exhibits';
import { readBranch } from './park-branch-state';
import { BranchTransit, splitTraffic } from './park-branch-transit';
import { ParkGateQueue } from './park-gate-traffic';
import { GuestFacilityVisits } from './park-guest-facility-visits';
import { ParkIceCreamSettlement } from './park-ice-cream.logic';
import { ParkResortSettlement } from './park-resort-settlement';
import { ParkRecoveryRepayment } from './park-recovery-repayment';
import { readRecoveryLoan } from './park-recovery.state';
import { ParkRideSettlement } from './park-ride-settlement';
import { loadRideTraining } from './park-ride-training';
import { getStorageLimits } from '../economy/park-storage-limits';
import {
  bookOperatingGold,
  hasGoldRoomForTicket,
  operatingRidePrices,
  readDepartures,
  settleAdmissionInterval,
  type AdmissionLedger,
} from './park-operations.service';
import type { PolicyContext, PolicyReading } from './policy-types';
import type { Plans, PolicyGoal } from './policy-build-investment';

type Snapshot = ReturnType<typeof admissionSnapshot>;

// Replay the live settlement on local copies only. Stop at the first user action/shift whose
// charge cannot be inferred. Do not persist the queue, advance missions or consult random rewards.
export async function firstGateBlock(
  ctx: PolicyContext,
  initial: Snapshot,
  end: number,
  projection?: {
    times: number[];
    observe: (at: number, waiting: number, admitted: number) => void;
  },
) {
  const { park, now, gold } = ctx;
  const onlineUntil = park.onlineUntil?.getTime() ?? now;
  const loan = readRecoveryLoan(park.recoveryLoan);
  const repayment = loan.principal ? new ParkRecoveryRepayment(loan) : undefined;
  repayment?.begin(now);
  const ledger: AdmissionLedger = {
    gold,
    ticketPrice: PARK_ADMISSION.ticketPrice,
    admissionGold: 0,
    rideGold: 0,
    resortGold: 0,
    iceCreamSupplies: 0,
    visitors: 0,
    recoveryVisitors: 0,
    maintenance: 0,
    repayment,
    repaymentMovement: 0,
    visitorCarry: park.visitorRemainder,
    upkeepCarry: park.maintenanceRemainder,
    departures: readDepartures(park.visitorDepartures),
    departureHead: 0,
  };
  const queue = new ParkGateQueue(park.harborService, now, ledger.departures);
  const ice = new ParkIceCreamSettlement(park.iceCreamService);
  const branch = structuredClone(readBranch(park.harborService));
  const guests = new GuestFacilityVisits(park.guestFacilityVisits);
  const resort =
    park.resortService || park.buildings.some((b) => b.typeId === PARK_RESORT.buildingTypeId)
      ? new ParkResortSettlement(park.resortService)
      : null;
  const rides =
    park.leaderId === 'mateo' && park.rideVenues.length
      ? new ParkRideSettlement(park.rideVenues, onlineUntil)
      : null;
  const training = rides ? await loadRideTraining(ctx.tx, park) : undefined;
  const breaks = new Set([now, end, ...(projection?.times ?? [])]);
  const initialBranch = branch?.totalVisitors ?? 0;
  repayment?.addBoundaries(breaks, now, end);
  for (const time of [
    onlineUntil,
    readHarborUpgrade(park.harborService)?.completesAt,
    ...park.buildings.map(completionTime),
    ...park.technologyResearch.map((r) => r.completesAt.getTime()),
  ])
    if (time && time > now && time < end) breaks.add(time);
  for (const d of park.dinosaurs.filter((d) => d.isInPark))
    for (const time of dinosaurCareBoundaries(d, park, now, end))
      if (time > now && time < end) breaks.add(time);
  const points = [...breaks].sort((a, b) => a - b);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const online = a < onlineUntil;
    const snap = a === now ? initial : admissionSnapshot(park, a);
    const cap = getStorageLimits(park.buildings, a, park.technologyResearch).goldCapacity;
    repayment?.closeDue(a);
    ledger.ticketPrice = online ? PARK_ADMISSION.ticketPrice : PARK_ADMISSION.offlineTicketPrice;
    let rate = online
      ? snap.visitorsPerMinute
      : getOfflineAdmissionRate(snap.visitorsPerMinute, park.level, false, snap.offlineBoost);
    let forecast = snap.visitorsPerMinute;
    let transit: BranchTransit | undefined;
    if (branch?.open && branch.vehicle && rate > 0) {
      const local = branchExhibits(park, branch, a);
      if (local.capacity && local.demandPerMinute > 0) {
        const rates = splitTraffic(snap, branch, local, park.level, online);
        rate = rates.main;
        forecast = rates.forecast;
        transit = new BranchTransit(
          branch,
          local,
          rates.local,
          snap.visitSeconds,
          (amount) => {
            bookOperatingGold(ledger, amount);
            if (amount > 0) ledger.visitors++;
          },
          () => undefined,
        );
      }
    }
    if (training && rides)
      rides.setOperatingVenuePrices(
        operatingRidePrices(park, park.rideVenues, training.completed, snap, a),
      );
    const upkeep = snap.hourlyMaintenance * (online ? 1 : getOfflineMaintenanceRate(park.level));
    settleAdmissionInterval(
      ledger,
      a,
      b,
      rate / 60,
      upkeep / 3600,
      snap.occupancyCapacity,
      snap.visitSeconds,
      cap,
      rides,
      park.totalVisitors + ledger.visitors - (branch?.totalVisitors ?? 0),
      resort,
      snap.harbor.level === 3 && !!snap.resortPath,
      ice,
      snap.admittingVisitors ? snap.stallRoute : undefined,
      guests,
      snap.guestStops,
      0,
      () => undefined,
      undefined,
      { queue, harbor: snap.harbor, forecast },
      transit,
    );
    if (ledger.firstBlockAt !== undefined) return ledger.firstBlockAt;
    if (projection?.times.includes(b)) {
      const { waiting } = queue.snapshot(b, rate, ledger.visitorCarry, b);
      projection.observe(
        b,
        waiting,
        ledger.visitors - ((branch?.totalVisitors ?? 0) - initialBranch),
      );
    }
  }
}

export async function vaultAdvice(
  ctx: PolicyContext,
  snap: Snapshot,
  plans: Plans,
  goal: PolicyGoal | undefined,
  nextCharge: number,
  available: number,
): Promise<PolicyReading> {
  const { park, gold, now } = ctx;
  const cap = plans.context.goldCapacity;
  const room = Math.max(0, cap - gold);
  const ticket = PARK_ADMISSION.ticketPrice;
  const metrics = [
    `금고 ${gold} / ${cap}골드`,
    `지금 추가 수납 가능 ${Math.floor(room / ticket)}명`,
  ];
  const base = { id: 17, action: 'research', metrics };
  if (!snap.admittingVisitors || snap.isRecovery || !park.isOpen || !snap.visitorsPerMinute)
    return { ...base, status: 'waiting', summary: '정상 입장이 가능한 동안에 금고를 확인해요.' };
  const end = Math.min(now + 86400000, nextCharge);
  const full = !hasGoldRoomForTicket(gold, cap, ticket);
  if (!full && !ctx.active.includes(17))
    return {
      ...base,
      status: 'waiting',
      summary: '표를 받을 여유가 있어요. 장착하면 예정 지출 전 수납 중단도 살펴요.',
    };
  const block = full ? now : await firstGateBlock(ctx, snap, end);
  if (!full)
    metrics.push(
      `접속 만료 후 비접속 가정 · 다음 근무·급식 전 최대 ${Math.floor((end - now) / 60000)}분`,
    );
  if (block === undefined || (!full && block >= end))
    return {
      ...base,
      status: 'done',
      estimated: true,
      summary: '예상 구간에 입장료 수납이 막히지 않아요.',
    };
  const vault = plans.plans.get(GOLD_VAULT_ID);
  const options = [goal, vault, ...plans.plans.values()].filter(
    (item): item is PolicyGoal =>
      !!item &&
      !item.id.startsWith('build:') &&
      !item.unavailable &&
      item.costs.gold > 0 &&
      item.costs.gold <= available,
  );
  const candidate = options.find((p) => p.ref !== GOLD_VAULT_ID);
  for (const p of [vault, candidate]) {
    if (!p) continue;
    const reason = p.unavailable ?? (p.costs.gold > available ? '약정액 부족' : null);
    metrics.push(`${p.name} ${p.costs.gold}골드 · ${reason ?? p.duration(plans.team) + '초'}`);
  }
  const lead = full
    ? '표 한 장을 더 받을 금고 여유가 없어요.'
    : `약 ${Math.ceil((block - now) / 60000)}분 뒤 수납이 멎을 수 있어요.`;
  const selected = options[0];
  return {
    ...base,
    estimated: !full,
    status: selected ? 'ready' : 'blocked',
    summary:
      lead +
      (selected
        ? ' ' + selected.name + ' 견적을 확인하세요.'
        : ' 지금 실행할 수 있는 투자가 없어요.'),
    ...(selected && { target: selected.ref, cost: selected.costs.gold }),
  };
}
