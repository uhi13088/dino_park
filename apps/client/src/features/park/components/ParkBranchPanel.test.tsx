import { useState } from 'react';
import {
  PARK_BRANCH,
  PARK_SHUTTLE,
  branchRoundTripSeconds,
  getIslandParcelCatalog,
  getParkBranchRoads,
  getParkOwnedPlots,
  type ParkParcelsResponse,
  type ParkBranchResponse,
} from '@dino-park/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameEngine } from '@/game/engine/GameEngine';
import ParkParcelsPanel from './ParkParcelsPanel';
import ParkBranchMap, { routeProgress } from './ParkBranchMap';
import { gridToScreen } from '@/game/engine/IsometricGrid';

const mocks = vi.hoisted(() => ({ mutate: vi.fn(), onNavigate: vi.fn(), read: vi.fn() }));
vi.mock('@/api/queries/parkParcels', () => ({
  useParkParcels: mocks.read,
  useParkBranchAction: () => ({ mutate: mocks.mutate }),
  useBuyParkParcel: () => ({}),
  useBuyIslandParkParcel: () => ({}),
}));
const catalog = getIslandParcelCatalog();
const routes = getParkBranchRoads(getParkOwnedPlots(20, 20, null), catalog);
const lot = catalog.find((parcel) => routes.has(parcel.id))!;
const adjacent = catalog.find((parcel) => !routes.has(parcel.id))!;
const road = routes.get(lot.id)!;
const vehicle = PARK_BRANCH.vehicles.jeep;
const site: NonNullable<ParkBranchResponse['site']> = {
  parcelIds: [lot.id],
  gate: road.end,
  road,
  status: 'ready',
  completesAt: 1000,
  vehicles: [],
  vehicle: null,
  capacity: 0,
  exhibitIds: [],
  visitors: 0,
  totalVisitors: 0,
  admissionGold: 0,
  operatingGold: 0,
  inTransit: 0,
  returnUntil: null,
  lastDeparture: null,
  nextDeparture: null,
  unavailableReason: '지점 매표소와 전시를 연결하세요.',
};
const now = 5000;
function provide(owned?: Partial<typeof site>, gold = 80000, level = 25) {
  const data: ParkParcelsResponse = {
    parkLevel: level,
    unlockLevel: 8,
    gold,
    gridSizeX: 20,
    gridSizeY: 20,
    offers: [],
    islandParcels: [
      { ...adjacent, gold: 2400, baseGold: 2400, status: 'available' },
      { ...lot, gold: 6400, baseGold: 6400, status: owned ? 'owned' : 'unconnected' },
    ],
    branch: {
      revision: 23,
      now,
      offers: owned ? {} : { [lot.id]: road },
      site: owned ? { ...site, ...owned } : null,
    },
  };
  mocks.read.mockReturnValue({ data, dataUpdatedAt: Date.now() });
}
function Parcels() {
  const [id, setId] = useState<string>();
  return (
    <ParkParcelsPanel
      engine={{} as GameEngine}
      isMapReady
      selectedIslandParcelId={id}
      onSelectIslandParcel={setId}
      onBranchNavigate={mocks.onNavigate}
      hasFirstParcelHabitat={false}
      onBuildHabitat={vi.fn()}
      onConnectRoad={vi.fn()}
      onClose={vi.fn()}
    />
  );
}
const btn = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (label: string | RegExp) => fireEvent.click(btn(label));

