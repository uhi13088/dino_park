import type { RefObject } from 'react';
import type { GameEngine } from '@/game/engine/GameEngine';
import { useParkMapPin } from './useParkMapPin';

export default function ParkEntrancePin({
  engine,
  mapRef,
  x,
  y,
  onOpen,
}: {
  engine: GameEngine;
  mapRef: RefObject<HTMLDivElement>;
  x: number;
  y: number;
  onOpen: () => void;
}) {
  const pin = useParkMapPin<HTMLButtonElement>(engine, mapRef, x, y, 48, 0.075, 0.2);
  return (
    <button
      ref={pin}
      type="button"
      className="park-hud__plate park-entrance-pin"
      onClick={onOpen}
      hidden
    >
      정문
    </button>
  );
}
