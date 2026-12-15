import { researchAt, effectOf, reduceCost } from '@dino-park/game-data';
import { investmentCost, sameCost, type ProtectedCost } from '../park/investment-goals';
import { readRecoveryOpening } from '../park/park-recovery.state';
import type { MaterialOrder, MaterialOrderStatus } from '@dino-park/shared';
const ORDER_FLAG = 'park-order:v1';
type TargetOrder = MaterialOrderStatus & {
  previous: string;
  cost: ProtectedCost;
  lots: number;
  gold: number;
  plantLevel: number;
};
import { useReportedMaterials } from '../park/late-guide-progress';
import { recordParkActions } from '../park/late-guide-progress';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  EARLY_PRODUCTION_RECIPES,
  EARLY_RESOURCES,
  FEED_FACTORY_FIRST_HARVEST_FLAG,
  FUEL_BUY_PRICE,
  passiveProductionMaterial,
  calculateMiraBuildingGold,
  getBuildingById,
  getEarlyProductionRecipe,
  getMaterialBulkBuyPrice,
  getMaterialPurchaseCost,
  getProductionDurationSeconds,
  getViewingPlatformCompletedLevel,
  getViewingPlatformStats,
  getViewingPlatformUpgrade,
  TECHNOLOGY_RESEARCH_POLICY,
} from '@dino-park/game-data';
import {
  MATERIAL_QUALITY_LABELS,
  MAX_EXPLORATION_ENERGY,
  MaterialQuality,
  PARK_ADMISSION,
  PARK_LEADER_BENEFITS,
  RESEARCH_MATERIAL_LABELS,
  RESEARCH_MATERIAL_UPGRADE,
  ResearchMaterial,
  type EarlyResourceMaterial,
  type ResourcesResponse,
  type ResourceProductionRecipe,
  type UpgradeResearchMaterialRequest,
} from '@dino-park/shared';
import { PrismaService } from '../../prisma/prisma.service';
import {
  getParkStorageLimits,
  getStorageLimits,
  MAX_MATERIAL_STORAGE,
} from '../economy/park-storage-limits';
import { getExpeditionEnergy } from '../exploration/expedition-state';
import { ParkOperationsService } from '../park/park-operations.service';
import { assertNormalParkOperation } from '../park/park-recovery.state';
import {
  busyParkBuilderCount,
  getViewingPlatformProgressBlock,
  hasClaimedFirstHero,
  isBuilderBusy,
} from '../building/building-upgrade.logic';
import {
  miraConstructionStartsAt,
  pendingMiraConstruction,
} from '../building/mira-construction-queue';
import {
  BATCH_RESEARCH_ID,
  PROCESSING_RESEARCH_ID,
  initializePassiveProduction,
  projectPassiveProduction,
} from './passive-production';

type Tx = Prisma.TransactionClient;
const PASSIVE_CLAIM = /^(metal|feed)-(\d+)\.([\w-]+)$/;
const PRODUCTION_STORAGE_FULL =
  '재고 공간이 부족해요. 완료된 생산품은 시설에 보관되니 자재를 사용한 뒤 수령해주세요.';

function requirePurchaseQuote(quotedGold: number | undefined, cost: number) {
  if (quotedGold !== undefined && quotedGold !== cost)
    throw new BadRequestException('구매 가격이 바뀌었어요. 새 가격을 확인하고 다시 눌러주세요.');
}

function orderCost(
  recipe: ResourceProductionRecipe,
  park: { level: number; leaderId?: string | null },
) {
  return park.level >= 20 &&
    park.leaderId === 'nadia' &&
    ['wood', 'stone'].includes(recipe.material)
    ? Math.ceil((recipe.batchCost * (100 - PARK_LEADER_BENEFITS.nadiaOrderPercent)) / 100)
    : recipe.batchCost;
}

export function productionLotLimit(
  recipe: ResourceProductionRecipe,
  completedBatchLevel: number,
  leaderId?: string | null,
) {
  if (recipe.material === 'fuel' || recipe.material === 'feed') return recipe.maxLots;
  const extraLots = leaderId === 'nadia' ? PARK_LEADER_BENEFITS.nadiaExtraProductionLots : 0;
  return recipe.maxLots + Math.min(completedBatchLevel, 3) + extraLots;
}

function completedProductionResearch(now: Date) {
  return {
    where: {
      completesAt: { lte: now },
    },
    orderBy: { level: 'desc' as const },
    select: { technologyId: true, level: true, completesAt: true },
  };
}

function productionResearchLevel(
  completed: readonly { technologyId: string; level: number }[] | undefined,
  technologyId: string,
) {
  return completed?.find((rank) => rank.technologyId === technologyId)?.level ?? 0;
}

export function productionTimeReduction(recipe: ResourceProductionRecipe, level: number) {
  if (recipe.material === 'fuel' || recipe.material === 'feed') return 0;
  return TECHNOLOGY_RESEARCH_POLICY.productionTimePercent[level - 1] ?? 0;
}

