import { ConflictException } from '@nestjs/common';
import type { PolicyChange } from '@dino-park/shared';
import type { PrismaService } from '../../prisma/prisma.service';
import { ResourcesService } from '../resources/resources.service';
import type { ParkGuideMissionsService } from './park-guide-missions.service';
import type { ParkOperationsService } from './park-operations.service';
import type { ParkProjectsService } from './park-projects.service';
import { ParkPolicyService } from './park-policy.service';

jest.mock('./policy-care', () => ({ carePolicies: async () => ({ rows: [] }) }));
jest.mock('./policy-traffic', () => ({
  trafficPolicies: async () => ({ rows: [], earned: [5, 6] }),
}));
jest.mock('./policy-build', () => ({
  buildPolicies: async ({ gold }: { gold: number }) => ({
    rows: [{ id: 1, status: 'done', summary: String(gold) }],
    goals: [{ id: 'lab', name: '연구소' }],
    availableGold: gold,
  }),
}));

const USER = 'owner';
const AT = Date.UTC(2026, 11, 18);
const first = { revision: 0, active: [1, 2] };
const reorder = { revision: 1, active: [2, 1], confirmGold: 5000 };

// Keep the actual journal, schedule, changePlan, and ResourcesService.spendGold.
// The in-memory database commits both writes only after the callback succeeds.
function setup(level = 50, gold = 5200, leaderId = 'alex') {
  const world = {
    time: AT,
    level,
    completed: [] as number[],
    operations: false,
    recovery: false,
  };
  const store = {
    growthJournal: null as unknown,
    gold,
    entries: [] as unknown[],
  };
  const prisma = {
    async $transaction(callback: (tx: unknown) => Promise<unknown>) {
      const draft = structuredClone(store);
      const result = await callback({
        park: {
          findUniqueOrThrow: async () => ({
            id: 'park',
            growthJournal: structuredClone(draft.growthJournal),
            leaderId,
            level: world.level,
            buildings: [{ id: 'meadow', typeId: 'habitat-grassland', positionX: 3, positionY: 2 }],
            totalVisitors: 60,
            recoveryOpening: world.recovery
              ? { dinosaurId: 'para', habitatId: 'meadow', startedAt: AT }
              : null,
          }),
          update: async ({ data }: { data: { growthJournal: unknown } }) => {
            draft.growthJournal = JSON.parse(JSON.stringify(data.growthJournal));
          },
        },
        currency: {
          findUniqueOrThrow: async () => ({ gold: draft.gold }),
          updateMany: async ({
            where,
            data,
          }: {
            where: { userId: string; gold: { gte: number } };
            data: { gold: { decrement: number } };
          }) => {
            expect(where.userId).toBe(USER);
            expect(where.gold.gte).toBe(data.gold.decrement);
            if (draft.gold < where.gold.gte) return { count: 0 };
            draft.gold -= data.gold.decrement;
            return { count: 1 };
          },
        },
        transaction: {
          create: async ({ data }: { data: unknown }) => draft.entries.push(data),
        },
      });
      Object.assign(store, draft);
      return result;
    },
  } as unknown as PrismaService;
  const operations = {
    settleInTransaction: async () => ({ settledAt: new Date(world.time) }),
  } as unknown as ParkOperationsService;
  const missions = {
    read: async () => ({ state: { missions: [{ id: 'first-guests', status: 'claimed' }] } }),
  } as unknown as ParkGuideMissionsService;
  const projects = {
    evaluate: async () => ({
      completed: world.completed,
      state: { paths: [{ id: 'operations', done: world.operations }] },
    }),
  } as unknown as ParkProjectsService;
  const resources = new ResourcesService(prisma, operations);
  const debit = jest.spyOn(resources, 'spendGold');
  const service = new ParkPolicyService(prisma, operations, missions, projects, resources);
  return { world, store, debit, read: (change?: PolicyChange) => service.read(USER, change) };
}

