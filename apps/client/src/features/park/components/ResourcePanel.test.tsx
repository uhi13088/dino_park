import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FEED_FACTORY_TYPE_ID,
  FUEL_DEPOT_TYPE_ID,
  getFeedFactoryStats,
} from '@dino-park/game-data';
import type { ResourcesResponse } from '@dino-park/shared';
import ResourcePanel from './ResourcePanel';

const mocks = vi.hoisted(() => ({
  state: undefined as ResourcesResponse | undefined,
  purchase: vi.fn(),
  start: vi.fn(),
  claim: vi.fn(),
  upgrade: vi.fn(),
  cancel: vi.fn(),
  refetch: vi.fn(),
}));
vi.mock('@/api', () => ({ useUpgradeBuilding: () => ({ mutateAsync: mocks.upgrade }) }));
vi.mock('@/api/queries/resources', () => ({
  cancelResourceReads: mocks.cancel,
  useResources: () => ({
    data: mocks.state,
    isPending: false,
    error: null,
    refetch: mocks.refetch,
  }),
  usePurchaseResource: () => ({ mutateAsync: mocks.purchase }),
  useStartResourceProduction: () => ({ mutateAsync: mocks.start }),
  useClaimResourceProduction: () => ({ mutateAsync: mocks.claim }),
}));

function data(): ResourcesResponse {
  return {
    gold: 10000,
    parkLevel: 2,
    capacityPerMaterial: 100,
    fuel: { amount: 20, capacity: 30, nextRechargeAt: null },
    inventory: [
      { material: 'wood', name: '목재', amount: 0, buyPrice: 20 },
      { material: 'stone', name: '석재', amount: 0, buyPrice: 30 },
    ],
    facilities: [
      {
        typeId: 'production-lumberyard',
        name: '벌목장',
        unlockLevel: 2,
        cost: 1500,
        constructionSeconds: 60,
        building: null,
        recipe: {
          material: 'wood',
          batchQuantity: 20,
          batchCost: 200,
          batchSeconds: 300,
          maxLots: 3,
        },
        job: null,
      },
    ],
    platformUpgrade: {
      buildingId: 'deck',
      level: 1,
      targetLevel: 2,
      completesAt: null,
      available: false,
      reason: '파크 Lv.3부터 확장할 수 있어요.',
      cost: { gold: 3000, wood: 20, stone: 10 },
      seconds: 120,
      targetCapacity: 40,
    },
  };
}
function openPanel(
  onPlaceBuilding = vi.fn(),
  focusFuel = false,
  scoutReturnPath?: string,
  onInspectFactory?: (id: string) => void,
  focusProduction?: string,
) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <ResourcePanel
          onPlaceBuilding={onPlaceBuilding}
          focusFuel={focusFuel}
          scoutReturnPath={scoutReturnPath}
          onInspectFactory={onInspectFactory}
          focusProduction={focusProduction}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return onPlaceBuilding;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state = data();
  mocks.cancel.mockResolvedValue(undefined);
  mocks.refetch.mockResolvedValue(undefined);
  mocks.purchase.mockResolvedValue(undefined);
  mocks.start.mockResolvedValue(undefined);
  mocks.upgrade.mockResolvedValue(undefined);
});

it('offers feed harvest without a production order or a feed purchase button', async () => {
  mocks.state!.parkLevel = 5;
  mocks.state!.feed = { amount: 2, capacity: 100 };
  mocks.state!.facilities.push({
    typeId: FEED_FACTORY_TYPE_ID,
    name: '사료 공장',
    unlockLevel: 5,
    cost: 4000,
    constructionSeconds: 60,
    building: { id: 'feed-factory', status: 'ACTIVE', completesAt: null },
    recipe: { material: 'feed', batchQuantity: 1, batchCost: 0, batchSeconds: 3600, maxLots: 4 },
    passive: { stored: 4, capacity: 4, nextReadyAt: null },
    job: {
      id: 'feed-1.feed-factory',
      lots: 4,
      quantity: 4,
      readyAt: new Date().toISOString(),
      ready: true,
      claimBlocked: false,
    },
  });
  mocks.claim.mockResolvedValue({ harvestedQuantity: 4 });
  openPanel();
  const factory = within(screen.getByRole('article', { name: '사료 공장' }));
  expect(factory.getByText('공장 1 / 1곳 · 파크 Lv.20에 1곳 추가')).toBeVisible();
  expect(factory.getByText('1시간마다 사료 1개 자동 생산')).toBeVisible();
  expect(factory.getByText('파크 사료 재고 2 / 100개')).toBeVisible();
  fireEvent.click(factory.getByRole('button', { name: '사료 4개 수확' }));
  await waitFor(() => expect(mocks.claim).toHaveBeenCalledWith('feed-1.feed-factory'));
  expect(mocks.start).not.toHaveBeenCalled();
  expect(factory.queryByRole('button', { name: /구매/ })).not.toBeInTheDocument();
  expect(await screen.findByRole('status', { name: '사료 4개 획득' })).toBeVisible();
});