describe('branch controls in the parcel drawer', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);
  it('keeps adjacent expansion available while the remote site is locked', () => {
    provide(undefined, 80000, PARK_BRANCH.unlockLevel - 1);
    render(<Parcels />);
    expect(btn('지점 Lv.' + PARK_BRANCH.unlockLevel)).toBeDisabled();
    expect(screen.getByLabelText('인접 부지')).toBeVisible();
  });
  it('quotes land separately from the construction cost, preserves revision and prevents overspending', () => {
    provide(undefined, 6400);
    const view = render(<Parcels />);
    click('새 지점');
    expect(screen.getByLabelText('새 지점 부지')).toHaveValue(lot.id);
    expect(screen.getByText(/연결도로 예상/)).toBeVisible();
    click(/부지만 매입/);
    expect(mocks.mutate).toHaveBeenCalledWith({
      action: 'buy',
      revision: 23,
      parcelId: lot.id,
      quotedGold: 6400,
    });
    provide({ status: 'owned', completesAt: null }, road.cost - 1);
    view.rerender(<Parcels />);
    expect(btn(/연결도로 착공/)).toBeDisabled();
    provide({ status: 'owned', completesAt: null }, road.cost);
    view.rerender(<Parcels />);
    click(/연결도로 착공/);
    expect(mocks.mutate).toHaveBeenLastCalledWith({
      action: 'build',
      revision: 23,
      parcelId: lot.id,
      quotedGold: road.cost,
    });
    provide({ status: 'building', completesAt: now + 10000 });
    view.rerender(<Parcels />);
    expect(screen.getByRole('timer')).toHaveTextContent('10초 남음');
    expect(screen.queryByRole('button', { name: /지프/ })).not.toBeInTheDocument();
    click('시설 건설');
    click('공룡 배치');
    click('관람길 연결');
    click('지도에서 보기');
    expect(mocks.onNavigate.mock.calls).toEqual([['build'], ['dinosaurs'], ['paths'], ['visit']]);
  });
  it('requires an actual connected exhibit and explicitly opens, closes, switches to an owned vehicle, then reopens', () => {
    provide({});
    const view = render(<Parcels />);
    click('내 지점');
    expect(btn('지점 개장')).toBeDisabled();
    expect(btn(/지프 ·/)).toHaveTextContent('1명부터 출발');
    expect(btn(/단체버스/)).toHaveTextContent('3명부터 출발');
    click(/지프 ·/);
    const request = { revision: 23, parcelId: lot.id, quotedGold: 0 };
    expect(mocks.mutate).toHaveBeenLastCalledWith({
      ...request,
      action: 'assign',
      vehicle: 'jeep',
      quotedGold: vehicle.price,
    });
    const ready: Partial<typeof site> = {
      vehicle: 'jeep',
      vehicles: ['jeep', 'bus'],
      exhibitIds: ['exhibit-1'],
      capacity: 24,
      unavailableReason: null,
    };
    provide(ready);
    view.rerender(<Parcels />);
    expect(mocks.mutate).toHaveBeenCalledOnce();
    click('지점 개장');
    expect(mocks.mutate).toHaveBeenLastCalledWith({ ...request, action: 'open' });
    provide({ ...ready, status: 'open' });
    view.rerender(<Parcels />);
    expect(btn(/단체버스/)).toBeDisabled();
    click('지점 휴장');
    expect(mocks.mutate).toHaveBeenLastCalledWith({ ...request, action: 'close' });
    provide({ ...ready, status: 'closed', returnUntil: now + 30000 });
    view.rerender(<Parcels />);
    expect(btn(/단체버스/)).toBeDisabled();
    expect(btn('지점 재개장')).toBeDisabled();
    provide({ ...ready, status: 'closed' });
    view.rerender(<Parcels />);
    click(/단체버스/);
    expect(mocks.mutate).toHaveBeenLastCalledWith({ ...request, action: 'assign', vehicle: 'bus' });
    click('지점 재개장');
    expect(mocks.mutate).toHaveBeenLastCalledWith({ ...request, action: 'open' });
  });
  it('never previews a departure on a cut corner of the main fence', () => {
    const plotId = 'crescent-v2:-8:-8';
    const tile = { x: 0, y: 0 };
    expect(routes.get(plotId)?.start).toEqual(tile);
    const road = getParkBranchRoads(getParkOwnedPlots(20, 20, null), catalog, [tile]).get(plotId)!;
    expect(road.start).not.toEqual(tile);
    const data: ParkParcelsResponse = {
      parkLevel: 25,
      unlockLevel: 8,
      gridSizeX: 20,
      gridSizeY: 20,
      gold: 80000,
      offers: [],
      branch: { revision: 0, now, site: null, offers: { [plotId]: road } },
    };
    const { container } = render(
      <ParkBranchMap
        data={data}
        selectedId={plotId}
        mapRef={{ current: null }}
        engine={{} as GameEngine}
        overview
        updatedAt={Date.now()}
        canOpen={false}
        onOpen={vi.fn()}
        fenceLayout={{ perimeter: [{ tile, corner: 'nw' }] }}
      />,
    );
    const points = [road.start, ...road.tiles, road.end]
      .map(({ x, y }) => {
        const point = gridToScreen(x, y);
        return point.x + ',' + point.y;
      })
      .join(' ');
    expect(container.querySelector('polyline')).toHaveAttribute('points', points);
  });

  it('animates a single confirmed round trip with a turnaround and no phantom departures', () => {
    const leg = 12 * PARK_SHUTTLE.secondsPerBusTile;
    const trip = branchRoundTripSeconds(12);
    expect(routeProgress(12, 0)).toBe(0);
    expect(routeProgress(12, leg / 2)).toBe(0.5);
    expect(routeProgress(12, leg)).toBe(1);
    expect(routeProgress(12, trip / 2)).toBe(1);
    expect(routeProgress(12, trip / 2 + leg / 2)).toBe(0.5);
    expect(routeProgress(12, trip * 3 + leg / 2)).toBe(0);
  });
});
