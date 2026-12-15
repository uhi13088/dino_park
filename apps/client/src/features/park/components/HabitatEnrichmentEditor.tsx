import { useCallback, useEffect, useState, type RefObject } from 'react';
import type {
  BoundaryTile,
  HabitatEnrichmentKind,
  HabitatEnrichmentMaterials,
  HabitatEnrichmentPlacement,
  ParkHabitatEnrichmentResponse,
} from '@dino-park/shared';
import {
  useHabitatEnrichment,
  useHabitatEnrichmentPreview,
  useSaveHabitatEnrichment,
} from '@/api/queries/habitatEnrichment';
import type { GameEngine } from '@/game/engine/GameEngine';
import { screenToGrid } from '@/game/engine/IsometricGrid';
import { habitatEnrichmentArtwork } from '@/game/habitatEnrichmentArtwork';

const names: Record<HabitatEnrichmentKind, string> = {
  tree: '나무 그늘',
  rock: '바위',
  pond: '연못',
};
const goldNumber = new Intl.NumberFormat('ko-KR');
function priceText(gold: number, { wood, stone }: HabitatEnrichmentMaterials) {
  return [
    gold && `${goldNumber.format(gold)}골드`,
    wood && `목재 ${wood}개`,
    stone && `석재 ${stone}개`,
  ]
    .filter(Boolean)
    .join(' · ');
}
const sameTile = (a: BoundaryTile, b: BoundaryTile) => a.x === b.x && a.y === b.y;
const samePlacements = (a: HabitatEnrichmentPlacement[], b: HabitatEnrichmentPlacement[]) =>
  a.length === b.length &&
  a.every((prop) => b.some((other) => prop.kind === other.kind && sameTile(prop, other)));

const directions: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

function effectText({ before, after }: ParkHabitatEnrichmentResponse) {
  const area =
    before.usableTiles === after.usableTiles
      ? `${after.usableTiles}칸`
      : `${before.usableTiles} → ${after.usableTiles}칸`;
  const view =
    before.visibleSpots === after.visibleSpots
      ? `${after.visibleSpots}/${after.totalSpots}곳`
      : `${before.visibleSpots} → ${after.visibleSpots}곳`;
  const stress =
    before.stress === after.stress ? '' : ` · 스트레스 ${before.stress} → ${after.stress}`;
  return `사육 공간 ${area} · 권장 ${after.adequateTiles}칸 · 관람 시야 ${view}${stress}`;
}