it('targets each mill and keeps collection separate from the new construction offer', async () => {
  const state = mocks.state!;
  state.parkLevel = 35;
  state.feed = { amount: 98, capacity: 100 };
  const mill = (
    id: string,
    level: number,
    status: string,
  ): ResourcesResponse['facilities'][number] => ({
    typeId: FEED_FACTORY_TYPE_ID,
    name: '사료 공장',
    unlockLevel: 5,
    cost: 4000,
    constructionSeconds: 60,
    building: { id, level, status, completesAt: null },
    recipe: { material: 'feed', batchQuantity: 1, batchCost: 0, ...getFeedFactoryStats(level) },
    passive: { stored: 4, capacity: getFeedFactoryStats(level).maxLots, nextReadyAt: null },
    job: {
      id: 'feed-1.' + id,
      lots: 4,
      quantity: 4,
      readyAt: new Date().toISOString(),
      ready: true,
      claimBlocked: false,
    },
  });
  state.facilities = [
    mill('first', 1, 'ACTIVE'),
    mill('second', 2, 'UPGRADING'),
    { ...mill('offer', 1, ''), unlockLevel: 35, building: null, job: null, passive: undefined },
  ];
  mocks.claim.mockResolvedValue({ harvestedQuantity: 2 });
  const inspect = vi.fn();
  const place = openPanel(vi.fn(), false, undefined, inspect, 'second');
  const first = within(screen.getByRole('article', { name: '사료 공장 1호' }));
  const second = screen.getByRole('article', { name: '사료 공장 2호' });
  expect(second).toHaveFocus();
  expect(within(second).getByText('55분마다 사료 1개 자동 생산')).toBeVisible();
  expect(within(second).getByText(/강화 중/)).toBeVisible();
  fireEvent.click(within(second).getByRole('button', { name: '사료 2개 수확' }));
  await waitFor(() => expect(mocks.claim).toHaveBeenCalledWith('feed-1.second'));
  expect(await screen.findByRole('status', { name: '사료 2개 획득' })).toBeVisible();
  fireEvent.click(first.getByRole('button', { name: '강화 보기' }));
  expect(inspect).toHaveBeenCalledWith('first');
  fireEvent.click(screen.getByRole('button', { name: '사료 공장 추가 배치 · 4,000골드' }));
  expect(place).toHaveBeenCalledWith(FEED_FACTORY_TYPE_ID);
  expect(mocks.start).not.toHaveBeenCalled();
});

describe('scout fuel depot', () => {
  const depot: ResourcesResponse['facilities'][number] = {
    typeId: FUEL_DEPOT_TYPE_ID,
    name: '탐험 연료 보급소',
    unlockLevel: 2,
    cost: 1000,
    constructionSeconds: 60,
    building: null,
    recipe: { material: 'fuel', batchQuantity: 5, batchCost: 300, batchSeconds: 600, maxLots: 3 },
    job: null,
  };

  it('focuses and buys fuel before construction without duplicating the purchase controls', async () => {
    mocks.state!.facilities.push(depot);
    const returnPath = '/exploration?mission=natural-target-plesiosaurus&spot=continental-shelf';
    const place = openPanel(vi.fn(), true, returnPath);
    const article = screen.getByRole('article', { name: '탐험 연료 보급소' });
    expect(article).toHaveFocus();
    expect(within(article).getByText('연료 20 / 30')).toBeVisible();
    expect(screen.getAllByRole('spinbutton', { name: '연료 구매 수량' })).toHaveLength(1);
    expect(within(article).getByRole('link', { name: '탐험으로' })).toHaveAttribute(
      'href',
      returnPath,
    );
    fireEvent.change(within(article).getByRole('spinbutton', { name: '연료 구매 수량' }), {
      target: { value: '3' },
    });
    fireEvent.click(within(article).getByRole('button', { name: '연료 구매 · 300골드' }));
    await waitFor(() =>
      expect(mocks.purchase).toHaveBeenCalledWith({
        material: 'fuel',
        quantity: 3,
        requestId: expect.any(String),
      }),
    );
    expect(await screen.findByText('연료 3개를 구매했어요.')).toBeVisible();
    expect(place).not.toHaveBeenCalled();
    fireEvent.click(within(article).getByRole('button', { name: /보급소 배치.*1,000골드/ }));
    expect(place).toHaveBeenCalledWith(FUEL_DEPOT_TYPE_ID);
  });

  it('starts production with a full tank while direct buying stays disabled', async () => {
    mocks.state!.fuel.amount = 30;
    mocks.state!.facilities.push({
      ...depot,
      building: { id: 'fuel-depot', status: 'ACTIVE', completesAt: null },
    });
    openPanel();
    const article = within(screen.getByRole('article', { name: '탐험 연료 보급소' }));
    expect(article.getByRole('button', { name: '연료 구매 · 100골드' })).toBeDisabled();
    fireEvent.change(article.getByRole('combobox', { name: '생산량' }), { target: { value: '2' } });
    fireEvent.click(article.getByRole('button', { name: '연료 10개 생산 시작' }));
    await waitFor(() =>
      expect(mocks.start).toHaveBeenCalledWith({ buildingId: 'fuel-depot', lots: 2 }),
    );
    expect(mocks.purchase).not.toHaveBeenCalled();
  });
});

