import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FUEL_DEPOT_TYPE_ID, getGenericBuildingUpgradeQuote } from '@dino-park/game-data';
import {
  BuildingStatus,
  ICE_CREAM_STALL_ID,
  type BuildingResponse,
  type DinosaurResponse,
  type ParkOperationsResponse,
  type ResourcesResponse,
} from '@dino-park/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { api, queryKeys, tokenManager, useDinosaurs } from '@/api';
import { useGameStore, useUIStore } from '@/stores';
import ParkPanel from './ParkPanel';

const dinosaur: DinosaurResponse = {
  id: 'rex-1',
  speciesId: 'tyrannosaurus-rex',
  nickname: '렉스',
  level: 3,
  exp: 0,
  happiness: 85,
  hunger: 20,
  intimacy: 10,
  positionX: 3,
  positionY: 4,
  isInPark: true,
};

function ParkDinosaurDetails() {
  const { data } = useDinosaurs();
  return <ParkPanel dinosaurs={data?.dinosaurs ?? []} buildings={[]} onShowResources={() => {}} />;
}

afterEach(() => {
  cleanup();
  useUIStore.getState().closeModal();
  useUIStore.getState().closeSidePanel();
  useGameStore.getState().cancelPlacement();
  vi.restoreAllMocks();
});

it('offers decoration and information center placement from the build menu', () => {
  const client = new QueryClient();
  const operations: ParkOperationsResponse = {
    isOpen: true,
    canOpen: true,
    openingRequirements: [],
    ticketPrice: 20,
    visitorsPerMinute: 12,
    demandPerMinute: 22,
    capacity: 12,
    totalVisitors: 40,
    totalAdmissionGold: 800,
    hourlyMaintenance: 150,
    gold: 100_000,
    parkLevel: 20,
    firstVisitorsGoal: { current: 40, target: 20, rewarded: true },
    pathTiles: [],
    entrance: null,
    suggestedEntrance: null,
    viewingPlatform: { id: 'platform', status: BuildingStatus.ACTIVE, level: 1, completesAt: null },
  };
  useUIStore.getState().openSidePanel('building_list');
  render(
    <QueryClientProvider client={client}>
      <ParkPanel dinosaurs={[]} buildings={[]} operations={operations} onShowResources={() => {}} />
    </QueryClientProvider>,
  );
  for (const name of ['정보센터', '화단', '가로등', '공룡 동상']) {
    expect(screen.getByRole('button', { name: `${name} 건설 위치 선택` })).toBeEnabled();
  }
  fireEvent.click(screen.getByRole('button', { name: '가로등 건설 위치 선택' }));
  expect(useGameStore.getState().placementData).toEqual({
    type: 'building',
    typeId: 'decoration-street-lamp',
  });
  client.clear();
});

