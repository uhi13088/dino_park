import { perkPurpose, perks } from '../design-api';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  GOLD_VAULT_ID,
  RESEARCH_LAB_ID,
  RESEARCH_STORAGE_ID,
  SCOUT_MISSIONS,
} from '@dino-park/game-data';
import {
  PARK_GROWTH_CARRYOVER_GOAL_ID,
  type ParkGrowthAlternativeView,
  type ParkGrowthGoalId,
  type ParkGrowthStage,
  type ParkMidgameGrowthStage,
} from '@dino-park/shared';
import { useHatchingQueue } from '@/api';
import { useManageExhibit, useParkGrowth, useParkGrowthAction } from '@/api/queries/parkGrowth';
import { useScoutExpedition } from '@/api/queries/scoutExpedition';
import { Button } from '@/components/ui';
import {
  currentParkGrowthStage,
  growthOriginParams,
  LAST_PARK_GROWTH_STAGE,
  parseParkGrowthStage,
} from '@/utils/parkGrowthNavigation';
import './ParkGrowthPanel.css';

const names: Record<ParkGrowthGoalId, string> = {
  facility: '시설 준비',
  research: '연구 적용',
  field: '현장 발견',
  operation: '운영 실적',
};
const achievementNames = {
  operations: '파크 운영',
  exploration: '탐험 보고서',
  development: '하이브리드 개발',
};
const format = (value: number) => value.toLocaleString('ko-KR');

interface Actions {
  onClose: () => void;
  onManageBuilding: (typeId: string) => void;
  onShowConstruction: () => void;
  onDesign?: (n: number) => void;
  onShowOperations: () => void;
  onCareDinosaur?: (dinosaurId: string) => void;
  onManageHabitat?: (buildingId: string) => void;
}

function AlternativeAction({
  alternative,
  stage,
  eggSpecies,
  actions,
}: {
  alternative: ParkGrowthAlternativeView;
  stage: ParkMidgameGrowthStage;
  eggSpecies: ReadonlySet<string>;
  actions: Actions;
}) {
  if (alternative.status === 'unavailable')
    return <span className="park-growth__reward">준비 중</span>;
  if (alternative.status === 'complete')
    return <span className="park-growth__midgame-done">완료</span>;
  const params = growthOriginParams(stage);
  switch (alternative.kind) {
    case 'research':
      params.set('technology', alternative.technologyId);
      params.set('level', String(alternative.level));
      return (
        <Link className="park-growth__link" to={`/research?${params}`} onClick={actions.onClose}>
          연구 보기
        </Link>
      );
    case 'building':
      if (
        [RESEARCH_LAB_ID, RESEARCH_STORAGE_ID, GOLD_VAULT_ID].some(
          (id) => alternative.typeId === id,
        )
      ) {
        params.set('facility', alternative.typeId);
        params.set('level', String(alternative.level));
        return (
          <Link className="park-growth__link" to={`/research?${params}`} onClick={actions.onClose}>
            시설 관리
          </Link>
        );
      }
      return (
        <Button
          className="park-growth__stage-link"
          onClick={() => actions.onManageBuilding(alternative.typeId)}
        >
          시설 관리
        </Button>
      );
    case 'dispatch':
      params.set('mission', alternative.missionId);
      return (
        <Link className="park-growth__link" to={`/exploration?${params}`} onClick={actions.onClose}>
          조사로 가기
        </Link>
      );
    case 'owned': {
      const mission = SCOUT_MISSIONS.find(
        ({ reward }) => reward.type === 'egg' && reward.speciesId === alternative.speciesId,
      );
      if (eggSpecies.has(alternative.speciesId)) {
        params.set('hatch', alternative.speciesId);
        return (
          <Link
            className="park-growth__link"
            to={`/exploration?${params}`}
            onClick={actions.onClose}
          >
            알 부화 보기
          </Link>
        );
      }
      if (mission) {
        params.set('mission', mission.id);
        return (
          <Link
            className="park-growth__link"
            to={`/exploration?${params}`}
            onClick={actions.onClose}
          >
            알 조사로 가기
          </Link>
        );
      }
      params.set('species', alternative.speciesId);
      return (
        <Link className="park-growth__link" to={`/dinosaur?${params}`} onClick={actions.onClose}>
          획득 방법
        </Link>
      );
    }
    case 'paid':
    case 'connected-exhibits':
    case 'viewing-improvements':
    case 'expanded-habitat-observation':
    case 'exhibit-achievements':
      return (
        <Button className="park-growth__stage-link" onClick={actions.onShowOperations}>
          {alternative.kind === 'paid' ? '입장 운영 보기' : '전시 운영 보기'}
        </Button>
      );
    case 'facility-ranks':
      return (
        <Button className="park-growth__stage-link" onClick={actions.onShowConstruction}>
          건설 보기
        </Button>
      );
    case 'research-ranks':
      return (
        <Link className="park-growth__link" to={`/research?${params}`} onClick={actions.onClose}>
          연구 보기
        </Link>
      );
    case 'survey-reports':
      return (
        <Link className="park-growth__link" to={`/exploration?${params}`} onClick={actions.onClose}>
          탐험 지도 보기
        </Link>
      );
    case 'synthesis':
      params.set('tab', 'repeat');
      params.set('recipe', alternative.speciesId);
      return (
        <Link className="park-growth__link" to={`/exploration?${params}`} onClick={actions.onClose}>
          합성으로 가기
        </Link>
      );
  }
}

