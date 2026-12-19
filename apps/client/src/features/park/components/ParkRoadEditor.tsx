import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  getParkLandBounds,
  ownsParkTile,
  type ParkOperationsResponse,
  type SafariTile,
} from '@dino-park/shared';
import { useEditParkRoads } from '@/api/queries';
import type { GameEngine } from '@/game/engine/GameEngine';
import { screenToGrid } from '@/game/engine/IsometricGrid';
import { ParkIcon } from './ParkHud';

const tools = [
  { key: 'add', label: '놓기', aria: '도로 놓기', icon: 'plus' },
  { key: 'remove', label: '지우기', aria: '도로 지우기', icon: 'minus' },
  { key: 'pan', label: '이동', aria: '지도 이동', icon: 'fit' },
] as const;

type RoadTool = (typeof tools)[number]['key'];
const key = ({ x, y }: SafariTile) => `${x},${y}`;

function strokeTiles(from: SafariTile, to: SafariTile) {
  const { x: endX, y: endY } = to;
  let { x, y } = from;
  const dx = Math.abs(endX - x);
  const dy = -Math.abs(endY - y);
  const sx = Math.sign(endX - x);
  const sy = Math.sign(endY - y);
  let error = dx + dy;
  const tiles = [{ x, y }];
  while (x !== endX || y !== endY) {
    const step = error * 2;
    if (step >= dy) {
      error += dy;
      x += sx;
    }
    if (step <= dx) {
      error += dx;
      y += sy;
    }
    tiles.push({ x, y });
  }
  return tiles;
}

