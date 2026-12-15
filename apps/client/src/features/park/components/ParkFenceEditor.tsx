import { useEffect, useMemo, useState } from 'react';
import {
  getBoundaryCornerCutShape,
  getBoundaryCornerCutsIssue,
  getOwnedParkTiles,
  getPathDiagonalShoulders,
  habitatFootprintOffsets,
  ownsParkTile,
  getParkOwnedPlots,
  type BoundaryTile,
  type BuildingResponse,
  type DinosaurResponse,
  type ParkOperationsResponse,
  type ParkSafariResponse,
} from '@dino-park/shared';
import { getBuildingById } from '@dino-park/game-data';
import { useEditParkFence } from '@/api/queries';
import type { GameEngine } from '@/game/engine/GameEngine';
import { gridToScreen } from '@/game/engine/IsometricGrid';
import { buildingFootprint } from '@/game/logic/placement';

const corners = [
  { key: 'nw', direction: 'ArrowLeft', dx: -0.5, dy: -0.5 },
  { key: 'ne', direction: 'ArrowUp', dx: 0.5, dy: -0.5 },
  { key: 'se', direction: 'ArrowRight', dx: 0.5, dy: 0.5 },
  { key: 'sw', direction: 'ArrowDown', dx: -0.5, dy: 0.5 },
] as const;

function segmentDistance(point: BoundaryTile, start: BoundaryTile, end: BoundaryTile) {
  const x = end.x - start.x;
  const y = end.y - start.y;
  const t = Math.max(
    0,
    Math.min(1, ((point.x - start.x) * x + (point.y - start.y) * y) / (x * x + y * y)),
  );
  return Math.hypot(point.x - start.x - t * x, point.y - start.y - t * y);
}

type Props = {
  engine: GameEngine;
  bounds: { width: number; height: number };
  buildings: BuildingResponse[];
  dinosaurs: DinosaurResponse[];
  safari?: ParkSafariResponse;
  operations: ParkOperationsResponse;
  habitat?: BuildingResponse;
  onClose: () => void;
};

