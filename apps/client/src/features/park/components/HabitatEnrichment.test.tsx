import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ParkHabitatEnrichmentResponse } from '@dino-park/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import type { GameEngine } from '@/game/engine/GameEngine';
import { gridToScreen } from '@/game/engine/IsometricGrid';
import HabitatEnrichmentEditor from './HabitatEnrichmentEditor';
import HabitatKeeperPanel from './HabitatKeeperPanel';

const metrics = { usableTiles: 9, adequateTiles: 8, stress: 0, visibleSpots: 2, totalSpots: 2 };
const initial: ParkHabitatEnrichmentResponse = {
  habitatId: 'grass',
  revision: 0,
  gold: 5_000,
  props: [],
  tiles: [
    { x: 8, y: 8 },
    { x: 9, y: 9 },
  ],
  options: [{ kind: 'pond', gold: 1_200, materials: { wood: 0, stone: 20 } }],
  priceGold: 0,
  priceMaterials: { wood: 0, stone: 0 },
  issues: [],
  before: metrics,
  after: metrics,
  keeper: { gold: 1_800, hours: 12, activeUntil: null, report: null },
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('uses the tile quote to block an occupied site and only saves the reviewed pond position', async () => {
  const client = new QueryClient();
  const pond = { kind: 'pond' as const, x: 8, y: 8 };
  const proposal = {
    ...initial,
    priceGold: 1_200,
    priceMaterials: { wood: 0, stone: 20 },
    props: [pond],
    after: { ...metrics, usableTiles: 8 },
  };
  vi.spyOn(api, 'get').mockResolvedValue(initial);
  const preview = vi
    .spyOn(api, 'post')
    .mockResolvedValueOnce({ ...proposal, issues: ['공룡이 서 있는 칸은 비워주세요.'] })
    .mockResolvedValueOnce(proposal);
  const save = vi.spyOn(api, 'put').mockResolvedValue({ ...proposal, revision: 1 });
  const setFencePicker = vi.fn();
  const previewHabitatEnrichment = vi.fn();
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <HabitatEnrichmentEditor
        habitatId="grass"
        engine={
          {
            setFencePicker,
            previewHabitatEnrichment,
            previewRoadEdit: vi.fn(),
          } as unknown as GameEngine
        }
        mapRef={{ current: null }}
        onClose={onClose}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: '연못 1,200골드 · 석재 20개' }));
  const pick = (x: number, y: number) =>
    act(() => setFencePicker.mock.lastCall?.[0]?.(gridToScreen(x, y)));
  pick(9, 9);
  expect(await screen.findByText('공룡이 서 있는 칸은 비워주세요.')).toBeVisible();
  expect(screen.getByRole('button', { name: '1,200골드 · 석재 20개로 꾸미기' })).toBeDisabled();
  expect(save).not.toHaveBeenCalled();
  pick(8, 8);
  expect(await screen.findByText(/사육 공간 9 → 8칸/)).toBeVisible();
  expect(previewHabitatEnrichment).toHaveBeenLastCalledWith('grass', [pond]);
  fireEvent.click(screen.getByRole('button', { name: '1,200골드 · 석재 20개로 꾸미기' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(preview).toHaveBeenCalledTimes(2);
  expect(save).toHaveBeenCalledWith('/parks/me/habitats/grass/enrichment', {
    revision: 0,
    props: [pond],
    quotedGold: 1_200,
    quotedMaterials: { wood: 0, stone: 20 },
  });
  client.clear();
});

it('opens the prior feeding report and replaces the assign action with its active shift', async () => {
  const client = new QueryClient();
  const keeper = { ...initial.keeper, report: { fed: 2, completedAt: '2026-11-29T00:00:00.000Z' } };
  const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/parks/me/duties') return [];
    if (path === '/research') return { facilities: [], technologies: [], queue: { jobs: [] } };
    return { ...initial, keeper };
  });
  const assign = vi.spyOn(api, 'post').mockResolvedValue({
    ...initial,
    revision: 1,
    keeper: { ...keeper, activeUntil: new Date(Date.now() + 43_200_000).toISOString() },
  });
  const { container } = render(
    <QueryClientProvider client={client}>
      <HabitatKeeperPanel habitatId="grass" />
    </QueryClientProvider>,
  );
  expect(get).not.toHaveBeenCalled();
  const details = container.querySelector('details')!;
  details.open = true;
  fireEvent(details, new Event('toggle'));
  expect(await screen.findByText('지난 돌봄 · 공룡 2마리 급식')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '사육사 배정 · 1,800골드' }));
  expect(await screen.findByText('돌봄 중')).toBeVisible();
  expect(screen.queryByRole('button', { name: /사육사 배정/ })).not.toBeInTheDocument();
  expect(assign).toHaveBeenCalledWith('/parks/me/habitats/grass/enrichment/keeper', {
    revision: 0,
  });
  client.clear();
});