it('opens the Lv.10 ice cream build offer and hires a cleaner on the installed stall', async () => {
  const client = new QueryClient();
  const stall: BuildingResponse = {
    id: 'ice-cream',
    typeId: ICE_CREAM_STALL_ID,
    level: 1,
    status: BuildingStatus.ACTIVE,
    positionX: 1,
    positionY: 2,
    assignedGreatFigureId: null,
  };
  const operations: ParkOperationsResponse = {
    isOpen: true,
    canOpen: true,
    openingRequirements: [],
    ticketPrice: 3,
    visitorsPerMinute: 12,
    demandPerMinute: 22,
    capacity: 12,
    totalVisitors: 40,
    totalAdmissionGold: 120,
    hourlyMaintenance: 150,
    gold: 10_000,
    parkLevel: 10,
    firstVisitorsGoal: { current: 40, target: 20, rewarded: true },
    pathTiles: [],
    entrance: null,
    suggestedEntrance: null,
    viewingPlatform: null,
  };
  const iceCream: NonNullable<ParkOperationsResponse['iceCream']> = {
    buildingId: stall.id,
    connected: true,
    path: [{ x: 0, y: 2 }],
    stop: { x: 0, y: 2 },
    bay: 'side',
    currentGuests: 2,
    served: 7,
    missed: 3,
    litter: 5,
    supplyGold: 14,
    mainRoadStopSeconds: 0,
    cleaner: { gold: 1200, hours: 12, activeUntil: null, removed: 0, revision: 107 },
  };
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ ...iceCream, cleaner: { ...iceCream.cleaner, revision: 108 } });
  const view = (current: ParkOperationsResponse, buildings: BuildingResponse[]) => (
    <QueryClientProvider client={client}>
      <ParkPanel
        dinosaurs={[]}
        buildings={buildings}
        operations={current}
        onShowResources={() => {}}
      />
    </QueryClientProvider>
  );
  useUIStore.getState().openSidePanel('building_list');
  const { rerender } = render(view({ ...operations, parkLevel: 9 }, []));
  expect(screen.queryByRole('button', { name: '아이스크림 가게 건설 위치 선택' })).toBeNull();
  rerender(view(operations, []));
  fireEvent.click(screen.getByRole('button', { name: '아이스크림 가게 건설 위치 선택' }));
  expect(useGameStore.getState().placementData).toEqual({
    type: 'building',
    typeId: ICE_CREAM_STALL_ID,
  });
  act(() => useUIStore.getState().openModal('building_detail', { buildingId: stall.id }));
  rerender(view({ ...operations, iceCream }, [stall]));
  expect(screen.getByText('옆길')).toBeVisible();
  expect(screen.getByText('이용 누계 7명 · 이용을 놓친 손님 3명')).toBeVisible();
  const summary = screen.getByText('청소 · 쓰레기 5개');
  await act(async () => fireEvent.click(summary));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '미화원 배정 · 1,200골드' }));
    await vi.waitFor(() => {
      expect(post).toHaveBeenCalledWith('/parks/me/ice-cream/cleaner', {
        buildingId: stall.id,
        revision: 107,
      });
    });
  });
  client.clear();
});

it('submits a real dinosaur interaction from the care panel and shows its result', async () => {
  const client = new QueryClient();
  const post = vi.spyOn(api, 'post').mockResolvedValue({ happinessGain: 5, intimacyGain: 10 });
  useUIStore.getState().openModal('dinosaur_detail', { dinosaurId: dinosaur.id });
  render(
    <QueryClientProvider client={client}>
      <ParkPanel dinosaurs={[dinosaur]} buildings={[]} onShowResources={() => {}} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: '교감하기' }));
  expect(await screen.findByText('행복도 +5 · 친밀도 +10')).toBeVisible();
  expect(post).toHaveBeenCalledWith(`/dinosaurs/${dinosaur.id}/interact`);
  client.clear();
});

it('identifies a temporary relief dinosaur without offering ordinary placement or care actions', () => {
  vi.spyOn(tokenManager, 'isAuthenticated').mockReturnValue(false);
  const client = new QueryClient();
  useUIStore.getState().openModal('dinosaur_detail', { dinosaurId: dinosaur.id });
  render(
    <QueryClientProvider client={client}>
      <ParkPanel
        dinosaurs={[{ ...dinosaur, isRelief: true }]}
        buildings={[]}
        onShowResources={() => {}}
      />
    </QueryClientProvider>,
  );
  expect(screen.getByText('구호 전시 중')).toBeVisible();
  expect(
    screen.queryByRole('button', { name: /배치 대기로|위치 옮기기|먹이 주기|교감하기/ }),
  ).toBeNull();
  client.clear();
});

