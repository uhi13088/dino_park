import { useId, type RefObject } from 'react';
import { INITIAL_GRID_SIZE } from '@dino-park/shared';
import type { GameEngine } from '@/game/engine/GameEngine';
import { gridToScreen } from '@/game/engine/IsometricGrid';
import { ParkIcon } from './ParkHud';
import { useParkMapPin } from './useParkMapPin';
import './ParkIslandOverview.css';

const tileCount = new Intl.NumberFormat('ko-KR');
const starterCenter = (INITIAL_GRID_SIZE - 1) / 2;
const pinPosition = gridToScreen(starterCenter, starterCenter);

interface Props {
  engine: GameEngine;
  mapRef: RefObject<HTMLDivElement>;
  ownedTiles?: number;
  onReturn: () => void;
  onOpenParcels: () => void;
}

export default function ParkIslandOverview({
  engine,
  mapRef,
  ownedTiles,
  onReturn,
  onOpenParcels,
}: Props) {
  const ownershipDescription = useId();
  const parkPin = useParkMapPin<HTMLButtonElement>(
    engine,
    mapRef,
    pinPosition.x,
    pinPosition.y,
    56,
    0,
  );

  return (
    <>
      <h1 className="park-island-overview__title park-hud__plate">섬 전체 지도</h1>
      <button
        ref={parkPin}
        type="button"
        className="park-island-overview__pin park-hud__plate"
        title="시작 부지"
        onClick={onReturn}
        hidden
      >
        <ParkIcon name="home" />내 파크
      </button>
      <button
        type="button"
        className="park-island-overview__parcels park-hud__plate"
        aria-label="부지 확장"
        aria-describedby={ownedTiles === undefined ? undefined : ownershipDescription}
        onClick={onOpenParcels}
      >
        <strong>부지 확장</strong>
        {ownedTiles !== undefined && (
          <small id={ownershipDescription}>보유 {tileCount.format(ownedTiles)}칸</small>
        )}
      </button>
    </>
  );
}
