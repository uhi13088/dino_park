import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { getSynthesisRecipe } from '@dino-park/game-data';
import { FIRST_HYBRID_SPECIES_ID, type FirstSynthesisState } from '@dino-park/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { api, queryKeys, tokenManager } from '@/api';
import { useGameStore } from '@/stores';
import FirstSynthesisPanel from './FirstSynthesisPanel';

const now = '2026-11-30T00:00:00.000Z';
const synthesis: FirstSynthesisState = {
  available: true,
  safetyComplete: true,
  safetyRequirements: [],
  prepared: true,
  labReady: true,
  parents: [],
  ingredients: [],
  gold: 0,
  recipe: getSynthesisRecipe(FIRST_HYBRID_SPECIES_ID)!,
  missing: [],
  builderSlots: 2,
  serverTime: now,
  job: {
    status: 'claimed',
    startedAt: now,
    readyAt: now,
    claimedAt: now,
    resultDinosaurId: 'previous-result',
    exhibitedAt: null,
    parentIds: [],
  },
};

function setup(state: FirstSynthesisState) {
  vi.spyOn(tokenManager, 'isAuthenticated').mockReturnValue(true);
  let latest = state;
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/milestone-synthesis') return latest;
    if (path === '/parks/me') return { level: 5 };
    if (path === '/buildings') return { buildings: [] };
    throw new Error(`Unexpected GET ${path}`);
  });
  const restore = vi.spyOn(api, 'post').mockImplementation(async () => {
    latest = {
      ...synthesis,
      firstExhibition: 'protected',
      job: { ...synthesis.job!, resultDinosaurId: 'restored-result' },
    };
    return latest;
  });

  function CurrentPath() {
    const { pathname, search } = useLocation();
    return <output aria-label="현재 위치">{pathname + search}</output>;
  }

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(queryKeys.firstSynthesis(), state);
  client.setQueryData(queryKeys.parkMe(), { level: 5 });
  client.setQueryData(queryKeys.buildingList(), { buildings: [] });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/exploration?tab=synthesis&returnChapter=chapter-3']}>
        <FirstSynthesisPanel returnChapter="chapter-3" />
        <CurrentPath />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return restore;
}

afterEach(() => {
  cleanup();
  useGameStore.getState().cancelPlacement();
  vi.restoreAllMocks();
});

it('restores a missing first hybrid and opens placement for the returned result without a habitat', async () => {
  const restore = setup({ ...synthesis, firstExhibition: 'needs-restore' });
  const action = await screen.findByRole('button', { name: '첫 영웅 복원' });
  expect(screen.queryByRole('button', { name: '파크에 전시' })).not.toBeInTheDocument();
  await act(async () => fireEvent.click(action));
  const placement = await screen.findByRole('button', { name: '파크에 전시' });
  expect(restore).toHaveBeenCalledOnce();
  expect(restore).toHaveBeenCalledWith('/milestone-synthesis/restore', {});
  expect(screen.getByText(/첫 전시 보호 중/)).toBeVisible();
  expect(screen.queryByRole('button', { name: '첫 영웅 복원' })).not.toBeInTheDocument();
  expect(placement).toBeEnabled();
  fireEvent.click(placement);
  expect(useGameStore.getState().placementData).toMatchObject({ id: 'restored-result' });
  expect(screen.getByLabelText('현재 위치')).toHaveTextContent('/park?returnChapter=chapter-3');
});

it('offers only repeat synthesis after the first exhibition', async () => {
  setup({
    ...synthesis,
    firstExhibition: 'exhibited',
    job: { ...synthesis.job!, exhibitedAt: now },
  });
  expect(await screen.findByRole('link', { name: '반복 합성 준비' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '첫 영웅 복원' })).not.toBeInTheDocument();
  expect(screen.queryByText(/첫 전시 보호 중/)).not.toBeInTheDocument();
});