it('offers one free first feeding to the starter identified by the operation status', async () => {
  vi.spyOn(tokenManager, 'isAuthenticated').mockReturnValue(false);
  const client = new QueryClient();
  const starter = { ...dinosaur, id: 'starter-para', speciesId: 'parasaurolophus' };
  const operations: ParkOperationsResponse = {
    isOpen: false,
    canOpen: false,
    openingRequirements: [],
    starterFeedDinosaurId: starter.id,
    ticketPrice: 3,
    visitorsPerMinute: 0,
    demandPerMinute: 0,
    capacity: 0,
    totalVisitors: 0,
    totalAdmissionGold: 0,
    hourlyMaintenance: 0,
    gold: 0,
    parkLevel: 1,
    firstVisitorsGoal: { current: 0, target: 10, rewarded: false },
    pathTiles: [],
    entrance: null,
    suggestedEntrance: null,
    viewingPlatform: null,
  };
  const post = vi.spyOn(api, 'post').mockResolvedValue({ ...starter, goldSpent: 0, hunger: 0 });
  useUIStore.getState().openModal('dinosaur_detail', { dinosaurId: starter.id });
  render(
    <QueryClientProvider client={client}>
      <ParkPanel
        dinosaurs={[starter]}
        buildings={[]}
        operations={operations}
        onShowResources={() => {}}
      />
    </QueryClientProvider>,
  );
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '먹이 주기 · 무료' }));
    await vi.waitFor(() => expect(post).toHaveBeenCalledWith(`/dinosaurs/${starter.id}/feed`));
  });
  client.clear();
});

it('accepts a bank-funded care payment for the dinosaur named in the recovery plan', async () => {
  vi.spyOn(tokenManager, 'isAuthenticated').mockReturnValue(false);
  const client = new QueryClient();
  const post = vi.spyOn(api, 'post').mockResolvedValue({ ...dinosaur, goldSpent: 0, hunger: 0 });
  useUIStore.getState().openModal('dinosaur_detail', { dinosaurId: dinosaur.id });
  render(
    <QueryClientProvider client={client}>
      <ParkPanel
        dinosaurs={[dinosaur]}
        buildings={[]}
        recovery={{
          status: 'active',
          canResume: false,
          loan: {
            principal: 500,
            repaymentPercent: 20,
            actions: [{ kind: 'feed', id: dinosaur.id, gold: 100, coveredGold: 100 }],
          },
        }}
        onShowResources={() => {}}
      />
    </QueryClientProvider>,
  );
  expect(screen.getByText('은행 결제 100골드')).toBeVisible();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '먹이 주기 · 복구 대출' }));
    await vi.waitFor(() => expect(post).toHaveBeenCalledWith(`/dinosaurs/${dinosaur.id}/feed`));
  });
  client.clear();
});

