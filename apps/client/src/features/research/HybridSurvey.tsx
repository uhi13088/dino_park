import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getScoutSpot } from '@dino-park/game-data';
import {
  Rarity,
  RESEARCH_MATERIAL_LABELS,
  MaterialQuality,
  ResearchMaterial,
  formatDuration,
  type HybridHabitatOption,
  type HybridSurveyEstimate,
  type ExperimentalHybridQuote,
  type ExperimentalHybridSelection,
  type ExperimentalHybridState,
} from '@dino-park/shared';
import { api } from '@/api/client';
import { useScoutAction, useScoutExpedition } from '@/api/queries/scoutExpedition';
import { useInteractDinosaur } from '@/api/queries';
import { useResources } from '@/api/queries/resources';
import { useDinosaurFeeding } from '@/features/dinosaur/useDinosaurFeeding';
import { useParkHarvest } from '@/features/park/components/useParkHarvest';
import { useParkGrowth } from '@/api/queries/parkGrowth';
import { createRequestId } from '@/utils/requestId';
import { currentParkGrowthStage, parkGrowthHref } from '@/utils/parkGrowthNavigation';

const num = (x: number) => x.toLocaleString('ko-KR');

export function HabitatAdvice({
  options,
  pendingAffinity,
}: {
  options: HybridHabitatOption[];
  pendingAffinity?: boolean;
}) {
  const first = options[0];
  return (
    <details className="hybrid-lab__recipe">
      <summary>
        전시 준비 ·{' '}
        {first?.tile
          ? first.connected
            ? '관람길 연결됨'
            : '관람길 필요'
          : first
            ? '배치 조건 확인'
            : '서식지 필요'}
      </summary>
      {!first && <p>위에 표시된 서식지 중 한 곳을 짓고 관람길을 연결하세요.</p>}
      {pendingAffinity && options.some((option) => option.stress !== undefined) && (
        <p>태어난 뒤 적응도에 따라 예상 스트레스가 달라질 수 있어요.</p>
      )}
      {options.map((h) => (
        <p key={h.id}>
          {h.name}
          {h.tile && options.length > 1 ? ` (${h.tile.x}, ${h.tile.y})` : ''} ·{' '}
          {h.tile ? '배치 가능' : '배치 불가'}
          {h.tile && (h.connected ? ' · 관람길 연결됨' : ' · 관람길 필요')}
          {h.stress !== undefined ? ' · 예상 스트레스 ' + h.stress : ''}
          {h.reason ? ' · ' + h.reason : ''}
        </p>
      ))}
      <Link className="hybrid-lab__secondary" to="/park">
        파크에서 전시 준비
      </Link>
    </details>
  );
}

export function ViewingGoal({ state }: { state: ExperimentalHybridState }) {
  const stage = currentParkGrowthStage(state.parkLevel!);
  const { data } = useParkGrowth(stage);
  const viewing = state.firstViewing!;
  const choices = data && 'choices' in data ? data.choices : undefined;
  const count =
    data?.goals.filter((g) => g.status === 'claimable' || g.status === 'claimed').length ?? 0;
  const ready =
    choices?.freshAction && choices.freshAction !== 'needed' && count >= choices.required;
  const missing =
    data && 'choices' in data && choices && count < choices.required
      ? data.goals
          .filter(
            (g) =>
              g.status === 'incomplete' && g.alternatives.some((a) => a.status === 'incomplete'),
          )
          .sort(
            (a, b) => b.progress / Math.max(1, b.target) - a.progress / Math.max(1, a.target),
          )[0]
      : undefined;
  const next = missing?.alternatives.find((a) => a.status === 'incomplete');
  return (
    <div className="hybrid-lab__survey">
      {choices && (
        <p>
          {choices.freshAction === 'needed'
            ? '이번 레벨의 새 성과가 필요해요.'
            : (choices.outcome?.result ?? '새 성과 달성')}{' '}
          · 누계 {Math.min(2, count)}/2
        </p>
      )}
      {next && <p>다음 누계 목표 · {next.label}</p>}
      {ready && stage < 49 && viewing.visitors < 30 && (
        <p>먼저 진급하면 다음 레벨에서 첫 관람 성과에 도전할 수 있어요.</p>
      )}
      <Link
        className={ready ? 'hybrid-lab__action' : 'hybrid-lab__secondary'}
        to={parkGrowthHref(stage)}
      >
        {ready ? '진급 보상 받기' : '남은 성장 목표 확인'}
      </Link>
      {choices?.outcome?.vault?.paused && (
        <p>금고가 가득 찼어요. 골드를 쓴 뒤 정상 개장 상태를 확인하세요.</p>
      )}
      <p>
        이 계통의 첫 유료 관람 {viewing.visitors}/30명
        {viewing.visitors < 30 ? ' · 전시에 도착하면 집계돼요.' : ' · 첫 관람 완료'}
      </p>
      {!viewing.placed && <HabitatAdvice options={viewing.habitats} />}
    </div>
  );
}

