import { useState, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  PARK_POLICIES,
  PARK_POLICY_PLANS,
  availablePreset,
  DINOSAUR_DATA,
  policyById,
} from '@dino-park/game-data';
import {
  PARK_LEADERS,
  PARK_LEADER_IDS,
  isParkLeaderId,
  type PolicyChange,
  type PolicyState,
  type PolicyReading,
} from '@dino-park/shared';
import { api } from '@/api/client';
import { queryKeys } from '@/api/queries';
import { resourcesQueryKey, cancelResourceReads } from '@/api/queries/resources';
import { ParkIcon } from './ParkHud';
import { PolicyLabTargets } from './PolicyLabTargets';
import { prepareExperiments } from './policy-lab-draft';
import './ParkPolicies.css';

const path = '/parks/me/policies';
const key = ['park', 'policies'] as const;
export const usePolicies = (observeOnly = false, enabled = true) =>
  useQuery({
    queryKey: key,
    enabled,
    notifyOnChangeProps: observeOnly ? [] : undefined,
    queryFn: ({ signal }) => api.get<PolicyState>(path, { signal }),
    staleTime: 5000,
    refetchInterval: 30000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
const labels = {
  ready: '조건 충족',
  urgent: '먼저 확인',
  blocked: '조건 확인',
  waiting: '대기',
  done: '기록',
};
const fields = [...new Set(PARK_POLICIES.map((c) => c.field))];
function CardStory({ card }: { card: (typeof PARK_POLICIES)[number] }) {
  const speaker = PARK_LEADER_IDS.find((id) => PARK_LEADERS[id].name === card.leader);
  return (
    <section className="pol-story" aria-label="카드 이야기">
      <h3>{card.heading}</h3>
      <p>{card.story}</p>
      <div className="pol-talk">
        <span>
          {speaker && <img src={'/assets/ui/park-hud/' + speaker + '.webp'} alt="" />}
          <b>{card.leader}</b>
        </span>
        <blockquote>{card.quote}</blockquote>
      </div>
    </section>
  );
}
const destinations: Record<string, string> = {
  '1': '투자 확인',
  '3': '관람길 편집',
  '4': '탐험 지도',
  '6': '교통 확인',
  '8': '탐험 지도',
  '10': '부화실',
  '14': '탐험 지도',
  '15': '부화실',
  '16': '자재 관리',
  '17': '투자 확인',
  '19': '선착장',
  '20': '합성 연구',
  '21': '관람길 편집',
  '7': '관람 공간',
  '22': '탐험 지도',
  '23': '합성 연구',
  '24': '매점 확인',
  '25': '셔틀 확인',
  '29': '탐험 지도',
  '30': '선행 단계',
  '31': '건설',
  '33': '자재 관리',
  '34': '부지 확인',
  '35': '연구 노트',
  '39': '선착장',
  '40': '사파리',
  '41': '합성 연구',
  '42': '위인 관리',
  '43': '사파리',
  '45': '합성 연구',
  '46': '개체 관리',
  '47': '입장 진단',
  '49': '탐험 지도',
  '50': '합성 연구',
};

export function PolicyNotice({ onOpen, quiet = false }: { onOpen: () => void; quiet?: boolean }) {
  const { data } = usePolicies();
  const urgent = data?.readings.find((r) => r.status === 'urgent');
  const row =
    urgent ??
    (data?.proactive && !quiet
      ? data.readings.find((r) => r.id === data.suggestions[0])
      : undefined);
  return (
    <button type="button" className="policy-notice" onClick={onOpen}>
      <span>
        <b>{row ? policyById(row.id)?.field + ' 전문가' : '운영 정책'}</b>
        <small>{row ? row.summary : data?.paused ? '자동 운영 일시정지' : null}</small>
      </span>
      <strong>정책 {data ? data.active.length + '/' + data.slots : ''} ›</strong>
    </button>
  );
}
function selection(s: PolicyState): PolicyChange {
  const { active, revision, paused, goal, nextGoal, reserve, target, second, deadline } = s;
  return {
    active,
    revision,
    paused,
    goal,
    nextGoal,
    reserve,
    target,
    second,
    deadline,
    labPlan: s.labPlan,
    secondLabPlan: s.secondLabPlan,
  };
}

const names = (ids: number[]) =>
  ids.map((id) => policyById(id)?.name).join(' → ') || '카드 없이 기본 운영';
const reviewLabel = (state: PolicyState) => {
  const { review, goldCost } = state.schedule;
  if (review === 'locked')
    return goldCost
      ? '변경 비용 ' + goldCost.toLocaleString('ko-KR') + '골드'
      : 'Lv.' + (state.level + 1) + '에 다시 선택';
  const reason = {
    opening: '첫 선택',
    level: 'Lv.' + state.level + ' 달성',
    milestone: '기념 기록 달성',
    project: '주간 의뢰 달성',
  };
  return reason[review] + ' · 무료 1회';
};

type Props = { onClose: () => void; onBack: () => void; onAction: (row: PolicyReading) => void };
export default function ParkPolicies({ onClose, onBack, onAction }: Props) {
  const q = usePolicies();
  const client = useQueryClient();
  const [tab, setTab] = useState('조언');
  const [field, setField] = useState('');
  const [selected, select] = useState<number>();
  const [filter, show] = useState('보유');
  const [draft, setDraft] = useState<{ base: string; order: number[] }>();
  const [confirmation, setConfirmation] = useState<{ price: number; revision: number }>();
  const body = useRef<HTMLDivElement>(null);
  const top = () => {
    if (body.current) body.current.scrollTop = 0;
  };
  const update = useMutation({
    mutationFn: (change: PolicyChange) => api.put<PolicyState>(path, change),
    onMutate: (v) =>
      Promise.all([
        client.cancelQueries({ queryKey: key }),
        v.confirmGold ? cancelResourceReads(client) : undefined,
      ]),
    onSuccess: (next, sent) => {
      client.setQueryData(key, next);
      setConfirmation(undefined);
      if (sent.confirmGold !== undefined) {
        setDraft(undefined);
        if (sent.confirmGold) {
          void client.invalidateQueries({ queryKey: queryKeys.currency() });
          void client.invalidateQueries({ queryKey: queryKeys.parkOperations() });
          void client.invalidateQueries({ queryKey: resourcesQueryKey });
        }
      }
      top();
    },
    onError: () => {
      setConfirmation(undefined);
      top();
      void q.refetch();
    },
  });
  const state = q.data;
  const busy = update.isPending;
  const go = (id?: number) => {
    select(id);
    setConfirmation(undefined);
    top();
    update.reset();
  };
  const save = (v: Partial<PolicyChange>) => state && update.mutate({ ...selection(state), ...v });
  const card = selected ? policyById(selected) : undefined;
  const row = state?.readings.find((r) => r.id === selected);
  const leader = state && isParkLeaderId(state.leader) ? PARK_LEADERS[state.leader] : undefined;
  const applied = state?.active ?? [];
  const base = applied.join(',');
  const canEdit = !!state && (state.schedule.review !== 'locked' || state.schedule.goldCost > 0);
  const editing = canEdit && draft?.base === base;
  const active = editing ? draft.order : applied;
  const cost = state?.schedule.goldCost ?? 0;
  const reviewing =
    !!state && editing && confirmation?.price === cost && confirmation.revision === state.revision;
  const owned = !!state && !!selected && !!state.unlocked[selected];
  const chosen = !!selected && active.includes(selected);
  const current = !!selected && applied.includes(selected);
  const conflict = active.find((i) => policyById(i)?.axis === card?.axis);
  const prior = selected && state?.earlier[selected];
  const stage = (order: number[], stay = false) => {
    if (!canEdit || busy) return;
    setDraft(order.join(',') === base ? undefined : { base, order });
    setConfirmation(undefined);
    if (!stay) {
      setTab('카드');
      go();
    }
  };
  const move = (i: number) => {
    const next = [...active];
    [next[i - 1], next[i]] = [next[i], next[i - 1]];
    stage(next, true);
  };
  const status = (r: PolicyReading) => (
    <div className="pol-reading" data-state={r.status}>
      <strong>
        {r.estimated ? '예상 · ' : ''}
        {labels[r.status]}
      </strong>{' '}
      {r.summary}
      {r.metrics?.length ? <p>{r.metrics.join(' · ')}</p> : null}
    </div>
  );
  const live =
    state?.suggestions
      .map((i) => state.readings.find((r) => r.id === i))
      .filter((r): r is PolicyReading => !!r) ?? [];
  // Give the player a place to inspect eligible alternatives, without competing with alerts.
  const others =
    state && !state.paused && live.length && live[0].status !== 'urgent'
      ? state.readings.filter(
          (r) => r.status === 'ready' && state.unlocked[r.id] && !state.suggestions.includes(r.id),
        )
      : [];
  return (
    <section className="park-policies" aria-label="운영 정책">
      <header className="park-panel-header">
        <button type="button" onClick={() => (card ? go() : onBack())} aria-label="이전 화면">
          ‹
        </button>
        <h2>{card?.name ?? '운영 정책'}</h2>
        <button type="button" className="park-panel-close" aria-label="정책 닫기" onClick={onClose}>
          <ParkIcon name="close" />
        </button>
      </header>
      <div className="park-panel-body" ref={body}>
        {!state ? (
          <p role="status">
            {q.isError ? '운영 기록을 불러오지 못했어요.' : '운영 내역을 확인하고 있어요.'}
          </p>
        ) : null}
        {q.isError && <button onClick={() => void q.refetch()}>다시 확인</button>}
        {update.error && (
          <p role="alert">{update.error.message || '정책을 확인하고 다시 시도해 주세요.'}</p>
        )}
        {state && leader && (
          <>
            {!card && (
              <nav>
                {['조언', '카드', '목표'].map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={tab === t}
                    onClick={() => {
                      setConfirmation(undefined);
                      setTab(t);
                      top();
                    }}
                  >
                    {t}
                    {t === '카드' ? ' ' + Object.keys(state.unlocked).length + '/50' : ''}
                  </button>
                ))}
              </nav>
            )}
            {state.paused && (
              <p className="pol-stop">
                정책을 쉬고 있어요. 기존 예약과 안전 점검은 계속돼요.{' '}
                <button disabled={busy} onClick={() => save({ paused: false })}>
                  다시 맡기기
                </button>
              </p>
            )}
            {state.once && state.throughTicket && (
              <div className="pol-stop">
                한 번만 적용 · {policyById(state.once)?.name} · 남은 손님{' '}
                {state.throughTicket - state.nextTicket + 1}명{' '}
                <button disabled={busy} onClick={() => save({ trial: 0 })}>
                  그만하기
                </button>
              </div>
            )}
            {!card && tab === '조언' && (
              <>
                <div className="pol-leader">
                  <img src={'/assets/ui/park-hud/' + state.leader + '.webp'} alt="" />
                  <div>
                    <h3>
                      {leader.name} · {applied.length}/{state.slots}장
                    </h3>
                    <p>
                      {applied.length
                        ? applied.map((i) => policyById(i)?.name).join(' · ')
                        : '기본 운영 중이에요. 카드를 골라 원하는 일을 맡겨 보세요.'}
                    </p>
                  </div>
                </div>
                {live.length ? (
                  <>
                    <h3>{policyById(live[0].id)?.field} 전문가</h3>
                    {live.map((r) => (
                      <article key={r.id}>
                        <strong>{policyById(r.id)?.heading}</strong>
                        {status(r)}
                        <div className="pol-actions">
                          <button className="pol-gold" onClick={() => go(r.id)}>
                            {policyById(r.id)?.name} ›
                          </button>
                          <button onClick={() => onAction(r)}>
                            {destinations[r.id] ?? '전시 관리'}
                          </button>
                        </div>
                      </article>
                    ))}
                    {live[0].status !== 'urgent' && (
                      <button disabled={busy} onClick={() => save({ dismiss: state.key })}>
                        같은 상황은 다시 묻지 않기
                      </button>
                    )}
                  </>
                ) : (
                  <p>
                    {state.paused
                      ? '안전 문제가 생기면 알려드려요.'
                      : '지금 확인할 새 제안이 없어요. 상황이 바뀌면 다시 살펴볼게요.'}
                  </p>
                )}
                {!!state.viewing?.length && (
                  <details className="pol-others">
                    <summary>
                      {state.viewing.some((v) => v.warning)
                        ? '관람을 놓친 손님이 많아요'
                        : '퇴장한 손님의 관람 기록'}
                    </summary>
                    {state.viewing.map((v) => (
                      <article key={v.label}>
                        <strong>
                          {v.label}
                          {v.warning ? ' · 관람 확인 필요' : ''}
                        </strong>
                        {v.facts.map((fact) => (
                          <p key={fact}>{fact}</p>
                        ))}
                      </article>
                    ))}
                    <p>
                      관람 지점에 도착한 뒤 3초에 한 종이라도 보이는지 확인해요. 어디에
                      몰렸는지만으로 불만을 판단하지 않아요.
                    </p>
                  </details>
                )}
                {others.length > 0 && (
                  <details className="pol-others">
                    <summary>지금 가능한 다른 제안 {others.length}개</summary>
                    {others.map((r) => {
                      const item = policyById(r.id)!;
                      return (
                        <button key={r.id} onClick={() => go(r.id)}>
                          <b>
                            {item.field} · {item.heading} ›
                          </b>
                          <small>
                            {r.estimated ? '예상 · ' : ''}
                            {r.summary}
                          </small>
                        </button>
                      );
                    })}
                  </details>
                )}
                <div className="pol-actions">
                  <button
                    onClick={() =>
                      !live.length && state.key ? save({ dismiss: undefined }) : void q.refetch()
                    }
                    disabled={busy || q.isFetching}
                  >
                    {q.isFetching ? '확인 중' : '다시 확인'}
                  </button>
                  {!state.paused && (
                    <button onClick={() => save({ paused: true })} disabled={busy}>
                      정책 잠시 끄기
                    </button>
                  )}
                </div>
              </>
            )}
            {!card && tab === '카드' && (
              <>
                <div className="pol-decision">
                  <b>{reviewLabel(state)}</b>
                  {state.leader === 'sora' && <small>소라 특기 +1칸</small>}
                  {editing ? (
                    <>
                      <p>
                        <b>
                          변경안 {active.length}/{state.slots}장
                        </b>{' '}
                        · {names(active)}
                      </p>
                      {reviewing && (
                        <div role="status">
                          <p>현재 · {names(applied)}</p>
                          {cost ? (
                            <p>
                              보유 {state.goldBalance.toLocaleString('ko-KR')}골드 ·{' '}
                              {state.goldBalance >= cost
                                ? '변경 후 ' +
                                  (state.goldBalance - cost).toLocaleString('ko-KR') +
                                  '골드'
                                : (cost - state.goldBalance).toLocaleString('ko-KR') + '골드 부족'}
                            </p>
                          ) : (
                            <p>
                              {state.level < 50
                                ? '다음 변경은 Lv.' + (state.level + 1) + '에 가능해요.'
                                : '다음 무료 변경은 새 기념 기록이나 주간 의뢰 두 분야를 달성할 때 열려요.'}
                            </p>
                          )}
                          {state.paused && <p>확정해도 일시정지는 유지돼요.</p>}
                          {state.once && <p>진행 중인 10명 체험은 종료돼요.</p>}
                        </div>
                      )}
                      <div className="pol-actions">
                        <button
                          disabled={busy}
                          onClick={() => (reviewing ? setConfirmation(undefined) : stage(applied))}
                        >
                          {reviewing ? '다시 고르기' : '변경 취소'}
                        </button>
                        <button
                          className="pol-gold"
                          disabled={busy || (reviewing && cost > state.goldBalance)}
                          onClick={() =>
                            reviewing
                              ? save({ active, trial: 0, confirmGold: cost })
                              : setConfirmation({ price: cost, revision: state.revision })
                          }
                        >
                          {reviewing
                            ? cost
                              ? cost.toLocaleString('ko-KR') + '골드로 확정'
                              : '무료 1회로 확정'
                            : '변경안 확인'}
                        </button>
                      </div>
                    </>
                  ) : (
                    <p>
                      {!canEdit
                        ? '지금은 이야기를 읽거나 목표와 직접 관리 설정을 바꿀 수 있어요.'
                        : cost
                          ? '새 기념 기록이나 주간 의뢰 두 분야를 달성하면 무료로 바꿀 수 있어요.'
                          : '최대 ' +
                            state.slots +
                            '장까지 고르세요. 순서와 구성을 한 번에 확정해요.'}
                    </p>
                  )}
                </div>
                {isParkLeaderId(state.leader) && (
                  <details className="pol-presets">
                    <summary>{leader.name}의 추천 조합</summary>
                    <p>가지고 있는 카드로만 구성해요. 확정하기 전까지 기존 카드가 유지돼요.</p>
                    {PARK_POLICY_PLANS[state.leader].map((p) => {
                      const ids = availablePreset(p.ids, state.unlocked, state.slots);
                      return (
                        <article key={p.name}>
                          <b>{p.name}</b> · {ids.length}/{p.ids.length}장
                          <p>
                            {p.ids
                              .map(
                                (id) =>
                                  (state.unlocked[id] ? '' : '잠김 · ') + policyById(id)?.name,
                              )
                              .join(' / ')}
                          </p>
                          {canEdit && ids.length > 0 && (
                            <button
                              disabled={busy}
                              onClick={(e) => {
                                e.currentTarget.closest('details')?.removeAttribute('open');
                                stage(ids);
                              }}
                            >
                              보유한 {ids.length}장으로 구성
                            </button>
                          )}
                        </article>
                      );
                    })}
                  </details>
                )}
                <details className="pol-order">
                  <summary>
                    {editing ? '변경할 순서' : '적용 순서'} · {active.length}/{state.slots}장
                  </summary>
                  <p>위에서부터 적용해요. 안전과 보호 조건을 먼저 지켜요.</p>
                  {active.map((id, i) => (
                    <div key={id} className="pol-actions">
                      <button onClick={() => go(id)}>
                        <b>
                          {i + 1}. {policyById(id)?.name}
                        </b>{' '}
                        · {labels[state.readings.find((r) => r.id === id)?.status ?? 'waiting']}
                      </button>
                      {canEdit && i > 0 && (
                        <button
                          disabled={busy}
                          aria-label={policyById(id)?.name + ' 위로'}
                          onClick={() => move(i)}
                        >
                          ↑
                        </button>
                      )}
                    </div>
                  ))}
                </details>
                <div className="pol-actions">
                  <select
                    aria-label="보유 여부"
                    value={filter}
                    onChange={(e) => show(e.target.value)}
                  >
                    {['보유', '전체', '미획득', '리더 연계'].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  <select
                    aria-label="전문가 분야"
                    value={field}
                    onChange={(e) => setField(e.target.value)}
                  >
                    <option value="">모든 분야</option>
                    {fields.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </div>
                <div className="pol-cards">
                  {PARK_POLICIES.filter(
                    (c) =>
                      (!field || c.field === field) &&
                      (filter === '전체' ||
                        (filter === '리더 연계'
                          ? leader.name === c.leader
                          : !!state.unlocked[c.id] === (filter === '보유'))),
                  ).map((c) => (
                    <button
                      key={c.id}
                      data-locked={!state.unlocked[c.id]}
                      aria-pressed={active.includes(c.id)}
                      onClick={() => go(c.id)}
                    >
                      <small>
                        {c.field} · {state.unlocked[c.id] ? c.mode : '미획득'}
                      </small>
                      <b>{c.name}</b>
                      <span>{c.heading}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            {!card && tab === '목표' && (
              <PolicyTargets key={state.revision} state={state} save={save} busy={busy} />
            )}
            {card && (
              <>
                <CardStory card={card} />
                <h3>
                  {card.field} 전문가 · {card.mode}
                  {current ? ' · 확정 목록' : ''}
                </h3>
                <p>{card.effect}</p>
                {!owned && (
                  <div className="pol-stop">
                    <b>{card.title}</b>
                    <p>{card.unlock}</p>
                    {state.weeks.length > 0 && card.id >= 7 && card.id <= 46 && (
                      <button
                        disabled={busy}
                        onClick={() => save({ week: state.weeks[0], recover: card.id })}
                      >
                        주간 기록 1회로 받기 · {state.weeks.length}회 남음
                      </button>
                    )}
                  </div>
                )}
                {(owned || row?.status === 'urgent') && row && (
                  <>
                    <b>내 파크 상황</b>
                    {status(row)}
                  </>
                )}
                {owned &&
                  prior &&
                  row &&
                  (row.summary !== prior.summary ||
                    JSON.stringify(row.metrics) !== JSON.stringify(prior.metrics)) && (
                    <p>
                      지난 확인 · {prior.summary} {prior.metrics?.join(' · ')}
                    </p>
                  )}
                {owned && (
                  <div className="pol-actions">
                    {!canEdit ? (
                      <b>{reviewLabel(state)}</b>
                    ) : chosen ? (
                      <button
                        disabled={busy}
                        onClick={() => stage(active.filter((i) => i !== card.id))}
                      >
                        목록에서 빼기
                      </button>
                    ) : !conflict && active.length < state.slots ? (
                      <button
                        disabled={busy}
                        className="pol-gold"
                        onClick={() => stage([...active, card.id])}
                      >
                        목록에 담기
                      </button>
                    ) : (
                      (conflict ? [conflict] : active).map((id) => (
                        <button
                          disabled={busy}
                          key={id}
                          onClick={() => stage(active.map((i) => (i === id ? card.id : i)))}
                        >
                          {policyById(id)?.name} 대신 담기
                        </button>
                      ))
                    )}
                    {row && (
                      <button onClick={() => onAction(row)}>
                        {destinations[card.id] ?? '전시 관리'}
                      </button>
                    )}
                    {row?.status === 'ready' &&
                      [5, 12, 13].includes(card.id) &&
                      !state.paused &&
                      state.schedule.trialAvailable &&
                      !current && (
                        <button disabled={busy} onClick={() => save({ trial: card.id })}>
                          다음 손님 10명만 · 체험 1회
                        </button>
                      )}
                  </div>
                )}
                <details>
                  <summary>판단 기준과 직접 할 일</summary>
                  <p>{card.when}</p>
                  <p>직접 결정 · {card.ask}</p>
                  <p>{card.cost}</p>
                  {PARK_POLICIES.filter((c) => c.axis === card.axis && c.id !== card.id).map(
                    (c) => (
                      <p key={c.id}>함께 적용할 수 없음 · {c.name}</p>
                    ),
                  )}
                </details>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function PolicyTargets({
  state,
  save,
  busy,
}: {
  state: PolicyState;
  save: (change: Partial<PolicyChange>) => void;
  busy: boolean;
}) {
  const [plan, set] = useState({ ...selection(state), manual: state.manual });
  const experiments = prepareExperiments(plan);
  const options = state.goals.map((g) => (
    <option key={g.id} value={g.id}>
      {g.name}
    </option>
  ));
  const [hours, changeHours] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (experiments.error) return;
        save({
          ...plan,
          labPlan: experiments.labPlan,
          secondLabPlan: experiments.secondLabPlan,
          deadline: hours ? state.updatedAt + Number(hours) * 3600000 : plan.deadline,
        });
      }}
    >
      {state.exhibits.length > 0 && (
        <details>
          <summary>전시별 설정 · 직접 관리 {plan.manual?.length ?? 0}곳</summary>
          <p>
            직접 관리하는 전시는 관람 순서와 먹이 자리 자동 배정에서 빠져요. 일반 관람과 급식은
            계속돼요.
          </p>
          {state.exhibits.map(({ id, name }) => (
            <label key={id}>
              {name}
              <select
                value={plan.manual?.includes(id) ? 'manual' : 'park'}
                onChange={(e) =>
                  set({
                    ...plan,
                    manual:
                      e.target.value === 'manual'
                        ? [...new Set([...(plan.manual ?? []), id])]
                        : plan.manual?.filter((n) => n !== id),
                  })
                }
              >
                <option value="park">파크 정책 따름</option>
                <option value="manual">이곳만 직접 관리</option>
              </select>
            </label>
          ))}
        </details>
      )}
      <h3>다음 투자</h3>
      <p>견적과 후보만 비교해요. 골드와 자재를 쓰는 일은 직접 결정해요.</p>
      {(['goal', 'nextGoal'] as const).map((k, i) => (
        <label key={k}>
          {i ? '두 번째' : '첫 번째'} 목표
          <select
            value={plan[k] ?? ''}
            onChange={(e) =>
              set({
                ...plan,
                [k]: e.target.value || undefined,
                ...(!i && !e.target.value ? { nextGoal: undefined } : {}),
              })
            }
          >
            <option value="">지정 해제</option>
            {plan[k] && !state.goals.some((g) => g.id === plan[k]) && (
              <option value={plan[k]}>이전 견적 종료</option>
            )}
            {options}
          </select>
        </label>
      ))}
      <label>
        남겨 둘 골드
        <input
          type="number"
          min="0"
          max="2147483647"
          value={plan.reserve ?? ''}
          placeholder="직접 지정 안 함"
          onChange={(e) =>
            set({ ...plan, reserve: e.target.value ? Number(e.target.value) : undefined })
          }
        />
      </label>
      <h3>전시·탐험과 합성 목표</h3>
      <p>전시와 탐험에 쓸 종을 골라요. 원종 두 종을 고르면 이번 합성의 부모로도 비교해요.</p>
      {(['target', 'second'] as const).map((k, i) => (
        <label key={k}>
          {i ? '두 번째 종' : '목표 종'}
          <select
            disabled={k === 'second' && !plan.target}
            value={plan[k] ?? ''}
            onChange={(e) =>
              set({
                ...plan,
                [k]: e.target.value || undefined,
                ...(!i && !e.target.value ? { second: undefined } : {}),
              })
            }
          >
            <option value="">자동 비교</option>
            {DINOSAUR_DATA.map((s) => (
              <option key={s.id} value={s.id} disabled={s.id === (i ? plan.target : plan.second)}>
                {s.nameKo}
              </option>
            ))}
          </select>
        </label>
      ))}
      {experiments.notice && (
        <p role="status" className="pol-stop">
          {experiments.notice}
        </p>
      )}
      {!experiments.exhibitOnly && (
        <PolicyLabTargets
          plan={{ ...plan, labPlan: experiments.labPlan, secondLabPlan: experiments.secondLabPlan }}
          update={(patch) => set({ ...plan, ...patch })}
        />
      )}
      {experiments.error && <p role="alert">{experiments.error}</p>}
      <label>
        귀환까지 남은 시간
        <input
          type="number"
          value={hours}
          min="1"
          max="720"
          placeholder="시간 단위"
          onChange={(e) => changeHours(e.target.value)}
        />
      </label>
      {plan.deadline && (
        <button
          type="button"
          onClick={() => {
            set({ ...plan, deadline: undefined });
            changeHours('');
          }}
        >
          {new Date(plan.deadline).toLocaleString('ko-KR')} 마감 해제
        </button>
      )}
      <button className="pol-gold" disabled={busy || !!experiments.error}>
        목표 저장
      </button>
    </form>
  );
}
