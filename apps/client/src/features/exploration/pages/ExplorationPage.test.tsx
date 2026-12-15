import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ParkRecoveryResponse, ScoutExpeditionState } from '@dino-park/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ExplorationPage from './ExplorationPage';

const mocks = vi.hoisted(() => ({
  drive: vi.fn(),
  claim: vi.fn(),
  synthesis: vi.fn((): object => ({})),
  startPlacement: vi.fn(),
  recovery: vi.fn<() => ParkRecoveryResponse | undefined>(),
  scout: vi.fn<() => Partial<ScoutExpeditionState>>(),
  scoutAction: vi.fn(),
}));

vi.mock('@/api', () => ({
  useFirstExpedition: () => ({
    data: { stage: 'available', mission: null, egg: null, hatchingSlots: { used: 0, total: 1 } },
  }),
  useExplorations: () => ({
    data: { explorations: [{ id: 'unfinished', status: 'IN_PROGRESS' }] },
  }),
  useHatchingQueue: () => ({ data: { queue: [] } }),
  useClaimFirstExpedition: () => ({}),
  useStartHatchingEgg: () => ({}),
  useClaimHatchingEgg: () => ({}),
  useClaimExploration: () => ({}),
}));

vi.mock('@/api/queries/parkRides', () => ({ useParkRides: () => ({}) }));
vi.mock('@/api/queries/parkParcels', () => ({ useParkParcels: () => ({}) }));
vi.mock('@/api/queries/parkRecovery', () => ({
  useParkRecovery: () => ({ data: mocks.recovery() }),
}));

vi.mock('@/api/queries/hybridMilestone', () => ({
  useLegacyDriveReward: mocks.drive,
  useClaimLegacyDriveReward: () => ({ mutateAsync: mocks.claim }),
  useFirstSynthesis: mocks.synthesis,
}));

vi.mock('../components/FirstSynthesisPanel', () => ({
  default: () => <h2>첫 합성 화면</h2>,
}));
vi.mock('../components/RepeatSynthesisPanel', () => ({
  default: () => <h2>반복 합성 화면</h2>,
}));

vi.mock('@/api/queries/scoutExpedition', () => ({
  useScoutExpedition: () => ({
    dataUpdatedAt: Date.now(),
    data: {
      serverNow: '2026-11-22T12:00:00Z',
      gold: 500,
      fuel: 30,
      fuelMax: 30,
      diamond: 0,
      scouts: [],
      hireDiamondCost: null,
      missions: {},
      ...mocks.scout(),
    },
  }),
  useScoutAction: () => ({ isPending: false, mutate: mocks.scoutAction }),
}));

vi.mock('@/stores', () => ({
  useAuthStore: (select: (state: { isAuthenticated: boolean }) => boolean) =>
    select({ isAuthenticated: true }),
  useGameStore: () => ({ startPlacement: mocks.startPlacement }),
  useUIStore: () => ({ closeModal: vi.fn(), closeSidePanel: vi.fn(), showToast: vi.fn() }),
}));

function openBookmark(path = '/exploration?tab=drive&mission=trike') {
  return render(
    <MemoryRouter
      initialEntries={[path]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <ExplorationPage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.synthesis.mockReturnValue({});
  mocks.recovery.mockReset();
  mocks.scout.mockReset();
});

describe('retired exploration links', () => {
  it('opens the bookmarked scout spot and never starts an unfinished legacy run', () => {
    mocks.drive.mockReturnValue({ data: { run: null } });
    const { container } = openBookmark();
    expect(mocks.synthesis).toHaveBeenCalledWith(false);
    expect(screen.getByRole('combobox', { name: '탐험 지역' })).toHaveValue('fossil-valley');
    expect(screen.getByRole('heading', { name: '입구 초원 둥지' })).toBeVisible();
    expect(screen.getByRole('button', { name: '탐험가 파견' })).toBeVisible();
    expect(
      screen.queryByRole('button', { name: /주행|탐험 완료 확인|이전 보상 수령/ }),
    ).not.toBeInTheDocument();
    expect(container.querySelector('canvas')).toBeNull();
  });

  it('lets a player claim a completed legacy reward from the same scout screen', async () => {
    mocks.drive.mockReturnValue({
      data: {
        run: {
          id: 'completed',
          title: '이전 트리케라톱스 조사',
          reward: { type: 'egg', speciesId: 'triceratops', hatchSeconds: 3600 },
        },
      },
    });
    mocks.claim.mockResolvedValue({ run: null });
    openBookmark();
    expect(screen.getByText('이전 트리케라톱스 조사')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '이전 보상 수령' }));
    await waitFor(() => expect(mocks.claim).toHaveBeenCalledWith('completed'));
  });
});

