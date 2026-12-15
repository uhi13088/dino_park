import type { RefObject } from 'react';
import type { ParkRideVenueView } from '@dino-park/shared';
import type { GameEngine } from '@/game/engine/GameEngine';
import { gridToScreen, ISO_CONFIG } from '@/game/engine/IsometricGrid';
import FacilityCountdown from './FacilityCountdown';
import { useParkMapPin } from './useParkMapPin';

interface MapProps {
  engine: GameEngine;
  mapRef: RefObject<HTMLDivElement>;
}

function RideMapMarker({
  venue,
  engine,
  mapRef,
  onOpen,
}: MapProps & { venue: ParkRideVenueView; onOpen: () => void }) {
  const screen = gridToScreen(venue.positionX + 0.5, venue.positionY + 0.5);
  const ref = useParkMapPin<HTMLButtonElement>(
    engine,
    mapRef,
    screen.x,
    screen.y - ISO_CONFIG.TILE_HEIGHT * 2,
  );
  const underway = !!venue.currentRideEndsAt;
  const time = venue.currentRideEndsAt ?? venue.completesAt;
  if (!time) return null;
  const status = underway ? '탑승 중' : '공사 중';
  return (
    <button
      ref={ref}
      type="button"
      className="park-hud__ride-pin"
      aria-label={`${venue.speciesName} 체험관 열기 · ${status}`}
      data-underway={underway}
      onClick={onOpen}
      hidden
    >
      <span>{status}</span> <FacilityCountdown completesAt={time} />
    </button>
  );
}

export default function ParkRideMarkers({
  engine,
  mapRef,
  venues,
  onOpen,
}: MapProps & { venues: ParkRideVenueView[]; onOpen: (buildingId: string) => void }) {
  return venues
    .filter(({ currentRideEndsAt, status, completesAt }) =>
      Boolean(currentRideEndsAt || (status === 'CONSTRUCTING' && completesAt)),
    )
    .map((venue) => (
      <RideMapMarker
        key={venue.id}
        venue={venue}
        engine={engine}
        mapRef={mapRef}
        onOpen={() => onOpen(venue.buildingId)}
      />
    ));
}
