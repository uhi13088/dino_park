import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MaterialQuality,
  Rarity,
  ResearchMaterial,
  type ExperimentalHybridQuote,
  type ExperimentalHybridState,
} from '@dino-park/shared';
import { HybridSurvey, ViewingGoal } from './HybridSurvey';

const mock = vi.hoisted(() => ({
  read: vi.fn(),
  post: vi.fn(),
  mutate: vi.fn(),
  use: vi.fn(),
  growth: vi.fn(),
}));
vi.mock('@/api/client', () => ({ api: { post: mock.post } }));
vi.mock('@/api/queries', () => ({ useFeedDinosaur: vi.fn(), useInteractDinosaur: vi.fn() }));
vi.mock('@/api/queries/scoutExpedition', () => ({
  useScoutExpedition: mock.read,
  useScoutAction: () => ({ mutate: mock.mutate }),
}));
vi.mock('@/api/queries/parkGrowth', () => ({ useParkGrowth: mock.growth }));
const input = { parentIds: ['a', 'b'], focus: 'audience', tier: Rarity.EPIC };
const state = {
  parkLevel: 24,
  artEnabled: true,
  parents: [],
  firstViewing: { placed: true, visitors: 0 },
} as unknown as ExperimentalHybridState;
const quote = {
  selection: input,
  design: {},
  gold: 6000,
  ingredients: [
    { material: ResearchMaterial.DNA, amount: 20, available: 0, quality: MaterialQuality.MIDDLE },
  ],
} as unknown as ExperimentalHybridQuote;
function view(q?: ExperimentalHybridQuote, plan?: object) {
  mock.read.mockReturnValue({
    data: {
      scouts: [{ id: 's', name: '탐험가 1', mobilityLevel: 1 }],
      gold: 3418,
      hybridSurvey: plan,
    },
  });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <HybridSurvey state={state} quote={q} active={false} onUse={mock.use} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
describe('experimental material orders', () => {
  it('quotes only after a tap and requires a distinct purchase with the signed scout price', async () => {
    mock.post.mockResolvedValue({
      signature: 'cost',
      seconds: 12000,
      gold: 1250,
      remaining: [],
      trips: Array.from({ length: 5 }, () => ({
        material: ResearchMaterial.DNA,
        spotId: 'wall',
        missionId: 'dna1',
        amount: 4,
        gold: 250,
        seconds: 2400,
      })),
    });
    view(quote);
    expect(mock.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('부족분 조사'));
    const button = await screen.findByRole('button', { name: /5회 조사 시작/ }, { timeout: 10000 });
    expect(mock.mutate).not.toHaveBeenCalled();
    expect(screen.getByText(/DNA 샘플 20개/)).toBeVisible();
    expect(screen.getByText(/3,832골드 더 필요/)).toBeVisible();
    fireEvent.click(button);
    expect(mock.mutate.mock.calls[0][0]).toMatchObject({
      kind: 'survey',
      request: { ...input, signature: 'cost', scoutId: 's', requestId: expect.any(String) },
    });
  });
  it('recovers the recipe on a cold return and only claims finished reports', () => {
    view(undefined, {
      id: 'p',
      scoutId: 's',
      prepaid: 1900,
      selection: input,
      started: 2,
      total: 7,
      reserved: 1400,
      ready: 1,
    });
    fireEvent.click(screen.getByText('보고서 한 번에 받기'));
    expect(mock.use).toHaveBeenCalledWith(input);
    expect(mock.mutate).toHaveBeenCalledWith({ kind: 'survey-claim', id: 'p' });
    fireEvent.click(screen.getByText('미출발분 취소'));
    expect(mock.mutate).toHaveBeenLastCalledWith({ kind: 'survey-cancel', id: 'p' });
  });
  it('does not offer a paid route when the artwork provider and lineage are unavailable', () => {
    mock.read.mockReturnValue({ data: { scouts: [], gold: 10000 } });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <HybridSurvey
          state={{ ...state, artEnabled: false }}
          quote={quote}
          active={false}
          onUse={mock.use}
        />
      </QueryClientProvider>,
    );
    expect(screen.queryByText('부족분 조사')).toBeNull();
  });
  it('identifies a missing cumulative goal before suggesting promotion and exhibition', () => {
    const choices = { required: 2, freshAction: 'development' };
    mock.growth.mockReturnValue({
      data: {
        choices,
        goals: [
          { status: 'claimed' },
          { status: 'incomplete', alternatives: [{ status: 'incomplete', label: '연구 8단계' }] },
        ],
      },
    });
    const ui = render(
      <MemoryRouter>
        <ViewingGoal state={state} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/다음 누계 목표 · 연구 8단계/)).toBeVisible();
    expect(screen.queryByText('진급 보상 받기')).toBeNull();
    mock.growth.mockReturnValue({
      data: { choices, goals: [{ status: 'claimed' }, { status: 'claimable' }] },
    });
    ui.rerender(
      <MemoryRouter>
        <ViewingGoal state={state} />
      </MemoryRouter>,
    );
    expect(screen.getByText('진급 보상 받기')).toBeVisible();
    expect(screen.getByText(/먼저 진급하면/)).toBeVisible();
  });
});
