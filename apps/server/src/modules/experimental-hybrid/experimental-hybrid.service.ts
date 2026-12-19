import { scheduleSupport, resolveSupport } from '../great-figure/support-work';
import {
  assignedGeneticistLevel,
  teamInclude,
  teamOf,
  shortened,
  support,
} from '../great-figure/figure-support';
import { researchAt, effectOf } from '@dino-park/game-data';
import { advanceSurvey } from '../exploration/hybrid-survey';
import { loadScoutWorld } from '../exploration/scout-world';
import { hybridHabitatOptions } from './hybrid-habitat-options';
import { journal } from '../park/park-outcomes';
import { useReportedMaterials, recordParkActions } from '../park/late-guide-progress';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { activePolicies, policyPlan } from '../park/policy-types';
import {
  compareReservation,
  labIngredients,
  materialLabel,
  matchesFirst,
  reserveKey,
  stockForPlan,
} from '../park/policy-care-plans';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  canPairExperimentalHybridParents,
  canUseExperimentalHybridParent,
  EXPERIMENTAL_HYBRID_ACCESS,
  experimentalHybridStatOutcomes,
  getDinosaurById,
  getExperimentalHybridDesign,
  leaderSynthesisGold,
  hybridGuidanceOdds,
  readExperimentalHybridIdentity,
  RESEARCH_LAB_ID,
  rollExperimentalHybridStats,
  rollHybridAffinity,
  SYNTHESIS_RULES,
} from '@dino-park/game-data';
import {
  CODEX_RARITY_LABELS,
  MATERIAL_QUALITY_LABELS,
  MaterialQuality,
  Rarity,
  RESEARCH_MATERIAL_LABELS,
  ResearchMaterial,
  type ExperimentalHybridDocument,
  type ExperimentalHybridIdentity,
  type ExperimentalHybridJobState,
  type ExperimentalHybridQuote,
  type ExperimentalHybridSelection,
  type ExperimentalHybridStart,
  type ExperimentalHybridState,
  type ExperimentalHybridTier,
} from '@dino-park/shared';
import { Prisma, type ExperimentalHybridJob } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  admissionResearch,
  currentDinosaurState,
  firstExhibitionSelection,
} from '../park/park-admission.logic';
import { hasReceivedHybrid } from '../park/hybrid-development';
import { ParkOperationsService } from '../park/park-operations.service';
import { assertNormalParkOperation } from '../park/park-recovery.state';
import {
  highestCompletedFacilityLevel,
  researchFacilityLevel,
} from '../research/research-facilities';
import { ExperimentalHybridArtService } from './experimental-hybrid-art.service';
import { ExperimentalHybridArtWorker } from './experimental-hybrid-art-worker';
import {
  failureRefunds,
  HYBRID_LINEAGE_SELECT,
  lineageIdentity,
  lineageKey,
  readHybridJobTraits,
  spendIngredients,
  type HybridLineage,
  type Ingredient,
} from './experimental-hybrid-records';
import { ExperimentalHybridMarketService } from './experimental-hybrid-market.service';

type Tx = Prisma.TransactionClient;
type Design = NonNullable<ReturnType<typeof getExperimentalHybridDesign>>;
export const ARCHIVE_MISSION = EXPERIMENTAL_HYBRID_ACCESS.archiveMission;

function eligibleParent(speciesId: string) {
  const species = getDinosaurById(speciesId);
  return species && canUseExperimentalHybridParent(species) ? species : undefined;
}

function draftIdentity(design: Design): ExperimentalHybridIdentity {
  return {
    species: { ...design.species, id: 'experimental-preview' },
    artwork: null,
    parentSpeciesIds: design.parentSpeciesIds,
    focus: design.focus,
  };
}

function lockedAction(reasons: string[]) {
  if (reasons.length) throw new BadRequestException(reasons[0]);
}

export function startRequirement(
  parkLevel: number,
  hasFirstExhibit: boolean,
  labLevel: number,
  analysisLevel: number,
  tier: ExperimentalHybridTier,
) {
  const { parkLevel: requiredPark, basic, legendary } = EXPERIMENTAL_HYBRID_ACCESS;
  const { labLevel: labRequired, geneAnalysis: researchRequired } =
    tier === Rarity.LEGENDARY ? legendary : basic;
  return [
    !hasFirstExhibit && '스테고케라톱스 첫 전시를 마쳐주세요.',
    parkLevel < requiredPark && `파크 Lv.${requiredPark}부터 실험 합성을 할 수 있어요.`,
    labLevel < labRequired && `DNA 연구소 Lv.${labRequired}를 완공하세요.`,
    analysisLevel < researchRequired &&
      `고급 유전자 분석 Lv.${researchRequired} 연구를 완료하세요.`,
  ].filter((reason): reason is string => typeof reason === 'string');
}

