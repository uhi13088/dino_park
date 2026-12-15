import { PARK_ADMISSION } from '@dino-park/shared';
import { duties } from '../park/park-duty';
import { availableInvestment, vaultInvestment } from './vault-investment';
import { scheduleSupport } from '../great-figure/support-work';
import { shortened } from '../great-figure/figure-support';
import { facilityQuote } from '@dino-park/game-data';
import { readResearch } from './read-research';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  TECHNOLOGY_CATALOG,
  getBuildingById,
  getResearchFacilityUpgrade,
  getTechnology,
} from '@dino-park/game-data';
import type {
  ResearchFacilityState,
  ResearchStateResponse,
  ResearchTechnologyState,
} from '@dino-park/shared';

import { PrismaService } from '../../prisma/prisma.service';
import { isBuilderBusy } from '../building/building-upgrade.logic';

import { ParkOperationsService } from '../park/park-operations.service';
import { assertNormalParkOperation } from '../park/park-recovery.state';
import { ResourcesService } from '../resources/resources.service';
import {
  researchFacilityBlock,
  researchFacilityCap,
  researchFacilityLevel,
} from './research-facilities';
import {
  describePrerequisite,
  isConnectedResearch,
  missingFunds,
  quoteResearchRank,
  researchRankPrerequisites,
  RESEARCH_FACILITY_IDS,
  RESEARCH_MATERIALS,
  RESEARCHER_CAPACITY,
} from './technology-progress';

