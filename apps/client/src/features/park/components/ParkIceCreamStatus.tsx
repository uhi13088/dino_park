import { useState } from 'react';
import type { ParkIceCreamServiceResponse } from '@dino-park/shared';
import { useCancelCleanerBooking } from '@/api/queries/parkIceCream';
import { Button } from '@/components/ui';
import PrepaidStaff from './PrepaidStaff';

const count = new Intl.NumberFormat('ko-KR');

export default function ParkIceCreamStatus({
  stall,
  onManage,
  onEditRoads,
  initiallyOpen = false,
}: {
  stall: ParkIceCreamServiceResponse;
  onManage?: () => void;
  onEditRoads?: () => void;
  initiallyOpen?: boolean;
}) {
  const cancel = useCancelCleanerBooking();
  const [expanded, setExpanded] = useState(initiallyOpen);
  const { activeUntil, employed, legacyBooking, removed, revision } = stall.cleaner;
  const location =
    stall.bay === 'main' ? '주 관람길' : stall.bay === 'side' ? '옆길' : '관람길 연결';

  return (
    <section className="park-context__stall" aria-label="아이스크림 가게 운영">
      {stall.connected ? (
        <div className="park-context__stall-summary">
          <p>
            <strong>{location}</strong> · 지금 이용 중 {count.format(stall.currentGuests)}명
          </p>
          <p>
            이용 누계 {count.format(stall.served)}명 · 이용을 놓친 손님 {count.format(stall.missed)}
            명
          </p>
          <p>공급비 누계 {count.format(stall.supplyGold)}골드</p>
          {stall.bay === 'main' && (
            <p>주 관람길에서 손님이 멈춘 시간 {count.format(stall.mainRoadStopSeconds)}초</p>
          )}
        </div>
      ) : (
        <div className="park-context__stall-summary">
          <p>전시로 이어지는 관람길에 가게를 연결하면 손님이 찾아와요.</p>
          {onEditRoads && (
            <Button variant="outline" size="sm" onClick={onEditRoads}>
              관람길 잇기
            </Button>
          )}
        </div>
      )}
      {(stall.cleaner.staffing ||
        stall.connected ||
        stall.litter > 0 ||
        activeUntil ||
        employed ||
        legacyBooking ||
        removed > 0) && (
        <details
          className="park-context__viewing"
          open={expanded}
          onToggle={(event) => setExpanded(event.currentTarget.open)}
        >
          <summary>청소 · 쓰레기 {count.format(stall.litter)}개</summary>
          {removed > 0 && <p>수거 누계 {count.format(removed)}개</p>}
          {stall.cleaner.staffing && <p>{stall.cleaner.staffing.currentEffect}</p>}
          <PrepaidStaff
            activeUntil={activeUntil}
            canCancel={!!legacyBooking && !employed}
            pending={cancel.isPending}
            onCancel={() => cancel.mutate({ buildingId: stall.buildingId, revision })}
          />
          {cancel.error && <p role="alert">{cancel.error.message}</p>}
          {onManage && (
            <Button size="sm" variant="outline" onClick={onManage}>
              미화원 관리
            </Button>
          )}
        </details>
      )}
    </section>
  );
}
