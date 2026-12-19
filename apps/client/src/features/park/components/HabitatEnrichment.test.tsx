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
  keeper: { gold: 30, hours: 12, activeUntil: null, report: null },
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

it('retains the feeding report and opens park-wide care without employing at the meadow', async () => {
  const client = new QueryClient();
  const onManage = vi.fn();
  const get = vi.spyOn(api, 'get').mockResolvedValue({
    ...initial,
    keeper: {
      ...initial.keeper,
      employed: false,
      report: {
        fed: 2,
        feedSpent: 2,
        factoryFeedSpent: 1,
        unfed: 2,
        uncovered: 1,
        completedAt: '2026-11-29T00:00:00.000Z',
      },
    },
  });
  const post = vi.spyOn(api, 'post');
  const { container } = render(
    <QueryClientProvider client={client}>
      <HabitatKeeperPanel habitatId="grass" onManage={onManage} />
    </QueryClientProvider>,
  );
  expect(get).not.toHaveBeenCalled();
  const details = container.querySelector('details')!;
  details.open = true;
  fireEvent(details, new Event('toggle'));
  expect(
    await screen.findByText(/지난 돌봄 · 공룡 2마리 급식 · 사료 2개 사용\(공장 1개 포함\)/),
  ).toBeVisible();
  expect(screen.getByText(/2마리 사료 부족 · 인원 부족으로 1마리 급식 대기/)).toBeVisible();
  expect(screen.getByText(/창고 사료를 먼저 쓰고 모자란 만큼만 사료 공장에서 수확/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '사육사 관리' }));
  expect(onManage).toHaveBeenCalledOnce();
  expect(screen.queryByRole('button', { name: /고용|줄이기/ })).toBeNull();
  expect(post).not.toHaveBeenCalled();
  client.clear();
});
it('preserves the paid period when cancelling an old booking', async () => {
  const client = new QueryClient();
  const activeUntil = new Date(Date.now() + 3_600_000).toISOString();
  const keeper = { ...initial.keeper, hourlyGold: 4.5, activeUntil };
  vi.spyOn(api, 'get').mockResolvedValue({
    ...initial,
    keeper: { ...keeper, legacyBooking: true, feedGoldPerShortage: 100 },
  });
  const assign = vi.spyOn(api, 'post').mockResolvedValueOnce({ ...initial, revision: 1, keeper });
  render(
    <QueryClientProvider client={client}>
      <HabitatKeeperPanel habitatId="grass" initiallyOpen />
    </QueryClientProvider>,
  );
  expect(await screen.findByText(/이전 설정에 따라 부족한 사료 한 개당 100골드/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '이전 예약 취소' }));
  await waitFor(() => expect(screen.queryByText('이전 예약 취소')).toBeNull());
  expect(assign).toHaveBeenLastCalledWith('/parks/me/habitats/grass/enrichment/keeper', {
    revision: 0,
    employed: false,
  });
  expect(screen.getByText(/선결제 근무 .*남음/)).toBeVisible();
  expect(assign).toHaveBeenCalledOnce();
  client.clear();
});
