import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { SCOUT_REGIONS } from '@dino-park/game-data';
import {
  PARK_SHUTTLE,
  type FieldChoice,
  type FieldOption,
  type FieldReport,
  type FieldProgram,
} from '@dino-park/shared';
import { api } from '@/api/client';
import { queryKeys } from '@/api/queries';
import { useScoutAction } from '@/api/queries/scoutExpedition';
import type { DesignToolProps } from './design-tools';

export function DesignField(props: DesignToolProps) {
  if (!props.state.field) return null;
  return (
    <FieldEditor
      key={props.zone.id + '-' + props.state.design.revision}
      {...props}
      report={props.state.field}
    />
  );
}
type Funds = NonNullable<FieldReport['funds']>;
function missingGold(funds: Funds, cost: number) {
  return Math.max(0, funds.protectedGold + cost - funds.balance);
}
function BudgetNotice({
  funds,
  cost,
  fuel = 0,
  busy,
  go,
}: Pick<DesignToolProps, 'busy' | 'go'> & {
  funds: Funds;
  cost?: number;
  fuel?: number;
}) {
  const gold = (n: number) => n.toLocaleString('ko-KR') + '골드';
  const gap = missingGold(funds, cost ?? 0);
  const missingFuel = fuel - (funds.fuel ?? 0);
  return (
    <article>
      <p>
        <b>지금 쓸 수 있는 골드 {funds.available.toLocaleString('ko-KR')}</b> · 보호된 금액{' '}
        {gold(funds.protectedGold)}
      </p>
      {funds.protectedGold > 0 && (
        <p>
          보유 {gold(funds.balance)} · 투자 보호 {gold(funds.protectedGold - funds.committed)}
          {funds.target && ' (' + funds.target + ')'} · 지급 예정 {gold(funds.committed)}
        </p>
      )}
      {funds.balance < funds.protectedGold && (
        <p>
          보호된 금액이 보유 골드보다 커요. 먼저 {gold(funds.protectedGold - funds.balance)}를 더
          모아야 보호 금액을 채울 수 있어요.
        </p>
      )}
      {cost !== undefined && (
        <p>
          필요한 비용 {gold(cost)} · <b>부족한 금액 {gold(gap)}</b>
        </p>
      )}
      {missingFuel > 0 && <p>연료가 {missingFuel}개 더 필요해요.</p>}
      {funds.protectedGold > 0 && (
        <button disabled={busy} onClick={() => go('policies')}>
          보호 목표 확인
        </button>
      )}
    </article>
  );
}
function start(kind: FieldChoice['kind'], r: FieldReport): FieldChoice {
  switch (kind) {
    case 'ines':
      return {
        kind,
        parents: r.species?.slice(0, 2).map((s) => s.id) ?? [],
        focus: 'balanced',
        method: 'explore',
        samples: [],
      };
    case 'leo':
      return {
        kind,
        goal: 'species',
        target: r.species?.[0]?.id ?? '',
        reports: [],
        regions: [],
        found: '',
        missed: '',
      };
    case 'nadia':
      return { kind, jobs: [], priority: 'ready' };
    case 'yujin':
      return { kind, stops: [], travel: 'walk' };
  }
}
function FieldEditor({
  state,
  zone,
  busy,
  save,
  go,
  reload,
  report: r,
}: DesignToolProps & { report: FieldReport }) {
  const { level: lv, design } = state;
  const view = r.zones.find((z) => z.id === zone.id);
  const kind = state.leader as FieldChoice['kind'];
  const old = zone.program?.kind === kind ? (zone.program as FieldProgram) : undefined;
  const [p, set] = useState<FieldChoice>(old ?? start(kind, r));
  const [other, keep] = useState<FieldChoice | undefined>(old?.other);
  const [dirty, edit] = useState(false);
  const [scoutId, selectScout] = useState(r.scouts?.[0]?.id);
  const scout = r.scouts?.find((s) => s.id === scoutId) ?? r.scouts?.[0];
  const client = useQueryClient();
  const expedition = useScoutAction();
  const shuttle = useMutation({
    mutationFn: (stops: string[]) =>
      api.post('/parks/me/shuttle/journey', { zone: zone.id, revision: design.revision, stops }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: queryKeys.currency() });
      reload();
    },
  });
  if (!p || !view) return null;
  const blocked = busy || shuttle.isPending || expedition.isPending;
  const change = (patch: Partial<FieldChoice>) => {
    edit(true);
    set({ ...p, ...patch } as FieldChoice);
  };
  const pick = (
    label: string,
    value: string | undefined,
    options: FieldOption[],
    onChange: (id: string) => void,
    placeholder = '선택 안 함',
  ) => (
    <label>
      {label}
      <select
        value={value ?? ''}
        disabled={blocked || !options.length}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
            {o.detail ? ' · ' + o.detail : ''}
          </option>
        ))}
      </select>
    </label>
  );
  const many = (
    label: string,
    values: string[],
    options: FieldOption[],
    max: number,
    onChange: (ids: string[]) => void,
    first?: string[],
  ) =>
    Array.from({ length: Math.min(values.length + 1, max) }, (_, index) => (
      <div key={index}>
        {pick(
          label + ' ' + (index + 1),
          values[index],
          options.filter(
            (o) =>
              (index || !first || first.includes(o.id)) &&
              (!values.includes(o.id) || o.id === values[index]),
          ),
          (id) => {
            const next = values.slice();
            if (id) next[index] = id;
            else next.splice(index, 1);
            onChange(next);
          },
        )}
      </div>
    ));
  const pair = (a: string, b: string, n: string, m: string) => [
    { id: a, name: n },
    { id: b, name: m },
  ];
  const linked = design.link?.includes(zone.id) ? design.link : [];
  const stops =
    r.stops?.filter(
      (s) =>
        zone.buildings.includes(s.id) ||
        (lv >= 40 && design.zones.some((z) => linked.includes(z.id) && z.buildings.includes(s.id))),
    ) ?? [];
  const plants = r.plants?.filter((s) => zone.buildings.includes(s.id)) ?? [];
  const allowed =
    p.kind === 'leo'
      ? !!p.target && !!p.found === !!p.missed
      : p.kind === 'ines'
        ? p.parents.length === 2
        : p.kind === 'nadia'
          ? p.jobs.length > 0
          : p.stops.length > 0;
  const routes =
    p.kind === 'leo'
      ? scout?.routes
          .filter((t) => !p.regions.length || p.regions.includes(t.region))
          .map((t) => ({ ...t, detail: t.detail + ' · ' + t.gold + '골드 · 연료 ' + t.fuel }))
      : undefined;
  const a = p.kind === 'leo' ? routes?.find((t) => t.id === p.found) : undefined;
  const b = p.kind === 'leo' ? routes?.find((t) => t.id === p.missed) : undefined;
  const gold = a && b ? Math.max(a.gold, b.gold) : 0;
  const fuel = a && b ? Math.max(a.fuel, b.fuel) : 0;
  const approval = !!a && !!b && scout && p.kind === 'leo' && scout.targets.includes(p.target);
  const held = !r.funds || missingGold(r.funds, gold) > 0 || fuel > (r.funds.fuel ?? 0);
  const fare =
    p.kind === 'yujin' && p.stops.length
      ? p.stops.length * PARK_SHUTTLE.goldPerDeparture
      : undefined;
  const issue = expedition.error ?? shuttle.error;
  return (
    <div className="design-tool">
      <h3>{view.title}</h3>
      {p.kind === 'leo' && (
        <>
          <p>
            지금 조사하는 곳에서 목표 알을 찾으면 어디로 갈까요? 결과를 보기 전에 두 곳을 정하면 한
            곳만 이어서 조사해요.
          </p>
          {r.scouts?.length ? (
            pick('조사 중인 탐험가', scout?.id, r.scouts, (id) => selectScout(id))
          ) : (
            <p>
              알 조사 중인 탐험가가 없어요. 먼저 탐험을 떠나면 후속 파견 한 건을 예약할 수 있어요.
            </p>
          )}
          {scout?.hold && <p>{scout.hold}</p>}
          {pick('목표 알', p.target, r.species ?? [], (target) => change({ target }), '종 선택')}
          {scout && !scout.targets.includes(p.target) && (
            <p>진행 중인 조사에서 찾을 수 있는 종을 선택해 주세요.</p>
          )}
          {lv >= 30 &&
            pick(
              '다음 목표',
              p.goal,
              pair('species', 'material', '미발견 종', '부족한 연구 재료'),
              (v) => v && change({ goal: v as typeof p.goal }),
            )}
          {lv >= 35 && (
            <details>
              <summary>순회 지역 {p.regions.length}/3</summary>
              {many(
                '지역',
                p.regions,
                SCOUT_REGIONS.map((s) => ({ id: s.id, name: s.name })),
                3,
                (regions) => change({ regions, found: '', missed: '' }),
              )}
            </details>
          )}
          {routes?.length ? (
            <>
              {pick(
                '찾으면',
                p.found,
                routes.filter((t) => t.id !== p.missed),
                (found) => change({ found }),
              )}
              {pick(
                '못 찾으면',
                p.missed,
                routes.filter((t) => t.id !== p.found),
                (missed) => change({ missed }),
              )}
            </>
          ) : null}
          {lv >= 30 && (
            <details>
              <summary>현장 전시 · 수령한 보고서 {p.reports.length}건</summary>
              {many(
                '보고서',
                p.reports,
                (r.reports ?? []).map((row) => ({
                  ...row,
                  detail: row.detail && new Date(row.detail).toLocaleDateString('ko-KR'),
                })),
                lv >= 50 ? 3 : lv >= 40 ? 2 : 1,
                (reports) => change({ reports }),
              )}
            </details>
          )}
          {a && b && (
            <p>
              예약할 때 {gold}골드와 연료 {fuel}개를 맡겨요. 쓰지 않은 몫은 출발할 때 돌려드려요.
              가득 찬 경우 자리가 날 때까지 보관해요.
            </p>
          )}
          {r.funds && (
            <BudgetNotice
              funds={r.funds}
              cost={a && b ? gold : undefined}
              fuel={fuel}
              busy={blocked}
              go={go}
            />
          )}
          {r.funds && !!(r.funds.refund || r.funds.fuelRefund) && (
            <p>
              반환 대기 {r.funds.refund}골드 · 연료 {r.funds.fuelRefund}
            </p>
          )}
          {approval && scout && old && !dirty && (
            <button
              disabled={blocked || held}
              onClick={() =>
                expedition.mutate(
                  {
                    kind: 'conditional',
                    request: {
                      zone: zone.id,
                      after: scout.after,
                      target: p.target,
                      found: p.found,
                      missed: p.missed,
                      gold,
                      fuel,
                    },
                  },
                  { onSuccess: reload },
                )
              }
            >
              {held ? '준비비 또는 연료 부족' : '준비비 승인 · 후속 1건 예약'}
            </button>
          )}
          <button onClick={() => go('exploration')}>탐험으로</button>
        </>
      )}
      {p.kind === 'ines' && (
        <>
          <p>
            부모 두 종을 고르면 실제 서식지와 연구 조건을 대조해요. 부모는 그대로 남고, 합성은
            연구소에서 직접 시작해요.
          </p>
          {many('부모 원종', p.parents, r.species ?? [], 2, (parents) => change({ parents }))}
          {(r.species?.length ?? 0) < 2 && <p>원종을 한 종 더 발견하면 비교할 수 있어요.</p>}
          {lv >= 30 &&
            pick(
              '소개할 연구 방향',
              p.focus,
              [
                ...pair('balanced', 'sprint', '균형형', '질주형'),
                { id: 'audience', name: '전시형' },
              ],
              (v) => v && change({ focus: v as typeof p.focus }),
            )}
          {lv >= 35 && (
            <>
              {many('계통별 자손', p.samples, r.samples ?? [], 3, (samples) => change({ samples }))}
              {!r.samples?.length && (
                <p>직접 합성해 수령한 자손을 한 계통에 한 마리씩 소개할 수 있어요.</p>
              )}
            </>
          )}
          {lv >= 45 &&
            pick(
              '실험 계획',
              p.method,
              pair('explore', 'restore', '새 특성 탐색', '보유 자료 복원'),
              (v) => v && change({ method: v as typeof p.method }),
            )}
          <button onClick={() => go('research')}>연구소로</button>
        </>
      )}
      {p.kind === 'nadia' && (
        <>
          <p>
            현재 창고에 있는 자재를 한 번씩만 배분해요. 수확한 뒤 순서를 다시 확인하고 직접
            착공하세요.
          </p>
          {many('공사', p.jobs, r.jobs ?? [], lv >= 50 ? 3 : lv >= 35 ? 2 : 1, (jobs) =>
            change({ jobs }),
          )}
          {lv >= 30 && (
            <>
              {pick('이 구역의 생산시설', p.plant, plants, (plant) =>
                change({ plant: plant || undefined, finish: plant ? 'wood' : undefined }),
              )}
              {p.plant &&
                pick(
                  '마감',
                  p.finish,
                  pair('wood', 'stone', '목재', '석재'),
                  (v) => v && change({ finish: v as typeof p.finish }),
                )}
            </>
          )}
          {lv >= 45 &&
            pick(
              '공사 순서',
              p.priority,
              pair('ready', 'protect', '지금 가능한 공사 우선', '첫 공사의 자재 보전'),
              (v) => v && change({ priority: v as typeof p.priority }),
            )}
          <button onClick={() => go('build')}>건설로</button>
        </>
      )}
      {p.kind === 'yujin' && (
        <>
          <p>
            관람길을 따라 걸리는 시간을 확인하세요. 대기 버스 한 대가 있으면 30초 뒤 출발해 각
            전시와 정문 사이를 왕복해요.
          </p>
          {pick(
            '이동 방식',
            p.travel,
            pair('walk', 'shuttle', '걸어서 비교', '대기 버스 배차'),
            (v) => v && change({ travel: v as typeof p.travel, stops: [], full: undefined }),
          )}
          {many(
            '목적지',
            p.stops,
            stops,
            lv >= 50 ? 3 : lv >= 40 || p.travel === 'walk' ? 2 : 1,
            (stops) => change({ stops, full: undefined }),
            zone.buildings,
          )}
          {lv >= 35 &&
            p.travel === 'shuttle' &&
            pick(
              '만석일 때 첫 목적지',
              p.full,
              stops.filter((s) => !p.stops.includes(s.id)),
              (full) => change({ full: full || undefined }),
            )}
          {p.travel === 'shuttle' && r.funds && (
            <BudgetNotice funds={r.funds} cost={fare} busy={blocked} go={go} />
          )}
          {p.travel === 'shuttle' && fare && !dirty && old ? (
            <button
              disabled={blocked || !view.next?.length || !r.funds || missingGold(r.funds, fare) > 0}
              onClick={() => view.next?.length && shuttle.mutate(view.next)}
            >
              왕복 {p.stops.length}회 · {fare}골드 승인
            </button>
          ) : null}
          <button onClick={() => go('shuttle')}>셔틀 관리</button>
        </>
      )}
      {lv >= 45 && (
        <article>
          <h3>두 번째 운영안</h3>
          <button
            disabled={!allowed || blocked}
            onClick={() => {
              const copy = { ...p } as FieldProgram;
              delete copy.other;
              keep(copy);
              edit(true);
            }}
          >
            현재 선택을 보관
          </button>
          {other && (
            <>
              <button
                disabled={blocked}
                onClick={() => {
                  const copy = { ...p } as FieldProgram;
                  delete copy.other;
                  set(other);
                  keep(allowed ? copy : undefined);
                  edit(true);
                }}
              >
                보관한 안과 교체
              </button>
              <button
                disabled={blocked}
                onClick={() => {
                  keep(undefined);
                  edit(true);
                }}
              >
                보관 해제
              </button>
            </>
          )}
          <p>보관한 안은 실행되지 않아요. 위에서 선택한 한 가지 안만 저장해 적용해요.</p>
        </article>
      )}
      <button
        disabled={blocked || !allowed}
        onClick={() => save({ kind: 'program', zone: zone.id, value: { ...p, other } })}
      >
        운영안 저장
      </button>
      {old && (
        <button
          disabled={blocked}
          onClick={() => save({ kind: 'program', zone: zone.id, value: null })}
        >
          운영안 해제
        </button>
      )}
      {issue && <p role="alert">{issue.message}</p>}
      {view.notes.length > 0 && (
        <article>
          <h3>{dirty ? '저장된 운영안' : '현장 기록'}</h3>
          {view.notes.map((t, i) => (
            <p key={i}>{t}</p>
          ))}
          <button disabled={blocked} onClick={reload}>
            다시 확인
          </button>
        </article>
      )}
    </div>
  );
}
