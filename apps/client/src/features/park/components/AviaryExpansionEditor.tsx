import { useEffect, useMemo, useState } from 'react';
import { AVIARY_STAGES, aviaryShape, nextAviaryShapes } from '@dino-park/game-data';
import {
  ownsParkTile,
  type BuildingResponse,
  type ParkOperationsResponse,
} from '@dino-park/shared';
import {
  useHabitatExpansion,
  useHabitatExpansionPreview,
  useSaveHabitatExpansion,
} from '@/api/queries/parkHabitat';
import type { GameEngine } from '@/game/engine/GameEngine';

type Props = {
  engine: GameEngine;
  habitat: BuildingResponse;
  operations: ParkOperationsResponse;
  bounds: { width: number; height: number };
  onClose: () => void;
};

export default function AviaryExpansionEditor({
  engine,
  habitat,
  operations,
  bounds,
  onClose,
}: Props) {
  const { data: current, error: loadError } = useHabitatExpansion(habitat.id);
  const [index, choose] = useState(0);
  const save = useSaveHabitatExpansion(habitat.id);
  const stage = current && aviaryShape(current.extraTiles);
  const next = stage && AVIARY_STAGES[stage.stage];
  const { positionX, positionY } = habitat;
  const shapes = useMemo(() => {
    if (!current) return [];
    const old = new Set(current.extraTiles.map((p) => p.x + ',' + p.y));
    const taken = new Set(
      [...(operations.roadBlockedTiles ?? []), ...operations.pathTiles].map((p) => p.x + ',' + p.y),
    );
    const candidates = nextAviaryShapes(current.extraTiles).map((extraTiles) => {
      const added = extraTiles
        .filter((p) => !old.has(p.x + ',' + p.y))
        .map((p) => ({ x: p.x + positionX, y: p.y + positionY }));
      const blocked = added.filter(
        ({ x, y }) =>
          taken.has(x + ',' + y) ||
          !ownsParkTile(
            bounds.width,
            bounds.height,
            operations.earlyParcel,
            x,
            y,
            operations.islandParcelIds,
          ),
      );
      return { extraTiles, added, blocked };
    });
    const valid = candidates.filter((s) => !s.blocked.length);
    return valid.length ? valid : candidates.sort((a, b) => a.blocked.length - b.blocked.length);
  }, [
    current,
    positionX,
    positionY,
    bounds.width,
    bounds.height,
    operations.roadBlockedTiles,
    operations.pathTiles,
    operations.earlyParcel,
    operations.islandParcelIds,
  ]);
  const shape = shapes[index % shapes.length];
  const draft =
    current && shape ? { revision: current.revision, extraTiles: shape.extraTiles } : null;
  const preview = useHabitatExpansionPreview(habitat.id, draft);
  const quote = preview.data;
  const warning =
    loadError?.message ?? save.error?.message ?? preview.error?.message ?? quote?.issues[0];
  useEffect(() => {
    engine.setRoadEditor({});
    return () => {
      engine.setRoadEditor();
      engine.previewRoadEdit();
    };
  }, [engine]);
  useEffect(() => {
    if (!shape) return;
    engine.previewRoadEdit(
      shape.added.map((tile) => ({
        tile,
        state: shape.blocked.includes(tile) ? ('blocked' as const) : ('add' as const),
      })),
    );
  }, [shape, engine]);
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !save.isPending) onClose();
    };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [onClose, save.isPending]);
  return (
    <section className="park-road-editor park-hud__plate" aria-label="익룡 돔 증축">
      <p role="status" className="park-habitat-editor__status" data-warning={!!warning}>
        {warning ??
          (stage && next
            ? '돔 ' +
              stage.stage +
              ' → ' +
              next.stage +
              '단계 · 비행 공간 ' +
              stage.flightPoints +
              ' → ' +
              next.flightPoints +
              '점'
            : stage
              ? '최대 크기예요.'
              : '돔 확인 중')}
      </p>
      {shapes.length > 1 && (
        <button
          type="button"
          disabled={save.isPending}
          onClick={() => {
            save.reset();
            choose((index + 1) % shapes.length);
          }}
        >
          증축 방향 {(index % shapes.length) + 1}/{shapes.length}
        </button>
      )}
      <div className="park-road-editor__actions">
        <button type="button" disabled={save.isPending} onClick={onClose}>
          취소
        </button>
        <button
          type="button"
          className="park-road-editor__save"
          disabled={!draft || !quote || !!warning || save.isPending || preview.isFetching}
          onClick={() => {
            if (draft && quote)
              save.mutate({ ...draft, quotedGold: quote.priceGold }, { onSuccess: onClose });
          }}
        >
          {quote
            ? quote.priceGold
              ? quote.priceGold.toLocaleString('ko-KR') + '골드로 증축'
              : '보유 부지로 증축'
            : '증축 견적'}
        </button>
      </div>
    </section>
  );
}