@Injectable()
export class ExperimentalHybridService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
    private readonly artist: ExperimentalHybridArtService,
    private readonly worker: ExperimentalHybridArtWorker,
    private readonly market: ExperimentalHybridMarketService,
  ) {}

  private async context(tx: Tx, userId: string, time: Date) {
    const park = await tx.park.findUniqueOrThrow({
      where: { userId },
      include: {
        user: { select: { nickname: true, ...teamInclude.user.select } },
        buildings: true,
        dinosaurs: true,
        firstSynthesis: firstExhibitionSelection,
        technologyResearch: {
          // Placement previews need the same care and exhibition research as the live park.
          where: {
            OR: [{ technologyId: { startsWith: 'gene-' } }, admissionResearch.where],
            completesAt: { lte: time },
          },
          select: admissionResearch.select,
        },
        resourceInventory: {
          where: { quality: { gte: MaterialQuality.MIDDLE } },
          select: { material: true, quality: true, amount: true },
        },
        repeatSyntheses: { where: { claimedAt: null }, select: { id: true }, take: 1 },
      },
    });
    const { gold } = await tx.currency.findUniqueOrThrow({
      where: { userId },
      select: { gold: true },
    });
    const labLevel = highestCompletedFacilityLevel(park.buildings, RESEARCH_LAB_ID);
    const analysisLevel =
      researchAt(park.technologyResearch, time.getTime()).get('gene-analysis') ?? 0;
    const gates = (tier: ExperimentalHybridTier) =>
      startRequirement(
        park.level,
        !!park.firstSynthesis?.exhibitedAt,
        labLevel,
        analysisLevel,
        tier,
      );
    return { park, gold, gates, labLevel };
  }

  private async quoteFor(
    tx: Tx,
    userId: string,
    selection: ExperimentalHybridSelection,
    time: Date,
  ) {
    const { park, gold, gates, labLevel } = await this.context(tx, userId, time);
    const blockers = gates(selection.tier);
    const [left, right] = selection.parentIds.map((id) =>
      park.dinosaurs.find((row) => row.id === id && !row.isRelief),
    );
    const a = left && eligibleParent(left.speciesId);
    const b = right && eligibleParent(right.speciesId);
    const pair = a && b && canPairExperimentalHybridParents(a, b) ? ([a, b] as const) : undefined;
    const rule = SYNTHESIS_RULES[selection.tier];
    const recipeKey = pair
      ? lineageKey([pair[0].id, pair[1].id], selection.focus, selection.tier)
      : undefined;
    const lineup = recipeKey
      ? await tx.experimentalHybridLineage.findUnique({
          where: { key: recipeKey },
          select: HYBRID_LINEAGE_SELECT,
        })
      : null;
    const registration = lineup
      ? await tx.experimentalHybridRecipe.findUnique({
          where: { parkId_lineageId: { parkId: park.id, lineageId: lineup.id } },
        })
      : null;
    const registered = !!registration;
    const levels = researchAt(park.technologyResearch, time.getTime());
    const design = pair
      ? getExperimentalHybridDesign(
          pair[0],
          pair[1],
          selection.focus,
          selection.tier,
          registered,
          levels,
          labLevel,
        )
      : null;
    const reply: ExperimentalHybridQuote = {
      selection,
      design: design
        ? registered && lineup
          ? lineageIdentity(lineup, !!lineup.discoveredBy)
          : draftIdentity(design)
        : null,
      registered,
      artReady: lineup?.artworkState === 'ready',
      blockers,
      reasons: [],
      gold: design ? leaderSynthesisGold(design.cost.gold, park.leaderId, selection.tier) : 0,
      durationSeconds: shortened(design?.cost.durationSeconds ?? 0, support(teamOf(park), 'dna')),
      ingredients: [],
      attempt: 1,
      guaranteedAttempt: rule.guaranteedAttempt,
      successChance: design ? rule.successRate : 0,
      estimatedStats: design ? experimentalHybridStatOutcomes(design) : null,
    };
    if (design && design.cost.gold > reply.gold)
      reply.leaderGoldSaved = design.cost.gold - reply.gold;
    if (!design || !left || !right) {
      blockers.push(
        pair && selection.tier === Rarity.LEGENDARY
          ? '전설 합성에는 희귀 이상 원종 두 종과 그중 영웅 이상 원종 한 종이 필요해요.'
          : '보유한 육상·익룡·해양 원종 중 서로 다른 두 종을 선택하세요.',
      );
      return { park, quote: reply, lineup, design, debits: [], refunds: [] };
    }
    if (
      [left, right].some((parent) => {
        const care = currentDinosaurState(parent, time.getTime(), park);
        return care.happiness < 30 || care.hunger > 80;
      })
    )
      blockers.push('행복도 30 이상·허기 80 이하인 원종 두 마리를 배정하세요.');
    const [busy, prior, alreadyDeveloped] = await Promise.all([
      tx.experimentalHybridJob.findUnique({ where: { activeSlot: park.id }, select: { id: true } }),
      lineup
        ? tx.experimentalHybridJob.findFirst({
            where: {
              parkId: park.id,
              lineageId: lineup.id,
              claimedAt: { not: null },
              cancelledAt: null,
            },
            orderBy: { sequence: 'desc' },
            select: { attempt: true, success: true },
          })
        : null,
      lineup ? hasReceivedHybrid(tx, park.id, { lineageId: lineup.id }) : false,
    ]);
    reply.alreadyDeveloped = alreadyDeveloped;
    if (park.repeatSyntheses.length || busy)
      blockers.push('진행 중인 합성 결과를 먼저 수령하세요.');
    if (lineup?.artworkState !== 'ready' && !this.artist.enabled)
      blockers.push('이 서버에서는 새 외형을 만들 수 없어요. 외형이 준비된 조합을 고르세요.');
    if (gold < reply.gold) blockers.push(`${reply.gold.toLocaleString('ko-KR')}골드가 필요해요.`);

    const requirements = labIngredients(design.cost.ingredients, selection);
    if (selection.guidance !== undefined) {
      const labs = park.buildings.filter(
        (b) => b.typeId === RESEARCH_LAB_ID && researchFacilityLevel(b) > 0,
      );
      const guidance = hybridGuidanceOdds(design.species, selection.guidance, labLevel, levels, {
        parentLevels: [left.level, right.level],
        geneticistLevel: assignedGeneticistLevel(teamOf(park), new Set(labs.map((b) => b.id))),
      });
      if (!guidance)
        throw new BadRequestException(
          '서로 다른 환경의 원종을 고르고, 두 환경 중 하나와 중급 또는 상급 변이세포를 선택하세요.',
        );
      reply.guidance = guidance;
    }
    // The cell's paid grade determines its bonus. Never substitute a higher grade.
    const stock = stockForPlan(park.resourceInventory, selection);
    const { debits, shortages } = spendIngredients(requirements, stock);
    const refunds = failureRefunds(
      debits,
      !!selection.stabilizer,
      effectOf(levels, 'gene-preservation', 80),
    );
    reply.ingredients = requirements.map((item) => {
      const allocations = debits
        .filter(({ material }) => item.material === material)
        .map(({ material, quality, amount }) => ({
          quality,
          amount,
          failureRefund:
            refunds.find((refund) => refund.material === material && refund.quality === quality)
              ?.amount ?? 0,
        }));
      return {
        ...item,
        available: stock
          .filter(({ material, quality }) => material === item.material && quality >= item.quality)
          .reduce((sum, batch) => sum + batch.amount, 0),
        allocations,
        failureRefund: allocations.reduce((sum, batch) => sum + batch.failureRefund, 0),
      };
    });
    for (const { material, quality, amount } of shortages) {
      const grade =
        material === ResearchMaterial.MUTATION_CELL ? MATERIAL_QUALITY_LABELS[quality] + ' ' : '';
      blockers.push(`${grade}${RESEARCH_MATERIAL_LABELS[material]} ${amount}개가 더 필요해요.`);
    }
    reply.attempt = prior && !prior.success ? prior.attempt + 1 : 1;
    reply.successChance = reply.attempt >= rule.guaranteedAttempt ? 1 : rule.successRate;
    const plan = policyPlan(park.growthJournal);
    const policies = plan.active;
    const higher = debits.filter((batch) =>
      requirements.some((r) => batch.material === r.material && batch.quality > r.quality),
    );
    if (higher.length && (policies.includes(20) || policies.includes(41))) {
      const next =
        policies.includes(41) && matchesFirst(plan, design.parentSpeciesIds, selection)
          ? plan.secondLabPlan
          : undefined;
      let reservation: ReturnType<typeof compareReservation> | undefined;
      if (next) {
        const nextLine = await tx.experimentalHybridLineage.findUnique({
          where: { key: reserveKey(next) },
          select: { id: true },
        });
        const known =
          nextLine &&
          (await tx.experimentalHybridRecipe.findUnique({
            where: { parkId_lineageId: { parkId: park.id, lineageId: nextLine.id } },
            select: { lineageId: true },
          }));
        reservation = compareReservation(
          next,
          !!known,
          levels,
          labLevel,
          park.resourceInventory,
          debits,
          higher,
        );
        if (reservation.lost.length)
          blockers.push(
            '다음 실험에 남길 재료가 부족해져요. ' +
              reservation.lost.map(materialLabel).join(' · ') +
              '을 확보하거나 정책에서 다음 실험 보호를 해제하세요.',
          );
      }
      const latest = await tx.experimentalHybridJob.findFirst({
        where: { parkId: park.id },
        orderBy: { sequence: 'desc' },
        select: { sequence: true },
      });
      const signature = createHash('sha256')
        .update(
          JSON.stringify([
            park.id,
            latest?.sequence ?? 0,
            selection.parentIds,
            selection.focus,
            selection.tier,
            selection.guidance?.environment,
            selection.guidance?.quality,
            !!selection.stabilizer,
            next,
            reservation?.after,
            reply.gold,
            reply.successChance,
            debits,
            refunds,
          ]),
        )
        .digest('hex');
      reply.qualityException = {
        signature,
        items: higher.map(materialLabel),
      };
    }
    reply.reasons = [
      ...design.reasons,
      registered ? '등록한 연구자료로 연구비와 시간을 줄였어요.' : '새 조합의 실험 비용이에요.',
    ];
    return { park, quote: reply, lineup, design, debits, refunds };
  }

  async surveyQuote(tx: Tx, userId: string, selection: ExperimentalHybridSelection, now: Date) {
    const { park, quote, lineup } = await this.quoteFor(tx, userId, selection, now);
    if (selection.tier !== Rarity.EPIC)
      throw new BadRequestException('재료 조사는 영웅 조합을 선택하세요.');
    if (!quote.design) throw new BadRequestException(quote.blockers[0]);
    lockedAction(
      startRequirement(
        park.level,
        !!park.firstSynthesis?.exhibitedAt,
        highestCompletedFacilityLevel(park.buildings, RESEARCH_LAB_ID),
        researchAt(park.technologyResearch, now.getTime()).get('gene-analysis') ?? 0,
        selection.tier,
      ),
    );
    if (lineup?.artworkState !== 'ready' && !this.artist.enabled)
      throw new BadRequestException('새 외형 생성이 가능할 때 조사할 수 있어요.');
    if (activePolicies(park.growthJournal).includes(20)) {
      for (const ingredient of quote.ingredients) {
        ingredient.available =
          park.resourceInventory.find(
            (item) => item.material === ingredient.material && item.quality === ingredient.quality,
          )?.amount ?? 0;
      }
    }
    return quote;
  }

  private async registerLineage(tx: Tx, design: Design) {
    const key = lineageKey(design.parentSpeciesIds, design.focus, design.tier);
    // Different parks can independently start the same lineage at the same time.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${key}))`;
    const id = 'hybrid-' + randomUUID();
    return tx.experimentalHybridLineage.upsert({
      where: { key },
      create: {
        id,
        key,
        parentSpeciesIds: design.parentSpeciesIds,
        focus: design.focus,
        tier: design.tier,
        species: { ...design.species, id } as unknown as Prisma.InputJsonValue,
        artworkWidth: design.artworkWidth,
      },
      update: {},
      select: HYBRID_LINEAGE_SELECT,
    });
  }

  private jobState(
    job: ExperimentalHybridJob & { lineage: HybridLineage },
    now: Date,
    received?: { id: string; hybridSpecies: unknown },
  ): ExperimentalHybridJobState {
    const hasArt = job.lineage.artworkState === 'ready';
    const artError =
      job.success && !hasArt && (job.lineage.artworkState === 'failed' || !this.artist.enabled);
    let status: ExperimentalHybridJobState['status'] = 'incubating';
    if (job.claimedAt) status = job.cancelledAt ? 'refunded' : job.success ? 'succeeded' : 'failed';
    else if (artError) status = 'ready';
    else if (job.readyAt <= now) status = !job.success || hasArt ? 'ready' : 'generating';
    const revealed = status === 'succeeded';
    const identity =
      (revealed && readExperimentalHybridIdentity(received?.hybridSpecies)) ||
      lineageIdentity(job.lineage, revealed);
    return {
      id: job.id,
      design: revealed
        ? identity
        : { ...identity, species: { ...identity.species, id: 'experimental-preview' } },
      status,
      readyAt: job.readyAt.toISOString(),
      dinosaurId: received?.id ?? null,
      stats: revealed && job.traits ? readHybridJobTraits(job.traits).stats : null,
      refunds:
        status === 'refunded'
          ? (job.debits as unknown as Ingredient[])
          : status === 'failed'
            ? (job.refunds as unknown as Ingredient[])
            : [],
    };
  }

  private async stateFor(tx: Tx, userId: string, now: Date): Promise<ExperimentalHybridState> {
    const { park, gold, gates } = await this.context(tx, userId, now);
    const lockReasons = gates(Rarity.EPIC);
    const [job, registered, archive, mine, marketplace, pendingProceeds] = await Promise.all([
      tx.experimentalHybridJob.findFirst({
        where: { parkId: park.id },
        include: { lineage: { select: HYBRID_LINEAGE_SELECT } },
        orderBy: { sequence: 'desc' },
      }),
      tx.experimentalHybridRecipe.findMany({
        where: { parkId: park.id },
        include: { lineage: { select: HYBRID_LINEAGE_SELECT } },
        orderBy: { learnedAt: 'desc' },
      }),
      tx.scoutAssignment.findFirst({
        where: { scout: { parkId: park.id }, missionId: ARCHIVE_MISSION, claimedAt: { not: null } },
        select: { id: true },
      }),
      this.market.ownListings(tx, park.id, now),
      this.market.activeListings(tx),
      this.market.pendingProceeds(tx, park.id),
    ]);
    const documents: ExperimentalHybridDocument[] = registered.map((doc) => {
      const activity = mine.get(doc.lineageId);
      return {
        id: doc.lineageId,
        lineage: lineageIdentity(doc.lineage, !!doc.lineage.discoveredBy),
        tier: doc.lineage.tier as ExperimentalHybridTier,
        author: doc.lineage.discoveredBy ?? (doc.source === 'archive' ? '버려진 연구소' : null),
        source: doc.source as ExperimentalHybridDocument['source'],
        canPublish:
          !lockReasons.length &&
          doc.source !== 'market' &&
          !activity?.activeListingId &&
          !activity?.onCooldown,
        activeListingId: activity?.activeListingId ?? null,
      };
    });
    const learned = new Set(registered.map((doc) => doc.lineageId));
    const received =
      job?.claimedAt && job.success && !job.cancelledAt
        ? park.dinosaurs.find((d) => d.id === job.resultDinosaurId)
        : undefined;
    const jobState = job ? this.jobState(job, now, received) : null;
    const recoveredKey = lineageKey(['iguanodon', 'triceratops'], 'balanced', Rarity.EPIC);
    return {
      parkLevel: park.level,
      ...(received &&
        jobState && {
          firstViewing: {
            visitors: journal(park.growthJournal).counts['species:' + received.speciesId] ?? 0,
            placed: received.isInPark,
            habitats: received.isInPark
              ? []
              : hybridHabitatOptions(park, jobState.design, now.getTime(), received),
          },
        }),
      serverTime: now.toISOString(),
      unlocked: !lockReasons.length,
      lockReasons,
      gold,
      artEnabled: this.artist.enabled,
      parents: park.dinosaurs.flatMap((parent) => {
        if (parent.isRelief) return [];
        const species = eligibleParent(parent.speciesId);
        if (!species) return [];
        const care = currentDinosaurState(parent, now.getTime(), park);
        return [
          {
            id: parent.id,
            level: parent.level,
            speciesId: parent.speciesId,
            name: species.name,
            nameKo: species.nameKo,
            nickname: parent.nickname,
            rarity: species.rarity,
            happiness: care.happiness,
            hunger: care.hunger,
          },
        ];
      }),
      job: jobState,
      documents,
      archive: {
        missionId: ARCHIVE_MISSION,
        reportReceived: !!archive,
        recovered: registered.some((record) => record.lineage.key === recoveredKey),
      },
      market: marketplace.map(({ listing, seller }) => ({
        id: listing.id,
        lineage: lineageIdentity(listing.lineage, !!listing.lineage.discoveredBy),
        tier: listing.lineage.tier as ExperimentalHybridTier,
        seller,
        price: listing.price,
        mine: listing.sellerParkId === park.id,
        registered: learned.has(listing.lineageId),
      })),
      pendingProceeds,
    };
  }

  private async locked<T>(userId: string, task: (tx: Tx, now: Date) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.operations.settleInTransaction(tx, userId, true);
      return task(tx, settledAt);
    });
  }

  async state(userId: string) {
    this.worker.wake();
    return this.locked(userId, (tx, now) => this.stateFor(tx, userId, now));
  }

  quote(userId: string, selection: ExperimentalHybridSelection) {
    return this.locked(userId, async (tx, now) => {
      const { park, quote } = await this.quoteFor(tx, userId, selection, now);
      if (quote.design) quote.habitats = hybridHabitatOptions(park, quote.design, now.getTime());
      return quote;
    });
  }

  // Resolve elapsed dispatches before a debit or a refund changes stock on return.
  private async settleDepartures(tx: Tx, userId: string, parkId: string, now: Date) {
    const active = await tx.hybridSurveyPlan.findUnique({
      where: { activeSlot: parkId },
      select: { id: true },
    });
    if (active) await advanceSurvey(tx, await loadScoutWorld(tx, userId, now), now);
  }

  async start(
    userId: string,
    { requestId, qualityApproval, ...selection }: ExperimentalHybridStart,
  ) {
    const state = await this.locked(userId, async (tx, now) => {
      const { park, quote, lineup, design, debits, refunds } = await this.quoteFor(
        tx,
        userId,
        selection,
        now,
      );
      const existing = await tx.experimentalHybridJob.findUnique({
        where: { parkId_requestId: { parkId: park.id, requestId } },
        select: { traits: true },
      });
      if (existing) {
        const { guidance } = readHybridJobTraits(existing.traits);
        if (
          guidance?.environment !== selection.guidance?.environment ||
          guidance?.quality !== selection.guidance?.quality
        )
          throw new BadRequestException('이미 다른 환경 유도 조건으로 접수한 합성 요청이에요.');
        return this.stateFor(tx, userId, now);
      }
      assertNormalParkOperation(park);
      lockedAction(quote.blockers);
      if (quote.qualityException?.signature !== qualityApproval)
        throw new BadRequestException('상위 재료 사용량을 확인하고 이번 실험에만 허용해주세요.');
      if (!design) throw new BadRequestException('실험할 수 없는 원종 조합이에요.');
      await this.settleDepartures(tx, userId, park.id, now);
      const lineage = lineup ?? (await this.registerLineage(tx, design));
      for (const { material, quality, amount } of debits) {
        const result = await tx.resourceInventory.updateMany({
          where: { parkId: park.id, material, quality, amount: { gte: amount } },
          data: { amount: { decrement: amount } },
        });
        if (!result.count) throw new BadRequestException('합성 재료가 부족해요.');
      }
      await this.recordGold(tx, userId, -quote.gold, '하이브리드 실험 합성');
      const success = randomInt(100) < quote.successChance * 100;
      const latest = await tx.experimentalHybridJob.findFirst({
        where: { parkId: park.id },
        orderBy: { sequence: 'desc' },
        select: { sequence: true },
      });
      const started = await tx.experimentalHybridJob.create({
        data: {
          parkId: park.id,
          lineageId: lineage.id,
          requestId,
          activeSlot: park.id,
          parentIds: selection.parentIds,
          attempt: quote.attempt,
          sequence: (latest?.sequence ?? 0) + 1,
          successChance: quote.successChance,
          success,
          traits:
            success || quote.guidance
              ? {
                  ...(success && rollExperimentalHybridStats(design, () => randomInt(100) / 100)),
                  ...(quote.guidance && { guidance: { ...quote.guidance } }),
                }
              : Prisma.DbNull,
          debits: debits as unknown as Prisma.InputJsonValue,
          refunds: refunds as unknown as Prisma.InputJsonValue,
          goldCost: quote.gold,
          startedAt: now,
          readyAt: new Date(now.getTime() + quote.durationSeconds * 1000),
        },
      });
      await scheduleSupport(tx, userId, support(teamOf(park), 'dna'), 'experiment:' + started.id);
      await useReportedMaterials(tx, park, debits, started.id);
      if (success)
        await tx.experimentalHybridLineage.updateMany({
          where: { id: lineage.id, artworkState: { in: ['idle', 'failed'] } },
          data: { artworkState: 'queued', artworkAttempts: 0 },
        });
      return this.stateFor(tx, userId, now);
    });
    this.worker.wake();
    return state;
  }

  private async recordGold(tx: Tx, userId: string, amount: number, reason: string) {
    if (amount < 0) {
      const debit = await tx.currency.updateMany({
        where: { userId, gold: { gte: -amount } },
        data: { gold: { increment: amount } },
      });
      if (!debit.count) throw new BadRequestException('골드가 부족해요.');
    } else {
      await tx.currency.update({ where: { userId }, data: { gold: { increment: amount } } });
    }
    const { gold } = await tx.currency.findUniqueOrThrow({
      where: { userId },
      select: { gold: true },
    });
    await tx.transaction.create({
      data: {
        userId,
        type: amount < 0 ? 'SPEND' : 'EARN',
        currencyType: 'gold',
        amount,
        balanceAfter: gold,
        reason,
      },
    });
  }

  private async restoreIngredients(tx: Tx, parkId: string, ingredients: Ingredient[]) {
    for (const { material, quality, amount } of ingredients) {
      const key = { parkId, material, quality };
      await tx.resourceInventory.upsert({
        where: { parkId_material_quality: key },
        create: { ...key, amount },
        update: { amount: { increment: amount } },
      });
    }
  }

  async claim(userId: string, id: string) {
    const state = await this.locked(userId, async (tx, now) => {
      const park = await tx.park.findUniqueOrThrow({
        where: { userId },
        include: { user: { select: { nickname: true } } },
      });
      const job = await tx.experimentalHybridJob.findFirst({
        where: { id, parkId: park.id },
        include: { lineage: { select: HYBRID_LINEAGE_SELECT } },
      });
      if (!job) throw new NotFoundException('내 합성 작업을 찾을 수 없어요.');
      if (job.claimedAt) return this.stateFor(tx, userId, now);
      const active = this.jobState(job, now).status;
      if (active === 'incubating') throw new BadRequestException('아직 배양 중이에요.');
      if (active === 'generating')
        throw new BadRequestException('외형 생성이 끝나면 결과를 수령할 수 있어요.');
      const technicalFailure = job.success && job.lineage.artworkState !== 'ready';
      await resolveSupport(tx, userId, 'experiment:' + job.id, job.success && !technicalFailure);
      if (technicalFailure || !job.success) await this.settleDepartures(tx, userId, park.id, now);
      let resultDinosaurId: string | null = null;
      if (technicalFailure) {
        await this.restoreIngredients(tx, park.id, job.debits as unknown as Ingredient[]);
        await this.recordGold(tx, userId, job.goldCost, '하이브리드 외형 생성 실패 환불');
      } else if (!job.success) {
        await this.restoreIngredients(tx, park.id, job.refunds as unknown as Ingredient[]);
      } else {
        // Serialize claims with model publication. A model installer updates existing
        // individuals in the same transaction as the lineage, including this one.
        await tx.$queryRaw`SELECT 1 FROM "experimental_hybrid_lineages" WHERE id = ${job.lineageId} FOR UPDATE`;
        const identity = lineageIdentity(
          await tx.experimentalHybridLineage.findUniqueOrThrow({
            where: { id: job.lineageId },
            select: HYBRID_LINEAGE_SELECT,
          }),
        );
        const { guidance, stats } = readHybridJobTraits(job.traits);
        // A recipe defines the species. Only the newborn owns its environment affinities.
        const affinity = rollHybridAffinity(
          identity.species,
          () => randomInt(1_000_000) / 1_000_000,
          guidance,
        );
        if (affinity) identity.affinity = affinity;
        const result = await tx.dinosaur.create({
          data: {
            parkId: park.id,
            speciesId: identity.species.id,
            hybridSpecies: identity as unknown as Prisma.InputJsonValue,
            competitiveStats: stats,
            isInPark: false,
            positionX: 0,
            positionY: 0,
            lastFedAt: now,
          },
          select: { id: true },
        });
        resultDinosaurId = result.id;
        await tx.dinosaurCollection.upsert({
          where: { parkId_speciesId: { parkId: park.id, speciesId: identity.species.id } },
          create: { parkId: park.id, speciesId: identity.species.id, firstCollectedAt: now },
          update: {},
        });
        const recipe = await tx.experimentalHybridRecipe.upsert({
          where: { parkId_lineageId: { parkId: park.id, lineageId: job.lineageId } },
          create: { parkId: park.id, lineageId: job.lineageId, source: 'discovered' },
          update: {},
          select: { source: true, learnedAt: true },
        });
        await tx.experimentalHybridLineage.updateMany({
          where: { id: job.lineageId, discoveredBy: null },
          data: { discoveredBy: park.user.nickname },
        });
        const first = !(await hasReceivedHybrid(tx, park.id, { lineageId: job.lineageId }));
        // Learning a document while a full-price original is incubating does not change that job.
        const reproduced = recipe.source !== 'discovered' && recipe.learnedAt <= job.startedAt;
        const resultLabel = reproduced ? '연구자료 첫 재현' : '새 하이브리드 개발';
        const gate =
          job.lineage.tier === Rarity.LEGENDARY
            ? EXPERIMENTAL_HYBRID_ACCESS.legendary
            : EXPERIMENTAL_HYBRID_ACCESS.basic;
        await recordParkActions(tx, park, [
          {
            kind: first ? 'development' : 'application',
            job: id,
            at: job.readyAt.getTime(),
            label: first
              ? `${resultLabel} · ${CODEX_RARITY_LABELS[identity.species.rarity]} ${identity.species.nameKo}`
              : '실험 합성 기술 첫 활용',
            proofs: gate.geneAnalysis ? ['gene-analysis:' + gate.geneAnalysis] : [],
          },
        ]);
      }
      await tx.experimentalHybridJob.update({
        where: { id },
        data: {
          activeSlot: null,
          claimedAt: now,
          cancelledAt: technicalFailure ? now : null,
          resultDinosaurId,
        },
      });
      return this.stateFor(tx, userId, now);
    });
    this.worker.wake();
    return state;
  }

  async recoverArchive(userId: string) {
    return this.locked(userId, async (tx, now) => {
      const { park, gates } = await this.context(tx, userId, now);
      lockedAction(gates(Rarity.EPIC));
      const report = await tx.scoutAssignment.findFirst({
        where: { scout: { parkId: park.id }, missionId: ARCHIVE_MISSION, claimedAt: { not: null } },
        select: { id: true },
      });
      if (!report)
        throw new BadRequestException('외벽 보관동 반복 조사의 보고서를 먼저 수령하세요.');
      const parentA = getDinosaurById('iguanodon')!;
      const parentB = getDinosaurById('triceratops')!;
      const recovered = getExperimentalHybridDesign(
        parentA,
        parentB,
        'balanced',
        Rarity.EPIC,
        true,
      );
      if (!recovered) throw new Error('Archive recipe is incompatible.');
      const lineage = await this.registerLineage(tx, recovered);
      await tx.experimentalHybridRecipe.upsert({
        where: { parkId_lineageId: { parkId: park.id, lineageId: lineage.id } },
        create: { parkId: park.id, lineageId: lineage.id, source: 'archive' },
        update: {},
      });
      await tx.storyFlag.createMany({
        data: [
          { userId, flagId: 'policy:archive', value: { report: report.id, lineage: lineage.id } },
        ],
        skipDuplicates: true,
      });
      return this.stateFor(tx, userId, now);
    });
  }

  async listDocument(userId: string, lineageId: string, price: number, requestId: string) {
    return this.locked(userId, async (tx, now) => {
      const { park, gates } = await this.context(tx, userId, now);
      lockedAction(gates(Rarity.EPIC));
      await this.market.list(tx, park.id, lineageId, price, requestId, now);
      return this.stateFor(tx, userId, now);
    });
  }

  async cancelListing(userId: string, listingId: string) {
    return this.locked(userId, async (tx, now) => {
      const { park } = await this.context(tx, userId, now);
      await this.market.cancel(tx, park.id, listingId, now);
      return this.stateFor(tx, userId, now);
    });
  }

  async buyDocument(userId: string, listingId: string) {
    return this.market.purchase(userId, listingId, async (tx, now) => {
      const { gates } = await this.context(tx, userId, now);
      lockedAction(gates(Rarity.EPIC));
      return this.stateFor(tx, userId, now);
    });
  }

  async collectProceeds(userId: string) {
    return this.locked(userId, async (tx, now) => {
      const { id } = await tx.park.findUniqueOrThrow({
        where: { userId },
        select: { id: true },
      });
      await this.market.collect(tx, userId, id, now);
      return this.stateFor(tx, userId, now);
    });
  }

  async artwork(id: string, part: 'idle' | 'sheet' | 'model' = 'idle') {
    const result = await this.prisma.experimentalHybridLineage.findFirst({
      where: { id, artworkState: 'ready', discoveredBy: { not: null } },
      select: {
        artwork: part === 'idle',
        characterSheet: part === 'sheet',
        modelGlb: part === 'model',
      },
    });
    const data = result?.artwork ?? result?.characterSheet ?? result?.modelGlb;
    if (!data) throw new NotFoundException('공룡 외형을 찾을 수 없어요.');
    return data;
  }
}
