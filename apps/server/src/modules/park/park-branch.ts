import { branchRoadGold } from './park-leader-effects';
import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  PARK_BRANCH,
  getParkOwnedPlots,
  readParkParcelBounds,
  resolveParkIslandLayout,
  getParkBranchRoads,
  getIslandParcelCatalog,
  getAdjacentIslandParcels,
  type ParkBranchRequest,
  type ParkBranchResponse,
  type IslandParkParcelOffer,
} from '@dino-park/shared';
import { admissionSnapshot, footprint, type AdmissionWorld } from './park-admission.logic';
import { branchExhibits } from './park-branch-exhibits';
import { newBranch, readBranch, returnUntil, type BranchState } from './park-branch-state';
import { safariConstructionReservedTiles } from './park-safari-state';
import { parkFenceCutTiles } from './park-fence-state';

const layout = (p: AdmissionWorld) =>
  resolveParkIslandLayout(p.gridSizeX, p.gridSizeY, readParkParcelBounds(p.earlyParcel));

function routes(p: AdmissionWorld) {
  const origins = getParkOwnedPlots(p.gridSizeX, p.gridSizeY, p.earlyParcel, p.islandParcelIds);
  return getParkBranchRoads(origins, getIslandParcelCatalog(layout(p)), [
    ...p.buildings.flatMap(footprint),
    ...parkFenceCutTiles(p.fenceLayout),
    ...safariConstructionReservedTiles(p.safariLayout),
  ]);
}

// Expanding next to a branch never turns the intervening highway into owned land.
// A plot touching both districts is attributed to the main park.
export function expandedBranch(p: AdmissionWorld, id: string) {
  const branch = readBranch(p.harborService);
  if (!branch) return null;
  const mainIds = p.islandParcelIds?.filter((key) => !branch.parcelIds.includes(key)) ?? [];
  const base = getParkOwnedPlots(p.gridSizeX, p.gridSizeY, p.earlyParcel);
  if (getAdjacentIslandParcels(mainIds, base, layout(p)).some((lot) => lot.id === id)) return null;
  return { ...branch, revision: branch.revision + 1, parcelIds: [...branch.parcelIds, id] };
}

function status(b: BranchState, now: number) {
  if (b.completesAt === null) return 'owned';
  if (now < b.completesAt) return 'building';
  return b.open ? 'open' : b.openedBefore ? 'closed' : 'ready';
}

function openingBlock(p: AdmissionWorld, b: BranchState, now: number, capacity: number) {
  if (b.completesAt === null) return '부지를 보유 중이에요. 원할 때 연결도로를 착공하세요.';
  if (b.completesAt > now) return '연결도로 공사 중이에요.';
  if (!capacity) return '지점 매표소에서 공룡이 있는 안전한 전시까지 관람길을 이으세요.';
  if (!b.vehicle) return '지점 왕복 차량을 배정하세요.';
  if (!b.open && returnUntil(b, now)) return '손님이 모두 돌아오면 다시 개장할 수 있어요.';
  const main = admissionSnapshot(p, now);
  if (main.isRecovery || !main.admittingVisitors || main.visitorsPerMinute <= 0)
    return '본점에서 먼저 손님을 받을 수 있게 정문과 전시를 연결하고 정상 개장하세요.';
  return null;
}

export function branchView(p: AdmissionWorld, now: number): ParkBranchResponse {
  const b = readBranch(p.harborService);
  const result: ParkBranchResponse = { revision: b?.revision ?? 0, now, offers: {}, site: null };
  if (!b) {
    if ((p.level ?? 0) >= PARK_BRANCH.unlockLevel)
      for (const [id, { length, cost, seconds }] of routes(p))
        result.offers[id] = { length, cost: branchRoadGold(p, cost), seconds };
    return result;
  }
  const { capacity, exhibitIds } = branchExhibits(p, b, now);
  result.site = {
    parcelIds: b.parcelIds,
    gate: b.gate,
    road: b.completesAt === null ? { ...b.road, cost: branchRoadGold(p, b.road.cost) } : b.road,
    completesAt: b.completesAt,
    vehicles: b.vehicles,
    vehicle: b.vehicle,
    status: status(b, now),
    capacity,
    exhibitIds,
    visitors: b.guests.filter((g) => g.paid && g.leavesAt > now).length,
    totalVisitors: b.totalVisitors,
    admissionGold: b.admissionGold,
    operatingGold: b.operatingGold,
    inTransit: b.guests.filter((g) => !g.paid && g.enterAt > now).length,
    returnUntil: returnUntil(b, now),
    lastDeparture: b.lastDeparture,
    nextDeparture: b.nextDeparture,
    unavailableReason: openingBlock(p, b, now, capacity),
  };
  return result;
}

