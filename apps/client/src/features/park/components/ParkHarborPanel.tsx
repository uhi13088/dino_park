import { useEffect, useRef, useState } from 'react';
import { getBuildingById } from '@dino-park/game-data';
import {
  PARK_HARBOR,
  PARK_RESORT,
  type ParkHarborResponse,
  type ParkResortResponse,
} from '@dino-park/shared';
import { Button } from '@/components/ui';
import { buildingArtwork } from '@/game/parkArtwork';
import { ParkIcon } from './ParkHud';
import ParkResortStatus from './ParkResortStatus';
import './ParkHarborPanel.css';

const resources = [
  ['gold', '골드'],
  ['wood', '목재'],
  ['stone', '석재'],
  ['metal', '금속'],
] as const;
const resortType = getBuildingById(PARK_RESORT.buildingTypeId);

function timeLabel(seconds: number) {
  if (seconds >= 3600) {
    const totalMinutes = Math.ceil(seconds / 60);
    const minutes = totalMinutes % 60;
    return `${Math.floor(totalMinutes / 60)}시간${minutes ? ` ${minutes}분` : ''}`;
  }
  if (seconds >= 60) {
    const remainder = seconds % 60;
    return `${Math.floor(seconds / 60)}분${remainder ? ` ${remainder}초` : ''}`;
  }
  return `${seconds}초`;
}

interface Props {
  harbor: ParkHarborResponse;
  resort?: ParkResortResponse;
  resortBuildIssue?: string;
  onBuildResort?: () => void;
  onShowResort?: (id: string) => void;
  busy: boolean;
  onUpgrade: (targetLevel: 2 | 3) => Promise<unknown>;
  onBack: () => void;
  onClose: () => void;
}

export default function ParkHarborPanel({
  harbor,
  resort,
  resortBuildIssue,
  onBuildResort,
  onShowResort,
  busy,
  onUpgrade,
  onBack,
  onClose,
}: Props) {
  const { level, shipSize, shipCount, seatsPerShip, roundTripSeconds, upgrade } = harbor;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const pending = useRef(false);
  const [error, setError] = useState<string>();
  const [now, setNow] = useState(Date.now);
  const completesAt = upgrade?.completesAt;
  const secondsLeft = completesAt
    ? Math.max(0, Math.ceil((Date.parse(completesAt) - now) / 1000))
    : 0;
  const shipName = shipSize === 'large' ? '대형 여객선' : '소형 여객선';
  const nextFleet = upgrade ? PARK_HARBOR.levels[upgrade.targetLevel] : undefined;

  useEffect(() => titleRef.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    if (!completesAt) return;
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [completesAt]);

  const submitUpgrade = async () => {
    if (!upgrade || busy || completesAt || upgrade.unavailableReason || pending.current) return;
    pending.current = true;
    setError(undefined);
    try {
      await onUpgrade(upgrade.targetLevel);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : '강화를 시작하지 못했어요. 다시 시도해주세요.',
      );
    } finally {
      pending.current = false;
    }
  };

  return (
    <section className="park-harbor" aria-labelledby="park-harbor-title" aria-busy={busy}>
      <header className="park-panel-header">
        <button
          type="button"
          className="park-panel-close"
          aria-label="운영으로 돌아가기"
          onClick={onBack}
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
        <h2 id="park-harbor-title" ref={titleRef} tabIndex={-1}>
          초승달 만 선착장
        </h2>
        <button
          type="button"
          className="park-panel-close"
          aria-label="선착장 패널 닫기"
          onClick={onClose}
        >
          <ParkIcon name="close" />
        </button>
      </header>
      <div className="park-panel-body">
        <div className="park-harbor__fleet">
          <img
            src={
              shipSize === 'large'
                ? '/assets/environment/crescent-ferry-large.webp'
                : '/assets/environment/crescent-ferry.webp'
            }
            alt=""
          />
          <div>
            <h3>
              Lv.{level} · {shipName} {shipCount}척
            </h3>
            <p>
              한 척에 {seatsPerShip}명 · 왕복 {timeLabel(roundTripSeconds)}
            </p>
          </div>
        </div>
        {upgrade && nextFleet && (
          <div className="park-harbor__upgrade">
            <div className="park-harbor__upgrade-heading">
              <h3>
                Lv.{upgrade.targetLevel} ·{' '}
                {nextFleet.shipSize === 'large' ? '대형 여객선' : '소형 여객선'}{' '}
                {nextFleet.shipCount}척
              </h3>
              <strong>
                전체 {seatsPerShip * shipCount} → {nextFleet.seatsPerShip * nextFleet.shipCount}석
              </strong>
            </div>
            {completesAt ? (
              <p role="timer">
                {secondsLeft > 0 ? `강화 완료까지 ${timeLabel(secondsLeft)}` : '완공 확인 중'}
                {' · 기존 배편 운항 유지'}
              </p>
            ) : (
              <div className="park-harbor__quote">
                <div>
                  <p>
                    {resources
                      .flatMap(([resource, label]) => {
                        const amount = upgrade.costs[resource];
                        return amount ? [`${label} ${amount.toLocaleString('ko-KR')}`] : [];
                      })
                      .join(' · ')}
                    {' · '}
                    {timeLabel(upgrade.durationSeconds)}
                  </p>
                  {upgrade.unavailableReason && (
                    <p id="park-harbor-requirement">{upgrade.unavailableReason}</p>
                  )}
                </div>
                <Button
                  className="park-panel-action--primary"
                  size="sm"
                  disabled={busy || !!upgrade.unavailableReason}
                  aria-describedby={
                    upgrade.unavailableReason ? 'park-harbor-requirement' : undefined
                  }
                  onClick={() => void submitUpgrade()}
                >
                  {busy ? '요청 중…' : `Lv.${upgrade.targetLevel} 강화`}
                </Button>
              </div>
            )}
          </div>
        )}
        {error && (
          <p className="park-harbor__error" role="alert">
            {error}
          </p>
        )}
        {resort?.unlocked && resortType && (
          <section className="park-harbor__resort" aria-labelledby="park-harbor-resort-title">
            <img src={buildingArtwork(resortType.id, 1)} alt="" />
            <div>
              <h3 id="park-harbor-resort-title">소형 리조트</h3>
              <ParkResortStatus resort={resort} />
              {resort.status === 'available' && (
                <>
                  <p>
                    {resortType.unlockCondition.cost.gold.toLocaleString('ko-KR')}골드 · 목재{' '}
                    {resortType.unlockCondition.cost.materials?.wood} · 석재{' '}
                    {resortType.unlockCondition.cost.materials?.stone} ·{' '}
                    {timeLabel(resortType.constructionTime ?? 0)}
                  </p>
                  {resortBuildIssue && (
                    <p id="park-harbor-resort-requirement">{resortBuildIssue}</p>
                  )}
                  {onBuildResort && (
                    <Button
                      className="park-panel-action--primary"
                      size="sm"
                      onClick={onBuildResort}
                      disabled={!!resortBuildIssue || busy}
                      aria-describedby={
                        resortBuildIssue ? 'park-harbor-resort-requirement' : undefined
                      }
                    >
                      소형 리조트 짓기
                    </Button>
                  )}
                </>
              )}
              {resort.buildingId && onShowResort && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onShowResort(resort.buildingId!)}
                >
                  리조트 상세
                </Button>
              )}
            </div>
          </section>
        )}
      </div>
    </section>
  );
}