it('keeps a dinosaur in place when removal fails and updates the occupied exhibit after retry', async () => {
  vi.spyOn(tokenManager, 'isAuthenticated').mockReturnValue(false);
  const client = new QueryClient();
  client.setQueryData(queryKeys.dinosaurList(), { dinosaurs: [dinosaur], total: 1 });
  client.setQueryData(queryKeys.parkOperations(), {});
  const previewKey = [...queryKeys.exhibitPlacementPreviews, 'park', 'estimate'];
  client.setQueryData(previewKey, {});
  let finish!: (value: DinosaurResponse) => void;
  const pending = new Promise<DinosaurResponse>((resolve) => {
    finish = resolve;
  });
  const post = vi
    .spyOn(api, 'post')
    .mockRejectedValueOnce(new Error())
    .mockReturnValueOnce(pending);
  useUIStore.getState().openModal('dinosaur_detail', { dinosaurId: dinosaur.id });
  render(
    <QueryClientProvider client={client}>
      <ParkDinosaurDetails />
    </QueryClientProvider>,
  );

  fireEvent.click(screen.getByRole('button', { name: '배치 대기로' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('다시 시도해주세요');
  expect(screen.getByText('배치 위치 (3, 4)')).toBeVisible();
  expect(client.getQueryData(queryKeys.dinosaurList())).toEqual({
    dinosaurs: [dinosaur],
    total: 1,
  });

  fireEvent.click(screen.getByRole('button', { name: '배치 대기로' }));
  expect(await screen.findByRole('button', { name: '이동 중…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '위치 옮기기' })).toBeDisabled();
  const waiting = { ...dinosaur, isInPark: false };
  await act(async () => finish(waiting));

  expect(await screen.findByText('배치 대기')).toBeVisible();
  expect(screen.getByRole('button', { name: '배치하기' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: '배치 대기로' })).not.toBeInTheDocument();
  expect(post).toHaveBeenNthCalledWith(2, '/dinosaurs/rex-1/remove');
  expect(client.getQueryData(queryKeys.dinosaurDetail(dinosaur.id))).toEqual(waiting);
  expect(client.getQueryData(queryKeys.dinosaurList())).toEqual({ dinosaurs: [waiting], total: 1 });
  expect(client.getQueryState(queryKeys.parkOperations())?.isInvalidated).toBe(true);
  expect(client.getQueryState(previewKey)?.isInvalidated).toBe(true);
  client.clear();
});

it('uses the approved habitat portrait and reports the new level only after completion', async () => {
  vi.spyOn(tokenManager, 'isAuthenticated').mockReturnValue(false);
  const client = new QueryClient();
  const habitat: BuildingResponse = {
    id: 'carnivore',
    typeId: 'habitat-carnivore',
    level: 4,
    positionX: 3,
    positionY: 4,
    status: BuildingStatus.ACTIVE,
    assignedGreatFigureId: null,
  };
  const quote = getGenericBuildingUpgradeQuote(habitat.typeId, 5);
  const upgrading: BuildingResponse = {
    ...habitat,
    level: 5,
    status: BuildingStatus.UPGRADING,
    completesAt: new Date(Date.now() + quote.seconds * 1000).toISOString(),
  };
  const completed = { ...upgrading, status: BuildingStatus.ACTIVE, completesAt: null };
  const post = vi
    .spyOn(api, 'post')
    .mockRejectedValueOnce(new Error('진행 중인 공사를 먼저 마쳐주세요.'))
    .mockResolvedValueOnce(upgrading);
  client.setQueryData(queryKeys.currency(), { gold: quote.gold });
  useUIStore.getState().openModal('building_detail', { buildingId: habitat.id });
  const pane = (building: BuildingResponse) => (
    <QueryClientProvider client={client}>
      <ParkPanel dinosaurs={[]} buildings={[building]} onShowResources={() => {}} />
    </QueryClientProvider>
  );
  const { container, rerender } = render(pane(habitat));
  const art = () => container.querySelector('img');
  expect(art()).toHaveAttribute('src', expect.stringContaining('habitat-carnivore-design.webp'));
  expect(screen.getByText(`${quote.gold.toLocaleString('ko-KR')}골드`)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Lv.5 강화' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('공사를 먼저 마쳐주세요');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Lv.5 강화' })));
  expect(post).toHaveBeenNthCalledWith(2, '/buildings/carnivore/upgrade', { targetLevel: 5 });

  rerender(pane(upgrading));
  expect(art()).toHaveAttribute('src', expect.stringContaining('habitat-carnivore-design.webp'));
  expect(screen.getByText('Lv.4', { exact: true })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Lv.5 강화' })).not.toBeInTheDocument();

  act(() => {
    useUIStore.getState().closeModal();
    useUIStore.getState().openSidePanel('building_list');
  });
  expect(art()).toHaveAttribute('src', expect.stringContaining('habitat-carnivore-design.webp'));
  rerender(pane(completed));
  expect(art()).toHaveAttribute('src', expect.stringContaining('habitat-carnivore-design.webp'));

  act(() => {
    useUIStore.getState().closeSidePanel();
    useUIStore.getState().openModal('building_detail', { buildingId: habitat.id });
  });
  expect(art()).toHaveAttribute('src', expect.stringContaining('habitat-carnivore-design.webp'));
  expect(screen.getByRole('button', { name: 'Lv.6 강화' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '시설 옮기기' })).toBeEnabled();
  client.clear();
});

it('claims a ready fuel batch at the depot once the tank has room', async () => {
  vi.spyOn(tokenManager, 'isAuthenticated').mockReturnValue(false);
  const client = new QueryClient();
  const depot: BuildingResponse = {
    id: 'depot',
    typeId: FUEL_DEPOT_TYPE_ID,
    level: 1,
    positionX: 3,
    positionY: 4,
    status: BuildingStatus.ACTIVE,
    assignedGreatFigureId: null,
  };
  const base: ResourcesResponse = {
    gold: 5000,
    parkLevel: 2,
    capacityPerMaterial: 100,
    fuel: { amount: 30, capacity: 30, nextRechargeAt: null },
    inventory: [],
    platformUpgrade: null,
    facilities: [
      {
        typeId: FUEL_DEPOT_TYPE_ID,
        name: '탐험 연료 보급소',
        unlockLevel: 2,
        cost: 1000,
        constructionSeconds: 60,
        building: { id: depot.id, status: depot.status, completesAt: null },
        recipe: {
          material: 'fuel',
          batchQuantity: 5,
          batchCost: 300,
          batchSeconds: 600,
          maxLots: 3,
        },
        job: {
          id: 'fuel-job',
          lots: 1,
          quantity: 5,
          ready: true,
          readyAt: new Date().toISOString(),
          claimBlocked: true,
        },
      },
    ],
  };
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    ...base,
    facilities: [{ ...base.facilities[0], job: null }],
  });
  useUIStore.getState().openModal('building_detail', { buildingId: depot.id });
  const pane = (resources: ResourcesResponse) => (
    <QueryClientProvider client={client}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <ParkPanel
          dinosaurs={[]}
          buildings={[depot]}
          resources={resources}
          onShowResources={() => {}}
        />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender } = render(pane(base));
  expect(screen.getByRole('button', { name: '연료 5개 수령' })).toBeDisabled();
  expect(screen.getByText('탐험에서 연료를 쓴 뒤 수령하세요.')).toBeVisible();
  expect(screen.getByRole('link', { name: '탐험으로' })).toHaveAttribute('href', '/exploration');
  expect(post).not.toHaveBeenCalled();

  rerender(
    pane({
      ...base,
      fuel: { ...base.fuel, amount: 25 },
      facilities: [
        { ...base.facilities[0], job: { ...base.facilities[0].job!, claimBlocked: false } },
      ],
    }),
  );
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '연료 5개 수령' })));
  expect(post).toHaveBeenCalledWith('/resources/production/fuel-job/claim');
  expect(screen.getByRole('status', { name: '연료 5개 획득' })).toHaveTextContent('+5');
  expect(useUIStore.getState().toasts).toEqual([]);
  client.clear();
});

