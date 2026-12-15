import { CollectResults } from '../../exploration/components/CollectResults';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FIRST_EXPEDITION } from '@dino-park/game-data';
import type { ParkGrowthStage, ParkGuideMissionView } from '@dino-park/shared';
import { useParkGuide } from '@/api/queries/parkGuide';
import { Button } from '@/components/ui';
import { currentParkGrowthStage, parkGrowthHref } from '@/utils/parkGrowthNavigation';
import './ParkGuideMissions.css';

const resources = { gold: '골드', wood: '목재', stone: '석재', metal: '금속', feed: '사료' };
const missionLinks: Record<string, { to: string; label: string }> = {
  'first-iguanodon': { to: `/exploration?mission=${FIRST_EXPEDITION.id}`, label: '초원 정찰' },
  'first-triceratops': {
    to: '/exploration?mission=trike&hatch=triceratops',
    label: '알 조사·부화',
  },
  'first-stegosaurus': {
    to: '/exploration?mission=stego&hatch=stegosaurus',
    label: '알 조사·부화',
  },
  'safety-inspection': { to: '/exploration?tab=synthesis', label: '안전 점검 열기' },
  'first-hybrid-exhibit': { to: '/exploration?tab=synthesis', label: '첫 합성과 전시' },
  'marine-observation': { to: '/park?facility=habitat-marine-aquarium', label: '해양관 보기' },
};

function supplyLabel({ reward }: ParkGuideMissionView) {
  return reward.kind === 'gold'
    ? `${reward.amount.toLocaleString('ko-KR')}골드`
    : `${resources[reward.kind]} ${reward.amount}개`;
}

export default function ParkGuideMissions({
  stage,
  compact,
}: {
  stage?: ParkGrowthStage;
  compact?: boolean;
}) {
  const { guide, claim } = useParkGuide();
  const [notice, setNotice] = useState('');
  const missions = guide.data?.missions ?? [];
  const ready = missions.filter((mission) => mission.status === 'claimable');
  const available = ready.filter((mission) => !mission.storageBlocked);
  const incomplete = missions.filter((mission) => mission.status === 'incomplete');
  const current =
    available.find((mission) => mission.level === stage) ??
    available.find((mission) => mission.level + 1 === stage) ??
    incomplete.find((mission) => mission.level === stage) ??
    available[0] ??
    incomplete[0] ??
    ready[0];

  function row(mission: ParkGuideMissionView) {
    const { id, level, status, title, action, nextUse, storageBlocked } = mission;
    const reward = supplyLabel(mission);
    const fromEarlierStage = stage !== undefined && level + 1 < stage;
    const link =
      id.startsWith('growth-') && stage !== level
        ? { to: parkGrowthHref(currentParkGrowthStage(level)), label: `Lv.${level} 성장 목표` }
        : missionLinks[id];
    return (
      <div className="park-guide__mission" key={id} role="group" aria-label={title}>
        <div className="park-guide__headline">
          <strong>
            Lv.{level} {title}
          </strong>
          <span>{reward}</span>
        </div>
        {(status === 'incomplete' || status === 'locked') && <p>{action}</p>}
        {mission.progressLabel && <p>{mission.progressLabel}</p>}
        {status === 'claimable' && (
          <p>{fromEarlierStage ? '이전에 완료한 미션의 보급이에요.' : nextUse}</p>
        )}
        {status === 'incomplete' && link && (
          <div className="park-guide__actions">
            {id === 'marine-observation' && (
              <Link to="/research?technology=care-marine&level=1">해양 생물 사육 연구</Link>
            )}
            <Link to={link.to}>{link.label}</Link>
          </div>
        )}
        {status === 'claimable' && (
          <>
            {storageBlocked && (
              <p>
                {mission.reward.kind === 'gold' ? '금고' : '보관함'}에{' '}
                {mission.missingRoom
                  ? mission.missingRoom.toLocaleString('ko-KR') +
                    (mission.reward.kind === 'gold' ? '골드' : '개') +
                    '만큼 더 '
                  : reward + '를 받을 자리를 '}
                비워주세요. 보급은 남아 있어요.
              </p>
            )}
            <Button
              type="button"
              size="sm"
              aria-label={`${title} 보급 받기`}
              disabled={claim.isPending || storageBlocked}
              onClick={() => {
                setNotice('');
                claim.mutate(id, {
                  onSuccess: () =>
                    setNotice(
                      fromEarlierStage ? `${reward} 수령 완료.` : `${reward} 수령 완료. ${nextUse}`,
                    ),
                });
              }}
            >
              보급 받기
            </Button>
          </>
        )}
        {status === 'locked' && <small>진행 전</small>}
        {status === 'claimed' && <small>수령 완료</small>}
      </div>
    );
  }

  if (!guide.data && !guide.error) return null;
  return (
    <section className="park-guide" aria-label="가이드 미션">
      <h3>가이드 미션</h3>
      <CollectResults
        path="/parks/me/growth/guide/collect"
        ids={ready.map((m) => m.id)}
        label="보급"
      />
      {guide.isError && (
        <p role="alert">
          미션을 불러오지 못했어요.{' '}
          <button type="button" onClick={() => void guide.refetch()}>
            다시 확인
          </button>
        </p>
      )}
      {current &&
        (compact && current.status === 'incomplete' ? (
          <details>
            <summary>
              {current.title} · {supplyLabel(current)}
            </summary>
            {row(current)}
          </details>
        ) : (
          row(current)
        ))}
      {notice && <p role="status">{notice}</p>}
      {claim.error && <p role="alert">{claim.error.message}</p>}
      {missions.length > Number(!!current) && (
        <details>
          <summary>
            {missions.every(({ status }) => status === 'claimed')
              ? '완료한 미션 보기'
              : '미션 목록'}
            {ready.length > 0 && ` · 미수령 보급 ${ready.length}건`}
          </summary>
          {missions.filter(({ id }) => id !== current?.id).map(row)}
        </details>
      )}
    </section>
  );
}
