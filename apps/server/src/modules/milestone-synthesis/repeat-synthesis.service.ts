import { scheduleSupport, resolveSupport } from '../great-figure/support-work';
import { teamOf, shortened, support } from '../great-figure/figure-support';
import { researchAt, effectOf, synthesisTerms } from '@dino-park/game-data';
import { useReportedMaterials, recordParkActions } from '../park/late-guide-progress';
import { randomInt } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type RepeatSynthesisJob } from '@prisma/client';
import {
  FIXED_REPEAT_SYNTHESIS_GATES,
  leaderSynthesisGold,
  SYNTHESIS_RULES,
  getDinosaurById,
  getSynthesisRecipe,
  getTechnology,
} from '@dino-park/game-data';
import {
  MATERIAL_QUALITY_LABELS,
  STEGO_BASE_COMPETITIVE_STATS,
  RESEARCH_MATERIAL_LABELS,
  type DinosaurCompetitiveStats,
  type RepeatSynthesisFocus,
  type RepeatSynthesisIngredient,
  type RepeatSynthesisStart,
  type RepeatSynthesisState,
} from '@dino-park/shared';
import { PrismaService } from '../../prisma/prisma.service';
import {
  failureRefunds,
  spendIngredients,
} from '../experimental-hybrid/experimental-hybrid-records';
import { currentDinosaurState } from '../park/park-admission.logic';
import { fixedDevelopmentSpecies, hasReceivedHybrid } from '../park/hybrid-development';
import { ParkOperationsService } from '../park/park-operations.service';
import { assertNormalParkOperation } from '../park/park-recovery.state';
import {
  firstRecipe,
  hasHealthyParents,
  MilestoneSynthesisService,
} from './milestone-synthesis.service';
import { getRepeatSynthesisFocusOptions, rollCompetitiveStats } from './repeat-synthesis.rules';

const recipeIds = Object.keys(FIXED_REPEAT_SYNTHESIS_GATES);
const observedTraits: Readonly<Record<string, DinosaurCompetitiveStats>> = {
  stegoceratops: STEGO_BASE_COMPETITIVE_STATS,
  ankylodocus: { appeal: 28, speed: 35, stamina: 85, aggression: 40 },
  carnoraptor: { appeal: 23, speed: 75, stamina: 60, aggression: 75 },
  'parasaurolophus-lux': { appeal: 42, speed: 52, stamina: 58, aggression: 35 },
};

function recipeFor(id: string) {
  const recipe = getSynthesisRecipe(id);
  const species = getDinosaurById(id);
  const gate = recipeIds.includes(id) ? FIXED_REPEAT_SYNTHESIS_GATES[id] : undefined;
  if (!recipe || !species || !gate || recipe.goldCost === null || recipe.durationMs === null)
    throw new BadRequestException('사용할 수 없는 합성 레시피예요.');
  return {
    recipe: { ...recipe, goldCost: recipe.goldCost, durationMs: recipe.durationMs },
    gate,
    tier: species.rarity,
    rule: SYNTHESIS_RULES[species.rarity],
    focuses: getRepeatSynthesisFocusOptions(observedTraits[id]),
  };
}

function refundedMaterials(job: RepeatSynthesisJob) {
  return job.refunds as unknown as RepeatSynthesisIngredient[];
}

function jobState(
  job: RepeatSynthesisJob,
  now: number,
  owned: boolean,
): RepeatSynthesisState['job'] {
  const result =
    job.claimedAt && job.resultDinosaurId && job.traits
      ? {
          dinosaurId: job.resultDinosaurId,
          stats: job.traits as unknown as DinosaurCompetitiveStats,
          owned,
        }
      : null;
  let status: NonNullable<RepeatSynthesisState['job']>['status'] = 'incubating';
  if (job.claimedAt) status = job.success ? 'succeeded' : 'failed';
  else if (job.readyAt.getTime() <= now) status = 'ready';
  return {
    id: job.id,
    focus: job.focus as RepeatSynthesisFocus,
    status,
    readyAt: job.readyAt.toISOString(),
    result,
    refunded: status === 'failed' ? refundedMaterials(job) : [],
  };
}

