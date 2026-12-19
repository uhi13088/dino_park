import { useQuery } from '@tanstack/react-query';
import type { BoundaryTile, BuildingResponse } from '@dino-park/shared';
import { buildingFootprint } from '@/game/logic/placement';
import { useAuthStore } from '@/stores/useAuthStore';
import { getParkDesign } from '../design-api';

export function overlapOutline(
  tiles: BoundaryTile[],
  typeId: string,
  target: BoundaryTile,
  building?: BuildingResponse,
) {
  const reserved = new Set(tiles.map((t) => t.x + ',' + t.y));
  return buildingFootprint({
    typeId,
    positionX: target.x,
    positionY: target.y,
    habitatTiles: building?.habitatTiles,
  }).filter((p) => reserved.has(p.x + ',' + p.y)).length;
}
export function DesignOutlineWarning({
  target,
  typeId,
  building,
  moving,
}: {
  target: BoundaryTile;
  typeId: string;
  building?: BuildingResponse;
  moving?: boolean;
}) {
  const parkId = useAuthStore((s) => s.park?.id);
  const design = useQuery({
    queryKey: ['park-design', parkId],
    queryFn: () => getParkDesign(),
    enabled: !!parkId,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const area = design.data?.design.workshop?.outline;
  const count = area && overlapOutline(area.tiles, typeId, target, building);
  if (!count) return null;
  return (
    <p
      role="status"
      style={{
        background: '#624020',
        color: '#ffe7a3',
        borderRadius: 10,
        padding: '6px 10px',
        fontSize: 13,
        ...(moving && {
          position: 'absolute',
          left: '50%',
          bottom: 'calc(100% + 8px)',
          transform: 'translateX(-50%)',
          width: 'max-content',
          maxWidth: '85vw',
        }),
      }}
    >
      미래 전시장과 {count}칸 겹쳐요. 그대로 {moving ? '이동' : '건설'}할 수 있어요.
    </p>
  );
}