it('separates aquarium surface expansion from facility levels for marine hybrids', () => {
  vi.spyOn(tokenManager, 'isAuthenticated').mockReturnValue(false);
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const pool: BuildingResponse = {
    id: 'pool',
    typeId: 'habitat-marine-aquarium',
    level: 1,
    status: BuildingStatus.ACTIVE,
    positionX: 1,
    positionY: 1,
    assignedGreatFigureId: null,
    habitatTiles: [{ x: 4, y: 0 }],
  };
  client.setQueryData(['resources'], {
    gold: 8000,
    inventory: ['wood', 'metal', 'stone'].map((material) => ({ material, amount: 100 })),
  });
  useUIStore.getState().openModal('building_detail', { buildingId: pool.id });
  const expand = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ParkPanel
          dinosaurs={[]}
          buildings={[pool]}
          operations={{ parkLevel: 20 } as ParkOperationsResponse}
          onShowResources={() => {}}
          onExpandHabitat={expand}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.getByText(/수면 17칸 · 관리 한도 4마리/)).toBeVisible();
  expect(screen.getByText(/7,000골드 · 목재 60개 · 석재 80개 · 금속 20개/)).toBeVisible();
  expect(screen.getByRole('button', { name: '해양관 Lv.2 강화' })).toBeEnabled();
  expect(screen.queryByText('울타리 편집')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '서식지 확장' }));
  expect(expand).toHaveBeenCalledWith(pool.id);
  client.clear();
});
