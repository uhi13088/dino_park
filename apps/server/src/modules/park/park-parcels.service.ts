import { researchAt, reduceCost, type ResearchHistory } from '@dino-park/game-data';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  leaderDiscountedAmount,
  PARK_ADMISSION,
  PARK_LEADER_BENEFITS,
  PARK_PARCELS,
  getAdjacentIslandParcels,
  getIslandParcelCatalog,
  isIslandParcelDry,
  getParkOwnedPlots,
  readParkParcelBounds,
  resolveParkIslandLayout,
  type IslandParkParcelOffer,
  type ParkParcelBounds,
  type ParkFirstParcelOffer,
  type ParkParcelsResponse,
  type PurchaseParkFirstParcelRequest,
  type PurchaseIslandParkParcelRequest,
  type ParkBranchRequest,
} from '@dino-park/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { branchView, expandedBranch, planBranchChange } from './park-branch';
import { storeBranch } from './park-branch-state';
import { IGUANODON_CARE_RECEIPT } from '../exploration/expedition-state';
import { ResourcesService } from '../resources/resources.service';
import {
  admissionSnapshot,
  admissionResearch,
  firstExhibitionSelection,
  buildingSize,
  entranceExit,
  entranceSide,
  type AdmissionWorld,
} from './park-admission.logic';
import { resizeParkFenceLayout } from './park-fence-state';
import { ParkOperationsService } from './park-operations.service';
import { assertNormalParkOperation } from './park-recovery.state';
import { readParkRoadTiles, roadTileKey } from './park-road-state';

const parcelInclude = {
  buildings: true,
  dinosaurs: true,
  technologyResearch: admissionResearch,
  firstSynthesis: firstExhibitionSelection,
} as const;

type Tx = Prisma.TransactionClient;
type ParcelPark = Prisma.ParkGetPayload<{ include: typeof parcelInclude }>;
type IslandParcelPark = Pick<
  ParcelPark,
  'gridSizeX' | 'gridSizeY' | 'earlyParcel' | 'level' | 'leaderId' | 'buildings'
> & { technologyResearch?: ResearchHistory; islandParcelIds?: string[] };

const overlaps = (a: number, lengthA: number, b: number, lengthB: number) =>
  Math.min(a + lengthA, b + lengthB) > Math.max(a, b);

function overlapsParcel(a: ParkParcelBounds, b: ParkParcelBounds) {
  return overlaps(a.x, a.width, b.x, b.width) && overlaps(a.y, a.height, b.y, b.height);
}

function unownedTiles(bounds: ParkParcelBounds, plots: ParkParcelBounds[]) {
  const overlapping = plots.filter((plot) => overlapsParcel(bounds, plot));
  if (!overlapping.length) return bounds.width * bounds.height;
  let count = 0;
  for (let x = bounds.x; x < bounds.x + bounds.width; x++) {
    for (let y = bounds.y; y < bounds.y + bounds.height; y++) {
      if (
        !overlapping.some(
          (plot) =>
            x >= plot.x && x < plot.x + plot.width && y >= plot.y && y < plot.y + plot.height,
        )
      )
        count++;
    }
  }
  return count;
}