export function ParentCare({
  state,
  quote,
  refresh,
}: {
  state: ExperimentalHybridState;
  quote: ExperimentalHybridQuote;
  refresh: () => void;
}) {
  const parents = state.parents.filter(
    (p) => quote.selection.parentIds.includes(p.id) && (p.hunger > 80 || p.happiness < 30),
  );
  if (!parents.length) return null;
  return <ParentCareActions parents={parents} refresh={refresh} />;
}

function ParentCareActions({
  parents,
  refresh,
}: {
  parents: ExperimentalHybridState['parents'];
  refresh: () => void;
}) {
  const resources = useResources();
  const harvest = useParkHarvest();
  const feed = useDinosaurFeeding(resources.data, harvest);
  const play = useInteractDinosaur();
  const [error, setError] = useState('');
  return (
    <>
      {harvest.feedback}
      {parents.map((p) => (
        <div className="hybrid-lab__actions" key={p.id}>
          {p.nameKo} · 행복도 {p.happiness} · 허기 {p.hunger}
          <button
            className="hybrid-lab__secondary"
            type="button"
            disabled={
              feed.isPending ||
              play.isPending ||
              (p.hunger > 80 && (!resources.data || resources.data.gold < feed.gold))
            }
            onClick={({ currentTarget }) => {
              setError('');
              if (p.hunger > 80) {
                void feed
                  .submit(p.id, currentTarget, refresh)
                  .catch((cause) =>
                    setError(cause instanceof Error ? cause.message : '사료를 확인해 주세요.'),
                  );
              } else play.mutate(p.id, { onSuccess: refresh });
            }}
          >
            {p.hunger <= 80 ? '교감하기' : resources.data ? feed.label : '사료 확인 중'}
          </button>
        </div>
      ))}
      {(error || play.error || resources.error) && (
        <p role="alert">{error || play.error?.message || resources.error?.message}</p>
      )}
    </>
  );
}

function itinerary(trips: HybridSurveyEstimate['trips']) {
  const rows: Array<HybridSurveyEstimate['trips'][number] & { times: number }> = [];
  for (const t of trips) {
    const last = rows.at(-1);
    if (last?.spotId === t.spotId && last.missionId === t.missionId) {
      last.times++;
      last.amount += t.amount;
      last.gold += t.gold;
      last.seconds += t.seconds;
    } else rows.push({ ...t, times: 1 });
  }
  return rows;
}

