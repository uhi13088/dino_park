import type { ParkResortResponse } from '@dino-park/shared';

const statusMessage = {
  locked: '선착장 Lv.3을 완공하면 열려요.',
  available: '정문과 관람길로 이을 수 있는 곳에 지으세요.',
  constructing: '공사 중이에요.',
  disconnected: '정문부터 리조트까지 관람길을 이으면 손님을 받을 수 있어요.',
  closed: '파크를 개장하면 새 예약을 받아요.',
  open: null,
};

export default function ParkResortStatus({ resort }: { resort: ParkResortResponse }) {
  const number = (value: number) => value.toLocaleString('ko-KR');
  const message = statusMessage[resort.status];
  return (
    <div>
      <p>
        숙박{' '}
        <strong>
          {resort.guests}/{resort.roomCapacity}명
        </strong>
        {resort.reservedGuests > 0 && ` · 예약 ${resort.reservedGuests}명`}
        {' · '}
        {resort.staySeconds / 60}분에 {number(resort.ticketGold)}골드
      </p>
      {message && <p>{message}</p>}
      {resort.buildingId && resort.status !== 'constructing' && (
        <p>
          숙박 완료 {number(resort.totalStays)}명 · 받은 숙박료 {number(resort.totalGold)}골드
        </p>
      )}
      {resort.pendingGold > 0 && (
        <p>금고 공간이 나면 숙박료 {number(resort.pendingGold)}골드를 받아요.</p>
      )}
    </div>
  );
}