function projectProduction(
  recipe: ResourceProductionRecipe,
  checkpoint: { checkpointAt: Date; progress: number; remaining?: number },
  now: Date,
  research: Parameters<typeof projectPassiveProduction>[2],
  leaderId: string | null,
) {
  return projectPassiveProduction(
    { ...checkpoint, initialLots: (checkpoint.remaining ?? 0) / recipe.batchQuantity },
    now,
    research,
    (batchLevel, processingLevel) => ({
      capacityLots: productionLotLimit(recipe, batchLevel, leaderId),
      intervalMs:
        1000 *
        getProductionDurationSeconds(
          {
            ...recipe,
            timeReductionPercent: productionTimeReduction(recipe, processingLevel),
          },
          1,
        ),
    }),
  );
}

@Injectable()
export class ResourcesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
  ) {}

  private stockKey(parkId: string, material: string) {
    return { parkId_material_quality: { parkId, material, quality: 0 } };
  }

  private async amount(tx: Tx, parkId: string, material: string) {
    return (
      (await tx.resourceInventory.findUnique({ where: this.stockKey(parkId, material) }))?.amount ??
      0
    );
  }

  private async addFuel(
    tx: Tx,
    userId: string,
    fuel: ReturnType<typeof getExpeditionEnergy>,
    quantity: number,
    now: Date,
  ) {
    const balance = fuel.value + quantity;
    await tx.currency.update({
      where: { userId },
      data: {
        explorationEnergy: balance,
        energyLastRechargedAt: balance >= fuel.capacity ? now : fuel.last,
      },
    });
    return balance;
  }

  async getResources(userId: string): Promise<ResourcesResponse> {
    return this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId, true);
      return this.state(tx, userId);
    });
  }

  /** Record a debit in the caller's transaction after taking the park/currency locks. */
  async spendGold(tx: Tx, userId: string, amount: number, reason: string, id?: string) {
    const debit = await tx.currency.updateMany({
      where: { userId, gold: { gte: amount } },
      data: { gold: { decrement: amount } },
    });
    if (!debit.count) throw new BadRequestException('골드가 부족합니다.');
    const currency = await tx.currency.findUniqueOrThrow({ where: { userId } });
    await tx.transaction.create({
      data: {
        id,
        userId,
        type: 'SPEND',
        currencyType: 'gold',
        amount: -amount,
        reason,
        balanceAfter: currency.gold,
      },
    });
  }

  /** Called inside a transaction after its park/currency locks. */
  async consumeMaterials(
    tx: Tx,
    parkId: string,
    materials: Partial<Record<EarlyResourceMaterial, number>>,
  ) {
    let produced = 0;
    for (const [material, quantity] of Object.entries(materials)) {
      if (!Number.isInteger(quantity) || quantity <= 0)
        throw new BadRequestException('자재 수량을 확인해주세요.');
      const source = await tx.resourceInventory.findUnique({
        where: this.stockKey(parkId, material),
      });
      const used = Math.min(source?.produced ?? 0, quantity);
      produced += used;
      const debit = await tx.resourceInventory.updateMany({
        where: { parkId, material, quality: 0, amount: { gte: quantity } },
        data: { amount: { decrement: quantity }, ...(used && { produced: { decrement: used } }) },
      });
      if (!debit.count)
        throw new BadRequestException(
          `${EARLY_RESOURCES.find((resource) => resource.id === material)?.name ?? material}가 부족합니다.`,
        );
    }
    return produced;
  }

  async purchase(
    userId: string,
    material: string,
    quantity: number,
    requestId?: string,
    quotedGold?: number,
  ): Promise<ResourcesResponse> {
    const resource =
      material === 'fuel'
        ? { id: 'fuel' as const, name: '연료', buyPrice: FUEL_BUY_PRICE }
        : EARLY_RESOURCES.find((item) => item.id === material);
    if (!resource || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_MATERIAL_STORAGE)
      throw new BadRequestException('구매할 자재와 수량을 확인해주세요.');
    return this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId, true);
      const park = await tx.park.findUniqueOrThrow({
        where: { userId },
        include: { technologyResearch: completedProductionResearch(new Date()) },
      });
      if (park.level < 2)
        throw new BadRequestException('기본 자원은 파크 Lv.2부터 준비할 수 있어요.');
      if (resource.id === 'metal' && !(await hasClaimedFirstHero(tx, park.id)))
        throw new BadRequestException('첫 스테고케라톱스를 수령하면 금속을 구매할 수 있어요.');
      const receiptId = requestId ? `resource-purchase:${userId}:${requestId}` : undefined;
      const reason = `기본 물자 구매: ${resource.name} ${quantity}개`;
      if (receiptId) {
        const receipt = await tx.transaction.findUnique({ where: { id: receiptId } });
        if (receipt) {
          if (receipt.reason !== reason)
            throw new BadRequestException('이 요청의 구매 자재와 수량을 다시 확인해주세요.');
          return this.state(tx, userId);
        }
      }
      if (resource.id === 'fuel') {
        const now = new Date();
        const currency = await tx.currency.findUniqueOrThrow({ where: { userId } });
        const fuel = getExpeditionEnergy(currency, now);
        if (fuel.value + quantity > fuel.capacity)
          throw new BadRequestException('탐험 연료 탱크의 남은 공간만큼만 구매할 수 있어요.');
        const cost = resource.buyPrice * quantity;
        requirePurchaseQuote(quotedGold, cost);
        await this.spendGold(tx, userId, cost, reason, receiptId);
        await this.addFuel(tx, userId, fuel, quantity, now);
        return this.state(tx, userId);
      }
      const { capacityPerMaterial } = await getParkStorageLimits(tx, park.id, new Date());
      const current = await this.amount(tx, park.id, material);
      if (current + quantity > capacityPerMaterial)
        throw new BadRequestException(
          `종류별 보관 한도 ${capacityPerMaterial}개를 넘어요. 필요한 수량만 구매해주세요.`,
        );
      const bulkBuyPrice = getMaterialBulkBuyPrice(resource.id, park.level);
      const discount = effectOf(researchAt(park.technologyResearch), 'ops-procurement');
      const cost = getMaterialPurchaseCost(
        reduceCost(resource.buyPrice, discount),
        bulkBuyPrice === undefined ? undefined : reduceCost(bulkBuyPrice, discount),
        current,
        quantity,
      );
      requirePurchaseQuote(quotedGold, cost);
      await this.spendGold(tx, userId, cost, reason, receiptId);
      await tx.resourceInventory.upsert({
        where: this.stockKey(park.id, material),
        create: { parkId: park.id, material, quality: 0, amount: quantity },
        update: { amount: { increment: quantity } },
      });
      await recordParkActions(tx, park, [
        {
          kind: 'stored',
          before: current,
          after: current + quantity,
          capacity: capacityPerMaterial,
        },
      ]);
      return this.state(tx, userId);
    });
  }

  async upgradeQuality(
    userId: string,
    { material, fromQuality, quantity, requestId }: UpgradeResearchMaterialRequest,
  ): Promise<ResourcesResponse> {
    if (
      !Object.values(ResearchMaterial).includes(material) ||
      ![MaterialQuality.LOW, MaterialQuality.MIDDLE].includes(fromQuality) ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_MATERIAL_STORAGE
    )
      throw new BadRequestException('승급할 재료·품질·수량을 확인해주세요.');
    const toQuality =
      fromQuality === MaterialQuality.LOW ? MaterialQuality.MIDDLE : MaterialQuality.HIGH;
    const unitCost = RESEARCH_MATERIAL_UPGRADE.gold[fromQuality];

    return this.prisma.$transaction(async (tx) => {
      const { recoveryOpening } = await this.operations.settleInTransaction(tx, userId, true);
      const park = await tx.park.findUniqueOrThrow({
        where: { userId },
        select: { id: true, level: true },
      });
      if (!(await hasClaimedFirstHero(tx, park.id)))
        throw new BadRequestException('첫 스테고케라톱스를 수령하면 연구 재료를 승급할 수 있어요.');
      const receiptId = `resource-quality:${userId}:${requestId}`;
      const label = RESEARCH_MATERIAL_LABELS[material];
      const reason = `연구 재료 승급: ${MATERIAL_QUALITY_LABELS[toQuality]} ${label} ${quantity}개`;
      const receipt = await tx.transaction.findUnique({ where: { id: receiptId } });
      if (receipt) {
        if (receipt.reason !== reason)
          throw new BadRequestException('이 요청의 승급 재료와 수량을 다시 확인해주세요.');
        return this.state(tx, userId);
      }
      assertNormalParkOperation({ recoveryOpening });
      const needed = RESEARCH_MATERIAL_UPGRADE.ratio * quantity;
      const spent = await tx.resourceInventory.updateMany({
        where: { parkId: park.id, material, quality: fromQuality, amount: { gte: needed } },
        data: { amount: { decrement: needed } },
      });
      if (!spent.count)
        throw new BadRequestException(
          `${MATERIAL_QUALITY_LABELS[fromQuality]} ${label} ${needed}개가 필요해요.`,
        );
      await useReportedMaterials(tx, park, [{ material, quality: fromQuality, amount: needed }]);
      await this.spendGold(tx, userId, unitCost * quantity, reason, receiptId);
      const key = { parkId: park.id, material, quality: toQuality };
      await tx.resourceInventory.upsert({
        where: { parkId_material_quality: key },
        create: { ...key, amount: quantity },
        update: { amount: { increment: quantity } },
      });
      return this.state(tx, userId);
    });
  }

  private async order(tx: Tx, userId: string, buildingId: string, lots: number) {
    const now = new Date();
    const park = await tx.park.findUniqueOrThrow({
      where: { userId },
      include: { technologyResearch: completedProductionResearch(now) },
    });
    const building = await tx.building.findFirst({ where: { id: buildingId, parkId: park.id } });
    if (!building) throw new NotFoundException('내 생산 시설을 찾을 수 없습니다.');
    const passiveMaterial = passiveProductionMaterial(building.typeId);
    if (passiveMaterial)
      throw new BadRequestException(
        passiveMaterial === 'feed'
          ? '사료 공장은 사료를 자동으로 생산해요. 모인 사료를 수확해주세요.'
          : '제철소는 금속을 자동으로 생산해요. 모인 금속을 수확해주세요.',
      );
    const recipe = getEarlyProductionRecipe(building.typeId);
    const queuedUpgrade =
      building.status === 'UPGRADING' &&
      miraConstructionStartsAt(park.miraConstructionQueue, building.id, now.getTime());
    if (!recipe || (building.status !== 'ACTIVE' && !queuedUpgrade))
      throw new BadRequestException('완공된 생산 시설에서 작업을 시작해주세요.');
    const maxLots = productionLotLimit(
      recipe,
      productionResearchLevel(park.technologyResearch, BATCH_RESEARCH_ID),
      park.leaderId,
    );
    if (lots > maxLots)
      throw new BadRequestException(`이 시설에서는 한 번에 ${maxLots}회분까지 생산할 수 있어요.`);
    if (await tx.productionJob.findUnique({ where: { activeSlot: building.id } }))
      throw new BadRequestException('이 시설의 생산품을 먼저 수령해주세요.');
    const quantity = recipe.batchQuantity * lots;
    if (recipe.material === 'fuel') {
      assertNormalParkOperation(park);
      if (quantity > MAX_EXPLORATION_ENERGY)
        throw new BadRequestException('탐험 연료 탱크의 최대 용량을 넘어요. 생산량을 줄여주세요.');
    }
    const costGold = orderCost(recipe, park) * lots;
    const timeReductionPercent = productionTimeReduction(
      recipe,
      productionResearchLevel(park.technologyResearch, PROCESSING_RESEARCH_ID),
    );
    const seconds = getProductionDurationSeconds({ ...recipe, timeReductionPercent }, lots);
    if (costGold > 0) {
      await this.spendGold(
        tx,
        userId,
        costGold,
        `자원 생산: ${getBuildingById(building.typeId)?.nameKo} ${lots}회분`,
      );
    }
    await tx.productionJob.create({
      data: {
        parkId: park.id,
        buildingId: building.id,
        activeSlot: building.id,
        material: recipe.material,
        lots,
        quantity,
        costGold,
        readyAt: new Date(now.getTime() + seconds * 1000),
      },
    });
  }

  private async target(tx: Tx, userId: string) {
    const row = await tx.storyFlag?.findUnique?.({
      where: { userId_flagId: { userId, flagId: ORDER_FLAG } },
    });
    return row?.value as TargetOrder | undefined;
  }
  private async saveTarget(tx: Tx, userId: string, plan: TargetOrder) {
    const flagId = ORDER_FLAG,
      value = plan as unknown as Prisma.InputJsonValue;
    await tx.storyFlag.upsert({
      where: { userId_flagId: { userId, flagId } },
      create: { userId, flagId, value },
      update: { value },
    });
  }
  private async planned(tx: Tx, userId: string, goal: string, buildingId: string) {
    const state = await this.state(tx, userId);
    const cost = await investmentCost(tx, userId, new Date(), goal);
    const f = state.facilities.find((row) => row.building?.id === buildingId);
    const material = f?.recipe.material;
    if (
      !f ||
      !cost ||
      !f.building ||
      f.building.status !== 'ACTIVE' ||
      (material !== 'wood' && material !== 'stone')
    )
      return;
    const stock = state.inventory.find((row) => row.material === material)?.amount ?? 0;
    const missing = cost[material] - stock - (f.job?.quantity ?? 0);
    const lots = Math.min(f.recipe.maxLots, Math.ceil(missing / f.recipe.batchQuantity));
    const plant = await tx.building.findUnique({ where: { id: buildingId } });
    if (!plant || lots <= 0 || cost[material] > state.capacityPerMaterial) return;
    return {
      previous: f.job?.id ?? '',
      cost,
      lots,
      gold: lots * f.recipe.batchCost,
      plantLevel: plant.level,
      balance: state.gold,
    };
  }
  async orderForGoal(userId: string, input: MaterialOrder) {
    return this.prisma.$transaction(async (tx) => {
      const { recoveryOpening } = await this.operations.settleInTransaction(tx, userId, true);
      const prior = await this.target(tx, userId);
      if (prior?.revision === input.requestId) return this.state(tx, userId);
      if ((prior?.revision ?? '') !== input.revision)
        throw new BadRequestException('다른 기기에서 주문을 변경했어요.');
      if (input.cancel) {
        if (!prior?.pending || input.buildingId !== prior.buildingId)
          throw new BadRequestException('이미 시작된 주문이에요.');
        await this.saveTarget(tx, userId, {
          ...prior,
          revision: input.requestId,
          pending: false,
          message: '예약 취소',
        });
      } else {
        assertNormalParkOperation({ recoveryOpening });
        const plan = await this.planned(tx, userId, input.goal, input.buildingId);
        if (
          prior?.pending ||
          !plan ||
          plan.previous !== input.previous ||
          input.maxGold !== plan.gold ||
          input.lots !== plan.lots
        )
          throw new BadRequestException(
            '주문이 있거나 목표·수량·견적이 변경됐어요. 다시 확인하세요.',
          );
        if (!plan.previous) await this.order(tx, userId, input.buildingId, plan.lots);
        await this.saveTarget(tx, userId, {
          ...plan,
          title: plan.cost.title,
          revision: input.requestId,
          buildingId: input.buildingId,
          pending: !!plan.previous,
          message: plan.previous
            ? '현재 주문 수확 뒤 ' + plan.lots + '회분 · 최대 ' + plan.gold + '골드'
            : '한 주문 시작 · ' + plan.gold + '골드',
        });
      }
      return this.state(tx, userId);
    });
  }
  private async resumeOrder(tx: Tx, userId: string, previous: string) {
    const saved = await this.target(tx, userId);
    if (!saved?.pending || saved.previous !== previous) return;
    const park = await tx.park.findUniqueOrThrow({ where: { userId } });
    const plan = readRecoveryOpening(park.recoveryOpening)
      ? null
      : await this.planned(tx, userId, saved.cost.key, saved.buildingId);
    let message = '재고 충족 또는 목표·시설·가격 변경으로 중단';
    if (
      plan &&
      !plan.previous &&
      plan.plantLevel === saved.plantLevel &&
      sameCost(saved.cost, plan.cost) &&
      plan.gold <= saved.gold &&
      plan.lots <= saved.lots
    ) {
      if (plan.balance < plan.gold) message = '잔액 부족으로 중단';
      else {
        await this.order(tx, userId, saved.buildingId, plan.lots);
        message = plan.lots + '회분 생산 시작 · ' + plan.gold + '골드';
      }
    }
    await this.saveTarget(tx, userId, { ...saved, message, pending: false });
  }
  async startProduction(
    userId: string,
    buildingId: string,
    lots: number,
  ): Promise<ResourcesResponse> {
    if (!Number.isSafeInteger(lots) || lots < 1)
      throw new BadRequestException('생산량은 1회분 이상으로 선택해주세요.');
    return this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId, true);
      await this.order(tx, userId, buildingId, lots);
      return this.state(tx, userId);
    });
  }

  async claimProduction(userId: string, jobId: string): Promise<ResourcesResponse> {
    return this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId, true);
      return this.collectInTransaction(tx, userId, jobId);
    });
  }

  async collectInTransaction(tx: Tx, userId: string, jobId: string) {
    const passiveClaim = PASSIVE_CLAIM.exec(jobId);
    if (passiveClaim)
      return this.claimPassiveProduction(
        tx,
        userId,
        passiveClaim[3],
        passiveClaim[1],
        passiveClaim[2],
      );
    const park = await tx.park.findUniqueOrThrow({ where: { userId } });
    const job = await tx.productionJob.findFirst({ where: { id: jobId, parkId: park.id } });
    if (!job) throw new NotFoundException('내 생산 작업을 찾을 수 없습니다.');
    if (job.claimedAt) return { ...(await this.state(tx, userId)), harvestedQuantity: 0 };
    const now = new Date();
    if (job.readyAt > now)
      throw new BadRequestException('아직 생산 중이에요. 완료 시각을 기다려주세요.');
    const fuel =
      job.material === 'fuel'
        ? getExpeditionEnergy(await tx.currency.findUniqueOrThrow({ where: { userId } }), now)
        : null;
    if (fuel && fuel.value + job.quantity > fuel.capacity)
      throw new BadRequestException('연료 탱크가 부족해요. 완성된 연료는 보급소에 보관돼요.');
    const quantity = fuel
      ? job.quantity
      : await this.collectible(tx, park.id, job.material, job.quantity, now);
    const receipt = await tx.productionJob.updateMany({
      where: { id: job.id, claimedAt: null, activeSlot: job.buildingId, quantity: job.quantity },
      data:
        quantity === job.quantity
          ? { claimedAt: now, activeSlot: null }
          : { quantity: { decrement: quantity } },
    });
    if (!receipt.count) return { ...(await this.state(tx, userId)), harvestedQuantity: 0 };
    if (job.material === 'metal' && quantity === job.quantity)
      await this.savePassiveCheckpoint(tx, job.buildingId, now, 0);
    const balanceAfter = fuel
      ? await this.addFuel(tx, userId, fuel, quantity, now)
      : await this.addProductionStock(tx, park.id, job.material, quantity);
    await this.recordProductionHarvest(tx, userId, job.material, quantity, balanceAfter);
    if (quantity === job.quantity && (job.material === 'wood' || job.material === 'stone'))
      await this.resumeOrder(tx, userId, job.id);
    if (!fuel) await this.recordStorageUse(tx, park, balanceAfter, quantity, now);
    await recordParkActions(tx, park, [{ kind: 'harvest', building: job.buildingId }]);
    return { ...(await this.state(tx, userId)), harvestedQuantity: quantity };
  }

  async harvestSelected(tx: Tx, userId: string, ids: string[], feedOnly = false) {
    const state = await this.state(tx, userId);
    const gains: { material: string; quantity: number }[] = [];
    for (const { job, recipe } of state.facilities) {
      if (!job?.ready || job.claimBlocked || !ids.includes(job.id)) continue;
      if (feedOnly && recipe.material !== 'feed') continue;
      const next = await this.collectInTransaction(tx, userId, job.id);
      if (next.harvestedQuantity)
        gains.push({ material: recipe.material, quantity: next.harvestedQuantity });
    }
    return gains;
  }

  private async collectible(tx: Tx, parkId: string, material: string, quantity: number, now: Date) {
    const { capacityPerMaterial } = await getParkStorageLimits(tx, parkId, now);
    const room = capacityPerMaterial - (await this.amount(tx, parkId, material));
    if (room <= 0) throw new BadRequestException(PRODUCTION_STORAGE_FULL);
    return Math.min(room, quantity);
  }

  private async recordStorageUse(
    tx: Tx,
    park: { id: string; level: number },
    after: number,
    quantity: number,
    now: Date,
  ) {
    if (!(park.level >= 20 && park.level < 50)) return;
    const { capacityPerMaterial } = await getParkStorageLimits(tx, park.id, now);
    await recordParkActions(tx, park, [
      { kind: 'stored', before: after - quantity, after, capacity: capacityPerMaterial },
    ]);
  }

  private async addProductionStock(tx: Tx, parkId: string, material: string, quantity: number) {
    const stock = await tx.resourceInventory.upsert({
      where: this.stockKey(parkId, material),
      create: { parkId, material, quality: 0, amount: quantity, produced: quantity },
      update: { amount: { increment: quantity }, produced: { increment: quantity } },
    });
    return stock.amount;
  }

  private async recordProductionHarvest(
    tx: Tx,
    userId: string,
    material: string,
    quantity: number,
    balanceAfter: number,
  ) {
    await tx.transaction.create({
      data: {
        userId,
        type: 'EARN',
        currencyType: material,
        amount: quantity,
        reason: '생산품 수령',
        balanceAfter,
      },
    });
    if (material === 'feed')
      await tx.storyFlag.createMany({
        data: [{ userId, flagId: FEED_FACTORY_FIRST_HARVEST_FLAG, value: true }],
        skipDuplicates: true,
      });
  }

  private savePassiveCheckpoint(
    tx: Tx,
    buildingId: string,
    checkpointAt: Date,
    progress: number,
    remaining = 0,
  ) {
    return tx.passiveProduction.upsert({
      where: { buildingId },
      create: { buildingId, checkpointAt, progress, remaining },
      update: { checkpointAt, progress, remaining },
    });
  }

  private async claimPassiveProduction(
    tx: Tx,
    userId: string,
    buildingId: string,
    material: string,
    generation: string,
  ) {
    const now = new Date();
    const park = await tx.park.findUniqueOrThrow({
      where: { userId },
      include: { technologyResearch: completedProductionResearch(now) },
    });
    const building = await tx.building.findFirst({ where: { id: buildingId, parkId: park.id } });
    if (!building || passiveProductionMaterial(building.typeId) !== material)
      throw new NotFoundException('내 생산 시설을 찾을 수 없습니다.');
    const recipe = getEarlyProductionRecipe(building.typeId)!;
    const checkpoint = await tx.passiveProduction.findUnique({ where: { buildingId } });
    if (
      !checkpoint ||
      String(checkpoint.checkpointAt.getTime()) !== generation ||
      (await tx.productionJob.findUnique({ where: { activeSlot: buildingId } }))
    )
      return { ...(await this.state(tx, userId)), harvestedQuantity: 0 };
    const { storedLots, progress } = projectProduction(
      recipe,
      checkpoint,
      now,
      park.technologyResearch,
      park.leaderId,
    );
    const stored = Math.round(storedLots * recipe.batchQuantity);
    const quantity = await this.collectible(tx, park.id, recipe.material, stored, now);
    if (!quantity) throw new BadRequestException('아직 생산 중이에요. 완료 시각을 기다려주세요.');
    await this.savePassiveCheckpoint(tx, buildingId, now, progress, stored - quantity);
    const balance = await this.addProductionStock(tx, park.id, recipe.material, quantity);
    await this.recordProductionHarvest(tx, userId, recipe.material, quantity, balance);
    await this.recordStorageUse(tx, park, balance, quantity, now);
    await recordParkActions(tx, park, [{ kind: 'harvest', building: building.id }]);
    return { ...(await this.state(tx, userId)), harvestedQuantity: quantity };
  }

  private async state(tx: Tx, userId: string): Promise<ResourcesResponse> {
    const at = new Date();
    const park = await tx.park.findUniqueOrThrow({
      where: { userId },
      include: {
        buildings: true,
        resourceInventory: true,
        productionJobs: { where: { claimedAt: null } },
        technologyResearch: completedProductionResearch(at),
      },
    });
    const currency = await tx.currency.findUniqueOrThrow({ where: { userId } });
    const fuel = getExpeditionEnergy(currency, at);
    const { capacityPerMaterial } = getStorageLimits(
      park.buildings,
      at.getTime(),
      park.technologyResearch,
    );
    const stock = (material: string) =>
      park.resourceInventory.find((item) => item.material === material && item.quality === 0)
        ?.amount ?? 0;
    const batchLevel = productionResearchLevel(park.technologyResearch, BATCH_RESEARCH_ID);
    const processingLevel = productionResearchLevel(
      park.technologyResearch,
      PROCESSING_RESEARCH_ID,
    );
    const checkpoints = new Map<
      string,
      { checkpointAt: Date; progress: number; remaining?: number }
    >();
    for (const building of park.buildings) {
      if (
        building.status === 'ACTIVE' &&
        passiveProductionMaterial(building.typeId) &&
        !park.productionJobs.some((job) => job.buildingId === building.id)
      ) {
        const checkpoint = await tx.passiveProduction.findUnique({
          where: { buildingId: building.id },
        });
        checkpoints.set(
          building.id,
          checkpoint ?? (await initializePassiveProduction(tx, building.id, at)),
        );
      }
    }
    const platform = park.buildings.find(
      (building) => building.typeId === PARK_ADMISSION.platformTypeId,
    );
    const claimedFirstHero = await hasClaimedFirstHero(tx, park.id);
    const busy = busyParkBuilderCount(park, at.getTime());
    const pendingConstruction = pendingMiraConstruction(park.miraConstructionQueue, at.getTime());
    const canReserve =
      park.leaderId === 'mira' &&
      park.level >= PARK_LEADER_BENEFITS.miraQueueParkLevel &&
      !pendingConstruction;
    const platformUpgrade: ResourcesResponse['platformUpgrade'] = platform
      ? this.platformUpgradeState(
          platform,
          park.level,
          claimedFirstHero,
          busy,
          currency.gold,
          stock,
          park.leaderId,
          canReserve,
          pendingConstruction?.buildingId === platform.id ? pendingConstruction.startsAt : null,
        )
      : null;
    const targetOrder = await this.target(tx, userId);
    return {
      ...(targetOrder && { targetOrder }),
      completedResearch: Object.fromEntries(researchAt(park.technologyResearch, at.getTime())),
      parkId: park.id,
      gold: currency.gold,
      parkLevel: park.level,
      capacityPerMaterial,
      feed: { amount: stock('feed'), capacity: capacityPerMaterial },
      fuel: {
        amount: fuel.value,
        capacity: fuel.capacity,
        nextRechargeAt: fuel.nextRechargeAt?.toISOString() ?? null,
      },
      inventory: EARLY_RESOURCES.filter(
        (resource) => resource.id !== 'metal' || claimedFirstHero,
      ).map((resource) => ({
        material: resource.id,
        name: resource.name,
        amount: stock(resource.id),
        buyPrice: reduceCost(
          resource.buyPrice,
          effectOf(researchAt(park.technologyResearch), 'ops-procurement'),
        ),
        ...(effectOf(researchAt(park.technologyResearch), 'ops-procurement')
          ? { procurementPercent: effectOf(researchAt(park.technologyResearch), 'ops-procurement') }
          : {}),
      })),
      researchMaterials: park.resourceInventory
        .filter(
          (item) =>
            item.quality >= MaterialQuality.LOW &&
            item.quality <= MaterialQuality.HIGH &&
            Object.values(ResearchMaterial).includes(item.material as ResearchMaterial),
        )
        .map(({ material, quality, amount }) => ({
          material: material as ResearchMaterial,
          quality: quality as MaterialQuality,
          amount,
        })),
      facilities: EARLY_PRODUCTION_RECIPES.flatMap((recipe) => {
        const buildings = park.buildings.filter((item) => item.typeId === recipe.buildingTypeId);
        return (buildings.length ? buildings : [null]).map((building) => ({ recipe, building }));
      }).map(({ recipe, building }) => {
        const type = getBuildingById(recipe.buildingTypeId)!;
        const job = building
          ? park.productionJobs.find((item) => item.buildingId === building.id)
          : undefined;
        const maxLots = productionLotLimit(recipe, batchLevel, park.leaderId);
        const checkpoint = building && checkpoints.get(building.id);
        const output = checkpoint
          ? projectProduction(recipe, checkpoint, at, park.technologyResearch, park.leaderId)
          : null;
        const passive =
          passiveProductionMaterial(recipe.buildingTypeId) && !job
            ? {
                stored: Math.round((output?.storedLots ?? 0) * recipe.batchQuantity),
                capacity: maxLots * recipe.batchQuantity,
                nextReadyAt: output?.nextReadyAt?.toISOString() ?? null,
              }
            : undefined;
        return {
          typeId: type.id,
          name: type.nameKo,
          unlockLevel: type.unlockCondition.parkLevel,
          cost: calculateMiraBuildingGold(
            type.id,
            park.leaderId,
            type.baseCost ?? type.unlockCondition.cost.gold,
          ),
          constructionMaterials: type.unlockCondition.cost.materials,
          constructionSeconds: type.constructionTime ?? 60,
          unavailableReason:
            !building && type.unlockCondition.requiresFirstHero && !claimedFirstHero
              ? '첫 스테고케라톱스를 수령한 뒤 지을 수 있어요.'
              : undefined,
          building: building
            ? {
                id: building.id,
                status:
                  building.status === 'UPGRADING' && pendingConstruction?.buildingId === building.id
                    ? 'ACTIVE'
                    : building.status,
                completesAt: building.completesAt?.toISOString() ?? null,
                startsAt:
                  pendingConstruction?.buildingId === building.id
                    ? pendingConstruction.startsAt
                    : null,
              }
            : null,
          recipe: {
            material: recipe.material,
            batchQuantity: recipe.batchQuantity,
            batchCost: orderCost(recipe, park),
            batchSeconds: recipe.batchSeconds,
            timeReductionPercent: productionTimeReduction(recipe, processingLevel),
            maxLots,
          },
          passive,
          job: job
            ? {
                id: job.id,
                lots: job.lots,
                quantity: job.quantity,
                readyAt: job.readyAt.toISOString(),
                ready: job.readyAt <= at,
                claimBlocked:
                  job.material === 'fuel'
                    ? fuel.value + job.quantity > fuel.capacity
                    : stock(job.material) >= capacityPerMaterial,
              }
            : passive?.stored && building && checkpoint
              ? {
                  id: `${recipe.material}-${checkpoint.checkpointAt.getTime()}.${building.id}`,
                  lots: Math.ceil(passive.stored / recipe.batchQuantity),
                  quantity: passive.stored,
                  readyAt: at.toISOString(),
                  ready: true,
                  claimBlocked: stock(recipe.material) >= capacityPerMaterial,
                }
              : null,
        };
      }),
      platformUpgrade,
    };
  }

  private platformUpgradeState(
    platform: { id: string; status: string; level: number; completesAt: Date | null },
    parkLevel: number,
    claimedFirstHero: boolean,
    busy: number,
    gold: number,
    stock: (material: string) => number,
    leaderId: string | null,
    hasReserveSlot: boolean,
    startsAt: string | null,
  ): NonNullable<ResourcesResponse['platformUpgrade']> {
    const upgrading = platform.status === 'UPGRADING';
    const level = getViewingPlatformCompletedLevel(platform.level, upgrading);
    const upgrade = getViewingPlatformUpgrade(level + 1);
    const materials = upgrade?.materials ?? { wood: 0, stone: 0 };
    const price = calculateMiraBuildingGold(
      PARK_ADMISSION.platformTypeId,
      leaderId,
      upgrade?.gold ?? 0,
    );
    const completesAt = isBuilderBusy(platform)
      ? (platform.completesAt?.toISOString() ?? null)
      : null;
    let reason: string | null = '이번 관람대 확장을 마쳤어요.';
    let canReserve = false;
    if (platform.status !== 'ACTIVE')
      reason = startsAt ? '관람대 공사를 예약했어요.' : '관람대 공사 중이에요.';
    else if (upgrade) {
      reason = getViewingPlatformProgressBlock(parkLevel, claimedFirstHero, upgrade);
      if (!reason && gold < price) reason = '확장 골드가 부족해요.';
      if (
        !reason &&
        Object.entries(materials).some(([material, quantity]) => stock(material) < quantity)
      )
        reason = upgrade.materials.metal
          ? '확장에 필요한 목재·석재·금속을 준비해주세요.'
          : '확장에 필요한 목재와 석재를 준비해주세요.';
      if (!reason && busy >= (claimedFirstHero ? 2 : 1)) {
        canReserve = hasReserveSlot;
        reason = '진행 중인 공사를 먼저 마쳐주세요.';
      }
    }
    return {
      buildingId: platform.id,
      level,
      targetLevel: platform.status === 'CONSTRUCTING' ? null : (upgrade?.targetLevel ?? null),
      completesAt,
      startsAt,
      canReserve,
      available: reason === null,
      reason,
      cost: { gold: price, ...materials },
      seconds: upgrade?.seconds ?? 0,
      targetCapacity: upgrade?.capacity ?? getViewingPlatformStats(level).capacity,
    };
  }
}