export function HybridSurvey({
  state,
  quote,
  active,
  onUse,
}: {
  state: ExperimentalHybridState;
  quote?: ExperimentalHybridQuote;
  active: boolean;
  onUse: (s: ExperimentalHybridSelection) => void;
}) {
  const scouts = useScoutExpedition();
  const action = useScoutAction();
  const [choosing, setChoosing] = useState(false);
  const [choice, choose] = useState('');
  const request = useRef<{ signature: string; requestId: string }>();
  const data = scouts.data,
    plan = data?.hybridSurvey;
  const scoutId =
    choice ||
    data?.scouts.find((s) => !s.assignment && !s.training?.endsAt && !s.readyReports?.length)?.id ||
    data?.scouts[0]?.id;
  const input = quote?.selection;
  const parents = plan?.selection.parentIds
    .map((id) => state.parents.find((p) => p.id === id)?.nameKo)
    .filter(Boolean);
  const eligible =
    input?.tier === Rarity.EPIC &&
    quote?.design &&
    (quote.artReady || state.artEnabled) &&
    quote.ingredients.some(
      (i) =>
        i.quality === MaterialQuality.MIDDLE &&
        i.material !== ResearchMaterial.STABILIZER &&
        i.available < i.amount,
    );
  const estimate = useQuery({
    queryKey: [
      'survey-estimate',
      scoutId,
      input,
      quote?.ingredients,
      data?.gold,
      data?.scouts.find((s) => s.id === scoutId)?.assignment?.id,
      data?.scouts.find((s) => s.id === scoutId)?.training?.endsAt,
    ],
    enabled: !!(choosing && eligible && scoutId && !plan),
    queryFn: ({ signal }) =>
      api.post<HybridSurveyEstimate>(
        '/explorations/scouts/survey/estimate',
        { ...input, scoutId },
        { signal },
      ),
    retry: false,
    staleTime: 0,
  });
  const q = estimate.data;
  function start() {
    if (!scoutId || !q || !input) return;
    if (request.current?.signature !== q.signature)
      request.current = { signature: q.signature, requestId: createRequestId() };
    action.mutate(
      { kind: 'survey', request: { ...input, scoutId, ...request.current } },
      {
        onSuccess: () => {
          request.current = undefined;
          setChoosing(false);
        },
        onError: () => void estimate.refetch(),
      },
    );
  }
  if (scouts.error)
    return (
      <button type="button" className="hybrid-lab__secondary" onClick={() => void scouts.refetch()}>
        탐험가 다시 확인
      </button>
    );
  if (!data || (!plan && !eligible && !data.surveyRefund && !action.error)) return null;
  return (
    <section className="hybrid-lab__survey" aria-label="합성 재료 조사">
      {quote &&
        quote.ingredients
          .filter((i) => i.available < i.amount)
          .map((i) => {
            const enroute = data.scouts
              .flatMap((s) => [s.assignment, ...(s.readyReports ?? [])])
              .reduce(
                (n, a) =>
                  n +
                  (a?.reward.type === 'materials'
                    ? a.reward.items
                        .filter((r) => r.material === i.material && r.quality === i.quality)
                        .reduce((t, r) => t + r.amount, 0)
                    : 0),
                0,
              );
            return enroute ? (
              <p key={i.material}>
                {RESEARCH_MATERIAL_LABELS[i.material]} · 현재 {i.available}개 · 보고서 수령 예정{' '}
                {enroute}개 · 추가 필요 {Math.max(0, i.amount - i.available - enroute)}개
              </p>
            ) : null;
          })}
      {!!data.surveyRefund && (
        <p>금고에 자리가 생기면 미사용 준비비 {num(data.surveyRefund)}골드를 돌려드려요.</p>
      )}
      {plan ? (
        <>
          <strong>
            연속 조사 · {data.scouts.find((s) => s.id === plan.scoutId)?.name} · {plan.started}/
            {plan.total}회 출발
          </strong>
          {parents?.length === 2 && (
            <p>
              {parents.join(' × ')} · {num(plan.prepaid)}골드 선결제
            </p>
          )}
          <p>
            {plan.reserved > 0 ? '남은 예약 ' + num(plan.reserved) + '골드 · ' : ''}
            {plan.skipped ? '생략 ' + plan.skipped + '회 · ' : ''}보고서 {plan.ready}건 준비
            {plan.endsAt > data.serverNow
              ? ' · ' +
                formatDuration(Date.parse(plan.endsAt) - Date.parse(data.serverNow)) +
                ' 후 종료'
              : ''}
          </p>
          <div className="hybrid-lab__actions">
            {plan.ready > 0 && (
              <button
                type="button"
                disabled={action.isPending}
                className="hybrid-lab__action"
                onClick={() => {
                  if (!quote) onUse(plan.selection);
                  action.mutate({ kind: 'survey-claim', id: plan.id });
                }}
              >
                보고서 한 번에 받기
              </button>
            )}
            <button
              className="hybrid-lab__secondary"
              type="button"
              onClick={() => onUse(plan.selection)}
            >
              조합 불러오기
            </button>
            {plan.reserved > 0 && (
              <button
                className="hybrid-lab__secondary"
                type="button"
                disabled={action.isPending}
                onClick={() => action.mutate({ kind: 'survey-cancel', id: plan.id })}
              >
                미출발분 취소
              </button>
            )}
          </div>
        </>
      ) : (
        eligible && (
          <>
            <button
              type="button"
              className="hybrid-lab__secondary"
              aria-expanded={choosing}
              onClick={() => setChoosing((c) => !c)}
            >
              {choosing ? '조사 견적 접기' : active ? '다음 1회분 준비' : '부족분 조사'}
            </button>
            {choosing && (
              <>
                <p>중급 재료 한 번 분량 · 최대 7회 · 현장 누계와 새 조사 성과 제외</p>
                {active && <p>실패 시 반환분은 아직 포함하지 않아 재료가 남을 수 있어요.</p>}
                {!scoutId ? (
                  <Link to="/exploration">탐험가 고용하기</Link>
                ) : (
                  <label className="hybrid-lab__field">
                    탐험가
                    <select value={scoutId} onChange={(e) => choose(e.target.value)}>
                      {data.scouts.map((s) => (
                        <option value={s.id} key={s.id} disabled={!!s.training?.endsAt}>
                          {s.name} · 기동 Lv.{s.mobilityLevel}
                          {s.training?.endsAt && ' · 훈련 중'}
                          {s.assignment || s.readyReports?.length ? ' · 파견 또는 수령 대기' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {data.scouts.some(
                  (s) =>
                    s.id !== scoutId &&
                    [s.assignment, ...(s.readyReports ?? [])].some(
                      (a) =>
                        a?.reward.type === 'materials' &&
                        a.reward.items.some((item) =>
                          quote.ingredients.some(
                            (i) =>
                              i.available < i.amount &&
                              i.material === item.material &&
                              (item.material === ResearchMaterial.MUTATION_CELL
                                ? item.quality === i.quality
                                : item.quality >= i.quality),
                          ),
                        ),
                    ),
                ) && <p>다른 탐험가의 미수령 재료와 겹칠 수 있어요.</p>}
                {estimate.error && <p role="alert">{estimate.error.message}</p>}
                {q && (
                  <>
                    <ol>
                      {itinerary(q.trips).map((t, i) => (
                        <li key={i}>
                          <b>
                            {RESEARCH_MATERIAL_LABELS[t.material]} {t.amount}개
                          </b>{' '}
                          <span>
                            {getScoutSpot(t.spotId)?.name} {t.times}회
                          </span>{' '}
                          <span>{formatDuration(t.seconds * 1000)}</span>{' '}
                          <strong>{num(t.gold)}골드</strong>
                        </li>
                      ))}
                    </ol>
                    {!!q.trips.length && (
                      <p>
                        조사와 합성 합계 {num(q.gold + quote.gold)}골드 · 최대{' '}
                        {formatDuration(q.seconds * 1000)} · 합성비 {num(quote.gold)}골드는 시작할
                        때 별도 결제
                      </p>
                    )}
                    {q.remaining.map((r) => (
                      <p key={r.material}>
                        추가 조사 필요 · {RESEARCH_MATERIAL_LABELS[r.material]} {r.amount}개
                      </p>
                    ))}
                    {q.blockedReason ? (
                      <p>
                        {q.blockedReason} <Link to="/exploration">탐험으로</Link>
                      </p>
                    ) : (
                      <>
                        {q.gold + quote.gold > data.gold && (
                          <p>
                            예약 후 합성비까지 {num(q.gold + quote.gold - data.gold)}골드 더
                            필요해요.
                          </p>
                        )}
                        <button
                          type="button"
                          className="hybrid-lab__action"
                          disabled={action.isPending || estimate.isFetching || !!estimate.error}
                          onClick={start}
                        >
                          {q.trips.length}회 조사 시작 · {num(q.gold)}골드
                        </button>
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </>
        )
      )}
      {action.error && <p role="alert">{action.error.message}</p>}
    </section>
  );
}