@Injectable()
export class RepeatSynthesisService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
    private readonly milestone: MilestoneSynthesisService,
  ) {}

  private async read(
    tx: Prisma.TransactionClient,
    userId: string,
    clock: Date,
    requestedRecipe = firstRecipe.id,
  ) {
    const requested = recipeFor(requestedRecipe);
    const { park, state, lab } = await this.milestone.readStateInTransaction(tx, userId, clock);
    const unlocked = Boolean(park.firstSynthesis?.exhibitedAt);
    const latest = unlocked
      ? await tx.repeatSynthesisJob.findFirst({
          where: { parkId: park.id },
          orderBy: { sequence: 'desc' },
        })
      : null;
    const active = latest && !latest.claimedAt ? latest : null;
    const {
      recipe: baseRecipe,
      tier,
      gate,
      rule,
      focuses,
    } = active ? recipeFor(active.recipeId) : requested;
    const levels = researchAt(park.technologyResearch, clock.getTime());
    const terms = synthesisTerms(
      {
        ingredients: baseRecipe.ingredients,
        gold: baseRecipe.goldCost,
        durationSeconds: baseRecipe.durationMs / 1000,
      },
      levels,
      lab?.level,
    );
    const recipe = {
      ...baseRecipe,
      ingredients: terms.ingredients,
      goldCost: leaderSynthesisGold(terms.gold, park.leaderId, tier),
      durationMs: shortened(terms.durationSeconds, support(teamOf(park), 'dna')) * 1000,
    };
    const latestForRecipe =
      latest?.recipeId === recipe.id
        ? latest
        : unlocked
          ? await tx.repeatSynthesisJob.findFirst({
              where: { parkId: park.id, recipeId: recipe.id },
              orderBy: { sequence: 'desc' },
            })
          : null;
    const [stocks, research, experimental, alreadyDeveloped] = await Promise.all([
      tx.resourceInventory.findMany({
        where: {
          parkId: park.id,
          material: { in: recipe.ingredients.map(({ material }) => material) },
        },
        select: { material: true, quality: true, amount: true },
      }),
      gate.research &&
        tx.parkTechnologyResearch.findFirst({
          where: {
            parkId: park.id,
            technologyId: gate.research.id,
            level: { gte: gate.research.level },
            completesAt: { lte: clock },
          },
          select: { level: true },
        }),
      unlocked &&
        tx.experimentalHybridJob.findUnique({
          where: { activeSlot: park.id },
          select: { id: true },
        }),
      fixedDevelopmentSpecies(recipe.resultSpeciesId)
        ? hasReceivedHybrid(tx, park.id, { recipeId: recipe.id })
        : undefined,
    ]);
    const { debits } = spendIngredients(recipe.ingredients, stocks);
    const refunds = failureRefunds(debits, false, effectOf(levels, 'gene-preservation', 80));
    const ingredients = recipe.ingredients.map((ingredient) => {
      const refundsForMaterial = refunds.filter(({ material }) => material === ingredient.material);
      return {
        ...ingredient,
        allocations: debits.filter(({ material }) => material === ingredient.material),
        available: stocks.reduce(
          (sum, item) =>
            item.material === ingredient.material && item.quality >= ingredient.quality
              ? sum + item.amount
              : sum,
          0,
        ),
        failureRefunds: refundsForMaterial,
        failureRefund: refundsForMaterial.reduce((sum, item) => sum + item.amount, 0),
      };
    });
    const parents =
      recipe.id === firstRecipe.id
        ? state.parents
        : park.dinosaurs
            .filter(
              ({ isRelief, speciesId }) => !isRelief && recipe.parentSpeciesIds.includes(speciesId),
            )
            .map((dinosaur) => ({
              id: dinosaur.id,
              speciesId: dinosaur.speciesId,
              nickname: dinosaur.nickname,
              ...currentDinosaurState(dinosaur, clock.getTime(), park),
            }));
    const missing: string[] = [];
    if (!unlocked) missing.push('스테고케라톱스의 첫 전시를 마쳐주세요.');
    if (experimental) missing.push('진행 중인 실험 합성 결과를 먼저 수령해주세요.');
    if (gate.parkLevel && park.level < gate.parkLevel)
      missing.push(`파크 Lv.${gate.parkLevel}에 도달해주세요.`);
    if (!lab || lab.level < gate.labLevel)
      missing.push(`DNA 연구소 Lv.${gate.labLevel}를 완공해주세요.`);
    if (gate.research && !research)
      missing.push(
        `${getTechnology(gate.research.id)?.name ?? gate.research.id} Lv.${gate.research.level}을 먼저 연구해주세요.`,
      );
    if (!hasHealthyParents(parents, recipe.parentSpeciesIds)) {
      const names = recipe.parentSpeciesIds
        .map((id) => getDinosaurById(id)?.nameKo ?? id)
        .join(' · ');
      missing.push(`행복도 30 이상·허기 80 이하의 원종이 필요해요. ${names}`);
    }
    if (state.gold < recipe.goldCost)
      missing.push(`합성에 쓸 ${recipe.goldCost.toLocaleString('ko-KR')}골드가 필요해요.`);
    for (const ingredient of ingredients) {
      if (ingredient.available < ingredient.amount)
        missing.push(
          `${MATERIAL_QUALITY_LABELS[ingredient.quality]} 이상 ${RESEARCH_MATERIAL_LABELS[ingredient.material]} ${ingredient.amount}개가 필요해요.`,
        );
    }
    const attempt =
      active?.attempt ??
      (latestForRecipe && !latestForRecipe.success ? latestForRecipe.attempt + 1 : 1);
    const response: RepeatSynthesisState = {
      unlocked,
      serverTime: clock.toISOString(),
      gold: state.gold,
      ...(terms.gold > recipe.goldCost && { leaderGoldSaved: terms.gold - recipe.goldCost }),
      recipe,
      alreadyDeveloped,
      availableRecipeIds: recipeIds,
      ingredients,
      parents,
      missing,
      focuses,
      attempt,
      successChance:
        active?.successChance ?? (attempt >= rule.guaranteedAttempt ? 1 : rule.successRate),
      guaranteedAttempt: rule.guaranteedAttempt,
      job: latestForRecipe
        ? jobState(
            latestForRecipe,
            clock.getTime(),
            park.dinosaurs.some((dinosaur) => dinosaur.id === latestForRecipe.resultDinosaurId),
          )
        : null,
    };
    return {
      park,
      latest,
      active,
      recipe,
      response,
      debits,
      refunds,
    };
  }

  async status(userId: string, recipeId?: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId, true);
      return (await this.read(tx, userId, new Date(), recipeId)).response;
    });
  }

  async start(userId: string, { parentIds, focus, requestId, recipeId }: RepeatSynthesisStart) {
    return this.prisma.$transaction(async (tx) => {
      const { recoveryOpening } = await this.operations.settleInTransaction(tx, userId, true);
      const clock = new Date();
      const { park, latest, active, recipe, response, debits, refunds } = await this.read(
        tx,
        userId,
        clock,
        recipeId,
      );
      const prior = await tx.repeatSynthesisJob.findUnique({
        where: { parkId_requestId: { parkId: park.id, requestId } },
        select: { recipeId: true },
      });
      if (prior) return (await this.read(tx, userId, clock, prior.recipeId)).response;
      assertNormalParkOperation({ recoveryOpening });
      if (active) throw new BadRequestException('진행 중인 합성 결과를 먼저 수령해주세요.');
      if (response.missing.length) throw new BadRequestException(response.missing[0]);
      const parents = response.parents.filter((parent) => parentIds.includes(parent.id));
      if (
        parentIds.length !== recipe.parentSpeciesIds.length ||
        parents.length !== parentIds.length ||
        !hasHealthyParents(parents, recipe.parentSpeciesIds)
      )
        throw new BadRequestException(
          '필요한 종마다 보유 중인 건강한 원종을 한 마리씩 골라주세요.',
        );

      for (const ingredient of debits) {
        const debit = await tx.resourceInventory.updateMany({
          where: {
            parkId: park.id,
            material: ingredient.material,
            quality: ingredient.quality,
            amount: { gte: ingredient.amount },
          },
          data: { amount: { decrement: ingredient.amount } },
        });
        if (!debit.count)
          throw new BadRequestException(
            `${RESEARCH_MATERIAL_LABELS[ingredient.material]}가 부족해요.`,
          );
      }
      const debit = await tx.currency.updateMany({
        where: { userId, gold: { gte: recipe.goldCost } },
        data: { gold: { decrement: recipe.goldCost } },
      });
      if (!debit.count) throw new BadRequestException('골드가 부족해요.');
      await tx.transaction.create({
        data: {
          userId,
          type: 'SPEND',
          currencyType: 'gold',
          amount: -recipe.goldCost,
          balanceAfter: response.gold - recipe.goldCost,
          reason: `${getDinosaurById(recipe.resultSpeciesId)?.nameKo ?? recipe.id} 합성`,
        },
      });
      const chance = response.successChance;
      const succeeded = chance === 1 || randomInt(100) < chance * 100;
      const started = await tx.repeatSynthesisJob.create({
        data: {
          parkId: park.id,
          requestId,
          recipeId: recipe.id,
          activeSlot: park.id,
          focus,
          parentIds,
          sequence: (latest?.sequence ?? 0) + 1,
          attempt: response.attempt,
          successChance: chance,
          success: succeeded,
          traits: succeeded
            ? {
                ...rollCompetitiveStats(
                  focus,
                  response.focuses.find(({ id }) => id === focus)?.outcomes,
                ),
              }
            : Prisma.DbNull,
          refunds: succeeded ? [] : refunds,
          startedAt: clock,
          readyAt: new Date(clock.getTime() + recipe.durationMs),
        },
      });
      await scheduleSupport(tx, userId, support(teamOf(park), 'dna'), 'repeat:' + started.id);
      await useReportedMaterials(tx, park, debits, started.id);
      return (await this.read(tx, userId, clock, recipe.id)).response;
    });
  }

  async claim(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId, true);
      const clock = new Date();
      const park = await tx.park.findUniqueOrThrow({
        where: { userId },
        select: { id: true, level: true },
      });
      const job = await tx.repeatSynthesisJob.findFirst({ where: { id, parkId: park.id } });
      if (!job) throw new NotFoundException('내 반복 합성 작업을 찾을 수 없어요.');
      if (job.claimedAt) return (await this.read(tx, userId, clock, job.recipeId)).response;
      if (job.readyAt.getTime() > clock.getTime())
        throw new BadRequestException('아직 배양 중이에요.');

      let resultDinosaurId: string | null = null;
      await resolveSupport(tx, userId, 'repeat:' + job.id, job.success);
      if (job.success) {
        const { recipe, gate } = recipeFor(job.recipeId);
        const dinosaur = await tx.dinosaur.create({
          data: {
            parkId: park.id,
            speciesId: recipe.resultSpeciesId,
            isInPark: false,
            positionX: 0,
            positionY: 0,
            lastFedAt: clock,
            competitiveStats: job.traits as Prisma.InputJsonValue,
          },
        });
        resultDinosaurId = dinosaur.id;
        await tx.dinosaurCollection.upsert({
          where: { parkId_speciesId: { parkId: park.id, speciesId: dinosaur.speciesId } },
          create: {
            parkId: park.id,
            speciesId: dinosaur.speciesId,
            firstCollectedAt: dinosaur.createdAt,
          },
          update: {},
        });
        const species = fixedDevelopmentSpecies(recipe.resultSpeciesId);
        const first = species && !(await hasReceivedHybrid(tx, park.id, { recipeId: recipe.id }));
        await recordParkActions(tx, park, [
          {
            kind: first ? 'development' : 'application',
            job: id,
            at: job.readyAt.getTime(),
            label: first ? `새 하이브리드 개발 · ${species.nameKo}` : '해금한 합성 기술 첫 활용',
            proofs: gate.research ? [gate.research.id + ':' + gate.research.level] : [],
          },
        ]);
      } else {
        for (const { material, quality, amount } of refundedMaterials(job)) {
          if (!amount) continue;
          const key = { parkId: park.id, material, quality };
          await tx.resourceInventory.upsert({
            where: { parkId_material_quality: key },
            create: { ...key, amount },
            update: { amount: { increment: amount } },
          });
        }
      }
      await tx.repeatSynthesisJob.update({
        where: { id: job.id },
        data: { activeSlot: null, claimedAt: clock, resultDinosaurId },
      });
      return (await this.read(tx, userId, clock, job.recipeId)).response;
    });
  }
}
