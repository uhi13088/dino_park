import { useState } from 'react';
import type { GuestProgram, GuestPlan } from '@dino-park/shared';
import type { DesignToolProps } from './design-tools';

const programNames = {
  alex: '무리 돌봄소',
  mira: '모형 공방',
  mateo: '공룡 체험관',
  sora: '관람 기획실',
};
const modeNames: Record<GuestPlan['mode'], string> = {
  quiet: '조용한 식사',
  watch: '식사 관찰',
  wide: '넓은 정면',
  forest: '숲을 남긴 긴 창',
  ride: '가족 탑승',
  observe: '지상 관찰',
  trial: '기록 도전',
  alternate: '고른 소개',
  focus: '간판 집중',
};
const clock = (at: number) =>
  new Date(at).toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

export function DesignGuest(props: DesignToolProps) {
  return <GuestEditor key={props.zone.id + '-' + props.state.design.revision} {...props} />;
}

function GuestEditor({ state, zone, save, busy, go, reload }: DesignToolProps) {
  const { level, design, guest } = state;
  const kind = state.leader as GuestProgram['kind'];
  const old = zone.program?.kind === kind ? zone.program : undefined;
  const [slot, setSlot] = useState(old?.slot ?? 0);
  const [edits, setEdits] = useState<GuestPlan[]>(old?.plans ?? []);
  if (!guest || !(kind in programNames)) return null;
  const alex = kind === 'alex',
    mira = kind === 'mira',
    sora = kind === 'sora',
    mateo = kind === 'mateo';
  const available = (id: string) => !guest.manual.includes(id);
  const local = (id: string) => zone.buildings.includes(id) && available(id);
  const connected = (id: string) =>
    local(id) ||
    (level >= 40 &&
      available(id) &&
      !!design.link?.includes(zone.id) &&
      design.zones.some((z) => design.link?.includes(z.id) && z.buildings.includes(id)));
  const title = (id: string) => {
    const b = state.buildings.find((b) => b.id === id);
    return b ? b.name + ' (' + b.x + ', ' + b.y + ')' : '이전 시설';
  };
  const names = (id: string) =>
    mateo && guest.rides.some((r) => r.id === id)
      ? guest.rides.find((r) => r.id === id)!.name + ' · ' + title(id)
      : title(id);
  const ids = (mateo ? guest.rides : guest.homes).map((h) => h.id).filter(local);
  const modes: GuestPlan['mode'][] = alex
    ? level >= 30
      ? ['quiet', 'watch']
      : ['quiet']
    : mira
      ? level >= 30
        ? ['wide', 'forest']
        : ['wide']
      : sora
        ? level >= 45
          ? ['alternate', 'focus']
          : ['alternate']
        : level >= 30
          ? ['ride', 'observe', 'trial']
          : ['ride', 'trial'];
  const chosen: GuestPlan = edits[slot] ?? { mode: modes[0], primary: ids[0] ?? '' };
  const home = guest.homes.find((h) => h.id === chosen.primary);
  const grassland = state.buildings.some(
    (b) => b.id === home?.id && b.typeId === 'habitat-grassland',
  );
  const other = guest.homes.find((h) => h.id === chosen.secondary) ?? home;
  const options = guest.homes.filter((h) => connected(h.id) && h.id !== chosen.primary);
  const change = (values: Partial<GuestPlan>, reset = false) => {
    const next = [...edits];
    next[slot] = {
      ...(reset ? { mode: chosen.mode, primary: chosen.primary } : chosen),
      ...values,
    };
    setEdits(next);
  };
  const apply = (activate: number) => {
    const plans = [...edits];
    plans[slot] = chosen;
    save({
      kind: 'program',
      zone: zone.id,
      value: {
        kind,
        plans,
        slot: activate,
        ...(chosen.mode === 'trial' && activate === slot && { repeat: true }),
      },
    });
  };
  const choice = (
    label: string,
    selected: string | undefined,
    list: string[],
    set: (id: string) => void,
    empty?: string,
    name = (id: string) => names(id),
  ) => (
    <label>
      {label}
      <select disabled={busy} value={selected ?? ''} onChange={(e) => set(e.target.value)}>
        {empty && <option value="">{empty}</option>}
        {list.map((id) => (
          <option key={id} value={id}>
            {name(id)}
          </option>
        ))}
      </select>
    </label>
  );
  const has = (...ids: number[]) => ids.some((n) => guest.cards.includes(n));
  const feature = (label: string, screen: string) => (
    <button type="button" disabled={busy} onClick={() => go(screen)}>
      {label}
    </button>
  );
  const draft = slot !== old?.slot && !!old;
  const invalid = !ids.includes(chosen.primary);
  const rideOption = mateo ? guest.rides.find((v) => v.id === chosen.primary) : undefined;
  const limit = level >= 50 ? 5 : level >= 35 ? 3 : 2;
  return (
    <div className="design-tool">
      <h3>
        {programNames[kind]} · {zone.name}
      </h3>
      {old && (
        <p>
          운영 중 · {old.slot ? 'B' : 'A'}안 · {modeNames[old.plans[old.slot].mode]}
        </p>
      )}
      {guest.paused && (
        <p>
          자동 운영을 멈춘 동안에는 새 일정을 시작하지 않아요. {feature('운영 정책', 'policies')}
        </p>
      )}
      {!ids.length ? (
        <p>
          이 구역에 {mateo ? '공룡이 배정된 체험관을' : '운영 중인 전시를'} 넣어주세요. 직접 관리
          시설은 자동 일정에서 빠져요.{' '}
          {feature(mateo ? '체험관 보기' : '관람길 보기', mateo ? 'rides' : 'roads')}
        </p>
      ) : (
        <>
          {level >= 45 && old && (
            <p>
              {[0, 1].map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={busy || n === slot}
                  onClick={() => setSlot(n)}
                >
                  {n ? 'B' : 'A'}안 {old.slot === n ? '· 운영 중' : '· 편집'}
                </button>
              ))}
            </p>
          )}
          {choice(
            mateo ? '대표 체험관' : '첫 전시',
            chosen.primary,
            ids,
            (id) => change({ primary: id }, true),
            invalid ? '시설 다시 선택' : undefined,
          )}
          {modes.length > 1 &&
            choice(
              '운영 방식',
              chosen.mode,
              modes,
              (id) => change({ mode: id as GuestPlan['mode'] }),
              undefined,
              (id) => modeNames[id as GuestPlan['mode']],
            )}
          {alex && home && (
            <>
              {grassland ? (
                <p>
                  {home.round
                    ? '다음 순회 ' +
                      clock(home.round) +
                      ' · 배가 닿을 때 최대 5분 앞당겨요. 긴급 급식이 우선이에요.'
                    : '사육사는 파크 전체의 초원을 함께 돌봐요.'}{' '}
                  {feature('사육사 관리', 'keeper')}
                </p>
              ) : (
                <p>사육사는 초원 서식지를 순회해요. {feature('직접 돌보기', 'animals')}</p>
              )}
              {(!has(2, 37, 32, 48) || (chosen.mode === 'watch' && !has(37))) && (
                <p>
                  {chosen.mode === 'watch'
                    ? '식사 관찰은 37번이 필요해요.'
                    : '02·37·32·48 중 하나로 순회를 맞출 수 있어요.'}{' '}
                  {feature('정책 보기', 'policies')}
                </p>
              )}
              {home.warning && <p>공룡에게 주의가 필요해요. 지정한 자리보다 보호를 우선해요.</p>}
              {level >= 30 &&
                home.bowls.length > 1 &&
                choice(
                  '먹이터',
                  chosen.bowl,
                  home.bowls.filter((b) => !chosen.via?.includes(b.point)).map((b) => b.point),
                  (id) => change({ bowl: id || undefined }),
                  '복지와 시야로 선택',
                  (id) => {
                    const t = home.bowls.find((t) => t.point === id)!;
                    return id + ' · 이동 ' + t.walk + '칸 · 관람 ' + t.visible + '곳';
                  },
                )}
              {level >= 35 && (
                <>
                  <p>경유 {(chosen.via ?? []).join(' → ') || '없음'} · 먹이는 한 번만 줘요.</p>
                  {(chosen.via?.length ?? 0) < 3 &&
                    choice(
                      '다음 경유지',
                      undefined,
                      home.bowls
                        .map((b) => b.point)
                        .filter((id) => !chosen.via?.includes(id) && chosen.bowl !== id),
                      (id) => id && change({ via: [...(chosen.via ?? []), id] }),
                      '최대 3곳',
                      (id) => id,
                    )}
                  {!!chosen.via?.length && (
                    <button type="button" onClick={() => change({ via: [] })}>
                      경유지 지우기
                    </button>
                  )}
                </>
              )}
              {level >= 40 && (
                <label>
                  <input
                    type="checkbox"
                    checked={!!chosen.first}
                    onChange={(e) => change({ first: e.target.checked })}
                  />{' '}
                  같은 시각이면 이곳부터 순회
                </label>
              )}
              {level >= 45 && <p>새로 태어난 개체의 첫날에는 공개 급식을 미뤄요.</p>}
              {home.recent && <p>최근 {home.recent}</p>}
            </>
          )}
          {(mira || sora || (mateo && level >= 40)) &&
            choice(
              mateo ? '탑승 후 관찰' : mira ? '함께 쓸 전시' : '다음 전시',
              chosen.secondary,
              options.filter((t) => !mira || home?.adjacent.includes(t.id)).map((t) => t.id),
              (id) =>
                change({ secondary: id || undefined, otherSpecies: undefined, third: undefined }),
              mateo ? '탑승만 진행' : mira ? '한 곳의 두 면' : '같은 곳의 다른 종',
            )}
          {mira && home && (
            <>
              {choice(
                '첫 전시 · 반대편',
                String(chosen.share ?? 50),
                ['30', '40', '50', '60', '70'],
                (n) => change({ share: Number(n) }),
                undefined,
                (n) => n + '% · ' + (100 - Number(n)) + '%',
              )}
              <p>
                현재 첫 전시 {home.seats}석
                {chosen.secondary && ' · 상대 전시 ' + other?.seats + '석'}. 이미 안내한 손님은
                그대로 두고 다음 표부터 나눠요.
              </p>
              {home.fronts.length ? (
                <p>
                  {home.fronts
                    .slice()
                    .sort((a, b) =>
                      chosen.mode === 'forest' ? b.walk - a.walk : b.visible - a.visible,
                    )
                    .slice(0, 2)
                    .map((s) => s.point + ' · 도보 ' + s.walk + '초 · ' + s.visible + '마리')
                    .join(' / ')}
                </p>
              ) : (
                <p>연결된 관람면을 확인해 주세요.</p>
              )}
              {level >= 35 &&
                choice(
                  '공사 중 닫을 면',
                  chosen.closed,
                  ['left', 'right'],
                  (n) => change({ closed: n ? (n as 'left' | 'right') : undefined }),
                  '모두 개방',
                  (n) => (n === 'left' ? '첫 면 닫기' : '반대편 닫기'),
                )}
              {level >= 40 &&
                choice(
                  '회랑 끝 전시',
                  chosen.third,
                  options.filter((t) => t.id !== chosen.secondary).map((t) => t.id),
                  (id) => change({ third: id || undefined }),
                  '연결하지 않음',
                )}
              <p>
                지금 연결된 길만 써요. 새 길과 철거는 직접 확인하고 결제하세요.{' '}
                {feature('관람길 편집', 'roads')}
              </p>
            </>
          )}
          {sora && home && (
            <>
              {choice(
                '간판 종',
                chosen.species,
                home.species.map((d) => d.id),
                (id) => change({ species: id || undefined }),
                '보이는 종 우선',
                (id) => home.species.find((d) => d.id === id)!.name,
              )}
              {other &&
                chosen.mode === 'alternate' &&
                choice(
                  '다음 배편',
                  chosen.otherSpecies,
                  other.species.map((d) => d.id),
                  (id) => change({ otherSpecies: id || undefined }),
                  '다음 전시에서 선택',
                  (id) => other.species.find((d) => d.id === id)!.name,
                )}
              {level >= 40 && (
                <label>
                  <input
                    type="checkbox"
                    checked={!!chosen.retry}
                    onChange={(e) => change({ retry: e.target.checked })}
                  />{' '}
                  앞 배에서 놓친 전시부터 소개
                </label>
              )}
              <p>
                {has(12)
                  ? (guest.message ?? '12번에서 고른 종을 우선해요.')
                  : has(5)
                    ? '05번은 도착 시간이 같은 후보끼리 순서를 정해요.'
                    : '05 또는 12번을 적용하면 배편별 안내를 시작해요.'}{' '}
                {feature('정책 보기', 'policies')}
              </p>
              <p>
                지금까지 {guest.wave ?? 0}편 · 첫 전시 안내 종료 {home.closed}명 중 관람 기회가
                있었던 손님 {home.featured}명
                {chosen.secondary && other && (
                  <>
                    {' '}
                    · 다음 전시 {other.closed}명 중 {other.featured}명
                  </>
                )}
              </p>
              {level >= 30 && <p>체류 시간과 빈자리가 충분할 때만 후속 전시를 안내해요.</p>}
            </>
          )}
          {mateo && (
            <>
              {rideOption && (
                <p>
                  {rideOption.reason ??
                    '완료 탑승 ' +
                      rideOption.riders +
                      '회 · 평지 예상 ' +
                      rideOption.seconds +
                      '초'}
                  {rideOption.best ? ' · 최근 최고 ' + rideOption.best + '초' : ''}{' '}
                  {feature('체험관 보기', 'rides')}
                </p>
              )}
              {chosen.mode === 'ride' && guest.message && (
                <p>
                  {guest.message} {feature('관람길 보기', 'roads')}
                </p>
              )}
              {chosen.mode === 'observe' && (
                <p>예약된 탑승은 마치고 이후에는 지상에서 관찰해요. 체험권은 받지 않아요.</p>
              )}
              {chosen.mode === 'trial' && (
                <>
                  <p>
                    확정 30초 뒤 한 번만 출발해요.{' '}
                    {level >= 35 ? '45초 간격으로 출전해요.' : '같은 시각에 출전해요.'} 대회 수입은
                    없고 경기 뒤 30초간 쉬어요.
                  </p>
                  {guest.rides
                    .filter((t) => connected(t.id) && t.id !== chosen.primary)
                    .map((v) => (
                      <label key={v.id}>
                        <input
                          type="checkbox"
                          checked={!!chosen.entrants?.includes(v.id)}
                          disabled={
                            (!!v.reason && !chosen.entrants?.includes(v.id)) ||
                            (!chosen.entrants?.includes(v.id) &&
                              (chosen.entrants?.length ?? 0) >= limit - 1)
                          }
                          onChange={(e) =>
                            change({
                              entrants: e.target.checked
                                ? [...(chosen.entrants ?? []), v.id]
                                : chosen.entrants?.filter((t) => t !== v.id),
                            })
                          }
                        />
                        {v.name} · {v.reason ?? v.seconds + '초 예상'}
                      </label>
                    ))}
                  {guest.races.map((r) => (
                    <p key={r.at + r.building}>
                      {names(r.building)} ·{' '}
                      {r.skipped
                        ? '예약·휴식 또는 개체 상태로 보류'
                        : clock(r.at) +
                          ' 출발 · ' +
                          (r.finish - r.at) / 1000 +
                          '초 · ' +
                          clock(r.restUntil) +
                          '까지 휴식'}
                    </p>
                  ))}
                  <button type="button" onClick={reload}>
                    경기 기록 확인
                  </button>
                </>
              )}
            </>
          )}
          {draft && (
            <button type="button" disabled={busy || invalid} onClick={() => apply(old!.slot)}>
              {slot ? 'B' : 'A'}안만 저장
            </button>
          )}
          <button
            type="button"
            disabled={busy || invalid || (mateo && !!rideOption?.reason && chosen.mode === 'trial')}
            onClick={() => apply(slot)}
          >
            {draft
              ? '이 방식으로 전환'
              : chosen.mode === 'trial'
                ? '기록회 일정 확정'
                : '이 구역에 적용'}
          </button>
        </>
      )}
      {old && (
        <button
          type="button"
          disabled={busy}
          onClick={() => save({ kind: 'program', zone: zone.id, value: null })}
        >
          지정 해제
        </button>
      )}
    </div>
  );
}
