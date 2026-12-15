import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  BuildingStatus,
  type BuildingResponse,
  type HabitatExpansionState,
  type ParkHabitatViewingResponse,
  type ParkOperationsResponse,
} from '@dino-park/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/api';
import type { GameEngine } from '@/game/engine/GameEngine';
import ExhibitViewingPanel from './ExhibitViewingPanel';
import HabitatExpansionEditor from './HabitatExpansionEditor';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('quotes and commits only the requested viewing stage with a connected road', async () => {
  const client = new QueryClient();
  const viewing: ParkHabitatViewingResponse = {
    habitatId: 'grass',
    level: 0,
    effectiveLevel: 0,
    active: false,
    gold: 7_000,
    spots: [],
    next: {
      level: 1,
      gold: 4_000,
      unavailableReason: null,
      before: { viewingCapacity: 12, crowdingPercent: 44, satisfactionPercent: 58 },
      after: { viewingCapacity: 22, crowdingPercent: 0, satisfactionPercent: 75 },
    },
  };
  const get = vi.spyOn(api, 'get').mockResolvedValue(viewing);
  const put = vi.spyOn(api, 'put').mockResolvedValue({
    ...viewing,
    level: 1,
    effectiveLevel: 1,
    active: true,
    next: { ...viewing.next, level: 2, gold: 7_000, unavailableReason: '울타리 옆 길을 이어요.' },
  });
  const { container } = render(
    <QueryClientProvider client={client}>
      <ExhibitViewingPanel habitatId="grass" parkGold={7_000} />
    </QueryClientProvider>,
  );
  expect(get).not.toHaveBeenCalled();
  const details = container.querySelector('details')!;
  details.open = true;
  fireEvent(details, new Event('toggle'));
  const buy = await screen.findByRole('button', { name: '작은 관람 구역 · 4,000골드' });
  expect(screen.getByText(/혼잡도 44% → 0%/)).toBeVisible();
  fireEvent.click(buy);
  expect(await screen.findByText('울타리 옆 길을 이어요.')).toBeVisible();
  expect(screen.getByRole('button', { name: '지붕 관람 구역 · 7,000골드' })).toBeDisabled();
  expect(put).toHaveBeenCalledWith('/parks/me/habitats/grass/viewing', { targetLevel: 1 });
  client.clear();
});

it('marks a blocked tile red and saves the quoted habitat extension', async () => {
  const client = new QueryClient();
  const habitat: BuildingResponse = {
    id: 'grass',
    typeId: 'habitat-grassland',
    level: 1,
    status: BuildingStatus.ACTIVE,
    assignedGreatFigureId: null,
    positionX: 5,
    positionY: 5,
  };
  const admission = { capacity: 22, visitorsPerMinute: 22, currentVisitors: 10 };
  const expansion: HabitatExpansionState = {
    habitatId: habitat.id,
    typeId: habitat.typeId,
    revision: 0,
    extraTiles: [],
    priceGold: 0,
    gold: 7_000,
    paidTiles: 0,
    usedTiles: 0,
    availableArea: 9,
    minimumArea: 5,
    adequateArea: 8,
    admissionBefore: admission,
    admissionAfter: admission,
    issues: [],
  };
  const operations: ParkOperationsResponse = {
    isOpen: true,
    canOpen: true,
    openingRequirements: [],
    ticketPrice: 3,
    visitorsPerMinute: 22,
    demandPerMinute: 40,
    capacity: 22,
    totalVisitors: 10,
    totalAdmissionGold: 30,
    hourlyMaintenance: 50,
    gold: 7_000,
    parkLevel: 10,
    firstVisitorsGoal: { current: 10, target: 10, rewarded: true },
    pathTiles: [{ x: 5, y: 4 }],
    entrance: null,
    suggestedEntrance: null,
    viewingPlatform: null,
  };
  const proposed = { ...expansion, priceGold: 600, extraTiles: [{ x: -1, y: 0 }] };
  vi.spyOn(api, 'get').mockResolvedValue(expansion);
  const post = vi.spyOn(api, 'post').mockResolvedValue(proposed);
  const put = vi.spyOn(api, 'put').mockResolvedValue({ ...proposed, revision: 1, priceGold: 0 });
  const setRoadEditor = vi.fn();
  const previewRoadEdit = vi.fn();
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <HabitatExpansionEditor
        habitat={habitat}
        bounds={{ width: 20, height: 20 }}
        operations={operations}
        engine={{ setRoadEditor, previewRoadEdit } as unknown as GameEngine}
        mapRef={{ current: null }}
        onClose={onClose}
      />
    </QueryClientProvider>,
  );
  await screen.findByText('울타리에 이어진 땅을 눌러 넓혀요.');
  const paint = () => setRoadEditor.mock.lastCall?.[0]?.paint;
  act(() => paint()({ x: 5, y: 4 }, { x: 5, y: 4 }));
  expect(previewRoadEdit).toHaveBeenLastCalledWith([{ tile: { x: 5, y: 4 }, state: 'blocked' }]);
  expect(screen.getByRole('button', { name: '저장' })).toBeDisabled();
  act(() => paint()({ x: 4, y: 5 }, { x: 4, y: 5 }));
  const save = await screen.findByRole('button', { name: '600골드로 확장' });
  expect(post).toHaveBeenCalledWith(
    '/parks/me/habitats/grass/expansion/preview',
    { revision: 0, extraTiles: [{ x: -1, y: 0 }] },
    expect.anything(),
  );
  fireEvent.click(save);
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(put).toHaveBeenCalledWith('/parks/me/habitats/grass/expansion', {
    revision: 0,
    extraTiles: [{ x: -1, y: 0 }],
    quotedGold: 600,
  });
  client.clear();
});
