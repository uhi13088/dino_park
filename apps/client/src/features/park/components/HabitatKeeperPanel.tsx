import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/api/queries';
import { useCancelKeeperBooking, useHabitatEnrichment } from '@/api/queries/habitatEnrichment';
import { resourcesQueryKey } from '@/api/queries/resources';
import { Button } from '@/components/ui';
import PrepaidStaff from './PrepaidStaff';

const goldNumber = new Intl.NumberFormat('ko-KR');
const roundTime = new Intl.DateTimeFormat('ko-KR', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export default function HabitatKeeperPanel({
  habitatId,
  onManage,
  initiallyOpen = false,
}: {
  habitatId: string;
  onManage?: () => void;
  initiallyOpen?: boolean;
}) {
  const [expanded, setExpanded] = useState(initiallyOpen);
  const client = useQueryClient();
  const query = useHabitatEnrichment(habitatId, expanded);
  const cancel = useCancelKeeperBooking(habitatId);
  const state = query.data;
  const keeper = state?.keeper;
  const error = cancel.error?.message ?? query.error?.message;
  const reportTime = keeper?.report?.completedAt;
  const nextRound = keeper?.nextRoundAt ? Date.parse(keeper.nextRoundAt) : 0;

  useEffect(() => {
    if (!reportTime) return;
    void client.invalidateQueries({ queryKey: queryKeys.dinosaurs });
    void client.invalidateQueries({ queryKey: resourcesQueryKey });
  }, [client, reportTime]);

  return (
    <details
      className="park-context__viewing park-context__keeper"
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>사육사 순회 기록</summary>
      {query.isLoading && <p role="status">돌봄 상태를 확인하고 있어요.</p>}
      {error && <p role="alert">{error}</p>}
      {nextRound > Date.now() && <p>다음 순회 {roundTime.format(nextRound)}</p>}
      {keeper?.report && (
        <p role="status">
          지난 돌봄 · 공룡 {keeper.report.fed}마리 급식
          {!!keeper.report.feedSpent && ` · 사료 ${keeper.report.feedSpent}개 사용`}
          {!!keeper.report.factoryFeedSpent && `(공장 ${keeper.report.factoryFeedSpent}개 포함)`}
          {!!keeper.report.goldSpent && ` · ${goldNumber.format(keeper.report.goldSpent)}골드 사용`}
          {!!keeper.report.unfed && ` · ${keeper.report.unfed}마리 사료 부족`}
          {!!keeper.report.uncovered && ` · 인원 부족으로 ${keeper.report.uncovered}마리 급식 대기`}
        </p>
      )}
      {state && keeper && (
        <>
          <p>
            사육사는 파크 전체의 초원을 함께 돌봐요. 창고 사료를 먼저 쓰고 모자란 만큼만 사료
            공장에서 수확해요. 그래도 부족하면 추가 비용 없이 급식을 미뤄요.
          </p>
          {keeper.activeUntil && !keeper.employed && !!keeper.feedGoldPerShortage && (
            <p>
              기존 선결제 근무 중에는 이전 설정에 따라 부족한 사료 한 개당{' '}
              {keeper.feedGoldPerShortage}골드를 쓸 수 있어요.
            </p>
          )}
          <PrepaidStaff
            activeUntil={keeper.activeUntil}
            canCancel={!!keeper.legacyBooking && !keeper.employed}
            pending={cancel.isPending}
            onCancel={() => cancel.mutate(state.revision)}
          />
          {onManage && (
            <Button size="sm" variant="outline" onClick={onManage}>
              사육사 관리
            </Button>
          )}
        </>
      )}
    </details>
  );
}
