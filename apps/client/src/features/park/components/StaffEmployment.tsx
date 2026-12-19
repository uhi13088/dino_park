import { useEffect, useRef, useState } from 'react';
import { getOfflineMaintenanceRate, type ParkStaffTeam, type StaffJob } from '@dino-park/shared';
import { Button } from '@/components/ui';
import { useChangeParkStaff } from '@/api/queries/staffChange';
import { ParkIcon } from './ParkHud';

const gold = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });

export default function StaffEmployment({
  teams,
  initialJob,
  parkLevel,
  payroll,
  busy,
  onBack,
  onClose,
}: {
  teams: ParkStaffTeam[];
  initialJob?: StaffJob;
  parkLevel: number;
  payroll: number;
  busy: boolean;
  onBack: () => void;
  onClose: () => void;
}) {
  const [job, select] = useState(initialJob);
  const team = teams.find((entry) => entry.job === job);
  const change = useChangeParkStaff();
  const pending = busy || change.isPending;
  const title = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const total = teams.reduce((sum, item) => sum + item.staffing.count, 0);
  const offline = getOfflineMaintenanceRate(parkLevel);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    title.current?.focus({ preventScroll: true });
  }, [job]);

  function adjustment(current: ParkStaffTeam, delta: 1 | -1) {
    const { staffing, hourlyGold, label, prepaidCount } = current;
    const hiring = delta > 0;
    const effect = hiring ? staffing.addEffect : staffing.removeEffect;
    if (!effect) return null;
    const targetCount = staffing.count + delta;
    const deferred = hiring ? current.addDeferred : staffing.count <= prepaidCount;
    const action = hiring ? '고용' : '줄이기';
    return (
      <div className="park-team__action">
        <div>
          <strong>
            {staffing.count}명 → {targetCount}명
          </strong>
          {' · '}
          {deferred && '선결제 종료 후 '}시간당 {hiring ? '+' : '−'}
          {gold.format(hourlyGold)}골드
          <p>{effect}</p>
        </div>
        <Button
          size="sm"
          variant="outline"
          className={hiring ? 'park-panel-action--primary' : undefined}
          disabled={pending}
          aria-label={label + ' 1명 ' + action}
          onClick={() =>
            change.mutate({ job: current.job, targetCount, revision: current.revision })
          }
        >
          {hiring ? '+' : '−'} 1명 {action}
        </Button>
      </div>
    );
  }

  return (
    <section className="park-team" aria-labelledby="park-team-title" aria-busy={pending}>
      <header className="park-panel-header">
        <button
          type="button"
          className="park-panel-close"
          aria-label={team ? '직원 목록으로 돌아가기' : '운영으로 돌아가기'}
          onClick={() => (team ? select(undefined) : onBack())}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m14.5 6-6 6 6 6" />
          </svg>
        </button>
        <h2 id="park-team-title" ref={title} tabIndex={-1}>
          {team ? team.label + ' 관리' : '직원 관리'}
        </h2>
        <button
          type="button"
          className="park-panel-close"
          aria-label="직원 관리 닫기"
          onClick={onClose}
        >
          <ParkIcon name="close" />
        </button>
      </header>
      <div className="park-panel-body" ref={body}>
        {team ? (
          <>
            <h3 aria-live="polite">
              현재 {team.staffing.count}명 · 권장 {team.staffing.recommended}명
            </h3>
            <p>{team.staffing.reason}</p>
            <p>{team.staffing.currentEffect}</p>
            <p className="park-team__pay">
              한 명당 시간당 {gold.format(team.hourlyGold)}골드 · 비접속 시 약{' '}
              {gold.format(team.hourlyGold * offline)}골드
            </p>
            {team.prepaidCount > 0 && (
              <p>선결제 근무 {team.prepaidCount}명분은 남은 시간 동안 급여에서 빠져요.</p>
            )}
            {adjustment(team, 1)}
            {adjustment(team, -1)}
            {change.error && change.variables?.job === team.job && (
              <p role="alert">{change.error.message}</p>
            )}
          </>
        ) : (
          <>
            <h3>
              총 {total}명 · 시간당 {gold.format(payroll)}골드
            </h3>
            <p>
              급여는 유지비에 포함돼요. 직종별로 한 명씩 조절하면 파크 전체에서 필요한 곳을 찾아
              일해요.
            </p>
            <div className="park-team__roles">
              {teams.map((entry) => (
                <Button
                  key={entry.job}
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => {
                    change.reset();
                    select(entry.job);
                  }}
                >
                  <span>{entry.label}</span>
                  <span>
                    현재 {entry.staffing.count}명 · 권장 {entry.staffing.recommended}명 ›
                  </span>
                </Button>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