@Injectable()
export class ResearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
    private readonly resources: ResourcesService,
  ) {}

  private read = readResearch;
  private response(
    { park, pending, context }: Awaited<ReturnType<ResearchService['read']>>,
    now: Date,
  ): ResearchStateResponse {
    const { completed, gold, goldCapacity, capacityPerMaterial, stock, firstHero } = context;
    const technologies = TECHNOLOGY_CATALOG.map((technology): ResearchTechnologyState => {
      const completedLevel = completed.get(technology.id) ?? 0;
      const rank = technology.ranks.find(({ level }) => level === completedLevel + 1);
      return {
        id: technology.id,
        name: technology.name,
        family: technology.family,
        connected: isConnectedResearch(technology.id),
        maxLevel: technology.ranks.length,
        completedLevel,
        prerequisites: researchRankPrerequisites(technology, rank).map((prerequisite) =>
          describePrerequisite(prerequisite, completed),
        ),
        next: rank ? quoteResearchRank(technology, rank, context) : null,
      };
    });
    const cap = researchFacilityCap(completed);
    const busy = park.buildings.filter(isBuilderBusy).length;
    const facilities = RESEARCH_FACILITY_IDS.map((typeId): ResearchFacilityState => {
      const building = park.buildings
        .filter((item) => item.typeId === typeId)
        .sort(
          (left, right) =>
            researchFacilityLevel(right) - researchFacilityLevel(left) || right.level - left.level,
        )[0];
      const completedLevel = building ? researchFacilityLevel(building) : 0;
      const basePlan =
        !building || building.status === 'ACTIVE'
          ? getResearchFacilityUpgrade(typeId, (building?.level ?? 0) + 1)
          : undefined;
      const plan = basePlan && facilityQuote(basePlan, completed);
      const name = getBuildingById(typeId)?.nameKo ?? typeId;
      const unavailableReason = plan
        ? (researchFacilityBlock(plan, park.level, firstHero, completed) ??
          (plan.durationSeconds > 0 && busy >= (firstHero ? 2 : 1)
            ? '진행 중인 공사를 먼저 마쳐주세요.'
            : missingFunds(plan.costs, gold, stock, goldCapacity, capacityPerMaterial)))
        : undefined;
      return {
        typeId,
        name,
        completedLevel,
        effect: getResearchFacilityUpgrade(typeId, completedLevel)?.effect ?? 0,
        cap,
        building: building
          ? {
              id: building.id,
              level: building.level,
              status: building.status,
              completesAt: building.completesAt?.toISOString() ?? null,
            }
          : null,
        next: plan
          ? {
              level: plan.level,
              parkLevel: plan.parkLevel,
              effect: plan.effect,
              costs: plan.costs,
              durationSeconds: shortened(
                plan.durationSeconds,
                context.builder,
                plan.minimumDurationSeconds,
              ),
              minimumDurationSeconds: plan.minimumDurationSeconds,
              ...(plan.prerequisite
                ? { prerequisite: describePrerequisite(plan.prerequisite, completed) }
                : {}),
              ...(unavailableReason ? { unavailableReason } : {}),
            }
          : null,
      };
    });
    return {
      serverNow: now.toISOString(),
      parkLevel: park.level,
      gold,
      goldCapacity,
      capacityPerMaterial,
      stock,
      queue: {
        capacity: RESEARCHER_CAPACITY,
        jobs: pending.map((job) => ({
          technologyId: job.technologyId,
          name: getTechnology(job.technologyId)?.name ?? job.technologyId,
          level: job.level,
          startedAt: job.startedAt.toISOString(),
          completesAt: job.completesAt.toISOString(),
        })),
      },
      technologies,
      facilities,
    };
  }

  getState(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId, true);
      const now = new Date();
      const world = await this.read(tx, userId, now);
      const state = this.response(world, now);
      if (
        state.parkLevel >= 20 &&
        world.park.isOpen &&
        !world.park.recoveryOpening &&
        state.gold + PARK_ADMISSION.ticketPrice > state.goldCapacity
      ) {
        const orders = await duties(tx, userId);
        const { goals, balance } = availableInvestment(state.gold, orders);
        if (!goals.length) state.platformBudget = Math.max(0, balance);
        state.investment = vaultInvestment(state, world, orders);
      }
      return state;
    });
  }

  start(userId: string, technologyId: string, level: number) {
    const technology = getTechnology(technologyId);
    if (!technology) throw new NotFoundException('기술을 찾을 수 없어요.');
    const rank = technology.ranks.find((rank) => rank.level === level);
    if (!rank) throw new BadRequestException('이 기술에 해당 연구 단계가 없어요.');
    return this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId, true);
      const now = new Date();
      const world = await this.read(tx, userId, now);
      const { park, context } = world;
      const completedLevel = context.completed.get(technologyId) ?? 0;
      const alreadyStarted = world.pending.some(
        (job) => job.technologyId === technologyId && job.level === level,
      );
      if (level <= completedLevel || alreadyStarted) return this.response(world, now);
      assertNormalParkOperation(park);
      if (level !== completedLevel + 1)
        throw new BadRequestException('직전 단계 연구를 먼저 완료하세요.');
      const quote = quoteResearchRank(technology, rank, context);
      if (quote.unavailableReason) throw new BadRequestException(quote.unavailableReason);
      const materials = Object.fromEntries(
        RESEARCH_MATERIALS.filter((material) => quote.costs[material] > 0).map((material) => [
          material,
          quote.costs[material],
        ]),
      );
      await this.resources.consumeMaterials(tx, park.id, materials);
      if (quote.costs.gold > 0)
        await this.resources.spendGold(
          tx,
          userId,
          quote.costs.gold,
          `기술 연구: ${technology.name} Lv.${level}`,
        );
      if (park.level >= 20 && park.level < 50) {
        const used = researchRankPrerequisites(technology, rank).map(
          (r) => r.technologyId + ':' + r.level,
        );
        for (const id of ['gene-study-budget', 'gene-study-protocol']) {
          const n = context.completed.get(id) ?? 0;
          if (!n) continue;
          const other = new Map(context.completed);
          other.set(id, n - 1);
          const previous = quoteResearchRank(technology, rank, { ...context, completed: other });
          if (
            previous.costs.gold > quote.costs.gold ||
            previous.durationSeconds > quote.durationSeconds
          )
            used.push(id + ':' + n);
        }
        if (used.length)
          await tx.parkGrowthClaim.createMany({
            data: used.map((k) => ({
              parkId: park.id,
              xp: 0,
              goalId: 'research-use:' + technologyId + ':' + level + '|' + k,
            })),
            skipDuplicates: true,
          });
      }
      const started = await tx.parkTechnologyResearch.create({
        data: {
          parkId: park.id,
          technologyId,
          level,
          startedAt: now,
          completesAt: new Date(now.getTime() + quote.durationSeconds * 1000),
        },
      });
      if (
        context.study?.figureId &&
        quote.durationSeconds <
          quoteResearchRank(technology, rank, { ...context, study: undefined }).durationSeconds
      )
        await scheduleSupport(
          tx,
          userId,
          context.study,
          'study:' + technologyId + ':' + level,
          started.completesAt,
        );
      return this.response(await this.read(tx, userId, now), now);
    });
  }
}
