import DutyBooking from './DutyBooking';
import { useEffect, useRef, useState } from 'react';
import type { ParkIceCreamServiceResponse } from '@dino-park/shared';
import { useAssignParkCleaner } from '@/api/queries/parkIceCream';
import { Button } from '@/components/ui';
import FacilityCountdown from './FacilityCountdown';

const count = new Intl.NumberFormat('ko-KR');

export default function ParkIceCreamStatus({
  stall,
  parkGold,
  onEditRoads,
}: {
  stall: ParkIceCreamServiceResponse;
  parkGold: number;
  onEditRoads?: () => void;
}) {
  const assign = useAssignParkCleaner();
  const [expanded, setExpanded] = useState(false);
  const assignmentButton = useRef<HTMLButtonElement>(null);
  const { activeUntil, gold, hours, removed, revision } = stall.cleaner;
  const canPay = parkGold >= gold;

  useEffect(() => {
    if (expanded && stall.connected && !activeUntil) {
      assignmentButton.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [expanded, stall.connected, activeUntil]);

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
      {(stall.connected || stall.litter > 0 || activeUntil || removed > 0) && (
        <details
          className="park-context__viewing"
          onToggle={(event) => setExpanded(event.currentTarget.open)}
        >
          <summary>청소 · 쓰레기 {count.format(stall.litter)}개</summary>
          {expanded && <DutyBooking id={stall.buildingId} end={activeUntil} price={gold} />}
          {removed > 0 && <p>수거 누계 {count.format(removed)}개</p>}
          {activeUntil ? (
            <p className="park-context__keeper-time">
              청소 중 <FacilityCountdown completesAt={activeUntil} />
            </p>
          ) : stall.connected ? (
            <>
              <p>{hours}시간 동안 이 가게 주변을 청소해요.</p>
              {!canPay && <p role="status">미화원을 배정할 골드가 부족해요.</p>}
              <Button
                ref={assignmentButton}
                variant="outline"
                disabled={!canPay}
                isLoading={assign.isPending}
                onClick={() => assign.mutate({ buildingId: stall.buildingId, revision })}
              >
                미화원 배정 · {count.format(gold)}골드
              </Button>
            </>
          ) : null}
          {assign.error && <p role="alert">{assign.error.message}</p>}
        </details>
      )}
    </section>
  );
}
