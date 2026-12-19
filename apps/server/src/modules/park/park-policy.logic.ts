import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PARK_POLICIES, policyById, getDinosaurById } from '@dino-park/game-data';
import {
  PARK_LEADERS,
  policySlots,
  POLICY_REVIEW_GOLD_PER_LEVEL,
  type PolicySchedule,
  type ParkLeaderId,
  type PolicyChange,
  type PolicyReading,
  type ParkGuideMissionView,
} from '@dino-park/shared';
import type { PolicySave, PolicyProgress } from './policy-types';
import { validateLabTargets } from './policy-care-plans';

// Only confirmed achievements count. Old saves may choose a first set without losing owned cards.
function progress(state: PolicySave, level: number, completed: number[]): PolicyProgress {
  return {
    level,
    milestones: [47, 48, 49, 50].filter((id) => state.unlocked[id]).length,
    projects: completed.length,
  };
}
function reviewReason(
  before: PolicyProgress | undefined,
  current: PolicyProgress,
): PolicySchedule['review'] {
  if (!before) return 'opening';
  if (current.level > before.level) return 'level';
  if (current.level === 50) {
    if (current.milestones > before.milestones) return 'milestone';
    if (current.projects > before.projects) return 'project';
  }
  return 'locked';
}
export function policySchedule(
  state: PolicySave,
  level: number,
  completed: number[],
): PolicySchedule {
  const current = progress(state, level, completed);
  const review = reviewReason(state.review, current);
  return {
    review,
    goldCost: review === 'locked' && level >= 50 ? level * POLICY_REVIEW_GOLD_PER_LEVEL : 0,
    trialAvailable: !state.once && reviewReason(state.trialReview, current) !== 'locked',
  };
}

export function registerCards(
  state: PolicySave,
  now: number,
  missions: ParkGuideMissionView[],
  earned: number[],
) {
  const proof = new Set(
    missions.filter((m) => m.status === 'claimable' || m.status === 'claimed').map((m) => m.id),
  );
  for (const c of PARK_POLICIES) {
    if (
      c.source === 'starter' ||
      (c.id >= 7 && c.id <= 36 ? proof.has(c.source) : earned.includes(c.id))
    ) {
      state.unlocked[c.id] ??= { at: now, source: c.source };
    }
  }
}

export function changePlan(
  state: PolicySave,
  change: PolicyChange,
  level: number,
  completed: number[],
  now: number,
  tickets: number,
  leader?: ParkLeaderId,
) {
  if (change.revision !== state.revision)
    throw new ConflictException('다른 화면에서 정책이 달라졌어요. 최신 정책을 확인하세요.');
  const schedule = policySchedule(state, level, completed);
  const changed =
    state.active.length !== change.active.length ||
    change.active.some((id, i) => id !== state.active[i]);
  if (changed && schedule.review === 'locked' && !schedule.goldCost)
    throw new BadRequestException('다음 레벨에 오르면 카드와 순서를 다시 정할 수 있어요.');
  const price = changed ? schedule.goldCost : 0;
  if ((change.confirmGold ?? 0) !== price)
    throw new BadRequestException('변경 비용을 다시 확인하고 확정하세요.');
  if (change.trial && !schedule.trialAvailable)
    throw new BadRequestException(
      '새 성과를 얻으면 다시 체험할 수 있어요. 진행 중인 체험은 연장할 수 없어요.',
    );
  if (change.week !== undefined || change.recover !== undefined) {
    const { week, recover } = change;
    if (
      level < 50 ||
      !week ||
      !completed.includes(week) ||
      state.weeks[week] ||
      !recover ||
      recover < 7 ||
      recover > 46 ||
      state.unlocked[recover]
    )
      throw new BadRequestException('아직 쓰지 않은 주간 기록과 놓친 카드 한 장을 선택하세요.');
    state.weeks[week] = recover;
    state.unlocked[recover] = { at: now, source: 'week-' + week };
  }
  if (change.manual !== undefined) state.manual = change.manual;
  const axes = new Set<string>();
  if (change.active.length > policySlots(level, leader))
    throw new BadRequestException('현재 정책 자리 수를 넘었어요.');
  for (const id of change.active) {
    const card = policyById(id);
    if (!card || !state.unlocked[id])
      throw new BadRequestException('아직 획득하지 않은 정책이에요.');
    if (axes.has(card.axis))
      throw new BadRequestException(card.axis + ' 정책은 한 장만 적용할 수 있어요.');
    axes.add(card.axis);
  }
  if (
    [change.target, change.second].some((id) => id && !getDinosaurById(id)) ||
    (change.second && (!change.target || change.target === change.second)) ||
    (change.nextGoal && (!change.goal || change.goal === change.nextGoal))
  ) {
    throw new BadRequestException('서로 다른 두 대상을 순서대로 지정하세요.');
  }
  if (change.deadline !== undefined && change.deadline !== state.deadline && change.deadline <= now)
    throw new BadRequestException('목표 귀환 시간은 현재 이후로 정하세요.');
  if (change.trial !== undefined) {
    if (
      change.trial !== 0 &&
      (![5, 12, 13].includes(change.trial) || !state.unlocked[change.trial] || change.paused)
    )
      throw new BadRequestException('첫 관람 정책을 먼저 확인하세요.');
    state.once = change.trial || undefined;
    state.throughTicket = change.trial ? tickets + 10 : undefined;
  }
  if (
    change.paused ||
    (change.active.find((id) => [5, 12, 13].includes(id)) !==
      state.active.find((id) => [5, 12, 13].includes(id)) &&
      change.trial === undefined)
  ) {
    delete state.once;
    delete state.throughTicket;
  }
  const { active, goal, nextGoal, target, second, deadline, reserve, paused } = change;
  validateLabTargets(change);
  if (change.trial) state.trialReview = progress(state, level, completed);
  if (changed) state.review = progress(state, level, completed);
  Object.assign(state, {
    labPlan: change.labPlan,
    secondLabPlan: change.secondLabPlan,
    active,
    goal,
    nextGoal,
    target,
    second,
    deadline,
    reserve,
    paused,
    skipped: change.dismiss,
    revision: state.revision + 1,
  });
  return price;
}

