import type { PassiveResourceProduction } from '@dino-park/shared';
import FacilityCountdown from './FacilityCountdown';

export default function PassiveProductionStatus({
  stored,
  capacity,
  nextReadyAt,
}: PassiveResourceProduction) {
  return (
    <>
      <p>
        시설 보관량 {stored} / {capacity}개
      </p>
      {nextReadyAt ? (
        <p>
          다음 생산까지 <FacilityCountdown completesAt={nextReadyAt} />
        </p>
      ) : stored >= capacity ? (
        <p>보관함이 가득 찼어요. 수확하면 생산을 이어가요.</p>
      ) : null}
    </>
  );
}
