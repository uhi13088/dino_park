import type { ParkStaffTeam, StaffJob } from '@dino-park/shared';
import { Button } from '@/components/ui';
import { useDismissStaffAdvice } from '@/api/queries/staffChange';

const advisors = {
  keeper: '사육',
  cleaner: '관광',
  maintenance: '시설',
  vet: '수의',
  security: '안전',
};

export default function StaffAdvice({
  teams,
  advice,
  busy,
  onOpen,
}: {
  teams: ParkStaffTeam[];
  advice?: StaffJob | null;
  busy: boolean;
  onOpen: (job?: StaffJob) => void;
}) {
  const dismiss = useDismissStaffAdvice();
  const recommendation = teams.find((team) => team.job === advice);
  const total = teams.reduce((sum, team) => sum + team.staffing.count, 0);
  return (
    <section className="park-staff" aria-label="직원 관리">
      {recommendation && (
        <div className="park-staff__advice">
          <strong>{advisors[recommendation.job]} 전문가</strong>
          <p>{recommendation.staffing.reason}</p>
          <p>
            {recommendation.label} 한 명을{' '}
            {recommendation.staffing.count < recommendation.staffing.recommended
              ? '고용하는'
              : '줄이는'}{' '}
            걸 권해요.
          </p>
          <div>
            <Button
              size="sm"
              variant="outline"
              className="park-panel-action--primary"
              disabled={busy || dismiss.isPending}
              onClick={() => onOpen(recommendation.job)}
            >
              {recommendation.label} 관리
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || dismiss.isPending}
              onClick={() => dismiss.mutate(recommendation.job)}
            >
              나중에
            </Button>
          </div>
          {dismiss.error && <p role="alert">{dismiss.error.message}</p>}
        </div>
      )}
      <button type="button" className="park-staff__open" disabled={busy} onClick={() => onOpen()}>
        <strong>직원 관리</strong>
        <span>총 {total}명 ›</span>
      </button>
    </section>
  );
}
