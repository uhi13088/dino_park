import { INITIAL_GRID_SIZE } from '@dino-park/shared';
import { useRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameEngine } from '@/game/engine/GameEngine';
import { gridToScreen } from '@/game/engine/IsometricGrid';
import ParkIslandOverview from './ParkIslandOverview';

const starterCenter = (INITIAL_GRID_SIZE - 1) / 2;
const parkCenter = gridToScreen(starterCenter, starterCenter);

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(844);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(390);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderIslandPin() {
  const events = new Map<string, () => void>();
  let camera = { ...parkCenter, zoom: 0.08 };
  const engine = {
    getCameraState: () => camera,
    on: (event: string, listener: () => void) => events.set(event, listener),
    off: (event: string) => events.delete(event),
  } as unknown as GameEngine;
  const onReturn = vi.fn();
  const onOpenParcels = vi.fn();

  function ParkCanvas() {
    const mapRef = useRef<HTMLDivElement>(null);
    return (
      <div ref={mapRef} aria-label="섬 전체 지도" role="region">
        <canvas />
        <ParkIslandOverview
          engine={engine}
          mapRef={mapRef}
          ownedTiles={416}
          onReturn={onReturn}
          onOpenParcels={onOpenParcels}
        />
      </div>
    );
  }

  render(<ParkCanvas />);
  return {
    onReturn,
    onOpenParcels,
    moveCamera(x: number, y: number) {
      camera = { ...camera, x, y };
      events.get('camera:move')?.();
    },
  };
}

describe('island overview', () => {
  it('projects the live park pin over the existing canvas even at island zoom', () => {
    const view = renderIslandPin();
    const pin = screen.getByRole('button', { name: '내 파크' });
    expect(pin).toHaveStyle({ left: '422px', top: '195px' });
    expect(screen.queryByRole('img')).not.toBeInTheDocument();

    view.moveCamera(parkCenter.x - 200, parkCenter.y);
    expect(pin).toHaveStyle({ left: '438px', top: '195px' });
    view.moveCamera(parkCenter.x - 5000, parkCenter.y);
    expect(pin).not.toBeVisible();
  });

  it('takes the live park marker and ownership counter to their respective park controls', () => {
    const view = renderIslandPin();
    fireEvent.click(screen.getByRole('button', { name: '내 파크' }));
    const parcels = screen.getByRole('button', { name: '부지 확장' });
    expect(parcels).toHaveAccessibleDescription('보유 416칸');
    fireEvent.click(parcels);
    expect(view.onReturn).toHaveBeenCalledOnce();
    expect(view.onOpenParcels).toHaveBeenCalledOnce();
  });
});