export function getIslandParcelOffers(park: IslandParcelPark, credit = 0): IslandParkParcelOffer[] {
  const { gridSizeX, gridSizeY, earlyParcel, islandParcelIds = [] } = park;
  const layout = resolveParkIslandLayout(gridSizeX, gridSizeY, readParkParcelBounds(earlyParcel));
  const originalPlots = getParkOwnedPlots(gridSizeX, gridSizeY, earlyParcel);
  const owned = new Set(islandParcelIds);
  const neighbors = new Set(
    getAdjacentIslandParcels(islandParcelIds, originalPlots, layout).map(({ id }) => id),
  );
  const entrance = park.buildings.find(({ typeId }) => typeId === PARK_ADMISSION.entranceTypeId);
  const currentSide = entrance && entranceSide(entrance, park);
  const canPurchase = park.level >= PARK_PARCELS.unlockLevel;
  return getIslandParcelCatalog(layout).map(({ id, name, region, bounds, tileCount, center }) => {
    const left = owned.has(id) ? 0 : unownedTiles(bounds, originalPlots);
    const baseGold = left * PARK_PARCELS.goldPerTile;
    const leaderPrice =
      park.leaderId === 'yujin'
        ? leaderDiscountedAmount(baseGold, PARK_LEADER_BENEFITS.yujinParcelGoldPercent)
        : baseGold;
    const gold = researchParcelPrice(leaderPrice, researchAt(park.technologyResearch));
    const adjacent = neighbors.has(id);
    const blockedGate =
      adjacent &&
      canPurchase &&
      entrance &&
      currentSide &&
      entranceSide(entrance, { ...park, islandParcelIds: [...islandParcelIds, id] }) !==
        currentSide;
    const unavailableReason =
      adjacent &&
      (!canPurchase
        ? `파크 Lv.${PARK_PARCELS.unlockLevel}부터 매입할 수 있어요.`
        : blockedGate
          ? '정문이 안쪽에 갇혀요. 해안과 이어지는 바깥 경계에 정문을 놓아주세요.'
          : undefined);
    const status =
      left === 0
        ? 'owned'
        : !adjacent
          ? 'unconnected'
          : unavailableReason
            ? 'adjacent-locked'
            : 'available';
    return {
      id,
      name,
      region,
      tileCount,
      baseGold,
      gold: status === 'available' ? Math.max(0, gold - credit) : gold,
      status,
      center,
      ...(unavailableReason && { unavailableReason }),
    };
  });
}

function earlyOffers(park: ParcelPark): ParkFirstParcelOffer[] {
  const { width, height } = PARK_PARCELS.firstParcel;
  if (park.gridSizeX + width > PARK_PARCELS.maxSide || park.gridSizeY < height) return [];
  const gate = park.buildings.find(({ typeId }) => typeId === PARK_ADMISSION.entranceTypeId);
  const rightGate = gate && entranceSide(gate, park) === 'right' ? gate : undefined;
  const maxY = park.gridSizeY - height;
  const candidates = [
    { id: 'right-upper', y: Math.min(maxY, Math.round(park.gridSizeY / 3)) },
    { id: 'right-lower', y: Math.max(0, maxY - height) },
  ] as const;
  return candidates.flatMap(({ id, y }, index) => {
    if (index && y === candidates[0].y) return [];
    if (
      rightGate &&
      y < rightGate.positionY + buildingSize(rightGate).height &&
      rightGate.positionY < y + height
    )
      return [];
    const bounds = { x: park.gridSizeX, y, width, height };
    const plots = getParkOwnedPlots(
      park.gridSizeX,
      park.gridSizeY,
      park.earlyParcel,
      park.islandParcelIds,
    );
    const layout = resolveParkIslandLayout(park.gridSizeX, park.gridSizeY);
    if (!isIslandParcelDry(bounds, layout) || plots.some((plot) => overlapsParcel(plot, bounds)))
      return [];
    return [{ id, bounds }];
  });
}

