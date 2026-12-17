import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import AviaryExpansionEditor from './AviaryExpansionEditor';
import { AVIARY_ID, dinosaurWelfareIssueMessage, getBuildingById } from '@dino-park/game-data';
import {
  habitatFootprintOffsets,
  ownsParkTile,
  type BoundaryTile,
  type BuildingResponse,
  type HabitatExpansionDraft,
  type ParkOperationsResponse,
} from '@dino-park/shared';
import {
  useHabitatExpansion,
  useHabitatExpansionPreview,
  useSaveHabitatExpansion,
} from '@/api/queries/parkHabitat';
import type { GameEngine } from '@/game/engine/GameEngine';
import { screenToGrid } from '@/game/engine/IsometricGrid';
import { ParkIcon } from './ParkHud';

const tileKey = ({ x, y }: BoundaryTile) => `${x},${y}`;
const adjacent = ({ x, y }: BoundaryTile) => [
  { x: x - 1, y },
  { x: x + 1, y },
  { x, y: y - 1 },
  { x, y: y + 1 },
];

export default function HabitatExpansionEditor(props: Parameters<typeof LandExpansionEditor>[0]) {
  return props.habitat.typeId === AVIARY_ID ? (
    <AviaryExpansionEditor {...props} />
  ) : (
    <LandExpansionEditor {...props} />
  );
}

