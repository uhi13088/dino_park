import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ParkProjectsState, ProjectStep } from '@dino-park/shared';
import { api } from '@/api/client';
import { queryKeys } from '@/api/queries';
import { resourcesQueryKey } from '@/api/queries/resources';
import ParkGuideMissions from './ParkGuideMissions';
import './ParkProjectsPanel.css';

const root = '/parks/me/growth/projects';
const key = [...queryKeys.park, 'projects'];
const fields = { operations: '운영', care: '사육', field: '탐험', genetics: '유전' };
const date = (ms: number) =>
  new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'numeric',
    day: 'numeric',
  }).format(ms);
type Props = {
  close: () => void;
  history: () => void;
  operations: () => void;
  resources: () => void;
  habitat: (id: string) => void;
  animal: (id: string) => void;
};
export default function ParkProjectsPanel(props: Props) {
  const cache = useQueryClient();
  const areaDetails = useRef<HTMLDetailsElement>(null);
  const [showAreas, setShowAreas] = useState(false);
  const [notice, setNotice] = useState('');
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.get<ParkProjectsState>(root, { signal }),
    refetchInterval: 15000,
  });
  const send = useMutation({
    mutationFn: (command: string) => api.post<ParkProjectsState>(root + '/' + command, {}),
    onMutate: async () => {
      setNotice('');
      await cache.cancelQueries({ queryKey: key });
    },
    onSuccess: (next, cmd) => {
      cache.setQueryData(key, next);
      if (cmd.startsWith('claim/')) {
        void cache.invalidateQueries({ queryKey: resourcesQueryKey });
        const item = next.supplies.find((s) => cmd.startsWith('claim/' + s.material + '?'));
        if (item) setNotice(item.label + ' +' + item.amount);
      }
      if (cmd.startsWith('plaque/')) setNotice('전시에 기념 표찰을 달았어요.');
    },
  });
  const state = query.data,
    path = state?.paths.find((p) => p.id === state.pin);
  const week = state?.week,
    tour = state?.tour;
  const live = !!state && !!tour && tour.end > state.now;
  function step(s: ProjectStep) {
    const search = new URLSearchParams({ from: 'growth', stage: '49' });
    if (s.technology) search.set('technology', s.technology);
    if (s.mission) search.set('mission', s.mission);
    if (s.hatch) search.set('hatch', s.hatch);
    if (s.spot) search.set('spot', s.spot);
    if (s.building) search.set('facility', s.building);
    const target =
      s.technology || s.building
        ? '/research'
        : s.panel === 'hybrid'
          ? '/research/hybrids'
          : '/exploration';
    const run = s.dinosaur
      ? () => props.animal(s.dinosaur!)
      : s.panel === 'operations'
        ? props.operations
        : s.panel === 'care'
          ? () => {
              setShowAreas(true);
              requestAnimationFrame(() =>
                areaDetails.current?.scrollIntoView?.({ block: 'start' }),
              );
            }
          : undefined;
    return (
      <div className="rebuild__step">
        <span>
          {s.reason}
          {s.shortage && (
            <>
              <br />
              부족한 자재 · {s.shortage}
            </>
          )}
        </span>
        {s.shortage && <button onClick={props.resources}>자재 구매</button>}
        {!s.label ? null : run ? (
          <button className="rebuild__go" onClick={run}>
            {s.label}
          </button>
        ) : (
          <Link className="rebuild__go" to={target + '?' + search}>
            {s.label}
          </Link>
        )}
      </div>
    );
  }
  return (
    <section aria-labelledby="rebuild-title" className="park-growth rebuild">
      <header>
        <h2 id="rebuild-title">
          재건 목표 <small>Lv.50</small>
        </h2>
        <button onClick={props.history}>성장 기록</button>
        <button onClick={props.close} aria-label="재건 목표 닫기">
          닫기
        </button>
      </header>
      <div className="rebuild__content">
        {query.isPending && <p role="status">전시 기록을 불러오고 있어요.</p>}
        {query.error && (
          <p role="alert">
            {query.error.message} <button onClick={() => void query.refetch()}>다시 시도</button>
          </p>
        )}
        {state && path && week && (
          <>
            <nav aria-label="먼저 볼 재건 목표">
              {state.paths.map((p) => (
                <button
                  key={p.id}
                  aria-pressed={p.id === state.pin}
                  disabled={send.isPending}
                  onClick={() => send.mutate('pin/' + p.id)}
                >
                  {fields[p.id]}
                </button>
              ))}
            </nav>
            <div className="rebuild__main">
              <h3>
                {path.title} {path.done && <small>달성</small>}
              </h3>
              <p>{path.detail}</p>
              {step(path.step)}
              {path.id === 'operations' && (
                <details>
                  <summary>영업 상세</summary>
                  <small>
                    입장·숙박·탑승 매출에서 기본 유지비와 매점 재료비를 뺀 참고액{' '}
                    {state.openingNet.toLocaleString('ko-KR')}골드
                  </small>
                </details>
              )}
            </div>
            <p>
              지금까지의 기록 ·{' '}
              {state.paths
                .filter((p) => p.done)
                .map((p) => fields[p.id])
                .join(' · ') || '첫 기록에 도전해 보세요'}
            </p>
            <div className="rebuild__week">
              <h3>
                이번 주 의뢰
                <small>
                  {week.claimed
                    ? '이번 주 수령 완료'
                    : Math.min(2, week.completed.length) + '/2 분야'}{' '}
                  · {date(week.end - 1)}까지
                </small>
              </h3>
              <p>평소 활동이 자동으로 기록돼요. 두 분야를 달성하면 보급을 받아요.</p>
              <details>
                <summary>
                  조건 보기 · {week.completed.map((id) => fields[id]).join(' · ') || '자동 집계 중'}
                </summary>
                <p>
                  추천 활동 · {week.title} · {week.description}
                </p>
                <p>운영 · 혼잡 개선 후 10분·10명 또는 쾌적 관람 60분·60명</p>
                <p>사육 · 이번 주에 돌본 전시로 쾌적 관람 또는 안정 운영 12시간·250명</p>
                <p>탐험 · 서로 다른 일반 조사 보고서 {week.surveys}/2건</p>
                {week.surveyStep && step(week.surveyStep)}
                <p>유전 · 합성 결과 수령 또는 직접 만든 한 계통의 관람 {week.genetics}/60명</p>
                <small>
                  한국 시간 월요일 0시 갱신 · 같은 전시에서는 앞서 인정한 구간 다음부터 집계해요.
                </small>
              </details>
              {state.pending.length > 0 && (
                <fieldset disabled={send.isPending}>
                  <legend>
                    {date(state.pending[0] - 1)} 마감분 · 한 가지 선택 ({state.pending.length}회
                    보관)
                  </legend>
                  {state.supplies.map((s) => (
                    <button
                      key={s.material}
                      disabled={!!s.missingRoom}
                      onClick={() =>
                        send.mutate('claim/' + s.material + '?week=' + state.pending[0])
                      }
                    >
                      {s.label} {s.amount}
                      {s.missingRoom > 0 && ' · 빈칸 ' + s.missingRoom + ' 필요'}
                    </button>
                  ))}
                </fieldset>
              )}
              {notice && <p role="status">{notice}</p>}
            </div>
            {send.error && <p role="alert">{send.error.message}</p>}
            <details
              ref={areaDetails}
              open={showAreas}
              onToggle={(e) => setShowAreas(e.currentTarget.open)}
            >
              <summary>전시별 돌봄과 특별 관람 · 표찰 {state.plaques}개</summary>
              <p>
                스트레스 주의 없이 쾌적 관람은 혼잡 0%·만족 75점 이상, 안정 운영은 혼잡 10%
                이하·만족 70점 이상이에요.
              </p>
              <p>특별 관람은 30분간 새 손님 10명 중 1명을 안내해요. 입장객과 요금은 그대로예요.</p>
              {tour && (
                <div className="rebuild__tour">
                  <strong>
                    {tour.name} ·{' '}
                    {live
                      ? Math.ceil((tour.end - state.now) / 60000) + '분 남음'
                      : (tour.stop ?? '안내 완료')}
                  </strong>
                  <p>
                    목적지 변경 {tour.moved}명 · 전체 도착{' '}
                    {Object.values(tour.before).reduce((n, r) => n + r.guests, 0)} →{' '}
                    {Object.values(tour.after).reduce((n, r) => n + r.guests, 0)}명
                  </p>
                  <small>직전 약 30분 → 안내 중 누계 · 혼잡과 만족은 예상 방문 기준</small>
                  {live && (
                    <button disabled={send.isPending} onClick={() => send.mutate('tour/stop')}>
                      안내 종료
                    </button>
                  )}
                </div>
              )}
              {state.areas.map((a) => {
                const before = tour?.before[a.id],
                  after = tour?.after[a.id];
                return (
                  <article key={a.id}>
                    <strong>
                      {a.plaque && '★ '}
                      {a.name} · {a.type}
                    </strong>
                    <p>
                      {a.reason || '안정'} · 혼잡 {a.crowd}% · 만족 {a.satisfaction}점
                    </p>
                    <p>
                      이번 주 {week.completed.includes('operations') ? '사육' : '운영'} · 쾌적{' '}
                      {a.quietMinutes}분·{a.quiet}명 / 안정 {a.minutes}분·{a.visits}명
                    </p>
                    {before && after && (
                      <p>
                        도착 {before.guests} → {after.guests}명 · 혼잡 {before.crowd} →{' '}
                        {after.crowd}% · 만족 {before.satisfaction} → {after.satisfaction}점
                      </p>
                    )}
                    <button onClick={() => props.habitat(a.id)}>서식지</button>
                    {a.feedId && <button onClick={() => props.animal(a.feedId!)}>돌보기</button>}
                    {!a.plaque && state.plaques > 0 && (
                      <button
                        disabled={send.isPending}
                        onClick={() => send.mutate('plaque/' + a.id)}
                      >
                        표찰 달기
                      </button>
                    )}
                    {!live &&
                      state.areas.length >= 2 &&
                      (!a.tourBlock ? (
                        <button
                          disabled={send.isPending}
                          onClick={() => send.mutate('tour/' + a.id)}
                        >
                          특별 관람 시작
                        </button>
                      ) : (
                        <small>{a.tourBlock}</small>
                      ))}
                  </article>
                );
              })}
              {!state.areas.length && <p>정상 개장 후 관람길이 연결된 전시를 확인하세요.</p>}
              <small>
                주간 의뢰 2주 완료마다 기념 표찰 1개 · 지금까지 {state.completedWeeks}주 완료
              </small>
            </details>
            {state.lab && (
              <details>
                <summary>다음 연구소 투자 · {state.lab.label}</summary>
                {step(state.lab)}
              </details>
            )}
            {state.legacy.length > 0 && (
              <details>
                <summary>보유 공룡 전시 기록</summary>
                <p>
                  직접 발굴·합성 기록과 별도로 30명 이상이 관람했어요. {state.legacy.join(' · ')}
                </p>
              </details>
            )}
            <details>
              <summary>이전 미션과 남은 보급</summary>
              <ParkGuideMissions stage={49} />
            </details>
          </>
        )}
      </div>
    </section>
  );
}
