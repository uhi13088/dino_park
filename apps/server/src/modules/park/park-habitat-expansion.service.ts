import { recordParkActions } from './late-guide-progress';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Building, Prisma } from '@prisma/client';
import {
  AVIARY_ID,
  MARINE_AQUARIUM_TYPE_ID,
  aviaryShape,
  dinosaurWelfareIssueMessage,
  experimentalHybridEnvironmentForHabitat,
  getDinosaurWelfareSpace,
} from '@dino-park/game-data';
import {
  HABITAT_EXPANSION_LEVEL,
  getBoundaryCornerCutsIssue,
  getBoundaryFloorArea,
  getPathDiagonalShoulders,
  habitatCanExpand,
  habitatExpansionGold,
  ownsParkTile,
  readHabitatExpansionOffsets,
  type HabitatExpansionDraft,
  type HabitatExpansionState,
  type SaveHabitatExpansionRequest,
} from '@dino-park/shared';
import { PrismaService } from '../../prisma/prisma.service';
import {
  habitatPlacementWelfare,
  placementWelfareProfile,
} from '../dinosaur/dinosaur-welfare-placement.logic';
import { getStorageLimits } from '../economy/park-storage-limits';
import { ResourcesService } from '../resources/resources.service';
import {
  activeAt,
  admissionResearch,
  admissionAtTile,
  authoredRoadReservedTiles,
  buildingExtraTiles,
  contains,
  localBuildingFootprint,
  sameParkArea,
} from './park-admission.logic';
import { habitatFenceCuts, parkFenceLayout } from './park-fence-state';
import { habitatFootprintIssue, readHabitatExpansion } from './park-habitat-expansion.state';
import { getParkOccupancy, ParkOperationsService } from './park-operations.service';
import { roadTileKey } from './park-road-state';
import {
  openHabitatTiles,
  readHabitatEnrichment,
  worldEnrichment,
} from './park-habitat-enrichment.logic';
import { safariConstructionReservedTiles } from './park-safari-state';

type Tx = Prisma.TransactionClient;
const parkInclude = {
  buildings: true,
  dinosaurs: true,
  technologyResearch: admissionResearch,
} as const;
type HabitatPark = Prisma.ParkGetPayload<{ include: typeof parkInclude }>;

const serialize = (tiles: readonly { x: number; y: number }[]) => tiles.map(roadTileKey).join('|');