describe('early ordinary resource panel', () => {
  it('starts a building preview without purchasing or creating duplicate resource inputs', () => {
    const place = openPanel();
    expect(screen.getByRole('region', { name: '기본 자원' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '벌목장 배치 · 1,500골드' }));
    expect(place).toHaveBeenCalledWith('production-lumberyard');
    expect(mocks.purchase).not.toHaveBeenCalled();
    expect(screen.queryByText('금속')).not.toBeInTheDocument();
    expect(screen.queryByText('사료')).not.toBeInTheDocument();
  });
  it('buys the selected exact units after cancelling older reads', async () => {
    openPanel();
    fireEvent.change(screen.getByRole('spinbutton', { name: '목재 구매 수량' }), {
      target: { value: '2' },
    });
    fireEvent.click(screen.getByRole('button', { name: '목재 구매 · 40골드' }));
    await waitFor(() =>
      expect(mocks.purchase).toHaveBeenCalledWith({
        material: 'wood',
        quantity: 2,
        requestId: expect.any(String),
        quotedGold: 40,
      }),
    );
    expect(mocks.cancel.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.purchase.mock.invocationCallOrder[0],
    );
    expect(await screen.findByRole('status')).toHaveTextContent('목재 2개를 구매했어요.');
  });
  it('preserves the selected complete batch and disables a claim that cannot fit', () => {
    mocks.state!.facilities[0].building = { id: 'lumber', status: 'ACTIVE', completesAt: null };
    mocks.state!.facilities[0].job = {
      id: 'job',
      lots: 3,
      quantity: 60,
      readyAt: new Date().toISOString(),
      ready: true,
      claimBlocked: true,
    };
    openPanel();
    expect(screen.getByRole('button', { name: '목재 60개 수령' })).toBeDisabled();
    expect(screen.getByText(/완료된 생산품을 보관 중/)).toBeVisible();
    expect(mocks.claim).not.toHaveBeenCalled();
  });
  it('uses the existing building upgrade endpoint after the server confirms all costs', async () => {
    mocks.state!.parkLevel = 3;
    mocks.state!.platformUpgrade!.available = true;
    mocks.state!.platformUpgrade!.reason = null;
    openPanel();
    fireEvent.click(screen.getByRole('button', { name: '관람대 Lv.2로 확장' }));
    await waitFor(() => expect(mocks.upgrade).toHaveBeenCalledWith({ id: 'deck', targetLevel: 2 }));
    expect(mocks.cancel.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.upgrade.mock.invocationCallOrder[0],
    );
  });

  it('focuses the upgrade and only shows the local effects for the matching deck and level', () => {
    const client = new QueryClient();
    const pane = (buildingId: string, admissionPaused = false) => (
      <QueryClientProvider client={client}>
        <ResourcePanel
          onPlaceBuilding={vi.fn()}
          focusPlatformUpgrade
          isParkOpen
          admissionPaused={admissionPaused}
          platformExhibitName="초원 서식지"
          admissionImpact={{
            buildingId,
            fromLevel: 1,
            toLevel: 2,
            exhibitId: 'grassland',
            before: { crowdingPercent: 20, satisfactionPercent: 74 },
            after: { crowdingPercent: 0, satisfactionPercent: 85 },
          }}
        />
      </QueryClientProvider>
    );
    const { rerender } = render(pane('deck'));
    expect(screen.getByRole('region', { name: '관람대 확장' })).toHaveFocus();
    expect(screen.getByText('20% → 0%')).toBeVisible();
    expect(screen.getByText('74% → 85%')).toBeVisible();
    rerender(pane('deck', true));
    expect(screen.getByRole('region', { name: '관람대 확장' })).toHaveTextContent(
      '초원 서식지 관람 효과 · 입장 재개 시',
    );
    rerender(pane('another-deck'));
    expect(screen.queryByText('20% → 0%')).not.toBeInTheDocument();
  });
  it('previews the next capacity and buys missing metal through the same inventory', async () => {
    const state = mocks.state!;
    state.parkLevel = 5;
    state.inventory.push({ material: 'metal', name: '금속', amount: 2, buyPrice: 80 });
    Object.assign(state.platformUpgrade!, {
      level: 2,
      targetLevel: 3,
      targetCapacity: 60,
      reason: '확장에 필요한 금속을 준비해주세요.',
      cost: { gold: 4000, wood: 30, stone: 20, metal: 10 },
    });
    openPanel();
    expect(screen.getByRole('heading', { name: '관람대 Lv.2' })).toBeVisible();
    expect(screen.getByText(/완공 후 관람석 40석 → 60석/)).toBeVisible();
    expect(screen.getByText(/시간당 유지비 35 → 50골드/)).toBeVisible();
    expect(screen.getByRole('button', { name: '관람대 Lv.3로 확장' })).toBeDisabled();
    expect(screen.getByRole('spinbutton', { name: '금속 구매 수량' })).toHaveValue(8);

    const buy = screen.getByRole('button', { name: '금속 구매 · 640골드' });
    mocks.purchase.mockRejectedValueOnce(new Error('연결이 끊겼어요.'));
    fireEvent.click(buy);
    expect(await screen.findByRole('alert')).toHaveTextContent('연결이 끊겼어요.');
    fireEvent.click(buy);
    expect(await screen.findByRole('status')).toHaveTextContent('금속 8개를 구매했어요.');
    expect(mocks.purchase).toHaveBeenLastCalledWith({
      material: 'metal',
      quantity: 8,
      requestId: mocks.purchase.mock.calls[0][0].requestId,
      quotedGold: 640,
    });
  });

  it('quotes both stock price tiers before submitting a mixed purchase', async () => {
    const state = mocks.state!;
    state.parkLevel = 6;
    state.inventory[0].amount = 15;
    openPanel();
    fireEvent.change(screen.getByRole('spinbutton', { name: '목재 구매 수량' }), {
      target: { value: '10' },
    });
    fireEvent.click(screen.getByRole('button', { name: '목재 구매 · 300골드' }));
    await waitFor(() =>
      expect(mocks.purchase).toHaveBeenCalledWith({
        material: 'wood',
        quantity: 10,
        requestId: expect.any(String),
        quotedGold: 300,
      }),
    );
  });
  it('shows completed capacity while the Lv.5 appearance is still under construction', () => {
    Object.assign(mocks.state!.platformUpgrade!, {
      level: 4,
      targetLevel: 5,
      completesAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      targetCapacity: 100,
    });
    openPanel();
    expect(screen.getByRole('heading', { name: '관람대 Lv.4' })).toBeVisible();
    expect(screen.getByText(/Lv.5 확장 중.*10분 00초/)).toBeVisible();
    expect(screen.getByText(/현재 관람석 80석 · 완공 후 100석/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /확장$/ })).not.toBeInTheDocument();
  });
});