describe('운영 정책의 확정과 결제', () => {
  it('keeps manual diagnostics available and delays normal prompts without hiding urgent warnings', async () => {
    const s = setup();
    const traffic = jest.spyOn(
      jest.requireMock<typeof import('./policy-traffic')>('./policy-traffic'),
      'trafficPolicies',
    );
    const reading = (status: 'ready' | 'urgent') =>
      traffic.mockResolvedValue({
        rows: [{ id: 5, status, summary: '한산한 전시', metrics: [] }],
        earned: [5, 6],
      } as never);
    try {
      reading('ready');
      for (let i = 0; i <= 5; i++) {
        s.world.time = AT + i * 60_000;
        const current = await s.read();
        expect(current.suggestions[0]).toBe(5);
        expect(current.proactive).toBe(i === 5);
      }
      Object.assign(s.store.growthJournal as object, { staff: { quietUntil: AT + 35 * 60_000 } });
      expect((await s.read()).proactive).toBe(false);
      reading('urgent');
      expect((await s.read()).proactive).toBe(true);
    } finally {
      traffic.mockRestore();
    }
  });
  it('Lv.50에 처음 확정은 무료이고 순서 변경은 서버에서 5,000골드를 단 한 번 정산한다', async () => {
    const { read, store, debit } = setup();
    expect((await read()).schedule).toMatchObject({ review: 'opening', goldCost: 0 });
    expect(await read(first)).toMatchObject({
      revision: 1,
      goldBalance: 5200,
      schedule: { review: 'locked', goldCost: 5000 },
    });
    expect(debit).not.toHaveBeenCalled();
    expect(await read(reorder)).toMatchObject({
      active: [2, 1],
      revision: 2,
      goldBalance: 200,
      readings: [{ id: 1, summary: '200' }],
    });
    await expect(read(reorder)).rejects.toBeInstanceOf(ConflictException);
    expect(await read()).toMatchObject({ active: [2, 1], revision: 2, goldBalance: 200 });
    expect(debit).toHaveBeenCalledTimes(1);
    expect(store.entries).toEqual([
      expect.objectContaining({
        userId: USER,
        type: 'SPEND',
        currencyType: 'gold',
        amount: -5000,
        reason: '운영 정책 변경',
        balanceAfter: 200,
      }),
    ]);
  });

  it('화면에서 시각과 성과, 금액을 바꿔도 새 기회가 생기지 않는다', async () => {
    const { read, world, debit } = setup();
    await read(first);
    world.time += 30 * 86400000;
    for (const confirmGold of [undefined, 0, -1, 4999, 5001]) {
      const forged = {
        ...reorder,
        confirmGold,
        level: 51,
        updatedAt: AT,
        completed: [AT],
        review: 'level',
        schedule: { review: 'project', goldCost: 0 },
      };
      await expect(read(forged)).rejects.toThrow('변경 비용');
    }
    await expect(read({ ...reorder, deadline: world.time })).rejects.toThrow('현재 이후');
    expect(await read()).toMatchObject({
      revision: 1,
      updatedAt: world.time,
      schedule: { review: 'locked', goldCost: 5000 },
    });
    expect(debit).not.toHaveBeenCalled();
  });

  it('Lv.49에서는 결제로 잠금을 풀 수 없고 실제 승급·기념 성과·주간 완료 때만 무료 기회를 얻는다', async () => {
    const { read, world, debit } = setup(49, 0);
    await read(first);
    await expect(read(reorder)).rejects.toThrow('다음 레벨');
    world.level = 50;
    expect((await read()).schedule.review).toBe('level');
    await expect(read(reorder)).rejects.toThrow('변경 비용');
    await read({ revision: 1, active: [2, 1] });
    world.operations = true;
    expect((await read()).schedule.review).toBe('milestone');
    await read({ revision: 2, active: [3] });
    expect((await read()).schedule.review).toBe('locked');
    world.completed.push(AT);
    expect((await read()).schedule.review).toBe('project');
    expect(await read({ revision: 3, active: [4] })).toMatchObject({
      schedule: { review: 'locked', goldCost: 5000 },
      goldBalance: 0,
    });
    expect(debit).not.toHaveBeenCalled();
  });

  it('잔액이 1골드 모자라거나 견적이 잘못되면 정책과 지출 내역을 함께 보존한다', async () => {
    const { read, store } = setup(50, 4999);
    await read(first);
    await expect(read(reorder)).rejects.toThrow('골드가 부족');
    expect(await read()).toMatchObject({ revision: 1, active: first.active, goldBalance: 4999 });
    store.gold = 5000;
    await expect(read({ ...reorder, goal: 'unknown' })).rejects.toThrow('투자 견적');
    expect(await read()).toMatchObject({ revision: 1, active: first.active, goldBalance: 5000 });
    expect(store.entries).toHaveLength(0);
    expect((await read(reorder)).goldBalance).toBe(0);
    expect(store.entries).toHaveLength(1);
  });

  it('직접 관리, 목표 설정, 일시정지는 무료이고 이미 열린 기회도 보존한다', async () => {
    const { read, world, debit } = setup();
    await read(first);
    expect(
      await read({
        revision: 1,
        active: first.active,
        manual: ['meadow'],
        goal: 'lab',
        reserve: 200,
      }),
    ).toMatchObject({
      manual: ['meadow'],
      goal: 'lab',
      reserve: 200,
      schedule: { review: 'locked', goldCost: 5000 },
    });
    world.completed.push(AT);
    await read({ revision: 2, active: first.active, paused: true });
    expect(await read({ revision: 3, active: first.active, paused: false })).toMatchObject({
      revision: 4,
      manual: ['meadow'],
      schedule: { review: 'project', goldCost: 0 },
    });
    await read({ revision: 4, active: [4] });
    expect(debit).not.toHaveBeenCalled();
  });

  it('복구 개장에서는 유료 변경을 막는다', async () => {
    const { read, world, debit } = setup();
    await read(first);
    world.recovery = true;
    await expect(read(reorder)).rejects.toThrow('복구 개장');
    expect(debit).not.toHaveBeenCalled();
  });

  it('Lv.50 소라는 일곱 장을 확정하고 다른 리더는 여섯 장을 넘길 수 없다', async () => {
    const sora = setup(50, 0, 'sora'),
      alex = setup();
    const seven = { revision: 0, active: [1, 2, 3, 4, 5, 6, 7] };
    expect((await sora.read()).slots).toBe(7);
    expect((await alex.read()).slots).toBe(6);
    await expect(alex.read(seven)).rejects.toThrow('자리 수');
    expect(await sora.read(seven)).toMatchObject({
      active: seven.active,
      slots: 7,
      goldBalance: 0,
    });
    expect(sora.debit).not.toHaveBeenCalled();
    expect(alex.debit).not.toHaveBeenCalled();
  });
});