export default function HabitatEnrichmentEditor({
  habitatId,
  engine,
  mapRef,
  onClose,
}: {
  habitatId: string;
  engine: GameEngine;
  mapRef: RefObject<HTMLDivElement>;
  onClose: () => void;
}) {
  const current = useHabitatEnrichment(habitatId);
  const save = useSaveHabitatEnrichment(habitatId);
  const { reset: resetSave } = save;
  const state = current.data;
  const [kind, setKind] = useState<HabitatEnrichmentKind>('tree');
  const [edited, setEdited] = useState<BoundaryTile>();
  const [rejected, setRejected] = useState<{ tile: BoundaryTile; reason: string }>();
  const [cursor, setCursor] = useState<BoundaryTile>();
  const [draft, setDraft] = useState<{
    revision: number;
    props: HabitatEnrichmentPlacement[];
  } | null>(null);
  const revisionValid = !draft || draft.revision === state?.revision;
  const preview = useHabitatEnrichmentPreview(habitatId, revisionValid ? draft : null);
  const quote = draft && revisionValid ? preview.data : undefined;
  const blockedReason = quote?.issues[0] ?? state?.issues[0];
  const displayedProps = draft?.props ?? state?.props;
  const chosen = displayedProps?.find((item) => item.kind === kind);

  const chooseTile = useCallback(
    (tile: BoundaryTile) => {
      if (!state || save.isPending || !revisionValid || state.issues.length) return;
      if (!state.tiles.some((candidate) => sameTile(tile, candidate))) {
        setRejected({ tile, reason: '서식지 안쪽을 골라주세요.' });
        return;
      }
      const props = displayedProps ?? state.props;
      const occupying = props.find((item) => sameTile(item, tile));
      if (occupying && occupying.kind !== kind) {
        setRejected({ tile, reason: '이미 다른 장식이 있어요.' });
        return;
      }
      resetSave();
      setRejected(undefined);
      setEdited(tile);
      const rest = props.filter((item) => item.kind !== kind);
      const next = occupying ? rest : [...rest, { kind, ...tile }];
      setDraft(
        samePlacements(state.props, next) ? null : { revision: state.revision, props: next },
      );
    },
    [displayedProps, kind, resetSave, revisionValid, save.isPending, state],
  );

  useEffect(() => {
    engine.setFencePicker((point) => chooseTile(screenToGrid(point.x, point.y)));
    return () => engine.setFencePicker();
  }, [chooseTile, engine]);

  useEffect(
    () => () => {
      engine.previewHabitatEnrichment();
      engine.previewRoadEdit();
    },
    [engine],
  );

  useEffect(() => {
    const displayed = quote && !blockedReason ? draft?.props : state?.props;
    engine.previewHabitatEnrichment(habitatId, displayed);
    const highlight = rejected?.tile ?? edited ?? cursor;
    engine.previewRoadEdit(
      highlight
        ? [
            {
              tile: highlight,
              state: rejected || (quote && blockedReason) ? 'blocked' : 'cursor',
            },
          ]
        : [],
    );
  }, [
    blockedReason,
    cursor,
    draft?.props,
    edited,
    engine,
    habitatId,
    quote,
    rejected,
    state?.props,
  ]);

  useEffect(() => {
    mapRef.current?.focus({ preventScroll: true });
  }, [mapRef]);

  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (save.isPending) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.target !== mapRef.current) return;
      const camera = engine.getCameraState();
      const tile = cursor ?? screenToGrid(camera.x, camera.y);
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        chooseTile(tile);
        return;
      }
      const direction = directions[event.key];
      if (!direction) return;
      event.preventDefault();
      const next = { x: tile.x + direction[0], y: tile.y + direction[1] };
      setCursor(next);
      setRejected(undefined);
      setEdited(undefined);
      engine.focusTile(next.x, next.y);
    };
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [chooseTile, cursor, engine, mapRef, onClose, save.isPending]);

  const error = !revisionValid
    ? '서식지가 바뀌었어요. 편집을 다시 열어주세요.'
    : (save.error?.message ?? current.error?.message ?? preview.error?.message ?? blockedReason);
  const warning = rejected?.reason ?? error;
  const status =
    warning ??
    (current.isPending
      ? '서식지를 확인하고 있어요.'
      : draft && !quote
        ? '배치 효과를 확인하고 있어요.'
        : quote
          ? effectText(quote)
          : chosen
            ? `${names[kind]} 이동 · 같은 자리를 누르면 빼요.`
            : '지도에서 놓을 자리를 눌러주세요.');

  return (
    <section
      className="park-road-editor park-enrichment-editor park-hud__plate"
      aria-label="서식지 꾸미기"
    >
      <p role="status" className="park-habitat-editor__status" data-warning={!!warning}>
        {status}
      </p>
      <div className="park-road-editor__tools" aria-label="꾸미기 도구">
        {state?.options.map(({ kind: value, gold, materials }) => (
          <button
            key={value}
            type="button"
            aria-label={`${names[value]} ${priceText(gold, materials) || '보유'}`}
            aria-pressed={value === kind}
            disabled={save.isPending || !revisionValid || state.issues.length > 0}
            onClick={() => {
              setKind(value);
              setRejected(undefined);
              setEdited(undefined);
              mapRef.current?.focus({ preventScroll: true });
            }}
          >
            <img src={habitatEnrichmentArtwork[value].path} alt="" />
            <span>
              {names[value]}
              <small>{priceText(gold, materials) || '보유'}</small>
            </span>
          </button>
        ))}
      </div>
      <div className="park-road-editor__actions">
        <button type="button" disabled={save.isPending} onClick={onClose}>
          취소
        </button>
        <button
          type="button"
          className="park-road-editor__save"
          disabled={!draft || !quote || !!error || save.isPending || preview.isFetching}
          onClick={() => {
            if (draft && quote)
              save.mutate(
                { ...draft, quotedGold: quote.priceGold, quotedMaterials: quote.priceMaterials },
                { onSuccess: onClose },
              );
          }}
        >
          {save.isPending
            ? '저장 중…'
            : quote?.priceGold
              ? `${priceText(quote.priceGold, quote.priceMaterials)}로 꾸미기`
              : '저장'}
        </button>
      </div>
    </section>
  );
}