export function policyAdvice(
  rows: PolicyReading[],
  state: PolicySave,
  leader: ParkLeaderId,
  availableGold?: number,
) {
  const selected = state.paused ? [] : state.active;
  const name = PARK_LEADERS[leader].name;
  const candidates: PolicyReading[] = [];
  for (const row of rows) {
    const card = policyById(row.id);
    if (!card) continue;
    if (
      selected.includes(1) &&
      row.cost !== undefined &&
      row.cost > 0 &&
      row.status === 'ready' &&
      (availableGold === undefined || row.cost > availableGold)
    ) {
      row.status = 'blocked';
      row.summary =
        availableGold === undefined
          ? '보호할 투자 견적을 확인한 뒤 비교해요.'
          : '투자금을 남기면 ' +
            Math.max(0, row.cost - availableGold).toLocaleString('ko-KR') +
            '골드가 부족해요.';
      continue;
    }
    if (row.status === 'urgent') {
      candidates.push(row);
      continue;
    }
    if (state.paused || !state.unlocked[row.id]) continue;
    if (row.status === 'ready' || (selected.includes(row.id) && row.status === 'blocked'))
      candidates.push(row);
  }
  // Urgent problems, service interruptions and the player's chosen objectives precede leader preferences.
  const priority = (r: PolicyReading) => {
    if (r.status === 'urgent') return -5;
    if (r.status === 'blocked' && [3, 17, 19, 11, 27].includes(r.id)) return -4;
    if (r.status === 'blocked') return -3;
    if (selected.includes(r.id)) return selected.indexOf(r.id);
    const card = policyById(r.id)!;
    return card.leader === name ? 10 : 20;
  };
  candidates.sort((a, b) => priority(a) - priority(b) || a.id - b.id);
  const first = candidates[0];
  if (!first) return { suggestions: [] };
  const axis = policyById(first.id)!.axis;
  const key = createHash('sha256')
    .update(
      JSON.stringify([
        first.id,
        first.status,
        first.target,
        first.action,
        first.cost,
        first.tile,
        // A clock ticking or a queue growing does not constitute a new cause.
        first.summary.replace(/[0-9]+(?:[.,][0-9]+)*/g, '#'),
      ]),
    )
    .digest('hex')
    .slice(0, 24);
  if (first.status !== 'urgent' && key === state.skipped) return { suggestions: [], key };
  const suggestions = [first.id];
  if (first.status !== 'urgent') {
    for (const next of candidates.slice(1)) {
      if (
        policyById(next.id)!.axis === axis &&
        next.status === 'ready' &&
        next.summary !== first.summary &&
        suggestions.length < 3
      )
        suggestions.push(next.id);
    }
  }
  return { suggestions, key };
}
