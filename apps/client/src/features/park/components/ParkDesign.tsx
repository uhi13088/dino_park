import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import type {
  DesignState,
  DesignCommand,
  DesignCount,
  DesignPicture,
  DesignBuilding,
  DesignRecord,
} from '@dino-park/shared';
import { useAuthStore } from '@/stores/useAuthStore';
import {
  getParkDesign,
  updateParkDesign,
  leaderPlaces,
  perkPurpose,
  perks,
  symbols,
} from '../design-api';
import { DesignWorkshop } from './DesignWorkshop';
import { DesignGuest } from './DesignGuest';
import { DesignField } from './DesignField';
import { ParkIcon } from './ParkHud';
import type { DesignToolProps } from './design-tools';
import './ParkDesign.css';

export const useDesign = (enabled: boolean) => {
  const id = useAuthStore((s) => s.park?.id);
  return useQuery({
    queryKey: ['park-design', id],
    queryFn: getParkDesign,
    enabled: enabled && !!id,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 30000,
  });
};
const icon = (z: string | undefined) =>
  ({ leaf: '❧', sun: '☀', wave: '≈', peak: '▲' })[z ?? 'leaf'];
export function DesignLink({ level, onOpen }: { level: number; onOpen: () => void }) {
  if (level < 25) return null;
  return (
    <button type="button" className="policy-notice design-link" onClick={onOpen}>
      <strong>파크 설계</strong>
      <small>
        Lv.{level} · {perkPurpose(level)} · {perks[Math.min(level, 50) - 25]} ›
      </small>
    </button>
  );
}
type Props = {
  back: () => void;
  close: () => void;
  go: (action: string, id?: string) => void;
  initial?: string;
  feature?: number;
};
export default function ParkDesign({ back, close, go, initial, feature: start }: Props) {
  const q = useDesign(true),
    s = q.data,
    cache = useQueryClient();
  const [selected, select] = useState(initial);
  const [choice, pick] = useState(start ?? 0);
  const z = s?.design.zones.find((a) => a.id === selected) ?? s?.design.zones[0];
  const body = useRef<HTMLDivElement>(null);
  const id = useAuthStore((v) => v.park?.id);
  const change = useMutation({
    mutationFn: ({ revision, cmd }: { revision: number; cmd: DesignCommand }) =>
      updateParkDesign(revision, cmd),
    onSuccess: (data, { cmd }) => {
      cache.setQueryData(['park-design', id], data);
      if (cmd.kind === 'add') select(data.design.zones.at(-1)?.id);
    },
    onError: () => void q.refetch(),
  });
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [choice, selected]);
  const tools =
    s && z
      ? {
          state: s,
          zone: z,
          feature: choice,
          busy: change.isPending,
          reload: () => void q.refetch(),
          go: (action: string, id?: string) =>
            go(
              action,
              id ?? s.workshop.plots.find((b) => b.habitat && z.buildings.includes(b.id))?.id,
            ),
          save: (cmd: DesignCommand) => change.mutate({ revision: s.design.revision, cmd }),
        }
      : undefined;
  const open = (n: number) => {
    change.reset();
    pick(n);
  };
  return (
    <section className="park-policies park-design">
      <header className="park-panel-header">
        <button
          type="button"
          aria-label="설계 이전 화면"
          onClick={() => (choice ? open(0) : back())}
        >
          ‹
        </button>
        <h2>
          {choice === 1 && s ? leaderPlaces[s.leader] : choice ? perks[choice - 25] : '파크 설계'}
        </h2>
        <button className="park-panel-close" aria-label="설계 닫기" onClick={close}>
          <ParkIcon name="close" />
        </button>
      </header>
      {change.error ? (
        <p role="alert">{change.error.message}</p>
      ) : change.isSuccess ? (
        <small role="status">내 파크에 저장했어요.</small>
      ) : null}
      <div className="park-panel-body" ref={body}>
        {!tools || !s || !z ? (
          q.isError ? (
            <button onClick={() => void q.refetch()}>다시 불러오기</button>
          ) : (
            <p>시설과 관람길을 확인하고 있어요.</p>
          )
        ) : (
          <>
            <div className="design-switch">
              <label>
                구역{' '}
                <select value={z.id} onChange={(e) => select(e.target.value)}>
                  {s.design.zones.map((o) => (
                    <option key={o.id} value={o.id}>
                      {icon(o.emblem)} {o.name} · 시설 {o.buildings.length}곳
                    </option>
                  ))}
                </select>
              </label>
              <button onClick={() => open(choice === 25 ? 0 : 25)}>
                {choice === 25 ? '목록' : '편집'}
              </button>
            </div>
            {!choice ? (
              <Menu state={s} open={open} />
            ) : (
              <fieldset disabled={tools.busy} key={choice + '-' + z.id + '-' + s.design.revision}>
                {[27, 28, 29, 34, 36, 37, 39, 42, 43, 47, 48].includes(choice) ? (
                  <DesignWorkshop {...tools} />
                ) : (
                  <>
                    <Common {...tools} open={open} />
                    {[1, 30, 35, 40, 45, 50].includes(choice) &&
                      (s.guest ? <DesignGuest {...tools} /> : <DesignField {...tools} />)}
                  </>
                )}
              </fieldset>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Menu({ state: s, open }: { state: DesignState; open: (n: number) => void }) {
  const lv = s.level;
  return (
    <div className="design-tool">
      <button className="design-main" onClick={() => open(1)}>
        {leaderPlaces[s.leader]} ·{' '}
        {s.leader === 'ines'
          ? '합성 결과 예측하기'
          : s.leader === 'nadia'
            ? '공사 순서 비교하기'
            : '리더에게 맡기기'}{' '}
        ›
      </button>
      <p>
        {
          {
            alex: '급식을 앞당기거나 무리가 편하게 먹을 자리를 골라요.',
            mira: '손님이 몰리는 쪽에 빈 관람석을 나눠 주세요.',
            leo: '알을 찾았을 때와 놓쳤을 때 갈 곳을 정하고 준비비를 승인하세요.',
            ines: '자손이 들어갈 우리부터 확인해요. 합성은 연구소에서 직접 시작해요.',
            sora: '어느 배편에 어떤 공룡을 먼저 소개할지 정해요.',
            nadia: '지금 지을 곳과 자재를 남겨 둘 곳을 골라요. 착공은 직접 결정해요.',
            yujin: '걸어서 갈 곳과 버스로 갈 곳을 비교하고 왕복 비용을 확인해요.',
            mateo: '체험관의 탑승과 기록회 일정을 정해요. 경기 후에는 휴식이 필요해요.',
          }[s.leader]
        }
      </p>
      <button onClick={() => open(lv)}>
        이번 레벨 · {perkPurpose(lv)} · {perks[lv - 25]} ›
      </button>
      {(['운영과 일정', '전시와 안내판', '배치와 공사', '관람길과 결과'] as const).map(
        (group, i) => {
          const items = [
            [25, 30, 35, 40, 45, 50],
            [26, 31, 32, 33, 38, 41, 46, 49],
            [27, 28, 34, 36, 37, 42, 47],
            [29, 39, 43, 44, 48],
          ][i].filter((n) => n <= lv);
          return items.length ? (
            <section key={group}>
              <h3>{group}</h3>
              <div className="design-grid">
                {items.map((n) => (
                  <button key={n} onClick={() => open(n)}>
                    <small>
                      Lv.{n} · {perkPurpose(n)}
                    </small>
                    {perks[n - 25]}
                  </button>
                ))}
              </div>
            </section>
          ) : null;
        },
      )}
      {lv < 50 && <p>다음 레벨 · {perks[lv - 24]}</p>}
    </div>
  );
}
const toggle = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id];
function name(b: DesignBuilding) {
  return b.name + ' (' + b.x + ', ' + b.y + ')';
}
function Drawing({
  buildings,
  selected,
  pick,
  mark,
}: {
  buildings: DesignBuilding[];
  selected?: string[];
  pick?: (id: string) => void;
  mark?: string;
}) {
  const xs = buildings.map((b) => b.x),
    ys = buildings.map((b) => b.y);
  const left = Math.min(0, ...xs) - 1,
    top = Math.min(0, ...ys) - 1,
    w = Math.max(...xs, 19) - left + 2,
    h = Math.max(...ys, 19) - top + 2;
  return (
    <div className="design-drawing" aria-label="시설 배치도">
      {buildings.map((b, i) => (
        <button
          key={b.id}
          type="button"
          disabled={!pick}
          title={name(b)}
          aria-label={name(b)}
          aria-pressed={selected?.includes(b.id)}
          data-mark={mark === b.id}
          onClick={() => pick?.(b.id)}
          style={{ left: (100 * (b.x - left)) / w + '%', top: (100 * (b.y - top)) / h + '%' }}
        >
          {i + 1}
        </button>
      ))}
    </div>
  );
}
function Photo({ p, old }: { p: DesignPicture; old?: DesignPicture }) {
  return (
    <article>
      <b>
        {new Date(p.at).toLocaleDateString('ko-KR')} · 완공 {p.buildings.length}곳
      </b>
      <Drawing
        buildings={p.buildings}
        selected={p.buildings
          .filter((b) => !old?.buildings.some((o) => o.id === b.id && o.x === b.x && o.y === b.y))
          .map((b) => b.id)}
      />
      <p>{p.stars.join(' · ') || '소개판 없음'}</p>
      <small>첫 수집 기록 · {p.births.join(' / ') || '남아 있는 기록이 없어요.'}</small>
      <details>
        <summary>시설 위치 보기</summary>
        {p.buildings.map((b, i) => (
          <p key={b.id}>
            {i + 1}. {name(b)}
          </p>
        ))}
      </details>
    </article>
  );
}
function metric(c?: DesignCount) {
  if (!c?.n) return '완료한 표를 기다려요.';
  return (
    c.n +
    '명 · 도착 실패 ' +
    c.miss +
    '명 · 공룡을 못 본 손님 ' +
    (c.n - c.seen) +
    '명 · 도착 평균 ' +
    (c.served ? (c.first / c.served).toFixed(1) + '초' : '기록 없음')
  );
}
function Common({
  state: s,
  zone: z,
  feature: n,
  save,
  go,
  open,
}: DesignToolProps & { open: (n: number) => void }) {
  const d = s.design;
  const [title, setTitle] = useState(z.name),
    [next, add] = useState(''),
    [emblem, setEmblem] = useState(z.emblem ?? 'leaf');
  const [members, setMembers] = useState(z.buildings);
  const [target, setTarget] = useState(d.link?.[1] ?? z.id);
  const [slot, setSlot] = useState(0),
    [plan, setPlan] = useState(d.plan ?? '');
  const [selected, pick] = useState(
    (n === 31 ? z.pair : n === 38 ? d.family : n === 33 ? d.notes : d.origins) ?? [],
  );
  const [filter, search] = useState('');
  const [future, setFuture] = useState(z.future?.home ?? '');
  const [report, setReport] = useState(z.future?.report ?? '');
  const empty = s.workshop.plots.filter(
    (b) =>
      b.habitat && z.buildings.includes(b.id) && !s.workshop.animals.some((a) => a.home === b.id),
  );
  const matching = selected.map((id) => s.records.find((a) => a.id === id)).filter((a) => !!a);
  const comparison = d.zones.find((o) => o.id === d.comparison?.zone);
  const notice =
    n === 38
      ? matching.length === 1
        ? '성장 기록'
        : matching.some(
              (a) =>
                a?.parents && matching.every((b) => b === a || a.parents?.includes(b!.species!)),
            )
          ? '부모 종과 자손'
          : '같은 산지에서 알을 회수한 종'
      : n === 41
        ? '현장과 우리'
        : '길가 노트';
  const set = (kind: string, value: unknown) => save({ kind, value, zone: z.id });
  const local = s.records.filter((r) => r.home && z.buildings.includes(r.home));
  const animals = local.filter((r) => r.species);
  const one = (r: DesignRecord) => (
    <option key={r.id} value={r.id}>
      {r.name}
    </option>
  );
  const choice = (
    label: string,
    value: string | undefined,
    records: DesignRecord[],
    change: (v: string) => void,
  ) => (
    <label>
      {label}
      <select value={value ?? ''} onChange={(e) => change(e.target.value)}>
        <option value="">선택 안 함</option>
        {records.map(one)}
      </select>
    </label>
  );
  const max = s.level >= 50 ? 4 : s.level >= 35 ? 3 : 2;
  if (n === 1) return null;
  return (
    <div className="design-tool">
      {n === 25 && (
        <>
          <label>
            구역 이름
            <input maxLength={16} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          {Object.entries(symbols).map(([key, text]) => (
            <button key={key} aria-pressed={key === emblem} onClick={() => setEmblem(key)}>
              {icon(key)} {text}
            </button>
          ))}
          <p>
            시설을 골라 구역으로 묶어요. 땅이나 자재는 들지 않아요. 다른 구역으로 옮기려면 여기에서
            먼저 빼고 저장하세요.
          </p>
          <Drawing
            buildings={s.buildings}
            selected={members}
            pick={(id) => {
              if (!d.zones.some((o) => o.id !== z.id && o.buildings.includes(id)))
                setMembers(toggle(members, id));
            }}
          />
          <div className="design-grid">
            {s.buildings.map((b, i) => {
              const other = d.zones.find((o) => o.id !== z.id && o.buildings.includes(b.id));
              return (
                <button
                  key={b.id}
                  disabled={!!other}
                  aria-pressed={members.includes(b.id)}
                  onClick={() => setMembers(toggle(members, b.id))}
                >
                  {i + 1}. {name(b)} {other?.name}
                </button>
              );
            })}
          </div>
          <button
            className="design-main"
            onClick={() => set('zone', { name: title, buildings: members, emblem })}
          >
            시설 {members.length}곳 저장
          </button>
          {d.zones.length < max && (
            <>
              <input
                aria-label="새 구역 이름"
                maxLength={16}
                placeholder="새 구역 이름"
                value={next}
                onChange={(e) => add(e.target.value)}
              />
              <button disabled={!next.trim()} onClick={() => set('add', next)}>
                구역 만들기 · {d.zones.length}/{max}
              </button>
            </>
          )}
          {d.zones.length > 1 && (
            <details>
              <summary>구역 정리</summary>
              <p>시설은 남고, 이 구역의 설정과 초안은 사라져요.</p>
              <button onClick={() => set('remove', true)}>이 구역 해제</button>
            </details>
          )}
        </>
      )}
      {(n === 26 || n === 32) && (
        <>
          <p>
            {n === 26
              ? '길가에 이 구역의 공룡 한 마리를 소개해요.'
              : '지금 실제로 공룡이 보이는 자리예요. 거리가 먼 자리도 확인해 보세요. 손님이 몰리지 않는다는 보장은 없어요.'}
          </p>
          {n === 32 && local.some((a) => a.warning) && (
            <strong>돌봄이 필요한 전시가 있어요.</strong>
          )}
          {(n === 26 ? animals : local.filter((a) => a.id.startsWith('f_'))).map((a) => (
            <article key={a.id}>
              <b>
                {a.name} {a.warning ? ' · 돌봄 주의' : ''}
              </b>
              <p>{a.detail}</p>
              <button
                aria-pressed={(n === 26 ? z.sign : z.lookout) === a.id}
                onClick={() => set(n === 26 ? 'sign' : 'lookout', a.id)}
              >
                여기에 표시
              </button>
            </article>
          ))}
          {!animals.length && <p>구역에 전시 중인 서식지를 넣어 주세요.</p>}
          {n === 32 && animals.length > 0 && !local.some((a) => a.id.startsWith('f_')) && (
            <p>지금은 공룡이 보이는 자리가 없어요. 관람길과 시야를 확인하세요.</p>
          )}
          <button onClick={() => set(n === 26 ? 'sign' : 'lookout', null)}>표시 지우기</button>
          <button
            onClick={() =>
              n === 26 ? go('roads') : go('keeper', local.find((a) => a.warning)?.home)
            }
          >
            {n === 26 ? '관람길 편집' : '돌봄 확인'}
          </button>
        </>
      )}
      {n === 30 && (
        <>
          <p>이 구역의 소개판과 리더가 준비한 장면을 정문에 걸어요. 광고 수요는 그대로예요.</p>
          <button onClick={() => set('spotlight', d.spotlight === z.id ? null : true)}>
            {d.spotlight === z.id ? '정문에서 내리기' : '정문에 소개하기'}
          </button>
          <button onClick={() => open(26)}>공룡 소개판</button>
        </>
      )}
      {n === 31 && (
        <>
          <p>함께 볼 두 마리를 고르세요. 같은 개체를 고르면 볼 수 있는 자리가 두 곳 필요해요.</p>
          {[0, 1].map((i) => (
            <div key={i}>
              {choice(i ? '다음' : '먼저', selected[i], animals, (v) => {
                const ids = [...selected];
                ids[i] = v;
                pick(ids);
              })}
            </div>
          ))}
          <button onClick={() => set('pair', selected.filter(Boolean))}>한 쌍 저장</button>
          <button onClick={() => set('pair', [])}>해제</button>
        </>
      )}
      {[33, 38, 41].includes(n) && (
        <>
          <p>
            {n === 38
              ? '부모 종과 자손, 같은 지역에서 찾은 두 종을 고르세요. 한 마리만 고르면 입수일과 지금 레벨을 표시해요.'
              : n === 41
                ? '보고서에서 알을 찾은 지역과 같은 종이 있는 전시를 연결해요. 파견이나 수송은 시작하지 않아요.'
                : '직접 기른 개체나 회수한 알, 받은 보고서를 세 건까지 소개해요.'}
          </p>
          {matching.length > 0 && (
            <article>
              <b>{notice}</b>
              {matching.map((r) => {
                const house = s.buildings.find(
                  (b) =>
                    b.id ===
                    s.records.find((a) => r?.species && r.species === a.species && a.home)?.home,
                );
                return (
                  <p key={r!.id}>
                    {r!.name}
                    {n === 41 ? ' → ' + (house ? name(house) : '아직 전시하지 않았어요') : ''}
                  </p>
                );
              })}
            </article>
          )}
          {n === 41 && (
            <details>
              <summary>빈 우리에 전시 계획 남기기</summary>
              {empty.length ? (
                <>
                  <select
                    aria-label="빈 서식지"
                    value={future}
                    onChange={(e) => setFuture(e.target.value)}
                  >
                    <option value="">빈 우리 선택</option>
                    {empty.map((b) => (
                      <option key={b.id} value={b.id}>
                        {name(s.buildings.find((a) => a.id === b.id)!)}
                      </option>
                    ))}
                  </select>
                  {choice(
                    '희망하는 종',
                    report,
                    s.records.filter((r) => r.region && r.species),
                    setReport,
                  )}
                  <p>입주 전 서식 환경과 합사 조건을 따로 확인하세요.</p>
                  <button
                    disabled={!future || !report}
                    onClick={() => set('future', { home: future, report })}
                  >
                    계획 남기기
                  </button>
                </>
              ) : (
                <p>이 구역에는 비어 있는 서식지가 없어요.</p>
              )}
              {z.future && <button onClick={() => set('future', null)}>계획 지우기</button>}
            </details>
          )}
          <input
            aria-label="기록 검색"
            placeholder="종 이름이나 조사 지역"
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
          {s.records
            .filter(
              (r) =>
                !r.id.startsWith('f_') &&
                (n === 38 ? r.home : n === 41 ? r.region && r.species : true),
            )
            .filter((r) => selected.includes(r.id) || (r.name + r.detail).includes(filter))
            .sort((a, b) => +selected.includes(b.id) - +selected.includes(a.id))
            .map((r) => (
              <button
                key={r.id}
                aria-pressed={selected.includes(r.id)}
                disabled={selected.length >= 3 && !selected.includes(r.id)}
                onClick={() => pick(toggle(selected, r.id))}
              >
                {r.name}
                <small>{r.detail}</small>
              </button>
            ))}
          <div className="design-foot">
            <button
              onClick={() => set(n === 33 ? 'notes' : n === 38 ? 'family' : 'origins', selected)}
            >
              전시 저장 · {selected.length}/3
            </button>
            <button onClick={() => go(n === 38 ? 'research' : 'exploration')}>
              {n === 38 ? '연구소' : '탐험'}
            </button>
          </div>
        </>
      )}
      {n === 35 && (
        <p>
          {s.level >= 50
            ? '네 구역을 각각 운영할 수 있어요.'
            : '세 구역 중 두 곳을 따로 운영할 수 있어요.'}{' '}
          위에서 구역을 바꿔 다른 안을 저장하세요. 정책은 파크 전체가 공유해요.
        </p>
      )}
      {n === 40 && (
        <>
          <p>다른 구역까지 잇거나 한 구역에서 다음 순서를 정해요. 아래에서 실제 대상을 정하세요.</p>
          {d.link && (
            <article>
              <b>{d.link.map((id) => d.zones.find((o) => o.id === id)?.name).join(' → ')}</b>
              <p>
                {d.link[0] === d.link[1]
                  ? '한 구역에서 첫 일정과 후속 일정을 준비해요.'
                  : '두 구역의 시설을 후속 대상으로 선택할 수 있어요.'}
              </p>
              <p>
                {
                  {
                    alex: '동시에 급식할 때 먼저 갈 곳을 정하세요.',
                    mira: '회랑 끝 전시를 추가하세요.',
                    sora: '앞 배에서 놓친 전시를 다음 배에 소개하세요.',
                    mateo: '탑승 후 들를 전시를 고르세요.',
                    yujin: '두 번째 왕복 목적지를 고르세요.',
                    ines: '전시와 체험 자격을 확인하세요.',
                    leo: '두 번째 조사 보고서를 고르세요.',
                    nadia: '공사 순서에 따라 남는 자재를 확인하세요.',
                  }[s.leader]
                }
              </p>
            </article>
          )}
          <select
            aria-label="연결할 구역"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            {d.zones.map((o) => (
              <option key={o.id} value={o.id}>
                {o.id === z.id ? '같은 구역 · 다음 순서' : o.name}
              </option>
            ))}
          </select>
          <button onClick={() => set('link', [z.id, target])}>두 일정 연결</button>
          <button onClick={() => set('link', [])}>연결 해제</button>
        </>
      )}
      {n === 44 && (
        <>
          <p>
            본점·지점과 접속 여부별로 이 구역을 찾은 손님의 완료 표를 최대 100장씩 비교해요. 기준
            저장 후 새로 입장한 손님부터 셉니다.
          </p>
          {comparison && (
            <p>
              비교 중 · {comparison.name} · {new Date(d.comparison!.at).toLocaleString('ko-KR')}
            </p>
          )}
          {!comparison && (
            <p>지금은 파크 전체 기록이에요. 아래에서 이 구역의 기준을 남겨 보세요.</p>
          )}
          {Object.entries(s.counts).map(([key, c]) => (
            <article key={key}>
              <b>{key}</b>
              {d.comparison && <p>이전 · {metric(d.comparison.counts[key])}</p>}
              <p>
                {d.comparison ? '이후' : '현재'} · {metric(c)}
              </p>
              {(!d.comparison || c.n < 100 || (d.comparison.counts[key]?.n ?? 0) < 100) && (
                <small>표본을 모으는 중이에요. 아직 우열을 가리지 않아요.</small>
              )}
              {c.n === 100 && d.comparison?.counts[key]?.n === 100 && (
                <b>
                  관람 실패 {Math.abs(c.seen - d.comparison.counts[key].seen)}명{' '}
                  {c.seen > d.comparison.counts[key].seen
                    ? '감소'
                    : c.seen < d.comparison.counts[key].seen
                      ? '증가'
                      : '변화 없음'}
                </b>
              )}
            </article>
          ))}
          <button onClick={() => set('compare', true)}>
            {d.comparison ? '현재 기록으로 교체' : '이 구역을 기준으로 저장'}
          </button>
          {d.comparison && <button onClick={() => set('compare', null)}>비교 끝내기</button>}
          <button onClick={() => open(29)}>관람길 답사</button>
        </>
      )}
      {n === 45 && <p>두 번째 방식을 준비해도 실제로 쓸 운영안은 한 가지예요.</p>}
      {n === 46 && (
        <>
          <p>입구와 관람길, 도감 표지에 같은 주제를 걸어요. 관람객 수와 요금은 그대로예요.</p>
          {['species', 'origin', 'lineage'].map((k, i) => (
            <button key={k} aria-pressed={z.festival === k} onClick={() => set('festival', k)}>
              {['간판 공룡', '발견 지역', '계보'][i]}
            </button>
          ))}
          <button onClick={() => set('festival', null)}>내리기</button>
        </>
      )}
      {n === 49 && (
        <>
          <p>
            완공 시설을 같은 방향에서 비교해요. 초록색은 마지막 저장 뒤 새로 짓거나 옮긴 곳이에요.
            과거로 되돌리지는 않아요.
          </p>
          <Photo p={s.picture} old={d.album?.slice().sort((a, b) => b.at - a.at)[0]} />
          {(d.album ?? []).map((p, i) => (
            <details key={i}>
              <summary>
                {i + 1}번 · {p.buildings.length}곳
              </summary>
              <Photo p={p} />
              <button onClick={() => set('snapshot', i)}>오늘 배치로 덮어쓰기</button>
            </details>
          ))}
          {(d.album?.length ?? 0) < 3 && (
            <button onClick={() => set('snapshot', d.album?.length ?? 0)}>오늘 배치 남기기</button>
          )}
          <button onClick={() => open(47)}>설계도 만들기</button>
        </>
      )}
      {n === 50 && (
        <>
          <p>
            네 구역의 설정을 세 벌까지 보관해요. 정책 순서가 다르면 적용을 멈춰요. 결제와 예약,
            공사는 그대로예요.
          </p>
          {(d.presets ?? []).map((p, i) => (
            <article key={i}>
              <b>{p.name}</b>
              <p>{p.layout.plan}</p>
              <small>
                {p.layout.zones.map((o) => o.name).join(' · ')} / 정책 {p.policy.join(' → ')}
              </small>
              <button onClick={() => set('apply', i)}>이 운영안 쓰기</button>
            </article>
          ))}
          <label>
            저장할 자리
            <select value={slot} onChange={(e) => setSlot(Number(e.target.value))}>
              {[0, 1, 2]
                .filter((i) => i <= (d.presets?.length ?? 0))
                .map((i) => (
                  <option key={i} value={i}>
                    {i + 1}. {d.presets?.[i]?.name ?? '빈 자리'}
                  </option>
                ))}
            </select>
          </label>
          <input
            placeholder="운영안 이름"
            aria-label="운영안 이름"
            value={next}
            onChange={(e) => add(e.target.value)}
            maxLength={16}
          />
          <input
            placeholder="다음에 해 볼 일 (선택)"
            aria-label="다음에 해 볼 일"
            value={plan}
            onChange={(e) => setPlan(e.target.value)}
            maxLength={64}
          />
          <button disabled={!next.trim()} onClick={() => set('store', { name: next, plan, slot })}>
            현재 설정 저장
          </button>
          <button onClick={() => go('policies')}>정책 확인</button>
        </>
      )}
    </div>
  );
}
