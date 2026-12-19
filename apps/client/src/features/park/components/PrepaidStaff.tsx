import { Button } from '@/components/ui';
import FacilityCountdown from './FacilityCountdown';

export default function PrepaidStaff({
  activeUntil,
  canCancel,
  pending,
  onCancel,
}: {
  activeUntil: string | null;
  canCancel: boolean;
  pending: boolean;
  onCancel: () => void;
}) {
  return (
    <>
      {activeUntil && (
        <p className="park-context__keeper-time">
          선결제 근무 <FacilityCountdown completesAt={activeUntil} /> 남음
        </p>
      )}
      {canCancel && (
        <>
          <p>이전에 예약한 근무가 있어요.</p>
          <Button variant="outline" disabled={pending} onClick={onCancel}>
            이전 예약 취소
          </Button>
        </>
      )}
    </>
  );
}
