import { observeProblem, readyToAdvise } from './staff-advice';
import { Injectable, BadRequestException } from '@nestjs/common';
import { getBuildingById } from '@dino-park/game-data';
import {
  BuildingCategory,
  isParkLeaderId,
  policySlots,
  type PolicyChange,
  type PolicyState,
} from '@dino-park/shared';
import { ResourcesService } from '../resources/resources.service';
import { assertNormalParkOperation } from './park-recovery.state';
import { PrismaService } from '../../prisma/prisma.service';
import { ParkOperationsService } from './park-operations.service';
import { ParkGuideMissionsService } from './park-guide-missions.service';
import { ParkProjectsService } from './park-projects.service';
import { journal, asJournalJson } from './park-outcomes';
import { harborSnapshot } from './park-harbor.logic';
import { readBranch } from './park-branch-state';
import { policyState, policyInclude, policyPlan, type PolicyContext } from './policy-types';
import { policyAdvice, registerCards, changePlan, policySchedule } from './park-policy.logic';
import { carePolicies } from './policy-care';
import { buildPolicies } from './policy-build';
import { trafficPolicies } from './policy-traffic';

@Injectable()
export class ParkPolicyService {
  constructor(
    private prisma: PrismaService,
    private operations: ParkOperationsService,
    private missions: ParkGuideMissionsService,
    private projects: ParkProjectsService,
    private resources: ResourcesService,
  ) {}
  async read(userId: string, change?: PolicyChange): Promise<PolicyState> {
    return this.prisma.$transaction(
      async (tx) => {
        // Lock before evaluating mission evidence or accepting a revision. Settle old choices first.
        const { settledAt } = await this.operations.settleInTransaction(tx, userId, true);
        const now = settledAt.getTime();
        const level = (
          await tx.park.findUniqueOrThrow({ where: { userId }, select: { level: true } })
        ).level;
        const project =
          level === 50 ? await this.projects.evaluate(tx, userId, settledAt) : undefined;
        const completed = project?.completed ?? [];
        const park = await tx.park.findUniqueOrThrow({ where: { userId }, include: policyInclude });
        const leader = park.leaderId;
        if (!isParkLeaderId(leader)) throw new BadRequestException('리더를 먼저 선택하세요.');
        let gold = (
          await tx.currency.findUniqueOrThrow({ where: { userId }, select: { gold: true } })
        ).gold;
        const j = journal(park.growthJournal);
        const saved = policyState(j);
        if (park.growthJournal && !j.policy && level >= 20) j.legacyInitialized = true;
        const previous = JSON.stringify(j.policy);
        const priorGoals = [saved.goal, saved.nextGoal];
        const tickets = Math.max(
          0,
          park.totalVisitors - (readBranch(park.harborService)?.totalVisitors ?? 0),
        );
        if (saved.throughTicket !== undefined && tickets >= saved.throughTicket) {
          delete saved.once;
          delete saved.throughTicket;
        }
        const guide = await this.missions.read(tx, userId, settledAt);
        const earned: number[] = [];
        if (harborSnapshot(park.harborService, level, now).level >= 3) earned.push(39);
        for (const [i, field] of ['operations', 'care', 'field', 'genetics'].entries())
          if (project?.state.paths.some((p) => p.id === field && p.done)) earned.push(47 + i);
        registerCards(saved, now, guide.state.missions, earned);
        const exhibits = park.buildings
          .filter((b) => getBuildingById(b.typeId)?.category === BuildingCategory.DINOSAUR)
          .sort((a, b) => a.positionY - b.positionY || a.positionX - b.positionX)
          .map((b) => ({
            id: b.id,
            name: getBuildingById(b.typeId)!.nameKo + ' (' + b.positionX + ', ' + b.positionY + ')',
          }));
        const onMap = new Set(exhibits.map((b) => b.id));
        if (change?.manual?.some((id) => !onMap.has(id)))
          throw new BadRequestException('파크에 있는 전시만 직접 지정할 수 있어요.');
        if (saved.manual) saved.manual = saved.manual.filter((id) => onMap.has(id));
        if (change) {
          const price = changePlan(saved, change, level, completed, now, tickets, leader);
          if (price > 0) {
            assertNormalParkOperation(park);
            await this.resources.spendGold(tx, userId, price, '운영 정책 변경');
            gold -= price;
          }
        }
        j.policy = saved;
        const ctx: PolicyContext = {
          ...policyPlan(j),
          tx,
          park: { ...park, growthJournal: JSON.parse(JSON.stringify(j)) },
          gold,
          now,
        };
        const build = await buildPolicies(ctx);
        const goals = build.goals ?? [];
        for (const goal of [saved.goal, saved.nextGoal]) {
          if (change && goal && !priorGoals.includes(goal) && !goals.some((g) => g.id === goal))
            throw new BadRequestException('지금 비교할 수 있는 투자 견적을 골라주세요.');
        }
        const care = await carePolicies(ctx);
        const traffic = await trafficPolicies(ctx);
        const parts = [build, care, traffic];
        registerCards(
          saved,
          now,
          [],
          parts.flatMap((part) => part.earned ?? []),
        );
        const readings = parts.flatMap((part) => part.rows).sort((a, b) => a.id - b.id);
        const advice = policyAdvice(readings, saved, leader, build.availableGold);
        const top = readings.find((r) => r.id === advice.suggestions[0]);
        const urgent = top?.status === 'urgent';
        const observed = observeProblem(
          change ? undefined : saved.advisoryWatch,
          top && !urgent ? advice.key : undefined,
          now,
        );
        if (observed) saved.advisoryWatch = observed;
        else delete saved.advisoryWatch;
        const proactive = urgent || (now >= (j.staff?.quietUntil ?? 0) && readyToAdvise(observed));
        if (saved.skipped !== advice.key) delete saved.skipped;
        const earlier = saved.prior ?? {};
        const next = { ...earlier };
        for (const r of readings) {
          if (!ctx.active.includes(r.id)) continue;
          const last = earlier[r.id];
          if (
            !last ||
            last.summary !== r.summary ||
            JSON.stringify(last.metrics) !== JSON.stringify(r.metrics)
          )
            next[r.id] = { at: now, summary: r.summary, metrics: r.metrics };
        }
        saved.prior = next;
        if (previous !== JSON.stringify(saved))
          await tx.park.update({
            where: { id: park.id },
            data: { growthJournal: asJournalJson(j) },
          });
        const {
          active,
          goal,
          nextGoal,
          target,
          second,
          deadline,
          reserve,
          paused,
          once,
          throughTicket,
          revision,
          unlocked,
        } = saved;
        return {
          exhibits,
          manual: saved.manual,
          labPlan: saved.labPlan,
          secondLabPlan: saved.secondLabPlan,
          active,
          goal,
          nextGoal,
          target,
          second,
          deadline,
          reserve,
          paused,
          once,
          throughTicket,
          revision,
          unlocked,
          leader,
          level,
          slots: policySlots(level, leader),
          goldBalance: gold,
          schedule: policySchedule(saved, level, completed),
          viewing: traffic.viewing,
          readings,
          earlier,
          goals,
          updatedAt: now,
          nextTicket: tickets + 1,
          weeks: completed.filter((end) => !saved.weeks[end]),
          proactive,
          ...advice,
        };
      },
      { timeout: 20000 },
    );
  }
}
