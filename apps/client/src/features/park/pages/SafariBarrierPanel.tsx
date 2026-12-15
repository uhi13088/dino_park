import type {
  SafariBarrierSegment,
  SafariContainmentAssessment,
  SafariExposedBreach,
} from '@dino-park/shared';

const containmentLabels = {
  none: '차단선 없음',
  contained: '완충 구역에서 차단',
  exposed: '열린 통로 있음',
} as const;

interface SafariBarrierPanelProps {
  ready: boolean;
  disabled: boolean;
  selected: boolean;
  segment?: SafariBarrierSegment;
  onRotate: () => void;
  onSurround: () => void;
  onSetFence: () => void;
  onSetGate: () => void;
  onToggleGate: () => void;
  onRemove: () => void;
}

export function SafariBarrierStatus({
  assessment,
  breach,
}: {
  assessment?: SafariContainmentAssessment;
  breach?: SafariExposedBreach;
}) {
  const status = assessment?.status ?? 'none';
  return (
    <p className="park-safari__barrier-status" data-status={status} role="status">
      <strong>{containmentLabels[status]}</strong>
      {status === 'exposed' && breach && (
        <span>
          {breach.reason === 'protected' ? '관람 동선으로 이어져요.' : '파크 바깥으로 이어져요.'}
        </span>
      )}
    </p>
  );
}

export function SafariRotateButton({
  disabled,
  onClick,
}: {
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className="park-safari__secondary park-safari__rotate"
      type="button"
      disabled={disabled}
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20 7v5h-5M20 12a8 8 0 1 0-2.3 5.7" />
      </svg>
      회전
    </button>
  );
}

export default function SafariBarrierPanel({
  ready,
  disabled,
  selected,
  segment,
  onRotate,
  onSurround,
  onSetFence,
  onSetGate,
  onToggleGate,
  onRemove,
}: SafariBarrierPanelProps) {
  return (
    <section className="park-safari__barrier" aria-label="2차 차단선 설정">
      {!selected && (
        <>
          <button
            className="park-safari__secondary"
            type="button"
            disabled={!ready || disabled}
            onClick={onSurround}
          >
            둘러 설치
          </button>
          <p>
            {ready
              ? '지도에서 차단선을 놓을 곳이나 기존 차단선을 누르세요.'
              : '육식 우리를 먼저 지어주세요.'}
          </p>
        </>
      )}
      {selected && ready && (
        <div className="park-safari__barrier-controls">
          <SafariRotateButton disabled={disabled} onClick={onRotate} />
          <button
            className="park-safari__secondary"
            type="button"
            disabled={disabled}
            aria-pressed={segment?.kind === 'fence'}
            onClick={onSetFence}
          >
            철망
          </button>
          <button
            className="park-safari__secondary"
            type="button"
            disabled={disabled}
            aria-pressed={segment?.kind === 'gate'}
            onClick={onSetGate}
          >
            차단문
          </button>
          {segment?.kind === 'gate' && (
            <button
              className="park-safari__secondary"
              type="button"
              disabled={disabled}
              onClick={onToggleGate}
            >
              {segment.open ? '문 잠그기' : '문 열기'}
            </button>
          )}
          {segment && (
            <button
              className="park-safari__secondary"
              type="button"
              disabled={disabled}
              onClick={onRemove}
            >
              제거
            </button>
          )}
        </div>
      )}
    </section>
  );
}