it('only enables the exact funded recovery survey with an empty wallet', () => {
  mocks.drive.mockReturnValue({ data: { run: null } });
  mocks.scout.mockReturnValue({
    gold: 0,
    scouts: [
      {
        id: 'scout',
        name: '탐험가 1',
        experience: 0,
        searchLevel: 1,
        mobilityLevel: 1,
        responseLevel: 1,
        assignment: null,
      },
    ],
    missions: { 'first-iguanodon-v1': {}, 'return-target-parasaurolophus': {} },
  });
  mocks.recovery.mockReturnValue({
    status: 'active',
    canResume: false,
    loan: {
      principal: 1500,
      repaymentPercent: 20,
      actions: [
        {
          kind: 'dispatch',
          id: 'first-iguanodon-v1',
          spotId: 'park-meadow',
          gold: 100,
          coveredGold: 100,
        },
      ],
    },
  });
  const selected = openBookmark(
    '/exploration?tab=drive&mission=first-iguanodon-v1&spot=park-meadow',
  );
  expect(screen.getByText('은행 결제 100골드')).toBeVisible();
  const dispatch = screen.getByRole('button', { name: '탐험가 파견' });
  expect(dispatch).toBeEnabled();
  fireEvent.click(dispatch);
  expect(mocks.scoutAction).toHaveBeenCalledWith(
    {
      kind: 'dispatch',
      request: { scoutId: 'scout', spotId: 'park-meadow', missionId: 'first-iguanodon-v1' },
    },
    expect.anything(),
  );
  selected.unmount();

  openBookmark('/exploration?tab=drive&mission=return-target-parasaurolophus&spot=nest-hill');
  expect(screen.getByRole('button', { name: '탐험가 파견' })).toBeDisabled();
  expect(screen.getByText('골드가 부족해요.')).toBeVisible();
});

describe('legacy synthesis links', () => {
  it('opens first-exhibit restoration when a claimed job survives without the old hatch receipt', () => {
    mocks.synthesis.mockReturnValue({
      data: { firstExhibition: 'needs-restore', job: { status: 'claimed', exhibitedAt: null } },
    });
    openBookmark('/exploration?tab=synthesis');
    expect(mocks.synthesis).toHaveBeenCalledWith(true);
    expect(screen.getByRole('heading', { name: '첫 합성 화면' })).toBeVisible();
    expect(screen.getByRole('link', { name: '첫 합성·전시' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.queryByRole('link', { name: '반복 합성' })).not.toBeInTheDocument();
  });

  it('opens repeat synthesis only after an existing job records the first exhibit', () => {
    mocks.synthesis.mockReturnValue({ data: { job: null } });
    const blocked = openBookmark('/exploration?tab=repeat');
    expect(screen.queryByRole('heading', { name: '반복 합성 화면' })).not.toBeInTheDocument();
    blocked.unmount();
    mocks.synthesis.mockReturnValue({
      data: { job: { exhibitedAt: '2026-11-30T00:00:00.000Z' } },
    });
    openBookmark('/exploration?tab=repeat');
    expect(screen.getByRole('heading', { name: '반복 합성 화면' })).toBeVisible();
  });
});
