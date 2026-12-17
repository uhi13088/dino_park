import { useState, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  FREE_SURVEY_STAGES,
  FREE_SURVEY_TRACKING,
  getDinosaurById,
  type getFreeSurveySpot,
} from '@dino-park/game-data';
import type { ParkScout, ScoutExpeditionState } from '@dino-park/shared';
import { useDiscoveryEstimate, type ScoutAction } from '@/api/queries/scoutExpedition';
import { Button } from '@/components/ui';
import {
  discoveryLink,
  discoveryLocations,
  discoveryMission,
  percent,
  speciesName,
} from '../discovery';
import { formatTime } from '../scoutTime';

type Survey = NonNullable<ReturnType<typeof getFreeSurveySpot>>;
type DiscoveryProps = {
  survey: Survey;
  now: number;
  state: ScoutExpeditionState;
  preferredScout?: ParkScout;
  chosenScoutId?: string;
  chooseScout: (id: string) => void;
  target?: string | null;
  canReserve: boolean;
  busy: boolean;
  onAction: (action: ScoutAction) => void;
  researchPath: (params: Record<string, string>) => string;
};

// Keep the map in view when jumping inside the independently scrolling brief.
function jumpToRoster(event: MouseEvent<HTMLAnchorElement>) {
  const roster = document.getElementById('scout-roster');
  if (!roster) return;
  event.preventDefault();
  roster.scrollIntoView?.({ block: 'nearest' });
  roster.focus({ preventScroll: true });
}

function techName(tech: { name: string; level: number }) {
  return tech.level ? tech.name + ' Lv.' + tech.level : '기본 조사';
}

export function DiscoverySearch({ growthReturnPath }: { growthReturnPath?: string }) {
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const results = term
    ? discoveryLocations.filter(({ candidate: { speciesId } }) => {
        const species = getDinosaurById(speciesId);
        return species && (species.nameKo + ' ' + species.name).toLowerCase().includes(term);
      })
    : [];
  return (
    <details className="discovery-search">
      <summary>공룡 이름으로 스팟 찾기</summary>
      <input
        type="search"
        aria-label="찾을 공룡 이름"
        placeholder="한글 또는 영어 이름"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {term && !results.length && <p>자유 조사 후보에 없어요.</p>}
      {results.map(({ region, spot, candidate: { speciesId, searchLevel, stage } }) => (
        <Link key={spot.id + speciesId} to={discoveryLink(spot.id, speciesId, growthReturnPath)}>
          <strong>
            {speciesName(speciesId)} · {region.name}
          </strong>
          <span>
            {spot.name} ★{spot.stars} · 탐색력 Lv.{searchLevel} ·{' '}
            {techName(FREE_SURVEY_STAGES[stage])}
          </span>
        </Link>
      ))}
    </details>
  );
}