function LandExpansionEditor({
  engine,
  mapRef,
  operations,
  bounds,
  habitat,
  onClose,
}: {
  engine: GameEngine;
  mapRef: RefObject<HTMLDivElement>;
  operations: ParkOperationsResponse;
  bounds: { width: number; height: number };
  habitat: BuildingResponse;
  onClose: () => void;
}) {
  const current = useHabitatExpansion(habitat.id);
  const save = useSaveHabitatExpansion(habitat.id);
  const { isPending: saving, reset: resetSave } = save;
  const state = current.data;
  const baseSize = getBuildingById(habitat.typeId)?.size;
  const base = useMemo(
    () =>
      new Set(habitatFootprintOffsets(baseSize?.width ?? 3, baseSize?.height ?? 3).map(tileKey)),
    [baseSize],
  );
  const occupied = useMemo(
    () => new Set((operations.roadBlockedTiles ?? []).concat(operations.pathTiles).map(tileKey)),
    [operations.pathTiles, operations.roadBlockedTiles],
  );
  const [draft, setDraft] = useState<HabitatExpansionDraft | null>(null);
  const draftRef = useRef<HabitatExpansionDraft | null>(null);
  const [requestedDraft, setRequestedDraft] = useState<HabitatExpansionDraft | null>(null);
  const [rejected, setRejected] = useState<BoundaryTile>();
  const [lastEdited, setLastEdited] = useState<BoundaryTile>();
  const [panning, setPanning] = useState(false);
  const [cursor, setCursor] = useState<BoundaryTile>();
  const stroke = useRef<'add' | 'remove'>('add');
  const revisionMatches = !draft || draft.revision === state?.revision;
  const preview = useHabitatExpansionPreview(habitat.id, revisionMatches ? requestedDraft : null);
  const displayedQuote = requestedDraft === draft ? preview.data : undefined;
  const { positionX, positionY } = habitat;

  useEffect(() => {
    const timer = window.setTimeout(() => setRequestedDraft(draft), 180);
    return () => window.clearTimeout(timer);
  }, [draft]);

  const paint = useCallback(
    (from: BoundaryTile, tile: BoundaryTile) => {
      if (!state || saving || !revisionMatches) return;
      const local = { x: tile.x - positionX, y: tile.y - positionY };
      const key = tileKey(local);
      const previous = draftRef.current?.extraTiles ?? state.extraTiles;
      const selected = previous.some((point) => tileKey(point) === key);
      if (tileKey(from) === tileKey(tile)) stroke.current = selected ? 'remove' : 'add';
      if ((stroke.current === 'add') === selected) return;
      if (
        base.has(key) ||
        !ownsParkTile(
          bounds.width,
          bounds.height,
          operations.earlyParcel,
          tile.x,
          tile.y,
          operations.islandParcelIds,
        ) ||
        (stroke.current === 'add' &&
          ((occupied.has(tileKey(tile)) &&
            !state.extraTiles.some((point) => tileKey(point) === key)) ||
            !adjacent(local).some(
              (neighbor) =>
                base.has(tileKey(neighbor)) ||
                previous.some((point) => tileKey(point) === tileKey(neighbor)),
            )))
      ) {
        setRejected(tile);
        return;
      }

      resetSave();
      setRejected(undefined);
      setLastEdited(tile);
      const tiles = (
        selected ? previous.filter((point) => tileKey(point) !== key) : [...previous, local]
      ).sort((a, b) => a.y - b.y || a.x - b.x);
      const next =
        tiles.length === state.extraTiles.length &&
        tiles.every((point, i) => tileKey(point) === tileKey(state.extraTiles[i]))
          ? null
          : { revision: state.revision, extraTiles: tiles };
      draftRef.current = next;
      setDraft(next);
    },
    [
      base,
      bounds.height,
      bounds.width,
      occupied,
      operations.earlyParcel,
      operations.islandParcelIds,
      positionX,
      positionY,
      resetSave,
      revisionMatches,
      saving,
      state,
    ],
  );

  useEffect(() => {
    engine.setRoadEditor({ paint: panning || saving ? undefined : paint });
    return () => engine.setRoadEditor();
  }, [engine, paint, panning, saving]);
  useEffect(() => () => engine.previewRoadEdit(), [engine]);
  useEffect(() => {
    const committed = new Set(state?.extraTiles.map(tileKey));
    const proposed = new Set(draft?.extraTiles.map(tileKey));
    const toWorld = ({ x, y }: BoundaryTile) => ({ x: x + positionX, y: y + positionY });
    const blocked = rejected ?? (displayedQuote?.issues.length ? lastEdited : undefined);
    engine.previewRoadEdit([
      ...(draft?.extraTiles ?? [])
        .filter((tile) => !committed.has(tileKey(tile)))
        .map((tile) => ({ tile: toWorld(tile), state: 'add' as const })),
      ...(draft ? (state?.extraTiles ?? []) : [])
        .filter((tile) => !proposed.has(tileKey(tile)))
        .map((tile) => ({ tile: toWorld(tile), state: 'remove' as const })),
      ...(blocked ? [{ tile: blocked, state: 'blocked' as const }] : []),
      ...(cursor ? [{ tile: cursor, state: 'cursor' as const }] : []),
    ]);
  }, [
    cursor,
    displayedQuote,
    draft,
    engine,
    lastEdited,
    positionX,
    positionY,
    rejected,
    state?.extraTiles,
  ]);

  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (saving) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.target !== mapRef.current || panning) return;
      const camera = engine.getCameraState();
      const tile = cursor ?? screenToGrid(camera.x, camera.y);
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        paint(tile, tile);
        return;
      }
      const direction = {
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
      }[event.key];
      if (!direction) return;
      event.preventDefault();
      const next = { x: tile.x + direction[0], y: tile.y + direction[1] };
      setCursor(next);
      engine.focusTile(next.x, next.y);
    };
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [cursor, engine, mapRef, onClose, paint, panning, saving]);

  const admissionChanged =
    displayedQuote &&
    displayedQuote.admissionBefore.visitorsPerMinute !==
      displayedQuote.admissionAfter.visitorsPerMinute;
  const warning =
    displayedQuote?.welfare?.status === 'warning' ? displayedQuote.welfare.issues[0] : undefined;
  const error = !revisionMatches
    ? '서식지가 바뀌었어요. 편집을 다시 열어주세요.'
    : (save.error?.message ??
      current.error?.message ??
      preview.error?.message ??
      displayedQuote?.issues[0]);
  const shortOnGold = displayedQuote && operations.gold < displayedQuote.priceGold;
  const notice =
    error ??
    (rejected
      ? '울타리에 이어진 빈 땅을 골라주세요.'
      : shortOnGold
        ? '확장할 골드가 부족해요.'
        : null);
  const settleLabel =
    (displayedQuote?.priceGold ?? 0) > 0
      ? `${displayedQuote?.priceGold.toLocaleString('ko-KR')}골드로 확장`
      : '저장';

  return (
    <section className="park-road-editor park-hud__plate" aria-label="서식지 확장">
      <p role="status" className="park-habitat-editor__status" data-warning={!!notice || !!warning}>
        {notice ??
          (current.isPending
            ? '서식지를 확인하고 있어요.'
            : draft && !displayedQuote
              ? '배치 효과를 확인하고 있어요.'
              : warning
                ? dinosaurWelfareIssueMessage(warning)
                : displayedQuote?.welfare?.status === 'allowed'
                  ? '현재 공룡이 편안하게 지낼 수 있어요.'
                  : '울타리에 이어진 땅을 눌러 넓혀요.')}
        {admissionChanged && !notice && (
          <span>
            {' · '}예상 입장{' '}
            {displayedQuote.admissionBefore.visitorsPerMinute.toLocaleString('ko-KR', {
              maximumFractionDigits: 1,
            })}{' '}
            →{' '}
            {displayedQuote.admissionAfter.visitorsPerMinute.toLocaleString('ko-KR', {
              maximumFractionDigits: 1,
            })}
            명/분
          </span>
        )}
      </p>
      <button
        type="button"
        disabled={saving}
        onClick={() => setPanning(!panning)}
        aria-pressed={panning}
      >
        <ParkIcon name="fit" /> 지도 이동
      </button>
      <div className="park-road-editor__actions">
        <button type="button" disabled={saving} onClick={onClose}>
          취소
        </button>
        <button
          type="button"
          className="park-road-editor__save"
          disabled={
            !draft ||
            !displayedQuote ||
            displayedQuote.issues.length > 0 ||
            !!error ||
            !!shortOnGold ||
            saving
          }
          onClick={() => {
            if (draft && displayedQuote)
              save.mutate(
                { ...draft, quotedGold: displayedQuote.priceGold },
                { onSuccess: onClose },
              );
          }}
        >
          {saving ? '저장 중…' : settleLabel}
        </button>
      </div>
    </section>
  );
}