export default function ParkFenceEditor({
  engine,
  bounds,
  buildings,
  dinosaurs,
  safari,
  operations,
  habitat,
  onClose,
}: Props) {
  const [choiceId, setChoiceId] = useState<string>();
  const [blocked, setBlocked] = useState<string>();
  const save = useEditParkFence();
  const { isPending, reset } = save;
  const type = habitat && getBuildingById(habitat.typeId);
  const { width, height } = type?.size ?? bounds;
  const originX = habitat?.positionX ?? 0;
  const originY = habitat?.positionY ?? 0;
  const habitatId = habitat?.id;
  const habitatTiles = useMemo(
    () =>
      habitatId ? habitatFootprintOffsets(width, height, habitat?.habitatTiles ?? []) : undefined,
    [habitatId, habitat?.habitatTiles, height, width],
  );
  const parcel = habitatId ? null : operations.earlyParcel;
  const islandParcelIds = habitatId ? undefined : operations.islandParcelIds;
  const choices = useMemo(() => {
    if (habitatTiles) {
      const occupied = new Set(habitatTiles.map(({ x, y }) => `${x},${y}`));
      return habitatTiles.flatMap((tile) =>
        corners.flatMap(({ key, dx, dy, direction }) => {
          const cut = { corner: key, tile };
          return getBoundaryCornerCutShape(cut).sides.some(({ x, y }) => occupied.has(`${x},${y}`))
            ? []
            : [{ id: `${key}:${tile.x}:${tile.y}`, cut, direction, dx, dy }];
        }),
      );
    }
    const areas = getParkOwnedPlots(width, height, parcel, islandParcelIds);
    return areas.flatMap((area) =>
      corners.flatMap(({ key, dx, dy, direction }) => {
        const tile = {
          x: area.x + (dx < 0 ? 0 : area.width - 1),
          y: area.y + (dy < 0 ? 0 : area.height - 1),
        };
        const cut = { corner: key, tile };
        if (
          getBoundaryCornerCutShape(cut).sides.some(({ x, y }) =>
            ownsParkTile(width, height, parcel, x, y, islandParcelIds),
          )
        )
          return [];
        return [{ id: `${key}:${tile.x}:${tile.y}`, cut, direction, dx, dy }];
      }),
    );
  }, [width, height, parcel, islandParcelIds, habitatTiles]);
  const cut = choices.find(({ id }) => id === choiceId)?.cut;
  const saved = habitatId
    ? operations.fenceLayout?.habitats?.[habitatId]
    : operations.fenceLayout?.perimeter;
  const remove =
    !!cut &&
    !!saved?.some(
      ({ corner, tile }) => corner === cut.corner && tile.x === cut.tile.x && tile.y === cut.tile.y,
    );
  const issue = blocked ?? save.error?.message;

  useEffect(() => {
    if (habitatId) engine.focusTile(originX + (width - 1) / 2, originY + (height - 1) / 2);
    else engine.fitPark();
  }, [engine, habitatId, originX, originY, width, height]);

  useEffect(() => {
    function select(next: string) {
      reset();
      setBlocked(undefined);
      setChoiceId(next);
    }

    engine.setFencePicker((point) => {
      if (isPending) return;
      const zoom = engine.getCameraState().zoom;
      let nearest: string | undefined;
      let distance = 22 / zoom;
      for (const { id, cut, dx, dy } of choices) {
        const tile = { x: cut.tile.x + originX, y: cut.tile.y + originY };
        const { start, end } = getBoundaryCornerCutShape({ corner: cut.corner, tile });
        const a = gridToScreen(start.x, start.y);
        const b = gridToScreen(end.x, end.y);
        const tip = gridToScreen(tile.x + dx, tile.y + dy);
        const score = Math.min(
          ...[0, 10, 20].flatMap((lift) => {
            const lifted = { x: point.x, y: point.y + lift };
            return [
              segmentDistance(lifted, a, tip),
              segmentDistance(lifted, tip, b),
              segmentDistance(lifted, a, b),
            ];
          }),
        );
        if (score < distance) {
          distance = score;
          nearest = id;
        }
      }
      if (nearest) select(nearest);
      else onClose();
    });
    const keyboard = (event: KeyboardEvent) => {
      if (isPending) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
      const matching = choices.filter(({ direction }) => direction === event.key);
      if (!matching.length) return;
      const current = matching.findIndex(({ id }) => id === choiceId);
      const choice = matching[(current + 1) % matching.length];
      event.preventDefault();
      select(choice.id);
      engine.focusTile(originX + choice.cut.tile.x, originY + choice.cut.tile.y);
    };
    window.addEventListener('keydown', keyboard);
    return () => {
      engine.setFencePicker();
      window.removeEventListener('keydown', keyboard);
    };
  }, [choices, choiceId, engine, isPending, onClose, originX, originY, reset]);

  useEffect(() => {
    if (!cut) return;
    engine.previewBoundary(
      { corner: cut.corner, tile: { x: originX + cut.tile.x, y: originY + cut.tile.y } },
      Boolean(issue),
      remove,
    );
    return () => engine.previewBoundary();
  }, [cut, engine, issue, originX, originY, remove]);

  function rotate() {
    if (!cut || isPending) return;
    if (!remove) {
      const occupants = dinosaurs
        .filter(({ isInPark }) => isInPark)
        .map(({ positionX, positionY }) => ({ x: positionX - originX, y: positionY - originY }));
      const road = safari?.tour?.path ?? [];
      const occupied = habitatId
        ? occupants
        : [
            ...occupants,
            ...buildings.flatMap(buildingFootprint),
            ...(safari
              ? [
                  ...safari.layout.zones.herbivore.tiles,
                  ...safari.layout.zones.carnivore.tiles,
                  ...road,
                  ...road
                    .slice(1)
                    .flatMap((to, index) => getPathDiagonalShoulders(road[index], to)),
                  ...(safari.layout.secondaryBarrier ?? []).flatMap(({ from, to }) => [from, to]),
                ]
              : []),
          ];
      const warning = getBoundaryCornerCutsIssue(
        [...(saved ?? []), cut],
        habitatTiles ?? getOwnedParkTiles(width, height, parcel),
        occupied,
      );
      if (warning) {
        setBlocked(warning);
        return;
      }
    }
    setBlocked(undefined);
    save.mutate({ habitatId, cut, remove });
  }

  return (
    <section className="park-fence-editor park-hud__plate" aria-label="울타리 편집">
      {issue && <p role="status">{issue}</p>}
      {cut ? (
        <button type="button" aria-busy={isPending} disabled={isPending} onClick={rotate}>
          <span aria-hidden="true">↻</span> 회전
        </button>
      ) : (
        <span className="park-fence-editor__hint">울타리 모서리를 누르세요</span>
      )}
    </section>
  );
}