@Injectable()
export class ParkParcelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
    private readonly resources: ResourcesService,
  ) {}

  get(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId);
      return this.response(
        tx,
        await tx.park.findUniqueOrThrow({
          where: { userId },
          include: parcelInclude,
        }),
      );
    });
  }

  purchaseStarter(userId: string, request: PurchaseParkFirstParcelRequest) {
    return this.prisma.$transaction(async (tx) => {
      const { recoveryOpening } = await this.operations.settleInTransaction(tx, userId);
      assertNormalParkOperation({ recoveryOpening });
      const park = await tx.park.findUniqueOrThrow({
        where: { userId },
        include: parcelInclude,
      });
      this.assertCurrentGrid(park, request);
      const offerState = await this.firstParcel(tx, park);
      if (offerState?.status === 'purchased')
        throw new ConflictException('첫 부지 혜택을 이미 사용했어요.');
      const offer = offerState?.offers.find(({ id }) => id === request.offerId);
      if (!offer)
        throw new BadRequestException(
          '유진으로 시작해 Lv.3에 도달하고 이구아노돈을 수령하면 첫 부지를 무료로 받을 수 있어요.',
        );
      const { bounds } = offer;
      const earlyParcel = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
      const fenceLayout = resizeParkFenceLayout(
        park.fenceLayout,
        park.gridSizeX,
        park.gridSizeY,
        earlyParcel,
        park.islandParcelIds,
      );
      await this.consumeSupport(tx, park);
      const updated = await tx.park.update({
        where: { id: park.id },
        data: {
          earlyParcel,
          ...(fenceLayout ? { fenceLayout: fenceLayout as unknown as Prisma.InputJsonObject } : {}),
        },
        include: parcelInclude,
      });
      return this.response(tx, updated);
    });
  }

  changeBranch(userId: string, input: ParkBranchRequest) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt, recoveryOpening } = await this.operations.settleInTransaction(tx, userId);
      assertNormalParkOperation({ recoveryOpening });
      const park = await tx.park.findUniqueOrThrow({ where: { userId }, include: parcelInclude });
      const buying = input.action === 'buy';
      const land = buying
        ? getIslandParcelOffers(park).find((p) => p.id === input.parcelId)
        : undefined;
      const { branch, price, reason } = planBranchChange(park, input, settledAt.getTime(), land);
      const data: Prisma.ParkUpdateInput = {
        harborService: storeBranch(park.harborService, branch),
      };
      if (buying) {
        const ids = [...park.islandParcelIds, input.parcelId];
        data.islandParcelIds = ids;
        const fence = resizeParkFenceLayout(
          park.fenceLayout,
          park.gridSizeX,
          park.gridSizeY,
          park.earlyParcel,
          ids,
        );
        if (fence) data.fenceLayout = fence as unknown as Prisma.InputJsonObject;
        if (readParkRoadTiles(park.roadLayout) === null)
          data.roadLayout = this.existingPaths(park, settledAt.getTime());
      }
      if (price)
        await this.resources.spendGold(
          tx,
          userId,
          price,
          reason,
          'park-branch:' + park.id + ':' + branch.revision,
        );
      const updated = await tx.park.update({
        where: { id: park.id },
        data,
        include: parcelInclude,
      });
      return this.response(tx, updated);
    });
  }

  purchaseIsland(userId: string, { parcelId }: PurchaseIslandParkParcelRequest) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt, recoveryOpening } = await this.operations.settleInTransaction(tx, userId);
      assertNormalParkOperation({ recoveryOpening });
      const park = await tx.park.findUniqueOrThrow({
        where: { userId },
        include: parcelInclude,
      });
      const credit = (await this.firstParcel(tx, park))?.creditGold ?? 0;
      const offer = getIslandParcelOffers(park, credit).find(({ id }) => id === parcelId);
      if (offer?.status === 'owned') throw new ConflictException('이미 보유한 부지예요.');
      if (offer?.status !== 'available') {
        throw new BadRequestException(
          offer?.unavailableReason ?? '현재 파크와 맞닿은 부지를 골라주세요.',
        );
      }
      const branch = expandedBranch(park, parcelId);
      const islandParcelIds = [...(park.islandParcelIds ?? []), parcelId];
      const fenceLayout = resizeParkFenceLayout(
        park.fenceLayout,
        park.gridSizeX,
        park.gridSizeY,
        park.earlyParcel,
        islandParcelIds,
      );
      // Keep the existing auto-generated paths on the first purchase. Roads on
      // the new land become connected when the player extends those paths.
      const roadLayout =
        readParkRoadTiles(park.roadLayout) === null
          ? this.existingPaths(park, settledAt.getTime())
          : undefined;
      if (credit) await this.consumeSupport(tx, park);
      if (offer.gold)
        await this.resources.spendGold(
          tx,
          userId,
          offer.gold,
          `파크 부지 매입 · ${offer.name}`,
          `park-island-parcel:${park.id}:${parcelId}`,
        );
      const updated = await tx.park.update({
        where: { id: park.id },
        data: {
          islandParcelIds,
          ...(branch && { harborService: storeBranch(park.harborService, branch) }),
          ...(fenceLayout ? { fenceLayout: fenceLayout as unknown as Prisma.InputJsonObject } : {}),
          ...(roadLayout && { roadLayout }),
        },
        include: parcelInclude,
      });
      return this.response(tx, updated);
    });
  }

  private existingPaths(park: AdmissionWorld, at: number) {
    const snapshot = admissionSnapshot(park, at);
    const paths = new Map(snapshot.pathTiles.map((tile) => [roadTileKey(tile), tile]));
    const exit = snapshot.entrance && entranceExit(snapshot.entrance, park);
    if (exit) paths.set(roadTileKey(exit), exit);
    return [...paths.values()].map(({ x, y }) => ({ x, y }));
  }

  private assertCurrentGrid(park: ParcelPark, request: PurchaseParkFirstParcelRequest) {
    if (
      request.expectedGridSizeX !== park.gridSizeX ||
      request.expectedGridSizeY !== park.gridSizeY
    )
      throw new ConflictException('부지가 바뀌었어요. 새 경계와 가격을 확인해주세요.');
  }

  // A single marker covers both choices. A plot from before this change
  // has no marker, so its owner can apply the old purchase price once.
  private async consumeSupport(tx: Tx, park: ParcelPark) {
    await tx.storyFlag.create({
      data: { userId: park.userId, flagId: 'yujin-support:' + park.id, value: true },
    });
  }

  private async firstParcel(tx: Tx, park: ParcelPark): Promise<ParkParcelsResponse['firstParcel']> {
    if (park.leaderId !== 'yujin') return;
    const { gold: credit, unlockLevel } = PARK_PARCELS.firstParcel;
    const owned = readParkParcelBounds(park.earlyParcel);
    const used = await tx.storyFlag.findUnique({
      where: { userId_flagId: { userId: park.userId, flagId: 'yujin-support:' + park.id } },
      select: { value: true },
    });
    if (used?.value) return { status: 'purchased', gold: 0, unlockLevel, offers: [], owned };
    const eligible =
      owned ||
      (park.level >= unlockLevel &&
        (
          await tx.storyFlag.findUnique({
            where: { userId_flagId: { userId: park.userId, flagId: IGUANODON_CARE_RECEIPT } },
            select: { value: true },
          })
        )?.value);
    const offers = eligible && !owned ? earlyOffers(park) : [];
    return {
      status: owned ? 'purchased' : eligible ? 'available' : 'locked',
      gold: 0,
      ...(eligible && park.level >= PARK_PARCELS.unlockLevel && { creditGold: credit }),
      unlockLevel,
      offers,
      owned,
    };
  }

  private async response(tx: Tx, park: ParcelPark): Promise<ParkParcelsResponse> {
    const { gold } = await tx.currency.findUniqueOrThrow({
      where: { userId: park.userId },
      select: { gold: true },
    });
    const firstParcel = await this.firstParcel(tx, park);
    return {
      parkLevel: park.level,
      unlockLevel: PARK_PARCELS.unlockLevel,
      gridSizeX: park.gridSizeX,
      gridSizeY: park.gridSizeY,
      gold,
      firstParcel,
      offers: [],
      islandParcelIds: park.islandParcelIds,
      islandParcels: getIslandParcelOffers(park, firstParcel?.creditGold),
      branch: branchView(park, park.economySettledAt?.getTime() ?? Date.now()),
    };
  }
}

export function researchParcelPrice(gold: number, levels: ReadonlyMap<string, number>) {
  return reduceCost(gold, (levels.get('ops-land') ?? 0) * 4);
}
