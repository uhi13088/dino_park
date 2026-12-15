import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  type GreatFigureCareerTrack,
  type GreatFigurePointsResponse,
  GREAT_FIGURE_CAREER_GP_REWARDS,
  GREAT_FIGURE_GP_TRACK_LABELS,
  GREAT_FIGURE_WORK_POINTS,
} from '@dino-park/shared';
import { careerDetails, pointCareers, pointNumber } from './figurePointCareers';

const rewards = GREAT_FIGURE_CAREER_GP_REWARDS;
const careerActivities: Record<GreatFigureCareerTrack, Array<{ label: string; points: number }>> = {
  research: GREAT_FIGURE_WORK_POINTS.research.map(({ minimumLevel, points }) => ({
    label: `요구 연구소 Lv.${minimumLevel}부터`,
    points,
  })),
  construction: GREAT_FIGURE_WORK_POINTS.construction.map(({ minimumLevel, points }) => ({
    label: minimumLevel === 1 ? '유형별 첫 완공' : `새 강화 Lv.${minimumLevel}부터`,
    points,
  })),
  management: [
    {
      label: `첫 ${pointNumber.format(rewards.management.earlyVisitors)}명까지 유료 입장 ${rewards.management.visitorInterval}명마다`,
      points: rewards.management.visitorPoints,
    },
    { label: `이후 유료 입장 ${rewards.management.laterInterval}명마다`, points: 1 },
    { label: '테마 전시 첫 유료 관람', points: rewards.management.firstTheme },
  ],
  exploration: [
    { label: `완료 보고서 조사 ${rewards.exploration.secondsPerPoint / 60}분당`, points: 1 },
    ...rewards.exploration.firstSpotByStars.map((points, index) => ({
      label: `별 ${index + 1}개 장소 첫 보고서`,
      points,
    })),
  ],
  husbandry: [
    { label: '종별 첫 유효 급식', points: rewards.husbandry.firstFeed },
    { label: '종별 첫 유효 교감', points: rewards.husbandry.firstInteraction },
  ],
  medical: [{ label: '종별 첫 목표 스트레스 0 배치', points: rewards.medical.firstStressFree }],
  security: [
    { label: '2장 안전 점검 최초 완료', points: rewards.security.firstSafetyCheck },
    ...rewards.security.centerMilestones.map(({ minimumLevel, points }) => ({
      label: `보안센터 Lv.${minimumLevel}로 안전한 유료 관람`,
      points,
    })),
    { label: '위험 공룡 3종 안전 관람 최초 달성', points: rewards.security.firstThreeSafeSpecies },
    { label: '위험 공룡 종별 첫 안전 유료 관람', points: rewards.security.firstSafeSpecies },
  ],
  legacy: [
    { label: '프롤로그 최초 완료', points: rewards.legacy.prologue },
    { label: '본편 각 장 최초 완료', points: rewards.legacy.chapter },
    { label: '에필로그 최초 완료', points: rewards.legacy.epilogue },
    { label: '시즌 1·2 모두 완료', points: rewards.legacy.bothSeasons },
    { label: '후일담 각각 최초 완료', points: rewards.legacy.followup },
  ],
};

export default function FigurePointGuide({
  initialCareer,
  wallet,
  onNavigate,
}: {
  initialCareer?: GreatFigureCareerTrack;
  wallet?: GreatFigurePointsResponse;
  onNavigate: () => void;
}) {
  const [career, setCareer] = useState(initialCareer ?? 'research');
  const { description, href, action } = careerDetails[career];
  const unit = GREAT_FIGURE_GP_TRACK_LABELS[career];
  const balance = wallet?.balances[career];

  return (
    <div className="space-y-3 text-sm">
      <label className="flex items-center justify-between gap-2">
        계열별 지급 기준
        <select
          className="min-h-10 rounded-lg border border-gray-300 bg-white px-2"
          value={career}
          onChange={(event) => setCareer(event.target.value as GreatFigureCareerTrack)}
        >
          {pointCareers.map((track) => (
            <option key={track} value={track}>
              {GREAT_FIGURE_GP_TRACK_LABELS[track]}
            </option>
          ))}
        </select>
      </label>
      <section className="space-y-2 rounded-lg bg-purple-50 p-3" aria-label={unit}>
        {balance !== undefined && (
          <p className="font-semibold text-purple-900">
            보유 {pointNumber.format(balance)} {unit}
          </p>
        )}
        <p className="text-gray-700">{description}</p>
        <dl className="divide-y divide-purple-100">
          {careerActivities[career].map(({ label, points }) => (
            <div key={label} className="flex justify-between gap-3 py-1.5">
              <dt>{label}</dt>
              <dd className="shrink-0 font-semibold">+{pointNumber.format(points)}</dd>
            </div>
          ))}
        </dl>
        {career === 'security' && wallet?.securityProgress && (
          <p className="text-purple-900">
            {!wallet.securityProgress.checked ? '2장 안전 점검을 먼저 마치세요. ' : ''}새 위험 종의
            첫 안전 유료 관람 +{rewards.security.firstSafeSpecies}점 · 지금까지{' '}
            {wallet.securityProgress.safeSpecies}종
            {wallet.securityProgress.safeSpecies < 3
              ? ` · ${3 - wallet.securityProgress.safeSpecies}종 더 전시하면 추가 ${rewards.security.firstThreeSafeSpecies}점`
              : ''}
            {wallet.securityProgress.nextCenter
              ? ` · 다음 보안센터 실적 Lv.${wallet.securityProgress.nextCenter}`
              : ''}
          </p>
        )}
        {career === 'exploration' && (
          <p className="text-gray-700">
            완료한 보고서당 최소 {rewards.exploration.minimumPoints} GP를 받아요.
          </p>
        )}
        {career === 'management' && wallet?.nextVisitorRewardIn !== undefined && (
          <p className="text-purple-900">
            다음 입장 보상까지 {pointNumber.format(wallet.nextVisitorRewardIn)}명
          </p>
        )}
        <Link
          to={href}
          onClick={onNavigate}
          className="text-primary-700 inline-block font-medium underline"
        >
          {action}
        </Link>
      </section>
    </div>
  );
}
