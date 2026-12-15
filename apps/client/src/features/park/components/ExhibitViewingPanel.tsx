import { useEffect, useRef, useState } from 'react';
import type { ParkHabitatViewingMetrics } from '@dino-park/shared';
import { useHabitatViewing, useImproveHabitatViewing } from '@/api/queries/parkHabitat';
import { Button } from '@/components/ui';

const viewingNames = ['관람 공간', '작은 관람 구역', '지붕 관람 구역', '두 면 관람 구역'];

function ViewingImpact({
  before,
  after,
}: {
  before: ParkHabitatViewingMetrics;
  after: ParkHabitatViewingMetrics;
}) {
  return (
    <p className="park-context__capacity">
      관람 자리 {before.viewingCapacity} → {after.viewingCapacity}명{' · '}혼잡도{' '}
      {before.crowdingPercent}% → {after.crowdingPercent}%{' · '}만족도 {before.satisfactionPercent}
      % → {after.satisfactionPercent}%
    </p>
  );
}

export default function ExhibitViewingPanel({
  habitatId,
  parkGold,
}: {
  habitatId: string;
  parkGold?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const viewing = useHabitatViewing(habitatId, expanded);
  const improvement = useImproveHabitatViewing(habitatId);
  const state = viewing.data;
  const next = state?.next;
  const shortOnGold = Boolean(next && state && (parkGold ?? state.gold) < next.gold);
  const purchase = useRef<HTMLButtonElement>(null);
  const nextLevel = next?.level;

  useEffect(() => {
    if (expanded && nextLevel) purchase.current?.scrollIntoView?.({ block: 'nearest' });
  }, [expanded, nextLevel]);

  return (
    <details
      className="park-context__viewing"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>관람 공간</summary>
      {viewing.isLoading && <p role="status">관람 공간을 확인하고 있어요.</p>}
      {viewing.isError && (
        <p role="alert">{viewing.error.message || '관람 공간을 확인하지 못했어요.'}</p>
      )}
      {!!state?.level && (
        <p role="status">
          {viewingNames[state.level]}
          {!state.active
            ? ' · 관람길을 다시 이으면 이용할 수 있어요.'
            : state.effectiveLevel < state.level && ' · 두 번째 관람길을 이으면 전체를 이용해요.'}
        </p>
      )}
      {next && (
        <>
          {next.before && next.after && <ViewingImpact before={next.before} after={next.after} />}
          {(next.unavailableReason || shortOnGold || improvement.error) && (
            <p role="status">
              {improvement.error?.message ?? next.unavailableReason ?? '설치할 골드가 부족해요.'}
            </p>
          )}
          <Button
            ref={purchase}
            variant="outline"
            disabled={shortOnGold || !!next.unavailableReason}
            isLoading={improvement.isPending}
            onClick={() => improvement.mutate(next.level)}
          >
            {viewingNames[next.level]} · {next.gold.toLocaleString('ko-KR')}골드
          </Button>
        </>
      )}
    </details>
  );
}
