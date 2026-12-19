import { reports, CollectResults, ReportPreference } from './CollectResults';
import { scoutPreparationGold } from '@dino-park/shared';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  getDinosaurById,
  getFreeSurveySpot,
  getScoutSpot,
  getParkMidgameGrowth,
  getScoutFuelCost,
  getTechnology,
  RESEARCH_LAB_ID,
  SCOUT_MISSIONS,
  SCOUT_REGIONS,
} from '@dino-park/game-data';
import {
  leaderDiscountedAmount,
  MATERIAL_QUALITY_LABELS,
  RESEARCH_MATERIAL_LABELS,
  scoutTravelSeconds,
  type ParkScout,
  type ParkRecoveryLoanPurchase,
  type ScoutExpeditionState,
  type ScoutMission,
  type ScoutReport,
  type ScoutReward,
} from '@dino-park/shared';
import {
  type ScoutAction,
  useScoutAction,
  useScoutExpedition,
} from '@/api/queries/scoutExpedition';
import { useParkRecovery } from '@/api/queries/parkRecovery';
import { Button } from '@/components/ui';
import { parseParkGrowthStage } from '@/utils/parkGrowthNavigation';
import { discoveryMission, speciesName, percent } from '../discovery';
import { formatTime } from '../scoutTime';
import { DiscoveryPanel, DiscoverySearch } from './DiscoveryPanel';
import ScoutTerrain, { regionPositions, spotPositions } from './ScoutTerrain';

type Selection = { regionId: string; spotId?: string; missionId?: string };
type MapContext = {
  requestedMission?: string | null;
  requestedSpot?: string | null;
  requestedCandidate?: string | null;
  stage?: string | null;
  canSynthesize?: boolean;
  canRepeat?: boolean;
  showHatching?: boolean;
  growthReturnPath?: string;
  returnChapter?: string | null;
  storyReturnPath?: string;
  returnToHybridNotebook?: boolean;
};

const firstObjectives = [
  'first-iguanodon-v1',
  'trike',
  'stego',
  'dna1',
  'dna2',
  'culture',
  'catalyst',
];
const missionById = new Map<string, ScoutMission>(
  SCOUT_MISSIONS.map((mission) => [mission.id, mission]),
);
const materialNumber = new Intl.NumberFormat('ko-KR');

function locateMission(missionId?: string | null) {
  if (!missionId) return undefined;
  const id = missionById.has(missionId)
    ? missionId
    : SCOUT_MISSIONS.find((mission) => mission.legacyMissionId === missionId)?.id;
  if (!id) return undefined;
  for (const region of SCOUT_REGIONS) {
    const spot = region.spots.find((item) => item.missionIds.includes(id));
    if (spot) return { regionId: region.id, spotId: spot.id, missionId: id };
  }
  return undefined;
}

function locateAssignment(assignment?: ParkScout['assignment']) {
  if (!assignment) return undefined;
  const region = SCOUT_REGIONS.find(({ spots }) =>
    spots.some(({ id }) => id === assignment.spotId),
  );
  return region
    ? { regionId: region.id, spotId: assignment.spotId, missionId: assignment.missionId }
    : undefined;
}

function rewardLabel(reward: ScoutReward) {
  if (reward.type === 'egg')
    return `${getDinosaurById(reward.speciesId)?.nameKo ?? reward.speciesId} 알 1개`;
  if (reward.type === 'report') return reward.title;
  return reward.items
    .map(
      ({ material, quality, amount }) =>
        `${MATERIAL_QUALITY_LABELS[quality]} ${RESEARCH_MATERIAL_LABELS[material]} ${amount}개`,
    )
    .join(' · ');
}

function gateLabel(gate: ScoutMission['gate']) {
  if (!gate) return '';
  return [
    gate.platform && '첫 관람대 완공',
    gate.iguanodon && '이구아노돈 부화 수령',
    gate.safety && '2장 안전 목표 완료',
    gate.parkLevel && `파크 Lv.${gate.parkLevel}`,
    gate.labLevel && `DNA 연구소 Lv.${gate.labLevel}`,
    gate.claimed?.map((id) => `${missionById.get(id)?.title ?? id} 보상 수령`).join(' · '),
    gate.registered && `${getDinosaurById(gate.registered)?.nameKo ?? gate.registered} 도감 등록`,
    gate.responseLevel && `탐험 대응 Lv.${gate.responseLevel}`,
    gate.afterExhibitionToRepeat && '재파견은 첫 스테고케라톱스 전시 후',
  ]
    .filter(Boolean)
    .join(' · ');
}