export function DiscoveryPanel(props: DiscoveryProps) {
  const { state, preferredScout, chosenScoutId, chooseScout } = props;
  const scout =
    state.scouts.find((s) => s.id === chosenScoutId) ?? preferredScout ?? state.scouts[0];
  return (
    <>
      {state.scouts.length > 1 && (
        <label className="scout-brief__select">
          파견할 탐험가
          <select value={scout.id} onChange={(e) => chooseScout(e.target.value)}>
            {state.scouts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · 탐색력 Lv.{item.searchLevel}
                {item.training?.endsAt
                  ? ' · 훈련 중'
                  : item.reservation
                    ? ' · 예약 중'
                    : item.assignment
                      ? ' · 파견 중'
                      : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      <DiscoveryQuote key={scout?.id} {...props} scout={scout} />
    </>
  );
}

function DiscoveryQuote({
  survey,
  now,
  scout,
  target,
  state,
  canReserve,
  busy,
  onAction,
  researchPath,
}: DiscoveryProps & { scout?: ParkScout }) {
  const [focus, track] = useState('');
  const request = scout && {
    spotId: survey.spotId,
    scoutId: scout.id,
    ...(focus && { focusSpeciesId: focus }),
  };
  const estimate = useDiscoveryEstimate(request);
  const quote = estimate.isError ? undefined : estimate.data;
  const afterAssignmentId = scout?.assignment?.id;
  const remaining = scout?.assignment
    ? Math.ceil((Date.parse(scout.assignment.readyAt) - now) / 1000)
    : 0;
  const ready = !!scout?.readyReports?.length || (!!afterAssignmentId && remaining <= 0);
  const candidates = quote?.candidates ?? [];
  const available = candidates.filter((item) => item.basisPoints > 0);
  const targetCandidate = candidates.find((item) => item.speciesId === target);
  const options = candidates.filter(
    (item) => item.baseBasisPoints > 0 && item.baseBasisPoints < 1000,
  );
  const tracked = options.find((item) => item.speciesId === focus);
  const costs = quote ?? survey;
  const commonBlock =
    quote?.blockedReason && candidates.every((c) => c.blockedReason === quote.blockedReason);
  const access = survey.access.flatMap((mission) =>
    mission.gate?.research ? [techName(mission.gate.research)] : [],
  );
  const reason = !scout
    ? '탐험가를 고용하면 발견 확률을 확인할 수 있어요.'
    : quote?.blockedReason ||
      (quote && !available.length && '현재 발견 가능한 종이 없어요.') ||
      (focus && quote && (!quote.canFocus || !tracked) && '추적할 종을 다시 선택해 주세요.') ||
      (afterAssignmentId && !canReserve && '복구 개장 중에는 예약할 수 없어요.') ||
      (quote && state.gold < quote.gold && '골드가 부족해요.') ||
      (quote && state.fuel < quote.fuel && '연료가 부족해요.');
  const submit = () => {
    if (!request || !quote || reason || busy || estimate.isFetching) return;
    const assignment = { ...request, missionId: discoveryMission(survey.spotId) };
    onAction(
      afterAssignmentId
        ? { kind: 'reserve', request: { ...assignment, afterAssignmentId } }
        : { kind: 'dispatch', request: assignment },
    );
  };
  const techLink = (tech: { id: string; level: number; name: string }) => (
    <Link to={researchPath({ technology: tech.id, level: String(tech.level) })}>
      {techName(tech)}
    </Link>
  );
  const nextStage = quote && FREE_SURVEY_STAGES[quote.researchLevel + 1];
  const sorted = survey.candidates
    .slice()
    .sort((a, b) => Number(b.speciesId === target) - Number(a.speciesId === target));
  return (
    <div className="scout-discovery" aria-busy={estimate.isFetching}>
      {scout && (
        <p className="scout-brief__meta">
          <a href="#scout-roster" onClick={jumpToRoster}>
            {state.scouts.length === 1 ? scout.name : '탐험가 관리'}
          </a>{' '}
          · 탐색력 Lv.{scout.searchLevel}
          {quote && ' · ' + techName(FREE_SURVEY_STAGES[quote.researchLevel])}
        </p>
      )}
      {scout && (ready || scout.assignment || scout.training?.endsAt) && (
        <a className="discovery-progress" href="#scout-roster" onClick={jumpToRoster}>
          {ready
            ? '도착한 보고서 받기'
            : scout.training?.endsAt
              ? '탐색력 훈련 중'
              : '파견 중 · 귀환까지 ' + formatTime(remaining)}
          {scout.reservation && ' · 예약 완료'}
        </a>
      )}
      {quote?.canFocus && options.length > 0 ? (
        <label className="scout-brief__select">
          집중 추적 · 기본 시간 +25%
          <select value={focus} onChange={(e) => track(e.target.value)}>
            <option value="">추적 안 함</option>
            {focus && !tracked && (
              <option disabled value={focus}>
                {speciesName(focus)} · 추적 불가
              </option>
            )}
            {options.map((item) => (
              <option key={item.speciesId} value={item.speciesId}>
                {speciesName(item.speciesId)} {percent(item.baseBasisPoints)} → 10%
              </option>
            ))}
          </select>
        </label>
      ) : (
        focus && (
          <button type="button" onClick={() => track('')}>
            집중 추적 해제
          </button>
        )
      )}
      {scout && estimate.isError ? (
        <p role="alert" className="scout-brief__note">
          {estimate.error.message}{' '}
          <button type="button" onClick={() => void estimate.refetch()}>
            다시 확인
          </button>
        </p>
      ) : scout && !quote ? (
        <p role="status" className="scout-brief__meta">
          발견 확률 확인 중…
        </p>
      ) : (
        <>
          <p className="scout-brief__reward">
            {quote && available.length ? '후보 중 알 1개' : '기본 준비비'}
            {targetCandidate && targetCandidate.basisPoints > 0 && !focus && (
              <span>
                {' '}
                · {speciesName(targetCandidate.speciesId)} {percent(targetCandidate.basisPoints)}
              </span>
            )}
          </p>
          <p className="scout-brief__meta">
            {costs.gold.toLocaleString('ko-KR')}골드
            {costs.fuel > 0 && ' · 연료 ' + costs.fuel} ·{' '}
            <strong>{formatTime(costs.seconds)}</strong>
          </p>
          {targetCandidate?.basisPoints === 0 && !commonBlock && (
            <p className="scout-brief__note">
              {speciesName(targetCandidate.speciesId)} 0% ·{' '}
              {targetCandidate.blockedReason ?? '현재 조사로 발견할 수 없어요.'}
            </p>
          )}
          {reason && (
            <p className="scout-brief__note" id="discovery-block">
              {reason}
            </p>
          )}
          {!scout && (
            <a href="#scout-roster" onClick={jumpToRoster}>
              탐험가 목록으로
            </a>
          )}
          {scout && (
            <div className="scout-brief__actions">
              <Button
                size="sm"
                disabled={busy || !!reason || !quote || estimate.isFetching}
                aria-describedby={reason ? 'discovery-block' : undefined}
                onClick={submit}
              >
                {afterAssignmentId
                  ? '다음 파견 예약'
                  : targetCandidate?.basisPoints === 0 && !reason
                    ? '다른 후보 조사'
                    : '자유 조사 파견'}
              </Button>
              {afterAssignmentId && !reason && (
                <span className="scout-brief__meta">
                  지금 비용과 확률을 확정하고 귀환 직후 출발해요.
                </span>
              )}
            </div>
          )}
        </>
      )}
      <details className="scout-brief__conditions" open={!!commonBlock}>
        <summary>자유 조사 해금 조건</summary>
        <p>공통 진행 · 첫 스테고케라톱스 수령</p>
        {!!access.length && <p>스팟 연구 · {[...new Set(access)].join(' 또는 ')}</p>}
        <p>공룡 이름을 누르면 종별 해금 조건을 볼 수 있어요.</p>
      </details>
      <div className="discovery-heading">
        <strong>
          발견 후보 {quote && available.length + '/'}
          {survey.candidates.length}종
        </strong>
        <span>{quote ? '1회 확률' : '최소 조건'}</span>
      </div>
      <ul aria-label="자유 조사 발견 후보" className="discovery-candidates">
        {sorted.map(({ speciesId, searchLevel, stage, mission }) => {
          const item = candidates.find((c) => c.speciesId === speciesId);
          const research = mission.gate?.research;
          return (
            <li
              key={speciesId}
              className={speciesId === target || speciesId === focus ? 'is-target' : ''}
            >
              <details open={target === speciesId}>
                <summary>
                  <span>{speciesName(speciesId)}</span>
                  {item && <b>{percent(item.basisPoints)}</b>}
                </summary>
                <p>
                  <strong>해금 조건</strong> · 탐색력 Lv.{searchLevel} ·{' '}
                  {stage > 0 ? techLink(FREE_SURVEY_STAGES[stage]) : '기본 조사'}
                </p>
                {research && (
                  <p>
                    이 종의 연구 · DNA 연구소 Lv.{mission.gate?.labLevel} · {techLink(research)}
                  </p>
                )}
                {mission.gate?.registered && <p>도감 등록 후 같은 종의 알이 없을 때 찾아요.</p>}
                <Link to={'/dinosaur?' + new URLSearchParams({ species: speciesId })}>
                  {speciesName(speciesId)} 도감
                </Link>
              </details>
              {!commonBlock && target !== speciesId && item?.blockedReason && (
                <p>{item.blockedReason}</p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="scout-brief__meta">
        탐험가를 훈련하거나 탐험 연구를 마치면 후보가 늘어요. 같은 종이 다시 나올 수 있어요.
      </p>
      {nextStage && <p className="scout-brief__meta">다음 연구 · {techLink(nextStage)}</p>}
      {quote && !quote.canFocus && (
        <p className="scout-brief__meta">집중 추적 · {techLink(FREE_SURVEY_TRACKING)}</p>
      )}
    </div>
  );
}