describe('steelworks production', () => {
  const steelworks: ResourcesResponse['facilities'][number] = {
    typeId: 'production-metal-workshop',
    name: '제철소',
    unlockLevel: 5,
    cost: 4000,
    constructionMaterials: { wood: 20, stone: 20 },
    constructionSeconds: 180,
    building: null,
    recipe: { material: 'metal', batchQuantity: 10, batchCost: 0, batchSeconds: 600, maxLots: 3 },
    passive: { stored: 0, capacity: 30, nextReadyAt: null },
    job: null,
  };

  it('shows the first hybrid requirement and checks both building materials before placing', () => {
    const state = mocks.state!;
    state.parkLevel = 5;
    state.facilities.push({
      ...steelworks,
      unavailableReason: '첫 스테고케라톱스를 수령하면 지을 수 있어요.',
    });
    const client = new QueryClient();
    const place = vi.fn();
    const pane = () => (
      <QueryClientProvider client={client}>
        <ResourcePanel onPlaceBuilding={place} />
      </QueryClientProvider>
    );
    const { rerender } = render(pane());
    const card = within(screen.getByRole('article', { name: '제철소' }));
    const build = card.getByRole('button', { name: '제철소 배치 · 4,000골드' });
    expect(build).toBeDisabled();
    expect(card.getByText('첫 스테고케라톱스를 수령하면 지을 수 있어요.')).toBeVisible();

    state.facilities[1] = steelworks;
    state.inventory.push({ material: 'metal', name: '금속', amount: 0, buyPrice: 80 });
    state.inventory[0].amount = 20;
    rerender(pane());
    expect(card.getByText('석재가 부족해요.')).toBeVisible();
    expect(card.getByText(/석재 20개/)).toBeVisible();
    expect(build).toBeDisabled();

    state.inventory[1].amount = 20;
    rerender(pane());
    fireEvent.click(build);
    expect(place).toHaveBeenCalledWith(steelworks.typeId);
  });

  it('shows automatic production and its next cycle without a manual order', () => {
    const state = mocks.state!;
    state.parkLevel = 5;
    state.gold = 0;
    state.inventory.push({ material: 'metal', name: '금속', amount: 0, buyPrice: 80 });
    state.facilities.push({
      ...steelworks,
      building: { id: 'steelworks', status: 'ACTIVE', completesAt: null },
      passive: {
        stored: 0,
        capacity: 30,
        nextReadyAt: new Date(Date.now() + 600_000).toISOString(),
      },
    });
    openPanel();
    const card = within(screen.getByRole('article', { name: '제철소' }));
    expect(card.getByText('10분마다 금속 10개 자동 생산')).toBeVisible();
    expect(card.getByText('생산비 없음')).toBeVisible();
    expect(card.getByText('시설 보관량 0 / 30개')).toBeVisible();
    expect(card.getByText('다음 생산까지')).toBeVisible();
    expect(card.queryByRole('combobox')).not.toBeInTheDocument();
    expect(card.queryByRole('button', { name: /생산 시작/ })).not.toBeInTheDocument();
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it('preserves a full buffer until the warehouse can receive a harvest', async () => {
    const state = mocks.state!;
    state.parkLevel = 5;
    state.gold = 0;
    state.inventory.push({ material: 'metal', name: '금속', amount: 100, buyPrice: 80 });
    const job = {
      id: 'steelworks',
      lots: 3,
      quantity: 30,
      readyAt: new Date().toISOString(),
      ready: true,
      claimBlocked: true,
    };
    const active = {
      ...steelworks,
      building: { id: 'steelworks', status: 'ACTIVE', completesAt: null },
      passive: { stored: 30, capacity: 30, nextReadyAt: null },
      job,
    };
    state.facilities.push(active);
    mocks.claim.mockResolvedValue(undefined);
    const client = new QueryClient();
    const pane = () => (
      <QueryClientProvider client={client}>
        <ResourcePanel onPlaceBuilding={vi.fn()} />
      </QueryClientProvider>
    );
    const { rerender } = render(pane());
    const card = within(screen.getByRole('article', { name: '제철소' }));
    const harvest = card.getByRole('button', { name: '금속 30개 수확' });
    expect(card.getByText('시설 보관량 30 / 30개')).toBeVisible();
    expect(card.getByText(/보관함이 가득 찼어요/)).toBeVisible();
    expect(harvest).toBeDisabled();
    expect(mocks.claim).not.toHaveBeenCalled();

    state.inventory[2].amount = 70;
    state.facilities[1] = { ...active, job: { ...job, claimBlocked: false } };
    rerender(pane());
    fireEvent.click(harvest);
    await waitFor(() => expect(mocks.claim).toHaveBeenCalledWith('steelworks'));
    expect(await screen.findByRole('status', { name: '금속 30개 획득' })).toHaveTextContent('+30');
  });

  it('shows the amount the server actually credits when a cycle finishes during the tap', async () => {
    const state = mocks.state!;
    state.inventory.push({ material: 'metal', name: '금속', amount: 0, buyPrice: 80 });
    state.facilities.push({
      ...steelworks,
      building: { id: 'steelworks', status: 'ACTIVE', completesAt: null },
      passive: { stored: 20, capacity: 30, nextReadyAt: new Date().toISOString() },
      job: {
        id: 'first-steelworks-harvest',
        lots: 2,
        quantity: 20,
        readyAt: new Date().toISOString(),
        ready: true,
        claimBlocked: false,
      },
    });
    mocks.claim.mockResolvedValue({ harvestedQuantity: 30 });
    openPanel();
    fireEvent.click(screen.getByRole('button', { name: '금속 20개 수확' }));
    expect(await screen.findByRole('status', { name: '금속 30개 획득' })).toHaveTextContent('+30');
  });
});