@Injectable()
export class ParkHabitatExpansionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
    private readonly resources: ResourcesService,
  ) {}

  get(userId: string, habitatId: string, draft?: HabitatExpansionDraft) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.operations.settleInTransaction(tx, userId, true);
      const { park, habitat, gold } = await this.read(tx, userId, habitatId);
      const tiles = draft ? this.decode(draft.extraTiles) : buildingExtraTiles(habitat);
      this.assertRevision(park, draft?.revision);
      return this.project(park, habitat, gold, settledAt.getTime(), tiles).state;
    });
  }

  save(userId: string, habitatId: string, draft: SaveHabitatExpansionRequest) {
    const tiles = this.decode(draft.extraTiles);
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.operations.settleInTransaction(tx, userId, true);
      const { park, habitat, gold } = await this.read(tx, userId, habitatId);
      const at = settledAt.getTime();
      // A repeated write for the shape already displayed never pays twice.
      if (serialize(tiles) === serialize(buildingExtraTiles(habitat)))
        return this.project(park, habitat, gold, at, tiles).state;
      this.assertRevision(park, draft.revision);
      const { state, saved, fenceLayout } = this.project(park, habitat, gold, at, tiles);
      if (state.issues.length) throw new BadRequestException(state.issues[0]);
      if (state.priceGold !== draft.quotedGold)
        throw new ConflictException('가격이 바뀌었어요. 새 견적을 확인해주세요.');
      if (state.priceGold)
        await this.resources.spendGold(
          tx,
          userId,
          state.priceGold,
          habitat.typeId === AVIARY_ID
            ? '익룡 돔 증축'
            : habitat.typeId === MARINE_AQUARIUM_TYPE_ID
              ? '해양관 확장'
              : '일반 서식지 확장',
        );
      if (tiles.length > buildingExtraTiles(habitat).length)
        await recordParkActions(tx, park, [{ kind: 'expand', building: habitatId }]);
      const updatedPark = await tx.park.update({
        where: { id: park.id },
        data: {
          habitatExpansion: saved,
          ...(fenceLayout ? { fenceLayout: fenceLayout as unknown as Prisma.InputJsonValue } : {}),
        },
      });
      const updatedHabitat = await tx.building.update({
        where: { id: habitatId },
        data: { habitatTiles: tiles.map(({ x, y }) => ({ x, y })) },
      });
      const updated = {
        ...park,
        ...updatedPark,
        buildings: park.buildings.map((item) => (item.id === habitatId ? updatedHabitat : item)),
      };
      return this.project(updated, updatedHabitat, gold - state.priceGold, at, tiles).state;
    });
  }

  private decode(value: unknown) {
    const tiles = readHabitatExpansionOffsets(value);
    if (!tiles) throw new BadRequestException('서식지에 추가할 칸을 확인해주세요.');
    return tiles;
  }

  private async read(tx: Tx, userId: string, habitatId: string) {
    const park = await tx.park.findUniqueOrThrow({ where: { userId }, include: parkInclude });
    const habitat = park.buildings.find((item) => item.id === habitatId);
    if (!habitat || !habitatCanExpand(habitat.typeId))
      throw new NotFoundException('확장할 수 있는 내 서식지를 골라주세요.');
    const { gold } = await tx.currency.findUniqueOrThrow({
      where: { userId },
      select: { gold: true },
    });
    return { park, habitat, gold };
  }

  private assertRevision(park: HabitatPark, revision?: number) {
    if (revision !== undefined && revision !== readHabitatExpansion(park.habitatExpansion).revision)
      throw new ConflictException('서식지 상태가 바뀌었어요. 다시 열어주세요.');
  }

  private project(
    park: HabitatPark,
    habitat: Building,
    gold: number,
    at: number,
    extraTiles: HabitatExpansionState['extraTiles'],
  ) {
    const saved = readHabitatExpansion(park.habitatExpansion);
    const oldTiles = buildingExtraTiles(habitat);
    const previous = new Set(oldTiles.map(roadTileKey));
    const usedTiles = park.buildings
      .filter(({ typeId }) => typeId === habitat.typeId)
      .reduce((count, building) => count + buildingExtraTiles(building).length, 0);
    const paidTiles = Math.max(saved.purchasedByType[habitat.typeId] ?? 0, usedTiles);
    const requiredTiles = usedTiles - oldTiles.length + extraTiles.length;
    const priceGold = habitatExpansionGold(paidTiles, requiredTiles);
    const proposed: Building = {
      ...habitat,
      habitatTiles: extraTiles.map(({ x, y }) => ({ x, y })),
    };
    const localFootprint = localBuildingFootprint(proposed);
    const oldCuts = habitatFenceCuts(park.fenceLayout, habitat.id);
    const cuts = oldCuts.filter((cut) => !getBoundaryCornerCutsIssue([cut], localFootprint));
    const fences = parkFenceLayout(park.fenceLayout);
    const fenceLayout =
      cuts.length === oldCuts.length
        ? undefined
        : { ...fences, habitats: { ...fences.habitats, [habitat.id]: cuts } };
    const residents = park.dinosaurs.filter(
      (dinosaur) =>
        dinosaur.isInPark && contains(habitat, { x: dinosaur.positionX, y: dinosaur.positionY }),
    );
    const dome = habitat.typeId === AVIARY_ID;
    const environment = experimentalHybridEnvironmentForHabitat(habitat.typeId) ?? 'land';
    const stage = dome ? aviaryShape(extraTiles) : undefined;
    const areas = residents.reduce(
      (sum, dinosaur) => {
        const profile = placementWelfareProfile(dinosaur, environment);
        if (profile) {
          const space = getDinosaurWelfareSpace(profile.size, environment);
          sum.minimum += space.minimum;
          sum.adequate += space.adequate;
        }
        return sum;
      },
      { minimum: 0, adequate: 0 },
    );
    const site = { x: habitat.positionX, y: habitat.positionY };
    const before = admissionAtTile(park, at, site);
    const currentVisitors = before.branchVisitors ?? getParkOccupancy(park.visitorDepartures, at);
    const issues: string[] = [];
    if (park.level < HABITAT_EXPANSION_LEVEL)
      issues.push(`파크 Lv.${HABITAT_EXPANSION_LEVEL}부터 서식지를 넓힐 수 있어요.`);
    if (!activeAt(habitat, at)) issues.push('서식지를 먼저 완공해주세요.');
    const shapeChanged = serialize(extraTiles) !== serialize(oldTiles);
    let after = before;
    let canCalculateWelfare = true;
    if (shapeChanged) {
      if (dome) {
        const oldStage = aviaryShape(oldTiles);
        const expanded = new Set(extraTiles.map(roadTileKey));
        if (
          !stage ||
          !oldStage ||
          stage.stage !== oldStage.stage + 1 ||
          oldTiles.some((tile) => !expanded.has(roadTileKey(tile)))
        )
          issues.push('기존 돔을 포함하는 다음 단계의 정사각형으로만 넓힐 수 있어요.');
        if (habitat.status !== 'ACTIVE') issues.push('돔 공사가 끝나면 증축할 수 있어요.');
      } else if (environment === 'water' && habitat.status !== 'ACTIVE')
        issues.push('해양관 공사가 끝나면 확장할 수 있어요.');
      const added = extraTiles
        .filter((tile) => !previous.has(roadTileKey(tile)))
        .map(({ x, y }) => ({ x: habitat.positionX + x, y: habitat.positionY + y }));
      const blocked = new Set(
        [
          ...before.roadBlockedTiles,
          ...before.pathTiles,
          ...before.pathEdges.flatMap(({ from, to }) => getPathDiagonalShoulders(from, to)),
          ...authoredRoadReservedTiles(park, at),
          ...safariConstructionReservedTiles(park.safariLayout),
        ].map(roadTileKey),
      );
      if (
        added.some(
          ({ x, y }) =>
            !ownsParkTile(
              park.gridSizeX,
              park.gridSizeY,
              park.earlyParcel,
              x,
              y,
              park.islandParcelIds,
            ),
        )
      )
        issues.push('보유한 파크 부지 안에서만 넓힐 수 있어요.');
      else if (!sameParkArea(park, [site, ...added]))
        issues.push('하나의 서식지를 본점과 지점에 걸쳐 넓힐 수 없어요.');
      else if (added.some((tile) => blocked.has(roadTileKey(tile))))
        issues.push('시설·공룡·울타리·관람길이 있는 칸은 추가할 수 없어요.');
      else {
        const shapeIssue = habitatFootprintIssue(localFootprint);
        if (shapeIssue) issues.push(shapeIssue);
      }
      canCalculateWelfare = issues.length === 0;
      if (residents.some(({ positionX: x, positionY: y }) => !contains(proposed, { x, y }))) {
        issues.push('줄일 칸에 공룡이 있어요. 공룡을 먼저 옮겨주세요.');
        canCalculateWelfare = false;
      }
      if (worldEnrichment(habitat).some((tile) => !contains(proposed, tile))) {
        issues.push('줄일 칸의 나무·바위·연못을 먼저 옮겨주세요.');
        canCalculateWelfare = false;
      }
      if (canCalculateWelfare) {
        after = admissionAtTile(
          {
            ...park,
            buildings: park.buildings.map((item) => (item.id === habitat.id ? proposed : item)),
            fenceLayout: fenceLayout ?? park.fenceLayout,
          },
          at,
          site,
        );
        if (before.connectedHabitatIds.some((id) => !after.connectedHabitatIds.includes(id)))
          issues.push('기존 서식지로 가는 관람길이 이어지도록 칸을 골라주세요.');
      }
    }
    const welfare =
      canCalculateWelfare && residents[0]
        ? habitatPlacementWelfare(proposed, residents, residents[0], at, cuts)
        : undefined;
    const area = getBoundaryFloorArea(
      openHabitatTiles(localFootprint, readHabitatEnrichment(habitat)?.props ?? []),
      cuts,
    );
    const isShrinking = oldTiles.some(
      (tile) =>
        !contains(proposed, {
          x: habitat.positionX + tile.x,
          y: habitat.positionY + tile.y,
        }),
    );
    if (shapeChanged && isShrinking && welfare?.status === 'blocked')
      issues.push(dinosaurWelfareIssueMessage(welfare.issues[0]));
    const goldCapacity = getStorageLimits(park.buildings, at, park.technologyResearch).goldCapacity;
    if (priceGold > goldCapacity)
      issues.push(
        dome
          ? '돔 증축비를 담을 수 있도록 금고를 강화해주세요.'
          : '금고를 강화하거나 구역을 나눠 넓혀주세요.',
      );
    else if (priceGold > gold) issues.push('골드가 부족해요.');
    const admission = (view: typeof before) => ({
      capacity: view.occupancyCapacity,
      currentVisitors,
      visitorsPerMinute: view.visitorsPerMinute,
    });
    const state: HabitatExpansionState = {
      habitatId: habitat.id,
      typeId: habitat.typeId,
      revision: saved.revision,
      extraTiles,
      gold,
      priceGold,
      paidTiles,
      usedTiles,
      availableArea: stage?.flightPoints ?? area,
      minimumArea: areas.minimum,
      adequateArea: areas.adequate,
      issues,
      welfare,
      admissionBefore: admission(before),
      admissionAfter: admission(after),
    };
    return {
      state,
      saved: {
        revision: saved.revision + 1,
        purchasedByType: {
          ...saved.purchasedByType,
          [habitat.typeId]: Math.max(paidTiles, requiredTiles),
        },
      },
      fenceLayout,
    };
  }
}
