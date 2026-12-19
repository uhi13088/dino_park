import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { policyById, PARK_POLICIES } from '@dino-park/game-data';
import {
  MaterialQuality,
  Rarity,
  policySlots,
  type PolicyChange,
  type PolicyState,
} from '@dino-park/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import ParkPolicies, { PolicyNotice } from './ParkPolicies';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function start(overrides: Partial<PolicyState> = {}) {
  const starter = PARK_POLICIES.filter((c) => c.source === 'starter');
  const state: PolicyState = {
    exhibits: [],
    revision: 0,
    active: [],
    slots: policySlots(1, 'sora'),
    level: 1,
    leader: 'sora',
    unlocked: Object.fromEntries(starter.map((c) => [c.id, { at: 1, source: c.source }])),
    earlier: {},
    suggestions: [],
    goals: [],
    weeks: [],
    nextTicket: 1,
    updatedAt: 1,
    schedule: { review: 'opening', goldCost: 0, trialAvailable: true },
    goldBalance: 10000,
    readings: starter.map((c) => ({ id: c.id, status: 'ready', summary: '판단 ' + c.id })),
    ...overrides,
  };
  vi.spyOn(api, 'get').mockResolvedValue(state);
  const put = vi.spyOn(api, 'put').mockImplementation(async <T,>(_url: string, raw?: unknown) => {
    const v = raw as PolicyChange;
    return { ...state, ...v, revision: 1, schedule: { ...state.schedule, review: 'locked' } } as T;
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['park', 'policies'], state);
  render(
    <QueryClientProvider client={client}>
      <ParkPolicies onAction={() => {}} onBack={() => {}} onClose={() => {}} />
    </QueryClientProvider>,
  );
  return put;
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
it('selects a whole set, reorders, and commits once only after final approval', async () => {
  const put = start();
  click('카드 4/50');
  click(/다음 투자금/);
  click('목록에 담기');
  click(/조용한 밥자리/);
  click('목록에 담기');
  fireEvent.click(screen.getByText(/변경할 순서/));
  click('조용한 밥자리 위로');
  click('변경안 확인');
  expect(put).not.toHaveBeenCalled();
  click('무료 1회로 확정');
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  expect(put.mock.calls[0][1]).toMatchObject({ active: [2, 1], confirmGold: 0 });
  expect(await screen.findByText('Lv.2에 다시 선택')).toBeTruthy();
  click(/빈 도감부터/);
  expect(screen.queryByText('목록에 담기')).toBeNull();
});
it('does not charge for drafting, reprioritizing or canceling even when the change would cost gold', () => {
  const put = start({
    level: 50,
    slots: 7,
    goldBalance: 4999,
    schedule: { review: 'locked', trialAvailable: true, goldCost: 5000 },
  });
  click('카드 4/50');
  click(/빈 도감부터/);
  click('목록에 담기');
  click('변경안 확인');
  expect(
    (screen.getByRole('button', { name: '5,000골드로 확정' }) as HTMLButtonElement).disabled,
  ).toBe(true);
  click('다시 고르기');
  click('변경 취소');
  expect(put).not.toHaveBeenCalled();
});
it('quotes the price for a paid change and sends it together with the selected order', async () => {
  const put = start({
    level: 50,
    slots: 7,
    goldBalance: 7500,
    schedule: { review: 'locked', trialAvailable: true, goldCost: 5000 },
  });
  click('카드 4/50');
  click(/입구에서 한 걸음/);
  click('목록에 담기');
  click('변경안 확인');
  expect(screen.getByText(/변경 후 2,500골드/)).toBeTruthy();
  expect(put).not.toHaveBeenCalled();
  click('5,000골드로 확정');
  await waitFor(() =>
    expect(put.mock.calls[0]?.[1]).toMatchObject({ active: [3], confirmGold: 5000 }),
  );
});
it('separates a story from the current observations and shows only unlocked ready alternatives', () => {
  start({
    suggestions: [1],
    readings: [
      { id: 1, status: 'blocked', summary: '자금 부족' },
      { id: 2, status: 'ready', summary: '준비한 자리' },
      { id: 3, status: 'waiting', summary: '대기' },
      { id: 5, status: 'ready', summary: '아직 미보유' },
    ],
  });
  fireEvent.click(screen.getByText('지금 가능한 다른 제안 1개'));
  click(/준비한 자리/);
  const story = within(screen.getByLabelText('카드 이야기'));
  expect(story.getByText(policyById(2)!.quote)).toBeTruthy();
  expect(story.getByText('알렉스')).toBeTruthy();
  expect(screen.getByText('내 파크 상황')).toBeTruthy();
});
it('does not surface secondary suggestions over an urgent safety problem', () => {
  start({
    suggestions: [32],
    readings: [
      { id: 32, status: 'urgent', summary: '돌봄을 확인하세요' },
      { id: 2, status: 'ready', summary: '기타' },
    ],
  });
  expect(screen.queryByText(/지금 가능한 다른 제안/)).toBeNull();
});

const experiment = {
  target: 'iguanodon',
  second: 'nothosaurus',
  labPlan: {
    tier: Rarity.EPIC,
    focus: 'sprint',
    stabilizer: true,
    guidance: { environment: 'water', quality: MaterialQuality.HIGH },
  },
  secondLabPlan: {
    speciesIds: ['dimorphodon', 'nothosaurus'],
    tier: Rarity.EPIC,
    focus: 'balanced',
    guidance: { environment: 'flight', quality: MaterialQuality.MIDDLE },
  },
} satisfies Partial<PolicyState>;
const select = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
it('uses the exhibit targets as parents while preserving both compatible experiments', async () => {
  const put = start(experiment);
  click('목표');
  expect(screen.getByText(/이번 합성의 부모/)).toBeTruthy();
  select('목표 종', 'gallimimus');
  select('두 번째 종', 'ichthyosaurus');
  click('목표 저장');
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  expect(put.mock.calls[0][1]).toMatchObject({
    ...experiment,
    target: 'gallimimus',
    second: 'ichthyosaurus',
  });
});
it('drops only unavailable guidance and keeps the separate reserve', async () => {
  const put = start(experiment);
  click('목표');
  select('두 번째 종', 'dimorphodon');
  expect(screen.getByText(/환경 유도만 해제/)).toBeTruthy();
  expect((screen.getByLabelText('이번 실험 환경 유도') as HTMLSelectElement).value).toBe('');
  click('목표 저장');
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  expect(put.mock.calls[0][1]).toMatchObject({
    labPlan: { ...experiment.labPlan, guidance: undefined },
    secondLabPlan: experiment.secondLabPlan,
  });
});
it('warns before removing a reserve and keeps options that work without a fixed pair', async () => {
  const put = start(experiment);
  click('목표');
  select('두 번째 종', '');
  expect(screen.getByText(/환경 유도와 다음 실험 재료 보호/)).toBeTruthy();
  expect(put).not.toHaveBeenCalled();
  select('두 번째 종', 'nothosaurus');
  expect((screen.getByLabelText('다음 실험 부모 1') as HTMLSelectElement).value).toBe(
    'dimorphodon',
  );
  select('목표 종', '');
  click('목표 저장');
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  expect(put.mock.calls[0][1]).toMatchObject({
    target: undefined,
    second: undefined,
    labPlan: { ...experiment.labPlan, guidance: undefined },
    secondLabPlan: undefined,
  });
});
it('still allows exhibition-only pairs and explains why both experiments will clear', async () => {
  const put = start(experiment);
  click('목표');
  select('목표 종', 'parasaurolophus-lux');
  expect(screen.getByText(/이번 실험 설정과 다음 실험 재료 보호가 해제/)).toBeTruthy();
  click('목표 저장');
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  expect(put.mock.calls[0][1]).toMatchObject({
    target: 'parasaurolophus-lux',
    second: 'nothosaurus',
    labPlan: undefined,
    secondLabPlan: undefined,
  });
});
it('prevents invalid tiers and duplicate experiments regardless of parent order', async () => {
  const put = start({
    ...experiment,
    secondLabPlan: { ...experiment.labPlan, speciesIds: ['nothosaurus', 'gallimimus'] },
  });
  click('목표');
  select('목표 종', 'gallimimus');
  expect(screen.getByRole('alert').textContent).toMatch(/두 실험이 같아요/);
  click('목표 저장');
  select('이번 실험 등급', Rarity.LEGENDARY);
  expect(screen.getByRole('alert').textContent).toMatch(/전설 실험/);
  click('목표 저장');
  expect(put).not.toHaveBeenCalled();
  select('이번 실험 등급', Rarity.EPIC);
  select('이번 실험 환경 유도', 'water:' + MaterialQuality.MIDDLE);
  click('목표 저장');
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
});

it('keeps viewing evidence separate from recommendations and policy confirmation', async () => {
  const put = start({
    viewing: [
      { label: '본점 · 접속', facts: ['집계 중 31명'], warning: false },
      {
        label: '지점 · 비접속',
        facts: ['직전 100명 중 퇴장까지 공룡이 보이지 않은 손님 12명'],
        warning: true,
      },
    ],
  });
  fireEvent.click(await screen.findByText('관람을 놓친 손님이 많아요'));
  expect(screen.getByText(/지점 · 비접속 · 관람 확인 필요/)).toBeTruthy();
  expect(screen.getByText('집계 중 31명')).toBeTruthy();
  expect(put).not.toHaveBeenCalled();
});

it.each([
  { proactive: false, quiet: false, urgent: false, reveal: false },
  { proactive: true, quiet: false, urgent: false, reveal: true },
  { proactive: true, quiet: true, urgent: false, reveal: false },
  { proactive: false, quiet: true, urgent: true, reveal: true },
])(
  'only shows mature policy advice or urgent safety alerts before opening ($proactive, $quiet, $urgent)',
  ({ proactive, quiet, urgent, reveal }) => {
    const client = new QueryClient();
    const onOpen = vi.fn();
    const state = {
      proactive,
      active: [],
      slots: 2,
      suggestions: [1],
      readings: [
        { id: 1, status: 'ready', summary: '정책 추천' },
        { id: 2, status: urgent ? 'urgent' : 'ready', summary: '긴급 경보' },
      ],
    };
    client.setQueryData(['park', 'policies'], state);
    vi.spyOn(api, 'get').mockResolvedValue(state);
    render(
      <QueryClientProvider client={client}>
        <PolicyNotice onOpen={onOpen} quiet={quiet} />
      </QueryClientProvider>,
    );
    expect(
      screen.getByText(reveal ? (urgent ? '긴급 경보' : '정책 추천') : '운영 정책'),
    ).toBeVisible();
    if (!reveal || urgent) expect(screen.queryByText('정책 추천')).toBeNull();
    fireEvent.click(screen.getByRole('button'));
    expect(onOpen).toHaveBeenCalledOnce();
    client.clear();
  },
);