export default function ParkMidgameGrowthPanel({
  stage,
  guideMissions,
  onStageChange,
  ...actions
}: Actions & {
  stage: ParkMidgameGrowthStage;
  guideMissions?: ReactNode;
  onStageChange: (stage: ParkGrowthStage) => void;
}) {
  const query = useParkGrowth(stage);
  const claim = useParkGrowthAction();
  const state = query.data && !('research' in query.data) ? query.data : undefined;
  const needsEgg = !!state?.goals.some(
    ({ status, alternatives }) =>
      status === 'incomplete' &&
      alternatives.some(
        ({ kind, status: alternativeStatus }) =>
          kind === 'owned' && alternativeStatus === 'incomplete',
      ),
  );
  const eggs = useHatchingQueue(needsEgg);
  const title = useRef<HTMLHeadingElement>(null);
  const milestone = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState('');
  const achieved = !!state && state.level >= state.targetLevel;
  const currentStage = state ? currentParkGrowthStage(state.level) : stage;
  const claimable = state?.goals.filter(({ status }) => status === 'claimable').length ?? 0;
  const received = state?.goals.filter(({ status }) => status === 'claimed').length ?? 0;
  const choices = state?.choices;
  const [picked, pick] = useState<{ stage: number; ids: string[] }>({ stage, ids: [] });
  const eligible = state?.goals.filter((g) => g.status === 'claimable') ?? [];
  const chosenIds =
    picked.stage === stage ? picked.ids.filter((id) => eligible.some((g) => g.id === id)) : [];
  const manage = useManageExhibit(stage);
  const outcome = choices?.outcome;
  const stable = outcome?.stable;
  const vault = outcome?.vault;
  const managed = outcome?.areas.find((a) => a.id === stable?.id);
  const scout = useScoutExpedition(!!outcome);
  const suggested = scout.data?.suggested;
  const dispatch = growthOriginParams(stage);
  if (suggested) dispatch.set('mission', suggested.id);
  const shortage = stage - 8 - (outcome?.reports ?? 0);
  const [selection, setSelection] = useState('');
  const selected =
    outcome?.areas.find((a) => a.id === selection) ??
    outcome?.areas.find((a) => a.id === stable?.id) ??
    outcome?.areas.find((a) => !a.reason) ??
    outcome?.areas[0];
  const feedId = selected?.feedId;
  const receivedTotal = choices?.claimed ?? received;
  const requiredTotal = choices?.required ?? state?.goals.length;
  const eggSpecies = new Set(
    (eggs.data?.queue ?? []).flatMap(({ speciesId }) => (speciesId ? [speciesId] : [])),
  );

  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!achieved || state?.level !== state?.targetLevel) return;
    if (body.current) body.current.scrollTop = 0;
    milestone.current?.focus({ preventScroll: true });
  }, [achieved, state?.level, state?.targetLevel]);

  function claimGoal(goalId: ParkGrowthGoalId | typeof PARK_GROWTH_CARRYOVER_GOAL_ID, xp: number) {
    setNotice('');
    claim.mutate(
      { kind: 'claim', goalId, stage },
      {
        onSuccess: (result) => {
          const receivedXp = result.goals.find(({ id }) => id === goalId)?.xp ?? xp;
          setNotice(
            receivedXp ? `${format(receivedXp)} XP를 받았어요.` : '목표 달성을 확인했어요.',
          );
        },
      },
    );
  }

  return (
    <section className="park-growth park-growth--midgame" aria-labelledby="park-growth-title">
      <header className="park-growth__header">
        <div>
          <h2 id="park-growth-title" ref={title} tabIndex={-1}>
            성장 목표
          </h2>
          {state?.unlocked && (
            <p>
              보상 수령 {receivedTotal}/{requiredTotal}
              {!choices && claimable > 0 ? ` · 받을 보상 ${claimable}개` : ''}
            </p>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          aria-label="성장 목표 닫기"
          className="park-growth__close"
          onClick={actions.onClose}
        >
          닫기
        </Button>
      </header>
      <div className="park-growth__body" ref={body}>
        {guideMissions}
        {query.error && (
          <div className="park-growth__notice park-growth__notice--error">
            <p role="alert">{query.error.message}</p>
            <Button onClick={() => void query.refetch()}>다시 불러오기</Button>
          </div>
        )}
        {query.isPending && !query.error && <p role="status">성장 목표를 확인하고 있어요…</p>}
        {state && (
          <>
            <div className="park-growth__progress">
              <div>
                <h3 ref={milestone} tabIndex={-1}>
                  {achieved
                    ? `파크 Lv.${state.targetLevel} 달성!`
                    : `파크 Lv.${stage} → Lv.${state.targetLevel}`}
                </h3>
                <select
                  aria-label="성장 목표 단계"
                  className="park-growth__midgame-select"
                  value={stage}
                  disabled={claim.isPending}
                  onChange={(event) => {
                    const value = parseParkGrowthStage(event.target.value);
                    if (value !== undefined) onStageChange(value);
                  }}
                >
                  {Array.from(
                    { length: Math.max(currentStage, stage) - 4 },
                    (_, index) => index + 5,
                  ).map((step) => (
                    <option
                      key={step}
                      value={step}
                      disabled={step > currentStage && step !== stage}
                    >
                      파크 Lv.{step} → {step + 1}
                    </option>
                  ))}
                </select>
              </div>
              {actions.onDesign && state.targetLevel >= 25 && (
                <p className="park-growth__notice">
                  Lv.{state.targetLevel} · {perkPurpose(state.targetLevel)} ·{' '}
                  {perks[state.targetLevel - 25]}{' '}
                  {achieved && (
                    <button
                      className="park-growth__link"
                      onClick={() => actions.onDesign?.(state.targetLevel)}
                    >
                      지도에서 보기
                    </button>
                  )}
                </p>
              )}
              {state.unlocked && !achieved && (
                <>
                  <p>
                    {format(state.exp)} / {format(state.expForNextLevel)} XP
                  </p>
                  <progress
                    aria-label="파크 레벨 경험치"
                    value={state.exp}
                    max={Math.max(1, state.expForNextLevel)}
                  />
                </>
              )}
            </div>
            {!state.unlocked && (
              <p className="park-growth__detail">
                첫 스테고케라톱스를 받고 파크 Lv.{stage}에 도달하면 열려요.
              </p>
            )}
            {achieved && stage < LAST_PARK_GROWTH_STAGE && (
              <section
                className="park-growth__next"
                aria-label={`Lv.${state.targetLevel} 달성 후 이어 할 일`}
              >
                <Button onClick={() => onStageChange(currentParkGrowthStage(stage + 1))}>
                  Lv.{stage + 2} 성장 목표
                </Button>
              </section>
            )}
            {achieved && stage === 14 && (
              <section className="park-growth__next" aria-label="Lv.15 달성 후 이어 할 일">
                <Link
                  className="park-growth__link"
                  to={`/exploration?${growthOriginParams(stage)}&mission=mission.mutation-crater.basic-mutation-cell.v1`}
                  onClick={actions.onClose}
                >
                  기초 변이세포 조사
                </Link>
                <Link
                  className="park-growth__link"
                  to={`/story?chapter=chapter-4&${growthOriginParams(stage)}`}
                  onClick={actions.onClose}
                >
                  4장 심연의 비밀
                </Link>
              </section>
            )}
            {achieved && stage === 19 && (
              <section className="park-growth__next" aria-label="Lv.20 달성 후 이어 할 일">
                <Link
                  className="park-growth__link"
                  to={`/story?chapter=chapter-4&${growthOriginParams(stage)}`}
                  onClick={actions.onClose}
                >
                  4장 해양관 프로젝트
                </Link>
              </section>
            )}
            {achieved && (stage === 24 || stage === 29 || stage === 34) && (
              <section className="park-growth__next" aria-label="이어 할 이야기">
                <Link
                  className="park-growth__link"
                  to={`/story?chapter=chapter-${stage === 24 ? 4 : stage === 29 ? 5 : 6}&${growthOriginParams(stage)}`}
                  onClick={actions.onClose}
                >
                  이야기 이어 보기
                </Link>
              </section>
            )}
            {notice && (
              <p role="status" className="park-growth__notice">
                {notice}
              </p>
            )}
            {claim.error && (
              <p role="alert" className="park-growth__notice park-growth__notice--error">
                {claim.error.message}
              </p>
            )}
            {state.unlocked && (
              <>
                {!achieved && (
                  <p className="park-growth__midgame-guide">
                    {choices?.freshAction
                      ? choices.freshAction === 'needed'
                        ? choices.claimed
                          ? '한 분야를 받았어요. 남은 분야를 받으려면 이번 레벨에서 새 성과를 하나 내세요.'
                          : '두 분야가 필요해요. 첫 XP는 먼저 받고, 두 번째는 새 성과를 낸 뒤 받아요.'
                        : choices.claimed === choices.required
                          ? '새 성과를 달성했어요. 남은 XP를 받으세요.'
                          : '새 성과를 달성했어요. ' +
                            (choices.required - choices.claimed) +
                            '개 분야의 XP를 더 받으면 진급해요.'
                      : choices
                        ? `시설·연구·현장·운영 중 ${choices.required}개 분야의 보상을 받으면 레벨이 올라요. 분야마다 조건 하나를 완료하세요.`
                        : '각 목표에서 조건 하나를 완료하면 경험치를 받을 수 있어요.'}
                  </p>
                )}
                {choices?.required === 2 &&
                  !choices.claimed &&
                  choices.freshAction !== 'needed' &&
                  eligible.length >= 2 &&
                  !achieved && (
                    <fieldset className="park-growth__pair">
                      <legend>두 분야를 골라 함께 받기</legend>
                      {eligible.map((g) => (
                        <label key={g.id}>
                          <input
                            type="checkbox"
                            checked={chosenIds.includes(g.id)}
                            disabled={
                              claim.isPending ||
                              (chosenIds.length === 2 && !chosenIds.includes(g.id))
                            }
                            onChange={(event) =>
                              pick({
                                stage,
                                ids: event.target.checked
                                  ? [...chosenIds, g.id]
                                  : chosenIds.filter((id) => id !== g.id),
                              })
                            }
                          />
                          {names[g.id]}
                        </label>
                      ))}
                      <Button
                        disabled={chosenIds.length !== 2 || claim.isPending}
                        onClick={() => {
                          setNotice('');
                          claim.mutate(
                            { kind: 'claim-pair', stage, ids: chosenIds },
                            { onSuccess: () => pick({ stage, ids: [] }) },
                          );
                        }}
                      >
                        두 분야 XP 받고 Lv.{state.targetLevel} 진급
                      </Button>
                    </fieldset>
                  )}
                {choices?.freshAction && (
                  <section className="park-growth__outcome" aria-label="이번 레벨의 새 성과">
                    {choices.freshAction !== 'needed' ? (
                      <>
                        <strong>
                          이번 레벨의 새 성과 1/1 ·{' '}
                          {outcome?.result ?? achievementNames[choices.freshAction]}
                        </strong>
                        {stage < LAST_PARK_GROWTH_STAGE &&
                          choices.freshAction === 'development' && (
                            <p>
                              진급한 뒤 새 공룡을 전시하면 첫 유료 관람 30명으로 다음 운영 성과에
                              도전할 수 있어요.{' '}
                              <Link
                                className="park-growth__link"
                                to={`/research/hybrids?${growthOriginParams(stage)}`}
                                onClick={actions.onClose}
                              >
                                실험 합성 결과
                              </Link>
                            </p>
                          )}
                        {outcome?.reports !== undefined && shortage > 0 && (
                          <p>
                            현장 누계가 {shortage}건 부족해요. 같은 목표는 두 건까지 셉니다. 다른 두
                            분야를 채워도 진급할 수 있어요.{' '}
                            <Link
                              className="park-growth__link"
                              to={'/exploration?' + dispatch}
                              onClick={actions.onClose}
                            >
                              다른 조사 찾기
                            </Link>
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <strong>이번 레벨의 새 성과 0/1</strong>
                        <p>개발·운영·조사 중 한 가지 성과를 내세요.</p>
                        <div className="park-growth__option">
                          <strong>하이브리드 개발</strong>
                          <p>
                            이번 레벨에 새 계통의 첫 합성을 마치고 결과를 받으세요. 연구자료로 처음
                            재현해도 돼요.
                          </p>
                          <Link
                            className="park-growth__link"
                            to={`/research/hybrids?${growthOriginParams(stage)}`}
                            onClick={actions.onClose}
                          >
                            실험 합성
                          </Link>
                          <Link
                            className="park-growth__link"
                            to={`/exploration?${growthOriginParams(stage)}&tab=repeat&recipe=ankylodocus`}
                            onClick={actions.onClose}
                          >
                            지정 레시피
                          </Link>
                        </div>
                        {outcome && (
                          <>
                            <div className="park-growth__option">
                              {vault && (vault.paused || vault.gold >= vault.capacity * 0.9) && (
                                <>
                                  <p role="status">
                                    {vault.paused
                                      ? '입장료를 넣을 자리가 없어 집계가 멈췄어요. 기존 기록은 유지돼요.'
                                      : '금고가 곧 차요. 다음 투자를 준비하세요.'}{' '}
                                    남은 한도 {format(Math.max(0, vault.capacity - vault.gold))}골드
                                  </p>
                                  <Button
                                    size="sm"
                                    onClick={() => actions.onManageBuilding(GOLD_VAULT_ID)}
                                  >
                                    금고 확인
                                  </Button>
                                  <Button size="sm" onClick={actions.onShowConstruction}>
                                    시설 건설
                                  </Button>
                                </>
                              )}
                              {managed && <strong>관리 중 · {managed.name}</strong>}
                              {outcome.target.comfortable && (
                                <strong>
                                  쾌적 관람 · {stable?.comfortableMinutes ?? 0}/
                                  {outcome.target.comfortableMinutes}분 · {stable?.comfortable ?? 0}
                                  /{outcome.target.comfortable}명
                                </strong>
                              )}
                              <strong>
                                안정 운영 ·{' '}
                                {stable
                                  ? Math.floor(stable.minutes / 60) +
                                    '시간 ' +
                                    (stable.minutes % 60) +
                                    '분'
                                  : '0시간'}
                                /{outcome.target.hours}시간 · {stable?.guests ?? 0}/
                                {outcome.target.guests}명
                              </strong>
                              {stable?.reason &&
                                stable.reason !== selected?.reason &&
                                (stable.id !== selected?.id || selected?.cared !== false) && (
                                  <p>{stable.reason}</p>
                                )}
                              {selected ? (
                                <>
                                  <select
                                    aria-label="관리할 전시"
                                    value={selected.id}
                                    onChange={(e) => setSelection(e.target.value)}
                                  >
                                    {outcome.areas.map((a, i) => (
                                      <option key={a.id} value={a.id}>
                                        {i + 1}. {a.name}{' '}
                                        {a.reason ? '· ' + a.reason : a.comfortable ? '· 쾌적' : ''}
                                      </option>
                                    ))}
                                  </select>
                                  {stable?.id !== selected.id && (
                                    <Button
                                      size="sm"
                                      disabled={manage.isPending}
                                      onClick={() => manage.mutate(selected.id)}
                                    >
                                      {stable ? '기록 초기화 후 전시 변경' : '이 전시 관리'}
                                    </Button>
                                  )}
                                  <p>
                                    {selected.reason ||
                                      (selected.cared
                                        ? '이번 레벨 돌봄 완료'
                                        : selected.feedId
                                          ? '지금 급식할 수 있어요.'
                                          : '이번 레벨에 급식하거나 사육 환경을 개선하세요.')}
                                  </p>
                                  {selected.projectedCrowding !== undefined && (
                                    <p>
                                      예상 관람 {selected.load}명 · 혼잡{' '}
                                      {selected.projectedCrowding}% · 만족도{' '}
                                      {selected.projectedSatisfaction}점
                                      {!selected.reason &&
                                        !selected.comfortable &&
                                        ' · 안정 운영만 가능'}
                                    </p>
                                  )}
                                  {feedId && actions.onCareDinosaur && (
                                    <Button
                                      size="sm"
                                      onClick={() => actions.onCareDinosaur?.(feedId)}
                                    >
                                      급식하러 가기
                                    </Button>
                                  )}
                                  {actions.onManageHabitat && (
                                    <Button
                                      size="sm"
                                      onClick={() => actions.onManageHabitat?.(selected.id)}
                                    >
                                      서식지 관리
                                    </Button>
                                  )}
                                  <details>
                                    <summary>전시 성과 조건</summary>
                                    <p>
                                      돌본 전시에 유료 손님이 도착하면 집계해요. 스트레스 주의 없이
                                      한 가지의 시간과 인원을 모두 채우세요.
                                    </p>
                                    {outcome.target.comfortable && (
                                      <p>
                                        쾌적 관람은 현재와 평소 예상 인원 모두 혼잡 0%, 만족도 75점
                                        이상이어야 해요.
                                      </p>
                                    )}
                                    <p>
                                      안정 운영은 혼잡 10% 이하, 만족도 70점 이상이면 돼요. 쾌적
                                      관람 기록도 포함해요.
                                    </p>
                                  </details>
                                </>
                              ) : (
                                <p>관람길을 연결하고 유료 손님을 받으세요.</p>
                              )}
                              {selected && (
                                <Button size="sm" onClick={actions.onShowOperations}>
                                  입장·전시 진단
                                </Button>
                              )}
                              {manage.error && <p role="alert">{manage.error.message}</p>}
                            </div>
                            <div className="park-growth__option">
                              <strong>현장 조사 · {outcome.field}</strong>
                              <Link
                                className="park-growth__link"
                                to={'/exploration?' + dispatch}
                                onClick={actions.onClose}
                              >
                                {suggested
                                  ? suggested.title +
                                    ' ★' +
                                    suggested.stars +
                                    ' · ' +
                                    Math.ceil(suggested.seconds / 60) +
                                    '분 · ' +
                                    format(suggested.gold) +
                                    '골드'
                                  : '탐험가와 귀환 보고서 확인'}
                              </Link>
                              <p>
                                이번 레벨에 귀환한 보고서를 받으세요. 직전에 쓴 조사 묶음은 목표
                                하나를 바꾸세요.
                              </p>
                            </div>
                          </>
                        )}
                        <details>
                          <summary>
                            다른 성과 보기{outcome?.service && ' · ' + outcome.service}
                          </summary>
                          <p>
                            새 전시·새 종 관람, 전시별 첫 서비스 이용, 종별 첫 체험 결제는 각각
                            30명, 넓힌 서식지 관람은 100명이 필요해요. 같은 서비스 강화는 다시 세지
                            않아요.
                          </p>
                          <p>
                            사육 환경을 개선하고 안정 30분과 관람 30명을 달성하거나, 혼잡을 10%p
                            이상 낮추거나 해소하고 10분 동안 10명에게 효과를 확인하세요.
                          </p>
                          <p>
                            연구한 기술의 첫 활용을 마치거나 직접 만든 자재 20개 이상으로 지은 최고
                            단계 시설을 처음 사용해도 돼요.
                          </p>
                        </details>
                      </>
                    )}
                  </section>
                )}
                {!!choices?.carryoverXp && (
                  <Button
                    disabled={claim.isPending}
                    onClick={() => claimGoal(PARK_GROWTH_CARRYOVER_GOAL_ID, choices.carryoverXp)}
                  >
                    이전 달성 보상 {format(choices.carryoverXp)} XP 받기
                  </Button>
                )}
                <details
                  key={stage}
                  open={
                    stage < 20 ||
                    (!achieved &&
                      claimable > 0 &&
                      (choices?.claimed === 1 || choices?.freshAction === 'needed'))
                  }
                >
                  <summary>
                    분야별 조건과 개별 보상
                    {claimable > 0 ? ' · 받을 수 있는 분야 ' + claimable + '개' : ''}
                  </summary>
                  <ul className="park-growth__goals" aria-label="레벨업 목표">
                    {state.goals.map((goal) => (
                      <li key={goal.id}>
                        <article
                          className="park-growth__midgame-goal"
                          aria-labelledby={`growth-goal-${goal.id}`}
                        >
                          <header className="park-growth__midgame-row">
                            <h3 id={`growth-goal-${goal.id}`}>{names[goal.id]}</h3>
                            {goal.status === 'claimable' ? (
                              <Button
                                disabled={claim.isPending}
                                onClick={() => claimGoal(goal.id, goal.xp)}
                              >
                                {goal.xp ? `${format(goal.xp)} XP 받기` : '달성 확인'}
                              </Button>
                            ) : (
                              <span className="park-growth__reward">
                                {goal.status === 'claimed'
                                  ? '보상 받음'
                                  : goal.status === 'skipped'
                                    ? '이번 단계 보상 제외'
                                    : goal.xp
                                      ? `${format(goal.xp)} XP`
                                      : '완료 후 확인'}
                              </span>
                            )}
                          </header>
                          <ul className="park-growth__midgame-alternatives">
                            {goal.alternatives.map((alternative) => (
                              <li key={alternative.label} className="park-growth__midgame-row">
                                <div>
                                  <p>{alternative.label}</p>
                                  {alternative.kind === 'paid' && (
                                    <small className="park-growth__detail">
                                      {format(goal.progress)} / {format(goal.target)}명
                                    </small>
                                  )}
                                  {(alternative.kind === 'connected-exhibits' ||
                                    alternative.kind === 'viewing-improvements') &&
                                    alternative.progress !== undefined && (
                                      <small className="park-growth__detail">
                                        {format(alternative.progress)} /{' '}
                                        {format(alternative.amount)}곳
                                      </small>
                                    )}
                                  {(alternative.kind === 'facility-ranks' ||
                                    alternative.kind === 'research-ranks' ||
                                    alternative.kind === 'exhibit-achievements' ||
                                    alternative.kind === 'survey-reports') &&
                                    alternative.progress !== undefined && (
                                      <small className="park-growth__detail">
                                        {format(alternative.progress)} /{' '}
                                        {format(alternative.amount)}건
                                        {alternative.kind === 'survey-reports' &&
                                          ` · ${alternative.regionsVisited ?? 0} / ${alternative.regions}지역`}
                                      </small>
                                    )}
                                </div>
                                {(goal.status === 'incomplete' ||
                                  alternative.status === 'complete') && (
                                  <AlternativeAction
                                    alternative={alternative}
                                    stage={stage}
                                    eggSpecies={eggSpecies}
                                    actions={actions}
                                  />
                                )}
                              </li>
                            ))}
                          </ul>
                        </article>
                      </li>
                    ))}
                  </ul>
                </details>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
