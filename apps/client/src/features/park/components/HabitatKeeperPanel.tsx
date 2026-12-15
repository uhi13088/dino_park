import DutyBooking from './DutyBooking';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/api/queries';
import { useAssignHabitatKeeper, useHabitatEnrichment } from '@/api/queries/habitatEnrichment';
import { resourcesQueryKey } from '@/api/queries/resources';
import { Button } from '@/components/ui';
import FacilityCountdown from './FacilityCountdown';

const goldNumber = new Intl.NumberFormat('ko-KR');

export default function HabitatKeeperPanel({
  habitatId,
  parkGold,
}: {
  habitatId: string;
  parkGold?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const client = useQueryClient();
  const query = useHabitatEnrichment(habitatId, expanded);
  const assign = useAssignHabitatKeeper(habitatId);
  const state = query.data;
  const keeper = state?.keeper;
  const reason = state?.issues[0];
  const error = assign.error?.message ?? query.error?.message;
  const canPay = !!state && (parkGold ?? state.gold) >= state.keeper.gold;
  const reportTime = keeper?.report?.completedAt;
  const canAssign = !!keeper && !keeper.activeUntil && !reason;
  const assignmentButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!reportTime) return;
    void client.invalidateQueries({ queryKey: queryKeys.dinosaurs });
    void client.invalidateQueries({ queryKey: resourcesQueryKey });
  }, [client, reportTime]);

  useEffect(() => {
    if (expanded && canAssign) assignmentButton.current?.scrollIntoView?.({ block: 'nearest' });
  }, [expanded, canAssign]);

  return (
    <details
      className="park-context__viewing park-context__keeper"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>사육사</summary>
      {query.isLoading && <p role="status">교대를 확인하고 있어요.</p>}
      {error && <p role="alert">{error}</p>}
      {reason && <p role="status">{reason}</p>}
      {keeper?.report && (
        <p role="status">
          지난 돌봄 · 공룡 {keeper.report.fed}마리 급식
          {!!keeper.report.feedSpent && ` · 사료 ${keeper.report.feedSpent}개 사용`}
          {!!keeper.report.goldSpent && ` · ${goldNumber.format(keeper.report.goldSpent)}골드 사용`}
          {!!keeper.report.unfed && ` · ${keeper.report.unfed}마리 급식 대기`}
        </p>
      )}
      {expanded && keeper && (
        <DutyBooking id={habitatId} end={keeper.activeUntil} price={keeper.gold} keeper />
      )}
      {keeper?.activeUntil && (
        <p className="park-context__keeper-time">
          돌봄 중 <FacilityCountdown completesAt={keeper.activeUntil} />
        </p>
      )}
      {state && keeper && canAssign && (
        <>
          <p>{keeper.hours}시간 동안 이 서식지를 맡기고 급식 결과를 받아요.</p>
          {keeper.feedGoldPerShortage !== undefined && (
            <p>
              급식에는 파크 사료를 먼저 쓰고, 부족하면 한 마리당 {keeper.feedGoldPerShortage}골드가
              들어요.
            </p>
          )}
          {!canPay && <p role="status">사육사를 배정할 골드가 부족해요.</p>}
          <Button
            ref={assignmentButton}
            variant="outline"
            disabled={!canPay}
            isLoading={assign.isPending}
            onClick={() => assign.mutate(state.revision)}
          >
            사육사 배정 · {goldNumber.format(keeper.gold)}골드
          </Button>
        </>
      )}
    </details>
  );
}