function mapMarker(state: 'locked' | 'ready' | 'busy' | 'completed' | 'survey') {
  if (state === 'locked') return <path d="M5 9h10v7H5zM7 9V7a3 3 0 0 1 6 0v2" />;
  if (state === 'busy') return <path d="M10 4v6l3 2M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z" />;
  if (state === 'completed') return <path d="m5 10 3 3 7-7" />;
  return <path d="M10 2 16 8l-6 10L4 8Zm-6 6h12M10 2v16" />;
}

function reportTitle(report: Pick<ScoutReport, 'missionId' | 'spotId' | 'discovery'>) {
  if (report.missionId === 'leo:conditional') return '목표 알 회수 여부에 따라 한 곳으로 출발';
  if (!report.discovery) return missionById.get(report.missionId)?.title ?? '원정';
  const target = report.discovery.focusSpeciesId;
  return `${getScoutSpot(report.spotId)?.name ?? ''} · ${target ? speciesName(target) + ' 집중 추적' : '자유 조사'}`;
}

function DiscoveryRecord({
  report,
}: {
  report: Pick<ScoutReport, 'missionId' | 'spotId' | 'discovery'>;
}) {
  const snapshot = report.discovery;
  if (!snapshot) return <small className="scout-roster__mission">{reportTitle(report)}</small>;
  return (
    <details className="scout-roster__mission scout-brief__conditions">
      <summary>{reportTitle(report)}</summary>
      <p>결제 시 확정된 발견 확률</p>
      {snapshot.candidates
        .filter((c) => c.basisPoints > 0)
        .map((c) => (
          <p key={c.speciesId}>
            {speciesName(c.speciesId)} · {percent(c.basisPoints)}
          </p>
        ))}
    </details>
  );
}

function ScoutRoster({
  state,
  now,
  busy,
  onAction,
}: {
  state: ScoutExpeditionState;
  now: number;
  busy: boolean;
  onAction: (action: ScoutAction) => void;
}) {
  return (
    <section className="scout-roster" id="scout-roster" tabIndex={-1} aria-label="탐험가 목록">
      {state.scouts.map((scout) => {
        const report = scout.assignment;
        const training = scout.training;
        const trainingSeconds = training?.endsAt
          ? Math.max(0, Math.ceil((Date.parse(training.endsAt) - now) / 1000))
          : 0;
        const seconds = report
          ? Math.max(0, Math.ceil((Date.parse(report.readyAt) - now) / 1000))
          : 0;
        return (
          <div key={scout.id} className="scout-roster__row">
            <div>
              <strong>{scout.name}</strong>
              <small>
                탐색력 Lv.{scout.searchLevel} · 기동 Lv.{scout.mobilityLevel} · 대응 Lv.
                {scout.responseLevel}
              </small>
            </div>
            {training?.endsAt ? (
              <span className="scout-roster__status">
                Lv.{training.targetLevel} 훈련 ·{' '}
                {trainingSeconds ? formatTime(trainingSeconds) : '완료 확인 중'}
              </span>
            ) : !report ? (
              <span className="scout-roster__status">
                {state.hybridSurvey?.scoutId === scout.id ? '연속 조사' : '대기 중'}
              </span>
            ) : seconds > 0 ? (
              <span
                className="scout-roster__status"
                aria-label={`${scout.name} 귀환까지 ${formatTime(seconds)}`}
              >
                귀환 {formatTime(seconds)}
              </span>
            ) : (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => onAction({ kind: 'claim', id: report.id })}
              >
                보고서 수령
              </Button>
            )}
            {report && <DiscoveryRecord report={report} />}
            {training && !training.endsAt && (
              <details className="scout-roster__mission scout-brief__conditions">
                <summary>
                  탐색력 훈련 · Lv.{scout.searchLevel} → Lv.{training.targetLevel}
                </summary>
                <p>이 탐험가가 더 많은 종을 찾을 수 있어요.</p>
                <p>
                  DNA 연구소 Lv.{training.labLevel} · {materialNumber.format(training.gold)}골드 ·{' '}
                  {formatTime(training.seconds)}
                </p>
                {(training.blockedReason || state.gold < training.gold) && (
                  <p className="scout-brief__note">
                    {training.blockedReason || '골드가 부족해요.'}
                  </p>
                )}
                <Button
                  size="sm"
                  disabled={
                    busy || !!report || !!training.blockedReason || state.gold < training.gold
                  }
                  onClick={() =>
                    onAction({
                      kind: 'train',
                      request: { scoutId: scout.id, targetLevel: training.targetLevel },
                    })
                  }
                >
                  {scout.name} 훈련 시작
                </Button>
              </details>
            )}
            {state.hybridSurvey?.scoutId === scout.id && (
              <Link className="scout-roster__mission" to="/research/hybrids">
                합성 재료 연속 조사 · {state.hybridSurvey.started}/{state.hybridSurvey.total}회 ·
                관리 및 일괄 수령
              </Link>
            )}
            {scout.reservation && (
              <div className="scout-roster__mission">
                다음 파견 예약 · <DiscoveryRecord report={scout.reservation} />
              </div>
            )}
            {scout.readyReports?.map((ready) => {
              const title = reportTitle(ready);
              return (
                <div key={ready.id} className="scout-roster__ready-report">
                  <DiscoveryRecord report={ready} />
                  <Button
                    size="sm"
                    disabled={busy}
                    aria-label={`${title} 보고서 수령`}
                    onClick={() => onAction({ kind: 'claim', id: ready.id })}
                  >
                    보고서 수령
                  </Button>
                </div>
              );
            })}
          </div>
        );
      })}
      {state.hireDiamondCost !== null && (
        <div className="scout-roster__row scout-roster__hire">
          <span>
            {state.hireDiamondCost
              ? `다이아 ${materialNumber.format(state.hireDiamondCost)}`
              : '무료'}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !!state.hireBlockedReason || state.diamond < state.hireDiamondCost}
            onClick={() => onAction({ kind: 'hire', request: { slot: state.scouts.length + 1 } })}
          >
            탐험가 고용
          </Button>
          {state.hireBlockedReason && (
            <small className="scout-roster__mission">{state.hireBlockedReason}</small>
          )}
        </div>
      )}
    </section>
  );
}

