import { support, teamOf, teamInclude } from '../great-figure/figure-support';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Building, Prisma } from '@prisma/client';
import { getDinosaurWelfareSpace } from '@dino-park/game-data';
import type {
  HabitatEnrichmentKind,
  HabitatEnrichmentMaterials,
  HabitatEnrichmentPlacement,
  ParkHabitatEnrichmentResponse,
} from '@dino-park/shared';
import { FEEDING_GOLD_COST, HABITAT_ENRICHMENT_UNLOCK_LEVEL } from '@dino-park/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { placementWelfareProfile } from '../dinosaur/dinosaur-welfare-placement.logic';
import { ResourcesService } from '../resources/resources.service';
import {
  activeAt,
  admissionResearch,
  admissionAtTile,
  clippedHabitatTiles,
  contains,
  currentDinosaurState,
  footprint,
} from './park-admission.logic';
import {
  emptyHabitatEnrichment,
  ENRICHMENT_PRICES,
  keeperEndsAt,
  KEEPER_SHIFT,
  measureHabitatEnrichment,
  readHabitatEnrichment,
  tileId,
  worldEnrichment,
  type HabitatEnrichmentState,
} from './park-habitat-enrichment.logic';
import { ParkOperationsService } from './park-operations.service';
import { assertNormalParkOperation } from './park-recovery.state';

const parkInclude = {
  ...teamInclude,
  buildings: true,
  dinosaurs: true,
  technologyResearch: admissionResearch,
} as const;
type HabitatPark = Prisma.ParkGetPayload<{ include: typeof parkInclude }>;
type Tx = Prisma.TransactionClient;
type Draft = { revision: number; props: HabitatEnrichmentPlacement[] };
const kinds = Object.keys(ENRICHMENT_PRICES) as HabitatEnrichmentKind[];
const freeMaterials = { wood: 0, stone: 0 };
const signature = (props: HabitatEnrichmentPlacement[]) =>
  props
    .map(({ kind, x, y }) => `${kind}:${x},${y}`)
    .sort()
    .join('|');