export default function ParkRoadEditor({
  engine,
  mapRef,
  operations,
  initialAdditions,
  branchGate,
  bounds,
  onClose,
}: {
  engine: GameEngine;
  mapRef: RefObject<HTMLDivElement>;
  operations: ParkOperationsResponse;
  initialAdditions?: SafariTile[];
  branchGate?: SafariTile;
  bounds: { width: number; height: number };
  onClose: () => void;
}) {
  const save = useEditParkRoads();
  const { isPending, reset } = save;
  const camera = useRef<ReturnType<GameEngine['getCameraState']>>();
  useEffect(
    () => () => {
      if (camera.current) {
        const { x, y, zoom } = camera.current;
        engine.setZoom(zoom);
        engine.moveCamera(x, y);
        camera.current = undefined;
      }
    },
    [engine],
  );
  const [tool, setTool] = useState<RoadTool>('add');
  const [base] = useState(() => new Set(operations.pathTiles.map(key)));
  const [changes, setChanges] = useState<
    ReadonlyMap<string, { tile: SafariTile; state: 'add' | 'remove' }>
  >(() => {
    // A stale suggestion may have acquired an obstacle since the policy was read.
    // Never apply just a fragment of the suggested route.
    const tiles = initialAdditions ?? [];
    const occupied = new Set(operations.roadBlockedTiles?.map(key));
    if (
      tiles.some(
        (t) =>
          occupied.has(key(t)) ||
          !ownsParkTile(
            bounds.width,
            bounds.height,
            operations.earlyParcel,
            t.x,
            t.y,
            operations.islandParcelIds,
          ),
      )
    )
      return new Map();
    return new Map(
      tiles
        .filter((tile) => !base.has(key(tile)))
        .map((tile) => [key(tile), { tile, state: 'add' as const }]),
    );
  });
  const [rejected, setRejected] = useState<SafariTile[]>([]);
  const [cursor, setCursor] = useState<SafariTile>();
  const cursorRef = useRef<SafariTile>();
  const blocked = useMemo(
    () => new Set(operations.roadBlockedTiles?.map(key)),
    [operations.roadBlockedTiles],
  );
  const { width: baseWidth, height: baseHeight } = bounds;
  const earlyParcel = operations.earlyParcel;
  const islandParcelIds = operations.islandParcelIds;
  const {
    width,
    height,
    minX = 0,
    minY = 0,
  } = getParkLandBounds(baseWidth, baseHeight, earlyParcel, islandParcelIds);
  const paint = useCallback(
    (from: SafariTile, to: SafariTile) => {
      if (tool === 'pan' || isPending) return;
      reset();
      const tiles = strokeTiles(from, to).filter(
        ({ x, y }) => x >= minX && x < width && y >= minY && y < height,
      );
      const invalidTiles = tiles.filter(
        ({ x, y }) =>
          !ownsParkTile(baseWidth, baseHeight, earlyParcel, x, y, islandParcelIds) ||
          (tool === 'remove' && branchGate?.x === x && branchGate.y === y) ||
          (tool === 'add' && blocked.has(`${x},${y}`)),
      );
      const invalidKeys = new Set(invalidTiles.map(key));
      setRejected((previous) => {
        if (key(from) === key(to)) return invalidTiles;
        const alreadyMarked = new Set(previous.map(key));
        return [...previous, ...invalidTiles.filter((tile) => !alreadyMarked.has(key(tile)))];
      });
      setChanges((previous) => {
        const next = new Map(previous);
        for (const tile of tiles) {
          const id = key(tile);
          if (invalidKeys.has(id)) continue;
          if (base.has(id) === (tool === 'add')) next.delete(id);
          else next.set(id, { tile, state: tool });
        }
        return next;
      });
    },
    [
      base,
      baseHeight,
      baseWidth,
      blocked,
      branchGate,
      earlyParcel,
      height,
      isPending,
      islandParcelIds,
      minX,
      minY,
      reset,
      tool,
      width,
    ],
  );

  useEffect(() => {
    engine.setRoadEditor({ paint: tool === 'pan' || isPending ? undefined : paint });
    return () => engine.setRoadEditor();
  }, [engine, isPending, paint, tool]);
  useEffect(() => () => engine.previewRoadEdit(), [engine]);
  useEffect(() => {
    const suggestion = operations.roadSuggestion;
    const match =
      suggestion &&
      changes.size === suggestion.tiles.length &&
      suggestion.tiles.every((t) => changes.get(key(t))?.state === 'add');
    engine.previewRoadEdit(
      [
        ...changes.values(),
        ...rejected.map((tile) => ({ tile, state: 'blocked' as const })),
        ...(cursor ? [{ tile: cursor, state: 'cursor' as const }] : []),
      ],
      match ? suggestion.edges : [],
    );
  }, [changes, cursor, engine, rejected, operations.roadSuggestion]);

  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (isPending) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.target !== mapRef.current || tool === 'pan') return;
      const camera = engine.getCameraState();
      const tile = cursorRef.current ?? screenToGrid(camera.x, camera.y);
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        paint(tile, tile);
        return;
      }
      const direction = {
        ArrowUp: { x: 1, y: -1 },
        ArrowDown: { x: -1, y: 1 },
        ArrowLeft: { x: -1, y: -1 },
        ArrowRight: { x: 1, y: 1 },
      }[event.key];
      if (!direction) return;
      event.preventDefault();
      const next = {
        x: Math.max(0, Math.min(width - 1, tile.x + direction.x)),
        y: Math.max(0, Math.min(height - 1, tile.y + direction.y)),
      };
      cursorRef.current = next;
      setCursor(next);
      engine.focusTile(next.x, next.y);
    };
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [engine, height, isPending, mapRef, onClose, paint, tool, width]);

  function commit() {
    if (!changes.size || isPending) return;
    const edits = { add: [] as SafariTile[], remove: [] as SafariTile[] };
    for (const { tile, state } of changes.values()) edits[state].push(tile);
    save.mutate(edits, { onSuccess: onClose });
  }

  return (
    <section className="park-road-editor park-hud__plate" aria-label="도로 편집">
      {save.error || rejected.length > 0 ? (
        <p role="status">
          {save.error?.message ??
            (branchGate && rejected.some((tile) => key(tile) === key(branchGate))
              ? '지점 매표소의 관람길은 지울 수 없어요.'
              : '구매한 부지의 빈칸에 길을 놓아주세요.')}
        </p>
      ) : null}
      <div className="park-road-editor__tools" role="group" aria-label="도로 도구">
        {tools.map((choice) => (
          <button
            key={choice.key}
            type="button"
            aria-label={choice.aria}
            aria-pressed={tool === choice.key}
            disabled={isPending}
            onClick={() => {
              setTool(choice.key);
              setRejected([]);
              reset();
            }}
          >
            <ParkIcon name={choice.icon} />
            <span>{choice.label}</span>
          </button>
        ))}
      </div>
      <div className="park-road-editor__actions">
        {operations.roadSuggestion && !changes.size && (
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              const suggestion = operations.roadSuggestion;
              if (!suggestion?.tiles.length) return;
              camera.current ??= engine.getCameraState();
              const focus = suggestion.tiles[Math.floor(suggestion.tiles.length / 2)];
              engine.focusTile(focus.x, focus.y);
              setTool('add');
              reset();
              setRejected([]);
              setChanges(
                new Map(
                  suggestion.tiles.map((tile) => [key(tile), { tile, state: 'add' as const }]),
                ),
              );
            }}
          >
            추천 길 미리보기
          </button>
        )}
        <button type="button" disabled={isPending} onClick={onClose}>
          취소
        </button>
        <button
          type="button"
          className="park-road-editor__save"
          disabled={!changes.size || isPending}
          onClick={commit}
        >
          {isPending ? '저장 중…' : '저장'}
        </button>
      </div>
    </section>
  );
}