export function planBranchChange(
  p: AdmissionWorld,
  input: ParkBranchRequest,
  now: number,
  land?: IslandParkParcelOffer,
) {
  const current = readBranch(p.harborService);
  if ((p.level ?? 0) < PARK_BRANCH.unlockLevel)
    throw new BadRequestException(
      '파크 Lv.' + PARK_BRANCH.unlockLevel + '부터 새 지점을 준비할 수 있어요.',
    );
  if ((current?.revision ?? 0) !== input.revision)
    throw new ConflictException('지점 상태가 바뀌었어요. 다시 확인하세요.');
  const id = input.parcelId;
  const finish = (branch: BranchState, price = 0, reason = '') => {
    if (input.quotedGold !== price)
      throw new ConflictException('비용이 바뀌었어요. 새 견적을 확인하세요.');
    return { branch, price, reason };
  };
  if (input.action === 'buy') {
    if (current) throw new ConflictException('이미 지점 부지를 보유하고 있어요.');
    const road = routes(p).get(id);
    if (!road || land?.id !== id || land.status !== 'unconnected')
      throw new BadRequestException('본점에서 떨어져 있고 도로를 놓을 수 있는 땅을 선택하세요.');
    return finish(newBranch(id, road), land.gold, '지점 부지 매입 · ' + land.name);
  }
  if (!current || current.parcelIds[0] !== id)
    throw new BadRequestException('먼저 지점 부지를 매입하세요.');
  const b = { ...current, revision: current.revision + 1 };
  switch (input.action) {
    case 'build':
      if (b.completesAt !== null) throw new ConflictException('이미 착공한 도로예요.');
      b.road = { ...b.road, cost: branchRoadGold(p, b.road.cost) };
      b.completesAt = now + b.road.seconds * 1000;
      return finish(b, b.road.cost, '지점 연결도로 착공');
    case 'assign': {
      const v = input.vehicle;
      if (!v || !Object.hasOwn(PARK_BRANCH.vehicles, v))
        throw new BadRequestException('차량을 선택하세요.');
      if (!b.completesAt || b.completesAt > now)
        throw new BadRequestException('도로 완공 후 배정하세요.');
      if (b.open || returnUntil(b, now))
        throw new BadRequestException('휴장 후 손님이 모두 돌아오면 차량을 바꿀 수 있어요.');
      if (b.vehicle === v) throw new ConflictException('이미 배정된 차량이에요.');
      b.vehicle = v;
      if (b.vehicles.includes(v)) return finish(b);
      b.vehicles = [...b.vehicles, v];
      return finish(
        b,
        PARK_BRANCH.vehicles[v].price,
        '지점 왕복 ' + PARK_BRANCH.vehicles[v].name + ' 구매',
      );
    }
    case 'open': {
      if (b.open) throw new ConflictException('이미 개장했어요.');
      const block = openingBlock(p, b, now, branchExhibits(p, b, now).capacity);
      if (block) throw new BadRequestException(block);
      return finish({ ...b, open: true, openedBefore: true });
    }
    case 'close':
      if (!b.open) throw new ConflictException('이미 닫혀 있어요.');
      return finish({
        ...b,
        open: false,
        waiting: 0,
        landing: null,
        allowance: 0,
        guests: b.guests.map((g) => (g.paid ? g : { ...g, enterAt: 0 })),
      });
    default:
      throw new BadRequestException('지원하지 않는 지점 작업이에요.');
  }
}