@Injectable()
export class ParkHabitatEnrichmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
    private readonly resources: ResourcesService,
  ) {}

  get(userId: string, habitatId: string, draft?: Draft) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.operations.settleInTransaction(tx, userId, true);
      const { park, habitat, gold, stock, state } = await this.read(tx, userId, habitatId);
      this.checkRevision(state, draft?.revision);
      return this.show(park, habitat, state, settledAt.getTime(), gold, draft?.props, stock);
    });
  }

  save(
    userId: string,
    habitatId: string,
    draft: Draft & { quotedGold: number; quotedMaterials?: HabitatEnrichmentMaterials },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt, recoveryOpening } = await this.operations.settleInTransaction(
        tx,
        userId,
        true,
      );
      const { park, habitat, gold, stock, state } = await this.read(tx, userId, habitatId);
      const at = settledAt.getTime();
      if (signature(worldEnrichment(habitat, state)) === signature(draft.props))
        return this.show(park, habitat, state, at, gold, undefined, stock);
      this.checkRevision(state, draft.revision);
      const quote = this.show(park, habitat, state, at, gold, draft.props, stock);
      if (quote.issues.length) throw new BadRequestException(quote.issues[0]);
      const materials = draft.quotedMaterials ?? freeMaterials;
      if (
        draft.quotedGold !== quote.priceGold ||
        materials.wood !== quote.priceMaterials.wood ||
        materials.stone !== quote.priceMaterials.stone
      )
        throw new ConflictException('꾸미기 비용이 바뀌었어요. 견적을 다시 확인해주세요.');
      if (quote.priceGold) {
        assertNormalParkOperation({ recoveryOpening });
        const { wood, stone } = quote.priceMaterials;
        await this.resources.consumeMaterials(tx, park.id, {
          ...(wood > 0 && { wood }),
          ...(stone > 0 && { stone }),
        });
        await this.resources.spendGold(tx, userId, quote.priceGold, '초원 환경 조성');
      }
      const saved = {
        ...state,
        revision: state.revision + 1,
        owned: [...new Set([...state.owned, ...draft.props.map(({ kind }) => kind)])],
        props: draft.props.map(({ kind, x, y }) => ({
          kind,
          x: x - habitat.positionX,
          y: y - habitat.positionY,
        })),
      };
      await this.write(tx, habitatId, saved);
      return this.show(park, habitat, saved, at, gold - quote.priceGold, undefined, {
        wood: stock.wood - quote.priceMaterials.wood,
        stone: stock.stone - quote.priceMaterials.stone,
      });
    });
  }

  assignKeeper(userId: string, habitatId: string, revision: number) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt, recoveryOpening } = await this.operations.settleInTransaction(
        tx,
        userId,
        true,
      );
      const { park, habitat, gold, state } = await this.read(tx, userId, habitatId);
      const at = settledAt.getTime();
      if ((keeperEndsAt(state) ?? 0) > at) return this.show(park, habitat, state, at, gold);
      assertNormalParkOperation({ recoveryOpening });
      this.checkRevision(state, revision);
      if (
        !park.dinosaurs.some(
          (dino) => dino.isInPark && contains(habitat, { x: dino.positionX, y: dino.positionY }),
        )
      )
        throw new BadRequestException('공룡을 배치한 뒤 사육사를 맡겨주세요.');
      await this.resources.spendGold(tx, userId, KEEPER_SHIFT.gold, '초원 사육사 12시간 근무');
      const lastReport = state.keeper?.report ?? state.lastReport;
      const saved = {
        ...state,
        revision: state.revision + 1,
        keeper: { startedAt: at, usesSharedFeed: true },
        ...(lastReport && { lastReport }),
      };
      await this.write(tx, habitatId, saved);
      return this.show(park, habitat, saved, at, gold - KEEPER_SHIFT.gold);
    });
  }

  private async read(tx: Tx, userId: string, habitatId: string) {
    const park = await tx.park.findUniqueOrThrow({ where: { userId }, include: parkInclude });
    const habitat = park.buildings.find(({ id }) => id === habitatId);
    if (!habitat || habitat.typeId !== 'habitat-grassland')
      throw new NotFoundException('내 파크의 초원 서식지를 골라주세요.');
    if (park.level < HABITAT_ENRICHMENT_UNLOCK_LEVEL)
      throw new BadRequestException('파크 Lv.10부터 초원 환경을 조성할 수 있어요.');
    if (!activeAt(habitat, Date.now()))
      throw new BadRequestException('초원 서식지를 먼저 완공해주세요.');
    const { gold } = await tx.currency.findUniqueOrThrow({
      where: { userId },
      select: { gold: true },
    });
    const balances = await tx.resourceInventory.findMany({
      where: { parkId: park.id, quality: 0, material: { in: ['wood', 'stone'] } },
      select: { material: true, amount: true },
    });
    return {
      park,
      habitat,
      gold,
      stock: {
        wood: balances.find(({ material }) => material === 'wood')?.amount ?? 0,
        stone: balances.find(({ material }) => material === 'stone')?.amount ?? 0,
      },
      state: readHabitatEnrichment(habitat) ?? emptyHabitatEnrichment(),
    };
  }

  private checkRevision(state: HabitatEnrichmentState, revision?: number) {
    if (revision !== undefined && state.revision !== revision)
      throw new ConflictException('초원 상태가 바뀌었어요. 다시 열어주세요.');
  }

  private write(tx: Tx, id: string, state: HabitatEnrichmentState) {
    return tx.building.update({
      where: { id },
      data: { habitatEnrichment: state as unknown as Prisma.InputJsonValue },
    });
  }

  private show(
    park: HabitatPark,
    habitat: Building,
    state: HabitatEnrichmentState,
    at: number,
    gold: number,
    draft?: HabitatEnrichmentPlacement[],
    stock = freeMaterials,
  ): ParkHabitatEnrichmentResponse {
    const previous = worldEnrichment(habitat, state);
    const props = draft ?? previous;
    const clipped = clippedHabitatTiles(habitat, park.fenceLayout);
    const floor = footprint(habitat);
    const tiles = floor.filter((tile) => !clipped.has(tileId(tile)));
    const allowed = new Set(tiles.map(tileId));
    const residents = park.dinosaurs
      .filter(
        (dino) => dino.isInPark && contains(habitat, { x: dino.positionX, y: dino.positionY }),
      )
      .map((dino) => ({ ...dino, ...currentDinosaurState(dino, at, park) }));
    const stops =
      admissionAtTile(park, at, { x: habitat.positionX, y: habitat.positionY }).access.get(
        habitat.id,
      ) ?? [];
    const relief = support(teamOf(park), 'stress', {
      habitatId: habitat.id,
      typeId: habitat.typeId,
    }).percent;
    const before = measureHabitatEnrichment(
      floor,
      previous,
      residents,
      stops,
      clipped.size,
      relief,
    );
    const after = measureHabitatEnrichment(floor, props, residents, stops, clipped.size, relief);
    const minimum = residents.reduce((sum, resident) => {
      const profile = placementWelfareProfile(resident);
      return sum + (profile ? getDinosaurWelfareSpace(profile.size, 'land').minimum : 0);
    }, 0);
    const issues: string[] = [];
    if (new Set(props.map(({ kind }) => kind)).size < props.length)
      issues.push('나무·바위·연못은 종류별로 한 곳씩 둘 수 있어요.');
    if (new Set(props.map(tileId)).size < props.length)
      issues.push('한 칸에 하나만 놓을 수 있어요.');
    if (props.some((tile) => !allowed.has(tileId(tile))))
      issues.push('울타리 안쪽의 빈 칸을 골라주세요.');
    const occupied = new Set(residents.map(({ positionX: x, positionY: y }) => tileId({ x, y })));
    if (props.some((tile) => occupied.has(tileId(tile))))
      issues.push('공룡이 서 있는 칸은 비워주세요.');
    if (after.usableTiles < minimum)
      issues.push(`최소 사육 공간이 ${minimum - after.usableTiles}칸 부족해요.`);
    const options = kinds.map((kind) => ({
      kind,
      ...(state.owned.includes(kind)
        ? { gold: 0, materials: freeMaterials }
        : ENRICHMENT_PRICES[kind]),
    }));
    const selectedOptions = options.filter((option) =>
      props.some(({ kind }) => kind === option.kind),
    );
    const priceGold = selectedOptions.reduce((sum, option) => sum + option.gold, 0);
    const priceMaterials = selectedOptions.reduce(
      (sum, { materials }) => ({
        wood: sum.wood + materials.wood,
        stone: sum.stone + materials.stone,
      }),
      freeMaterials,
    );
    if (priceGold > gold) issues.push('골드가 부족해요.');
    if (priceMaterials.wood > stock.wood)
      issues.push(`목재 ${priceMaterials.wood - stock.wood}개가 부족해요.`);
    if (priceMaterials.stone > stock.stone)
      issues.push(`석재 ${priceMaterials.stone - stock.stone}개가 부족해요.`);
    const endsAt = keeperEndsAt(state);
    return {
      habitatId: habitat.id,
      gold,
      revision: state.revision,
      props,
      tiles,
      options,
      priceGold,
      priceMaterials,
      issues,
      before,
      after,
      keeper: {
        gold: KEEPER_SHIFT.gold,
        hours: KEEPER_SHIFT.hours,
        feedGoldPerShortage: FEEDING_GOLD_COST,
        activeUntil: endsAt && endsAt > at ? new Date(endsAt).toISOString() : null,
        report: state.keeper?.report ?? state.lastReport ?? null,
      },
    };
  }
}