function ScoutBoard({
  state,
  refreshedAt,
  requestedMission,
  requestedSpot,
  requestedCandidate,
  stage,
  canSynthesize,
  canRepeat,
  showHatching,
  growthReturnPath,
  returnChapter,
  storyReturnPath,
  returnToHybridNotebook,
  recoveryPurchases,
  recoveryActive,
  busy,
  onAction,
}: MapContext & {
  state: ScoutExpeditionState;
  refreshedAt: number;
  recoveryPurchases?: ParkRecoveryLoanPurchase[];
  recoveryActive: boolean;
  busy: boolean;
  onAction: (action: ScoutAction) => void;
}) {
  const [goal, changeGoal] = useState(0);
  const [selection, setSelection] = useState<Selection>();
  const [showWorld, setShowWorld] = useState(false);
  const brief = useRef<HTMLElement>(null);
  const mapToggle = useRef<HTMLButtonElement>(null);
  const [chosenScoutId, setChosenScoutId] = useState<string>();
  const [clock, setClock] = useState(Date.now);
  const assignments = state.scouts.flatMap(({ assignment }) => assignment ?? []);
  const hasAssignment =
    assignments.length > 0 || state.scouts.some(({ training }) => !!training?.endsAt);
  useEffect(() => {
    if (!hasAssignment) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasAssignment]);
  const now = Date.parse(state.serverNow) + Math.max(0, clock - refreshedAt);
  const isUnlocked = (id: string) => !!state.missions[id] && !state.missions[id].blockedReason;
  const exactSpot =
    requestedSpot && requestedMission
      ? SCOUT_REGIONS.find(({ spots }) =>
          spots.some(
            ({ id, missionIds }) =>
              id === requestedSpot &&
              (missionIds.includes(requestedMission) ||
                (requestedMission === discoveryMission(id) && !!getFreeSurveySpot(id))),
          ),
        )
      : undefined;
  const focus =
    selection ??
    (exactSpot && requestedSpot && requestedMission
      ? { regionId: exactSpot.id, spotId: requestedSpot, missionId: requestedMission }
      : undefined) ??
    locateMission(requestedMission) ??
    locateAssignment(assignments[0]) ??
    locateMission(firstObjectives.find(isUnlocked));
  const region = SCOUT_REGIONS.find(({ id }) => id === focus?.regionId) ?? SCOUT_REGIONS[0];
  const spot = region.spots.find(({ id }) => id === focus?.spotId) ?? region.spots[0];
  const survey = getFreeSurveySpot(spot.id);
  const free = !!survey && focus?.missionId === discoveryMission(spot.id);
  useEffect(() => {
    if (brief.current) brief.current.scrollTop = 0;
  }, [spot.id, free, state.lastReport?.id]);
  const missions = spot.missionIds
    .map((id) => missionById.get(id))
    .filter((mission) => mission !== undefined);
  const mission =
    missions.find(({ id }) => focus?.missionId === id) ??
    missions.find(({ id }) => isUnlocked(id)) ??
    missions[0];
  const notes = state.fieldNotes;
  const choices = notes?.compare
    ? [...missionById.values()]
        .filter(
          (item) =>
            isUnlocked(item.id) &&
            locateMission(item.id) &&
            (goal === 1
              ? item.reward.type === 'egg'
              : goal === 2
                ? item.reward.type === 'materials'
                : goal === 3
                  ? item.seconds <= 3600
                  : true),
        )
        .sort((a, b) => a.seconds - b.seconds || a.gold - b.gold)
        .slice(0, notes.compare)
    : [];
  const readyScouts = state.scouts.filter(
    (scout) =>
      !scout.assignment && !scout.training?.endsAt && scout.id !== state.hybridSurvey?.scoutId,
  );
  const reservableScouts = recoveryActive
    ? []
    : state.scouts.filter(
        ({ id, assignment, reservation }) =>
          id !== state.hybridSurvey?.scoutId &&
          assignment &&
          !reservation &&
          Date.parse(assignment.readyAt) > now,
      );
  const requiredResponse = mission?.gate?.responseLevel ?? 1;
  const eligibleScouts = [...readyScouts, ...reservableScouts].filter(
    ({ responseLevel }) => responseLevel >= requiredResponse,
  );
  const scout: ParkScout | undefined =
    eligibleScouts.find(({ id }) => id === chosenScoutId) ?? eligibleScouts[0];
  const quotedGold = mission
    ? scoutPreparationGold(mission.gold, scout?.transferFrom, region.id)
    : 0;
  const reason =
    mission &&
    (state.missions[mission.id]?.blockedReason ||
      (!state.missions[mission.id] && '목표 정보를 불러오지 못했어요.'));
  const fuelCost = free ? survey.fuel : mission ? getScoutFuelCost(spot.id, mission.id) : 0;
  const afterAssignmentId = scout?.assignment?.id;
  const missionBankPayment = mission
    ? (recoveryPurchases?.find(
        ({ kind, id, gold, spotId }) =>
          kind === 'dispatch' &&
          id === mission.id &&
          gold === mission.gold &&
          (!spotId || spotId === spot.id),
      )?.coveredGold ?? 0)
    : 0;
  const canPayGold =
    !!mission && state.gold + (afterAssignmentId ? 0 : missionBankPayment) >= quotedGold;
  const canPay = canPayGold && (!fuelCost || state.fuel >= fuelCost);
  const leaderTimeReduction = mission
    ? (state.missions[mission.id]?.leaderDurationReductionPercent ?? 0)
    : 0;
  const repeatTerms = mission && state.missions[mission.id]?.repeatTerms;
  const reward = repeatTerms?.reward ?? mission?.reward;
  const travelTime = mission
    ? scoutTravelSeconds(repeatTerms?.seconds ?? mission.seconds, scout?.mobilityLevel ?? 1)
    : 0;
  const supportPercent = state.supportBySpot?.[spot.id] ?? 0;
  const quotedTravelTime = Math.ceil(
    (leaderDiscountedAmount(travelTime, leaderTimeReduction) *
      (10000 - Math.round(supportPercent * 100))) /
      10000,
  );
  const { firstHero, research, ...otherConditions } = mission?.gate ?? {};
  const conditions = gateLabel(otherConditions);
  const growthStage = parseParkGrowthStage(stage ?? null);
  const selectedMissionId = free ? discoveryMission(spot.id) : mission?.id;
  const researchParams = new URLSearchParams(
    selectedMissionId ? { mission: selectedMissionId, spot: spot.id } : {},
  );
  if (free && requestedCandidate && requestedSpot === spot.id)
    researchParams.set('candidate', requestedCandidate);
  if (growthStage !== undefined) researchParams.set('stage', String(growthStage));
  if (growthReturnPath) researchParams.set('from', 'growth');
  if (returnToHybridNotebook) researchParams.set('returnTo', 'hybrid-notebook');
  if (returnChapter) researchParams.set('returnChapter', returnChapter);
  const researchPath = (params?: Record<string, string>) => {
    const path = new URLSearchParams(researchParams);
    if (params) for (const [key, value] of Object.entries(params)) path.set(key, value);
    const query = path.toString();
    return query ? `/research?${query}` : '/research';
  };
  const blocker = mission && state.missions[mission.id]?.blocker;
  const gateAction =
    blocker?.kind === 'research'
      ? {
          to: researchPath({ technology: blocker.technologyId, level: String(blocker.level) }),
          label: `${getTechnology(blocker.technologyId)?.name ?? '필요 연구'} 보기`,
        }
      : blocker?.kind === 'lab'
        ? {
            to: researchPath({ facility: RESEARCH_LAB_ID, level: String(blocker.level) }),
            label: `연구소 Lv.${blocker.level} 준비`,
          }
        : blocker?.kind === 'park'
          ? { to: '/park?panel=growth', label: '성장 목표 보기' }
          : null;
  const lastReport = state.lastReport;
  const midgame = growthStage === undefined ? undefined : getParkMidgameGrowth(growthStage);
  const growthReport =
    !!growthReturnPath &&
    !!lastReport &&
    !!requestedMission &&
    (lastReport.missionId === requestedMission ||
      missionById.get(lastReport.missionId)?.legacyMissionId === requestedMission) &&
    (!midgame ||
      midgame.goals.some(({ alternatives }) =>
        alternatives.some(
          (condition) =>
            condition.kind === 'dispatch' && condition.missionId === lastReport.missionId,
        ),
      ));
  const chooseRegion = (regionId: string) => {
    const firstSpot = SCOUT_REGIONS.find((r) => r.id === regionId)?.spots[0];
    setSelection(
      free && firstSpot && getFreeSurveySpot(firstSpot.id)
        ? { regionId, spotId: firstSpot.id, missionId: discoveryMission(firstSpot.id) }
        : { regionId },
    );
  };
  const openRegion = (regionId: string) => {
    if (regionId !== region.id) chooseRegion(regionId);
    setShowWorld(false);
    mapToggle.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <div className={showWorld ? 'scout-board scout-board--atlas' : 'scout-board'}>
        <section
          className={showWorld ? 'scout-map scout-map--atlas' : 'scout-map'}
          aria-label={showWorld ? '전체 지도' : `${region.name} 탐험 지도`}
        >
          <ScoutTerrain regionId={showWorld ? 'overworld' : region.id} />
          <div className="scout-map__bar">
            <div className="scout-map__navigation">
              <button
                ref={mapToggle}
                type="button"
                className="scout-map__view"
                aria-expanded={showWorld}
                aria-controls="scout-map-pins"
                onClick={() => setShowWorld((show) => !show)}
              >
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  aria-hidden="true"
                >
                  <circle cx="10" cy="10" r="7" />
                  <path d="M3 10h14M10 3c-4 4-4 10 0 14 4-4 4-10 0-14Z" />
                </svg>
                {showWorld ? '지역 지도' : '전체 지도'}
              </button>
              {!showWorld && (
                <select
                  aria-label="탐험 지역"
                  value={region.id}
                  onChange={(event) => chooseRegion(event.target.value)}
                >
                  <optgroup label="공룡 발견">
                    {SCOUT_REGIONS.filter(({ type }) => type === 'discovery').map(
                      ({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ),
                    )}
                  </optgroup>
                  <optgroup label="재료 조사">
                    {SCOUT_REGIONS.filter(({ type }) => type === 'material').map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              )}
            </div>
            <div className="scout-map__balance">
              <span aria-label={`${materialNumber.format(state.gold)}골드`}>
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  aria-hidden="true"
                >
                  <circle cx="10" cy="10" r="7" />
                  <path d="M8 12.5h3a1.2 1.2 0 1 0 0-2.4H9a1.2 1.2 0 1 1 0-2.4h3M10 6v8" />
                </svg>
                {materialNumber.format(state.gold)}
              </span>
              {fuelCost > 0 && selectedMissionId && (
                <Link
                  className="scout-map__fuel"
                  to={`/park?${new URLSearchParams({
                    panel: 'resources',
                    tab: 'fuel',
                    mission: selectedMissionId,
                    spot: spot.id,
                  })}`}
                  aria-label={`연료 ${state.fuel}/${state.fuelMax} · 보급소 열기`}
                >
                  <svg
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    aria-hidden="true"
                  >
                    <path d="M5 5h8v11H5zM7 3h4M7 8l4 4m0-4-4 4m6-6 2-1v6l-2 2" />
                  </svg>
                  {state.fuel}/{state.fuelMax}
                </Link>
              )}
            </div>
          </div>
          {showWorld ? (
            <div
              id="scout-map-pins"
              className="scout-map__pinfield scout-map__pinfield--world"
              role="group"
              aria-label="탐험 지역 지도"
            >
              {SCOUT_REGIONS.map((item) => {
                const [left, top] = regionPositions[item.id];
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="scout-map__spot scout-map__region"
                    style={{ left: `${left}%`, top: `${top}%` }}
                    aria-current={item.id === region.id ? 'location' : undefined}
                    onClick={() => openRegion(item.id)}
                  >
                    <span className="scout-map__marker">
                      <svg
                        viewBox="0 0 20 20"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        aria-hidden="true"
                      >
                        {item.type === 'discovery' ? (
                          <path d="M15 8c0 3-5 8-5 8s-5-5-5-8a5 5 0 0 1 10 0Zm-3 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z" />
                        ) : (
                          <path d="m10 3 6 4v6l-6 4-6-4V7Zm0 5v9m-6-10 6 3 6-3" />
                        )}
                      </svg>
                    </span>
                    <span className="scout-map__spot-label">
                      <span className="scout-map__spot-name">{item.name}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div
              id="scout-map-pins"
              className="scout-map__pinfield"
              role="group"
              aria-label={`${region.name} 스팟`}
            >
              {region.spots.map((item, index) => {
                const [left, top] = spotPositions[index];
                const status = assignments.some(({ spotId }) => spotId === item.id)
                  ? 'busy'
                  : free
                    ? 'survey'
                    : item.missionIds.some(isUnlocked)
                      ? 'ready'
                      : lastReport?.spotId === item.id
                        ? 'completed'
                        : 'locked';
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="scout-map__spot"
                    data-state={status}
                    style={{ left: `${left}%`, top: `${top}%` }}
                    aria-pressed={item.id === spot.id}
                    aria-label={`${item.name}, 별 ${item.stars}개${status === 'locked' ? ', 잠김' : ''}`}
                    onClick={() =>
                      setSelection({
                        regionId: region.id,
                        spotId: item.id,
                        missionId: free ? discoveryMission(item.id) : undefined,
                      })
                    }
                  >
                    <span className="scout-map__marker">
                      <svg
                        viewBox="0 0 20 20"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.55"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        {mapMarker(status)}
                      </svg>
                    </span>
                    <span className="scout-map__spot-label">
                      <span className="scout-map__spot-name">{item.name}</span>
                      <span className="scout-map__spot-score" aria-hidden="true">
                        ★{item.stars}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          <nav className="scout-map__links" aria-label="탐험 이동">
            <Link to="/park" aria-label="파크로">
              파크
            </Link>
            <Link to={researchPath()}>연구</Link>
            {showHatching && <a href="#expedition-hatching">부화</a>}
            {canSynthesize && <Link to="/exploration?tab=synthesis">첫 합성</Link>}
            {canRepeat && <Link to="/exploration?tab=repeat">반복 합성</Link>}
            {growthReturnPath && (
              <Link to={growthReturnPath} aria-label="성장 목표로 돌아가기">
                성장 목표
              </Link>
            )}
            {storyReturnPath && <Link to={storyReturnPath}>스토리</Link>}
            {new URLSearchParams(window.location.search).get('resume') === 'experiment' && (
              <Link to="/research/hybrids?resume=experiment">실험으로 돌아가기</Link>
            )}
            {returnToHybridNotebook && <Link to="/research/hybrids?tab=notes">연구 노트</Link>}
          </nav>
        </section>
        {!showWorld && (
          <section ref={brief} className="scout-brief" aria-labelledby="scout-spot-title">
            {!free && mission && state.repeatedMaterials?.includes(mission.id) && (
              <ReportPreference key={mission.id} mission={mission.id} />
            )}
            {lastReport && (
              <p className="scout-brief__report" role="status">
                <strong>귀환 보고서</strong> ·{' '}
                {lastReport.discovery && reportTitle(lastReport) + ' · '}
                {rewardLabel(lastReport.reward)}
                {lastReport.reward.type === 'egg' && (
                  <>
                    {' '}
                    · <a href="#expedition-hatching">부화 확인</a>
                    {lastReport.discovery && (
                      <>
                        {' '}
                        ·{' '}
                        <Link
                          to={
                            '/dinosaur?species=' + encodeURIComponent(lastReport.reward.speciesId)
                          }
                        >
                          도감
                        </Link>
                      </>
                    )}
                  </>
                )}
                {growthReport && ' · 성장 목표 반영'}
              </p>
            )}
            <div className="scout-brief__details">
              <header className="scout-brief__location">
                <h2 id="scout-spot-title">{spot.name}</h2>
                <span className="scout-brief__stars" aria-label={`난도 별 ${spot.stars}개`}>
                  {'★'.repeat(spot.stars)}
                </span>
              </header>
              {survey && (
                <div className="scout-mode" role="group" aria-label="조사 방식">
                  <button
                    type="button"
                    aria-pressed={!free}
                    onClick={() =>
                      setSelection({ regionId: region.id, spotId: spot.id, missionId: mission?.id })
                    }
                  >
                    지정 조사
                  </button>
                  <button
                    type="button"
                    aria-pressed={free}
                    onClick={() =>
                      setSelection({
                        regionId: region.id,
                        spotId: spot.id,
                        missionId: discoveryMission(spot.id),
                      })
                    }
                  >
                    자유 조사
                  </button>
                </div>
              )}
              {free ? (
                <DiscoveryPanel
                  key={spot.id}
                  survey={survey}
                  now={now}
                  state={state}
                  target={requestedSpot === spot.id ? requestedCandidate : null}
                  chosenScoutId={chosenScoutId}
                  chooseScout={setChosenScoutId}
                  preferredScout={readyScouts[0] ?? reservableScouts[0]}
                  canReserve={!recoveryActive}
                  busy={busy}
                  researchPath={researchPath}
                  onAction={onAction}
                />
              ) : (
                mission && (
                  <>
                    {missions.length > 1 && (
                      <label className="scout-brief__select">
                        조사 목표
                        <select
                          value={mission.id}
                          onChange={(event) =>
                            setSelection({
                              regionId: region.id,
                              spotId: spot.id,
                              missionId: event.target.value,
                            })
                          }
                        >
                          {missions.map((target) => (
                            <option key={target.id} value={target.id}>
                              {target.title}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <p className="scout-brief__reward">
                      {reward?.type === 'materials' && <span>기본 보상 · </span>}
                      {reward && rewardLabel(reward)}
                    </p>
                    <p className="scout-brief__meta">
                      {quotedGold < mission.gold && (
                        <>
                          <s>{materialNumber.format(mission.gold)}</s> →{' '}
                        </>
                      )}
                      {materialNumber.format(quotedGold)}골드
                      {quotedGold < mission.gold && ' · 레오 지역 이동 할인'}
                      {fuelCost > 0 && ` · 연료 ${fuelCost}`}
                      {' · '}
                      <strong>{formatTime(quotedTravelTime)}</strong>
                      {supportPercent > 0 && ` · 위인 −${supportPercent}%`}
                      {leaderTimeReduction > 0 && ` · 레오 파견 −${leaderTimeReduction}%`}
                    </p>
                    {state.growthHint && (
                      <p className="scout-brief__meta">
                        이번 성과 · {state.growthHint}
                        {state.cappedMissions?.includes(mission.id) && ' · 이 목표의 누계 2회 완료'}
                        {state.repeatTargets?.includes(mission.id) &&
                          ' · 직전 묶음과 다른 목표를 하나 포함하세요.'}
                      </p>
                    )}
                    {missionBankPayment > 0 && (
                      <p className="scout-brief__meta">
                        은행 결제 {materialNumber.format(missionBankPayment)}골드
                        {mission.gold > missionBankPayment &&
                          ` · 내 골드 ${materialNumber.format(mission.gold - missionBankPayment)}골드`}
                      </p>
                    )}
                    {reason && (
                      <p className="scout-brief__note" id="scout-dispatch-reason">
                        {reason}
                      </p>
                    )}
                    {!reason && !canPay && (
                      <p className="scout-brief__note" id="scout-dispatch-reason">
                        {!canPayGold ? '골드가 부족해요.' : '연료가 부족해요.'}
                      </p>
                    )}
                    <div className="scout-brief__actions">
                      {!reason && eligibleScouts.length > 1 && (
                        <select
                          aria-label="파견할 탐험가"
                          value={scout?.id ?? ''}
                          onChange={(event) => setChosenScoutId(event.target.value)}
                        >
                          {eligibleScouts.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                              {item.assignment && ' · 다음 파견'}
                            </option>
                          ))}
                        </select>
                      )}
                      {gateAction && reason ? (
                        <Link to={gateAction.to}>{gateAction.label}</Link>
                      ) : (
                        <Button
                          size="sm"
                          disabled={busy || !!reason || !canPay || !scout}
                          aria-describedby={reason || !canPay ? 'scout-dispatch-reason' : undefined}
                          onClick={() => {
                            if (!scout) return;
                            const request = {
                              scoutId: scout.id,
                              spotId: spot.id,
                              missionId: mission.id,
                            };
                            onAction(
                              afterAssignmentId
                                ? { kind: 'reserve', request: { ...request, afterAssignmentId } }
                                : { kind: 'dispatch', request },
                            );
                          }}
                        >
                          {afterAssignmentId ? '다음 파견 예약' : '탐험가 파견'}
                        </Button>
                      )}
                      {!reason && canPay && afterAssignmentId && (
                        <span className="scout-brief__meta">
                          준비비를 지금 내면 귀환 직후 출발해요.
                        </span>
                      )}
                      {!reason && canPay && !scout && (
                        <span className="scout-brief__meta">
                          {readyScouts.length > 0
                            ? `대응 Lv.${requiredResponse} 탐험가가 돌아오면 파견할 수 있어요.`
                            : '대기 중인 탐험가가 없어요.'}
                        </span>
                      )}
                    </div>
                    {(conditions || firstHero || research) && (
                      <details className="scout-brief__conditions" open={!!reason} key={mission.id}>
                        <summary>해금 조건</summary>
                        {firstHero && <p>공통 진행 · 첫 스테고케라톱스 수령</p>}
                        {conditions && <p>{conditions}</p>}
                        {research && (
                          <p>
                            {mission.reward.type === 'egg' ? '이 종의 연구' : '필요 연구'} ·{' '}
                            {research.name} Lv.{research.level}
                          </p>
                        )}
                      </details>
                    )}
                  </>
                )
              )}
            </div>
            {!free && notes && notes.compare > 0 && (
              <details className="discovery-search">
                <summary>단서 비교 · 짧은 조사 순</summary>
                {notes.goals > 0 && (
                  <select
                    aria-label="조사 목표"
                    value={goal}
                    onChange={(e) => changeGoal(Number(e.target.value))}
                  >
                    {['전체', '원종 알', '연구 재료', '기본 1시간 이내']
                      .slice(0, notes.goals + 1)
                      .map((title, i) => (
                        <option key={title} value={i}>
                          {title}
                        </option>
                      ))}
                  </select>
                )}
                {choices.length
                  ? choices.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelection(locateMission(item.id))}
                      >
                        {item.title} · 기본 {formatTime(item.seconds)} · {item.gold}골드
                      </button>
                    ))
                  : '현재 조건에 맞는 조사가 없어요.'}
              </details>
            )}
            {!free && mission && notes && notes.risk > 0 && (
              <details className="discovery-search">
                <summary>파견 전 점검</summary>
                <p>
                  대응력 Lv.{requiredResponse} 이상 · 배정 가능 {eligibleScouts.length}명
                </p>
                {notes.risk >= 2 && (
                  <p>
                    출발 후 잔액 {state.gold - quotedGold}골드 · 연료 {state.fuel - fuelCost}
                  </p>
                )}
                {notes.risk >= 3 && (
                  <p>
                    {state.cappedMissions?.includes(mission.id)
                      ? '이번 성장에서 반복 성과 한도에 도달했어요.'
                      : mission.gate?.once
                        ? '한 번만 조사할 수 있어요.'
                        : state.repeatedMaterials?.includes(mission.id)
                          ? '재조사 보상을 확인하세요.'
                          : '첫 보고서를 받을 수 있어요.'}
                  </p>
                )}
              </details>
            )}
            <DiscoverySearch growthReturnPath={growthReturnPath} />
            <ScoutRoster state={state} now={now} busy={busy} onAction={onAction} />
          </section>
        )}
      </div>
    </>
  );
}

export default function ScoutDispatchPanel(context: MapContext) {
  const query = useScoutExpedition();
  const { data: recovery } = useParkRecovery(true, false);
  const action = useScoutAction();
  const [error, setError] = useState<string | null>(null);
  // A timed refresh replaces the query data. Keep the latest claim visible until the next action.
  const state =
    query.data && action.data?.lastReport && !query.data.lastReport
      ? { ...query.data, lastReport: action.data.lastReport }
      : query.data;
  const send = (request: ScoutAction) => {
    setError(null);
    action.mutate(request, { onError: (cause) => setError(cause.message) });
  };
  return (
    <section aria-label="탐험가 파견">
      {state && (
        <CollectResults
          path="/explorations/scouts/collect"
          ids={reports(state)}
          label="재료 보고서"
        />
      )}
      {(error || query.error) && (
        <div className="first-expedition__error" role="alert">
          <p>{error ?? query.error?.message}</p>
          {query.error && <Button onClick={() => void query.refetch()}>다시 불러오기</Button>}
        </div>
      )}
      {state ? (
        <ScoutBoard
          key={`${context.requestedMission ?? 'map'}|${context.requestedSpot ?? ''}|${context.requestedCandidate ?? ''}`}
          state={state}
          refreshedAt={query.dataUpdatedAt}
          recoveryPurchases={recovery?.status === 'active' ? recovery.loan?.actions : undefined}
          recoveryActive={recovery?.status === 'active'}
          {...context}
          busy={action.isPending}
          onAction={send}
        />
      ) : (
        query.isPending && <p role="status">탐험 지도를 불러오고 있어요…</p>
      )}
    </section>
  );
}
