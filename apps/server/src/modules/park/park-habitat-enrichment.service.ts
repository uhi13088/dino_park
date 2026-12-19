import { cancelLegacyBooking, duties } from './park-duty';
import { keeperCount, keeperPlan } from './park-keeper-staff';
import { globalKeeperPlan } from './park-keeper-roster';
import { nextKeeperAppointment } from './design-keeper';
import { shiftGold, staffHourlyGold } from './park-leader-effects';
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
      const result = this.show(
        park,
        habitat,
        state,
        settledAt.getTime(),
        gold,
        draft?.props,
        stock,
      );
      if (result.keeper.activeUntil)
        result.keeper.legacyBooking = (await duties(tx, userId)).some(
          (row) => row.id === habitatId && row.status === 'pending',
        );
      return result;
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

  assignKeeper(
    userId: string,
    habitatId: string,
    revision: number,
    employed?: boolean,
    targetCount?: number,
    cancellationOnly = false,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt, recoveryOpening } = await this.operations.settleInTransaction(
        tx,
        userId,
        true,
      );
      const { park, habitat, gold, state } = await this.read(tx, userId, habitatId);
      const at = settledAt.getTime();
      const old = state.keeper;
      const end = keeperEndsAt(state) ?? 0;
      const prepaidUntil = old?.employed ? (old.prepaidUntil ?? 0) : end;
      const paid = prepaidUntil > at && old;
      const count = keeperCount(old);
      if (cancellationOnly && (count || employed !== false || targetCount !== undefined))
        throw new BadRequestException('운영의 직원 관리에서 사육사 수를 조절해주세요.');
      if (
        (employed !== undefined && typeof employed !== 'boolean') ||
        (targetCount !== undefined &&
          (employed !== undefined || !Number.isSafeInteger(targetCount) || targetCount < 0))
      )
        throw new BadRequestException('변경할 사육사 인원을 다시 확인해주세요.');
      if (targetCount === undefined && !!old?.employed === (employed ?? true)) {
        // A legacy hire request is idempotent and must not change the size of an existing team.
        if (!employed && paid && count === 0) {
          this.checkRevision(state, revision);
          await cancelLegacyBooking(tx, userId, habitatId);
        }
        return this.show(park, habitat, state, at, gold);
      }
      this.checkRevision(state, revision);
      const next = targetCount ?? (employed === false ? 0 : 1);
      if (Math.abs(next - count) !== 1)
        throw new BadRequestException('사육사는 한 번에 한 명씩 조절해주세요.');
      if (next > count) {
        assertNormalParkOperation({ recoveryOpening });
        const residents = park.dinosaurs.filter(
          (dino) => dino.isInPark && contains(habitat, { x: dino.positionX, y: dino.positionY }),
        );
        const plan = keeperPlan(residents, old, at);
        if (!plan.recommended)
          throw new BadRequestException('공룡을 배치한 뒤 사육사를 고용해주세요.');
        if (next > plan.recommended)
          throw new BadRequestException(
            paid
              ? '선결제 근무가 끝나면 추가로 고용할 수 있어요.'
              : '현재 사육사로 이 초원의 모든 공룡을 돌볼 수 있어요.',
          );
      }
      await cancelLegacyBooking(tx, userId, habitatId);
      const completedShiftAt =
        state.completedShiftAt ??
        (old && end <= at
          ? end
          : state.lastReport
            ? Date.parse(state.lastReport.completedAt) || at
            : 0);
      const saved: HabitatEnrichmentState = {
        ...state,
        revision: state.revision + 1,
        completedShiftAt,
      };
      if (old?.employed && next > 0) {
        // A change in team size never restarts a patrol or clears a completed meal.
        saved.keeper = { ...old, count: next };
      } else if (paid) {
        // Retain the paid patrol, including its timestamp and result, across toggles.
        saved.keeper = {
          ...paid,
          employed: next > 0,
          count: next,
          prepaidUntil,
          ...(next > 0 && { hiredAt: at, allowance: 0, usesSharedFeed: true }),
        };
      } else {
        if (old?.report) saved.lastReport = old.report;
        if (next > 0)
          saved.keeper = {
            count: next,
            startedAt: at,
            hiredAt: at,
            employed: true,
            usesSharedFeed: true,
            allowance: 0,
          };
        else delete saved.keeper;
      }
      await this.write(tx, habitatId, saved);
      return this.show(park, habitat, saved, at, gold);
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
    const endsAt = state.keeper?.employed ? state.keeper.prepaidUntil : keeperEndsAt(state);
    const home = { ...habitat, habitatEnrichment: state as unknown as Prisma.JsonValue };
    const world = { ...park, buildings: park.buildings.map((b) => (b.id === home.id ? home : b)) };
    const due = nextKeeperAppointment(world, home, at)?.at;
    const { staffing } = globalKeeperPlan(world, at);
    const report = state.keeper?.report;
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
        employed: endsAt && endsAt > at ? !!state.keeper?.employed : staffing.count > 0,
        staffing,
        hourlyGold: staffHourlyGold(park, 'keeper'),
        gold: shiftGold(park, 'keeper', KEEPER_SHIFT.gold),
        hours: KEEPER_SHIFT.hours,
        feedGoldPerShortage:
          state.keeper && !state.keeper.employed && endsAt && endsAt > at ? FEEDING_GOLD_COST : 0,
        nextRoundAt: due ? new Date(due).toISOString() : null,
        activeUntil: endsAt && endsAt > at ? new Date(endsAt).toISOString() : null,
        report:
          report && (!state.lastReport || report.completedAt >= state.lastReport.completedAt)
            ? report
            : (state.lastReport ?? null),
      },
    };
  }
}
