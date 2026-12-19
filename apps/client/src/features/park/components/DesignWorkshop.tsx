import { useState, type MouseEvent } from 'react';
import {
  PARK_ADMISSION,
  type BoundaryTile as Point,
  type HabitatEnrichmentPlacement as Plant,
  type WorkshopPreview,
  type WorkshopReport,
} from '@dino-park/shared';
import type { DesignToolProps } from './design-tools';

const names: Record<number, string> = {
  27: '두 가지 배치안',
  28: '미래의 전시장',
  29: '개장 전 답사',
  34: '전시 교대 준비',
  36: '구역 공사 순서',
  37: '풍경 복사',
  39: '길 위의 쉼표',
  42: '위인과 함께 짜는 일정',
  43: '두 가지 관람길',
  47: '구역 설계도',
  48: '붐비는 날 예행연습',
};
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const point = (p: Point) => p.x + ', ' + p.y;
const toggle = (cells: Point[], p: Point) =>
  cells.some((t) => same(t, p)) ? cells.filter((t) => !same(t, p)) : [...cells, p];
const plantNames = { tree: '나무', rock: '바위', pond: '연못' };
function grid(tiles: Point[]) {
  return tiles.map(({ x, y }) => 'M' + (x - 0.48) + ' ' + (y - 0.48) + 'h.96v.96h-.96Z').join('');
}
function PlotMap({
  map,
  focus,
  marked,
  erased,
  select,
  preview,
  others,
}: {
  map: WorkshopReport;
  focus: string[];
  marked: Point[];
  erased: Point[];
  select?: (p: Point) => void;
  preview?: WorkshopPreview;
  others: WorkshopPreview[];
}) {
  const [zoom, setZoom] = useState(false);
  const [message, setMessage] = useState('');
  const land = map.land;
  if (!land.length) return null;
  const local = map.plots.filter((b) => focus.includes(b.id)).flatMap((p) => p.tiles);
  const active = [...local, ...marked, ...(preview?.path ?? [])];
  const extent = zoom && active.length ? active : land;
  const xs = extent.map((t) => t.x),
    ys = extent.map((t) => t.y);
  const pad = zoom ? 4 : 1;
  const box = [
    Math.min(...xs) - pad,
    Math.min(...ys) - pad,
    Math.max(...xs) - Math.min(...xs) + pad * 2,
    Math.max(...ys) - Math.min(...ys) + pad * 2,
  ];
  function click(e: MouseEvent<SVGSVGElement>) {
    if (!select) return;
    const svg = e.currentTarget,
      transform = svg.getScreenCTM();
    if (!transform) return;
    const raw = svg.createSVGPoint();
    raw.x = e.clientX;
    raw.y = e.clientY;
    const pos = raw.matrixTransform(transform.inverse());
    const p = { x: Math.round(pos.x), y: Math.round(pos.y) };
    if (land.some((t) => same(t, p))) {
      select(p);
      setMessage('선택한 위치 ' + point(p));
    } else setMessage('보유한 땅 안에서 골라 주세요.');
  }
  const trace = preview?.path ?? [];
  const path = 'M' + trace.map((t) => t.x + ' ' + t.y).join('L');
  return (
    <>
      <svg
        role="img"
        aria-label="내 땅과 전시, 관람길"
        onClick={click}
        viewBox={box.join(' ')}
        style={{
          width: '100%',
          height: 'clamp(168px,40vh,320px)',
          background: '#2d443b',
          borderRadius: 12,
          cursor: select ? 'crosshair' : undefined,
        }}
      >
        <path fill="#98bc6a" d={grid(land)} />
        <path fill="#67543e" d={grid(map.blocked)} />
        <path fill="#f8d8a1" d={grid(map.roads)} />
        <path fill="#17938c" d={grid(local)} />
        <path fill="#fa9943" d={grid(map.animals.flatMap((a) => (a.tile ? [a.tile] : [])))} />
        <path fill="#915acc" opacity={0.8} d={grid(others.flatMap((o) => o.points ?? []))} />
        <path fill="#ffe287" opacity={0.75} d={grid(preview?.points ?? [])} />
        <path fill="#ffcf3f" stroke="#8a4a07" strokeWidth=".07" d={grid(marked)} />
        <path fill="#8b573e" stroke="white" strokeWidth=".08" d={grid(erased)} />
        {preview?.feature === 47 ? (
          <path fill="#ecc185" d={grid(trace)} />
        ) : (
          trace.length > 0 && (
            <>
              <path fill="none" stroke="#243934" strokeWidth=".6" d={path} />
              <path fill="none" stroke="#ffcb48" strokeWidth=".3" d={path} />
              <circle r=".45" fill="white" stroke="#582900" strokeWidth=".12">
                <animateMotion dur="8s" repeatCount="indefinite" path={path} />
              </circle>
            </>
          )
        )}
        {preview?.plants?.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r=".4"
            fill={{ tree: '#34732b', pond: '#2597dc', rock: '#796f68' }[p.kind]}
          />
        ))}
        <path fill="#7752bf" d={grid(preview?.signs ?? [])} />
        <path fill="#f0412f" d={grid(preview?.collision ?? [])} />
        {preview?.steps?.map(({ point: t, label }, i) => (
          <g key={label} transform={'translate(' + t.x + ' ' + t.y + ')'}>
            <circle r=".65" fill="#593615" />
            <text y=".31" textAnchor="middle" fontSize=".9" fill="#fff">
              {i + 1}
            </text>
          </g>
        ))}
      </svg>
      <p>
        청록은 선택한 시설, 베이지는 길, 주황은 공룡이에요.
        {others.length > 0 ? ' 보라는 다른 안이에요.' : ''}
      </p>
      <button type="button" onClick={() => setZoom(!zoom)}>
        {zoom ? '전체 보기' : '선택한 곳 확대'}
      </button>
      <span role="status">{message}</span>
    </>
  );
}
export function DesignWorkshop(props: DesignToolProps) {
  const { state, feature, zone } = props;
  const [slot, setSlot] = useState(
    () =>
      state.design.workshop?.plans
        .filter((p) => p.feature === feature && (feature !== 27 || p.zone === zone.id))
        .at(-1)?.slot ?? 0,
  );
  if (feature > state.level || !names[feature]) return null;
  const pair = [27, 37, 43, 47].includes(feature);
  return (
    <div className="design-tool">
      <h3>{names[feature]}</h3>
      {pair &&
        [0, 1].map((i) => (
          <button type="button" key={i} aria-pressed={slot === i} onClick={() => setSlot(i)}>
            {slot === i ? '✓ ' : ''}
            {feature === 43 ? (i ? '긴 길' : '짧은 길') : i + 1 + '안'}
          </button>
        ))}
      <WorkshopEditor
        key={[zone.id, feature, slot, state.design.revision].join('-')}
        {...props}
        slot={pair ? slot : 0}
      />
    </div>
  );
}
function WorkshopEditor({
  feature,
  go,
  state,
  save,
  busy,
  zone,
  slot,
  reload,
}: DesignToolProps & { slot: number }) {
  const map = state.workshop;
  const data = state.design.workshop;
  const plans =
    data?.plans.filter((p) => p.feature === feature && (feature !== 27 || p.zone === zone.id)) ??
    [];
  const prev = plans.find((p) => p.slot === slot);
  const comparisons = map.previews.filter(
    (p) => p.feature === feature && (feature !== 27 || p.zone === zone.id),
  );
  const preview = comparisons.find((p) => p.slot === slot);
  const others = comparisons.filter((p) => p.slot !== slot);
  const plots = map.plots.filter((p) => p.habitat);
  const local = plots.filter((b) => zone.buildings.includes(b.id));
  const firstList = local.filter((b) => feature !== 37 || b.plants.length > 0);
  const title = (id: string) => {
    const b = state.buildings.find((b) => b.id === id);
    return b ? b.name + ' (' + b.x + ', ' + b.y + ')' : '이전 시설';
  };
  const grass = (id: string) =>
    state.buildings.some((b) => b.id === id && b.typeId === 'habitat-grassland');
  const route = [29, 39, 43, 48].includes(feature);
  const [first, setFirst] = useState(
    prev && 'first' in prev
      ? prev.first
      : prev?.feature === 27
        ? prev.home
        : (firstList[0]?.id ?? ''),
  );
  const [last, setLast] = useState(
    prev && 'last' in prev
      ? (prev.last ?? '')
      : prev?.feature === 37
        ? prev.home
        : feature === 43 && slot === 0
          ? ''
          : (plots.find((p) => p.id !== first && (feature !== 37 || grass(p.id)))?.id ??
            (feature === 37 ? first : '')),
  );
  const [mode, setMode] = useState('road');
  const [cells, setCells] = useState(
    (feature === 28 ? data?.outline?.tiles : prev?.feature === 27 ? prev.roads : undefined) ?? [],
  );
  const [removed, setRemoved] = useState<Point[]>(prev?.feature === 27 ? (prev.removed ?? []) : []);
  const [anchor, setAnchor] = useState<Point | undefined>(
    prev && 'anchor' in prev ? prev.anchor : prev && 'via' in prev ? prev.via : undefined,
  );
  const [deck, setDeck] = useState(prev?.feature === 27 ? (prev.deck ?? '') : '');
  const [plants, setPlants] = useState(
    prev?.feature === 27 && prev.plants
      ? prev.plants
      : (plots.find((p) => p.id === first)?.plants ?? []),
  );
  const [incident, setIncident] = useState(prev?.feature === 48 ? prev.incident : 'face');
  const [flip, setFlip] = useState(prev?.feature === 37 ? prev.flip : false);
  const [reuse, setReuse] = useState(!!prev);
  const animals = map.animals.filter((a) => a.home && zone.buildings.includes(a.home));
  const [out, setOut] = useState(prev?.feature === 34 ? prev.out : (animals[0]?.id ?? ''));
  const [incoming, setIncoming] = useState(prev?.feature === 34 ? prev.incoming : '');
  const [jobs, setJobs] = useState(prev && 'jobs' in prev ? prev.jobs : []);
  const [figure, setFigure] = useState(prev?.feature === 42 ? (prev.figure ?? '') : '');
  const [post, setPost] = useState(prev?.feature === 42 ? (prev.post ?? '') : '');
  const current = map.animals.find((a) => a.id === out),
    next = map.animals.find((a) => a.id === incoming);
  const [dirty, edit] = useState(false);
  const touch = (p: Point) => {
    edit(true);
    if (feature === 28 || (feature === 27 && mode === 'road')) {
      if (feature === 27 && map.roads.some((t) => same(t, p)))
        setRemoved(removed.filter((t) => !same(t, p)));
      else setCells(toggle(cells, p));
    } else if (feature === 27 && mode === 'remove') {
      if (map.roads.some((t) => same(t, p))) setRemoved(toggle(removed, p));
      else setCells(cells.filter((t) => !same(t, p)));
    } else if (feature === 27 && mode !== 'deck') {
      const rest = plants.filter((t) => t.kind !== mode);
      setPlants(
        plants.some((t) => t.kind === mode && same(t, p))
          ? rest
          : [...rest, { ...p, kind: mode as Plant['kind'] }],
      );
    } else setAnchor(p);
  };
  const marked = [...cells, ...(anchor ? [anchor] : []), ...(feature === 27 ? plants : [])];
  const focus =
    feature === 28 && cells.length
      ? []
      : feature === 34
        ? [current?.home ?? '', next?.home ?? '']
        : feature === 47
          ? zone.buildings
          : [first, ...((route || feature === 37) && last ? [last] : [])];
  const send = (remove = false) => {
    const value = {
      feature,
      slot,
      remove,
      first,
      last,
      via: route ? anchor : undefined,
      home: feature === 37 ? last : first,
      source: first,
      flip,
      reuse,
      tiles: feature === 28 ? cells : undefined,
      roads: feature === 27 ? cells : undefined,
      removed: feature === 27 ? removed : undefined,
      deck,
      anchor,
      plants: feature === 27 && grass(first) ? plants : undefined,
      out,
      incoming,
      jobs: jobs.filter(Boolean),
      figure,
      post,
      incident,
    };
    save({ kind: 'workshop', zone: zone.id, value });
  };
  const ready =
    feature === 28
      ? cells.length > 0
      : feature === 34
        ? out && incoming
        : feature === 36 || feature === 42
          ? jobs.some(Boolean)
          : feature === 47
            ? !!anchor
            : feature === 37
              ? (reuse || first) && last
              : feature === 27
                ? first && (!deck || anchor)
                : first && (feature === 43 || feature === 48 || last) && (feature !== 39 || anchor);
  const action =
    feature === 42
      ? 'figures'
      : feature === 34
        ? 'animals'
        : feature === 37
          ? 'landscape'
          : route && feature !== 48
            ? 'roads'
            : feature === 48
              ? 'shuttle'
              : 'build';
  const options = (ids: string[]) =>
    ids.map((id) => (
      <option key={id} value={id}>
        {title(id)}
      </option>
    ));
  const otherHomes = plots.filter((p) =>
    feature === 37
      ? grass(p.id)
      : p.id !== first && p.branch === plots.find((o) => o.id === first)?.branch,
  );
  return (
    <>
      <div onChange={() => edit(true)}>
        {prev && prev.zone !== zone.id && (
          <p>다른 구역에서 저장한 안이에요. 다시 저장하면 이 구역의 안으로 바뀌어요.</p>
        )}
        {prev && (feature === 37 || feature === 47) && (
          <label>
            <input type="checkbox" checked={reuse} onChange={(e) => setReuse(e.target.checked)} />
            저장한 모양 유지
          </label>
        )}
        {(route || feature === 27 || (feature === 37 && !reuse)) && (
          <label>
            {feature === 37 ? '풍경을 가져올 초원' : route ? '첫 전시' : '꾸밀 전시'}
            <select
              value={first}
              onChange={(e) => {
                const id = e.target.value;
                setFirst(id);
                setPlants(plots.find((p) => p.id === id)?.plants ?? []);
                if (id === last && feature !== 37) setLast('');
              }}
            >
              <option value="">이 구역의 전시 선택</option>
              {options(firstList.map((p) => p.id))}
            </select>
            {!firstList.length && (
              <p>
                {feature === 37
                  ? '먼저 초원에 나무·바위·연못을 놓으세요.'
                  : '먼저 이 구역에 전시를 추가하세요.'}
              </p>
            )}
          </label>
        )}
        {(feature === 37 || (route && feature !== 48)) && (
          <label>
            {feature === 37 ? '겹쳐 볼 초원' : '다음 전시'}
            <select value={last} onChange={(e) => setLast(e.target.value)}>
              <option value="">{feature === 43 ? '한 곳만 답사' : '전시 선택'}</option>
              {options(otherHomes.map((p) => p.id))}
            </select>
          </label>
        )}
        {feature === 37 && (
          <label>
            <input type="checkbox" checked={flip} onChange={(e) => setFlip(e.target.checked)} />
            좌우 뒤집기
          </label>
        )}
        {feature === 27 && (
          <>
            <label>
              지도에서 놓을 것
              <select value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="road">관람길 추가</option>
                <option value="remove">기존 길 지우기</option>
                <option value="deck">옮길 관람대</option>
                {grass(first) &&
                  Object.entries(plantNames).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </select>
            </label>
            {(mode === 'deck' || !!deck) && (
              <label>
                관람대
                <select value={deck} onChange={(e) => setDeck(e.target.value)}>
                  <option value="">옮기지 않음</option>
                  {options(
                    state.buildings
                      .filter((b) => b.typeId === PARK_ADMISSION.platformTypeId)
                      .map((b) => b.id),
                  )}
                </select>
              </label>
            )}
            <p>추가할 칸을 누르세요. 기존 길을 지우려면 위에서 종류를 바꾸세요.</p>
            {removed.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  edit(true);
                  setRemoved([]);
                }}
              >
                지울 길 {removed.length}칸 되돌리기
              </button>
            )}
            {plants.map((t) => (
              <button
                type="button"
                key={t.kind}
                onClick={() => {
                  edit(true);
                  setPlants(plants.filter((o) => o !== t));
                }}
              >
                {plantNames[t.kind]} {point(t)} 빼기
              </button>
            ))}
          </>
        )}
        {feature === 28 && (
          <p>
            비워 둘 곳을 한 칸씩 누르세요. 겹치는 건설과 이동에 알림만 표시해요. 현재 {cells.length}
            칸
          </p>
        )}
        {feature === 47 && (
          <p>구역의 전시와 옆길, 조경과 안내판을 겹쳐 볼 기준점을 지도에서 고르세요.</p>
        )}
        {feature === 34 && (
          <>
            <label>
              쉬게 할 공룡
              <select
                value={out}
                onChange={(e) => {
                  setOut(e.target.value);
                  setIncoming('');
                }}
              >
                <option value="">전시 개체 선택</option>
                {animals.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {title(a.home!)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              대신 들어올 공룡
              <select value={incoming} onChange={(e) => setIncoming(e.target.value)}>
                <option value="">다른 무리 또는 대기 개체 선택</option>
                {map.animals
                  .filter((d) => !d.tile || (d.home && d.home !== current?.home))
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {a.home ? title(a.home) : '대기'}
                    </option>
                  ))}
              </select>
            </label>
          </>
        )}
        {feature === 48 && (
          <label>
            시험할 상황
            <select
              value={incident}
              onChange={(e) => setIncident(e.target.value as 'bus' | 'face')}
            >
              <option value="face">관람 한 면 폐쇄</option>
              <option value="bus">버스 한 대 운휴</option>
            </select>
          </label>
        )}
        {[39, 43, 48].includes(feature) && (
          <p>
            지도에서 길 위의 경유지{feature !== 39 && '를 선택하거나 비워 둘 수 있어요.'}
            {feature === 39 && ' 한 곳을 누르세요. 매점과 쉼터에서는 잠시 쉬어요.'}
          </p>
        )}
        {anchor && (
          <button
            type="button"
            onClick={() => {
              edit(true);
              setAnchor(undefined);
            }}
          >
            선택한 위치 {point(anchor)} 지우기
          </button>
        )}
        {cells.length > 0 && (
          <button
            type="button"
            onClick={() => {
              edit(true);
              setCells([]);
            }}
          >
            표시 지우기
          </button>
        )}
        {(feature === 36 || feature === 42) && (
          <>
            <p>
              순서대로 하나씩 진행할 때를 계산해요. 대기 시간과 미래 수입, 현장 조건은 제외해요.
            </p>
            {[0, 1, 2].map((i) => (
              <label key={i}>
                {i + 1}번째
                <select
                  value={jobs[i] ?? ''}
                  onChange={(e) => {
                    const next = [...jobs];
                    next[i] = e.target.value;
                    setJobs(next);
                  }}
                >
                  <option value="">비워 두기</option>
                  {map.jobs.map((j) => (
                    <option
                      key={j.id}
                      value={j.id}
                      disabled={jobs.includes(j.id) && j.id !== jobs[i]}
                    >
                      {j.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            {feature === 42 && (
              <>
                <label>
                  비교할 위인
                  <select
                    value={figure}
                    onChange={(e) => {
                      setFigure(e.target.value);
                      setPost('');
                    }}
                  >
                    <option value="">모두 보유 효과만 적용</option>
                    {map.figures.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </label>
                {figure && (
                  <label>
                    새 배정
                    <select value={post} onChange={(e) => setPost(e.target.value)}>
                      <option value="">이 위인만 배정 해제</option>
                      {options(map.figures.find((f) => f.id === figure)?.posts ?? [])}
                    </select>
                  </label>
                )}
              </>
            )}
          </>
        )}
      </div>
      {feature !== 36 && feature !== 42 && (
        <PlotMap
          map={map}
          focus={focus}
          marked={marked}
          erased={removed}
          select={[27, 28, 39, 43, 47, 48].includes(feature) ? touch : undefined}
          preview={dirty ? undefined : preview}
          others={others}
        />
      )}
      <p>설계만 저장해요. 비용을 결제하거나 실제 운영을 바꾸지 않아요.</p>
      <button type="button" disabled={!ready || busy} onClick={() => send()}>
        {feature === 28 ? '윤곽 저장' : '저장하고 비교'}
      </button>
      {(prev || (feature === 28 && data?.outline)) && (
        <button type="button" disabled={busy} onClick={() => send(true)}>
          저장안 삭제
        </button>
      )}
      {preview && (
        <button type="button" disabled={busy} onClick={() => reload()}>
          현재 상태로 다시 계산
        </button>
      )}
      {[...(preview ? [preview] : []), ...others].map((p) => (
        <article key={p.slot}>
          <strong>
            {comparisons.length > 1 ? p.slot + 1 + '안 · ' : ''}
            {p.title}
            {dirty && p.slot === slot ? ' (수정 전)' : ''}
          </strong>
          {p.lines.map((t, i) => (
            <p key={i}>{t}</p>
          ))}
          {p.issue && <p role="status">{p.issue}</p>}
        </article>
      ))}
      <button
        type="button"
        onClick={() => (action === 'landscape' ? go(action, last) : go(action))}
      >
        {
          {
            figures: '위인 배정',
            landscape: '초원 꾸미기',
            animals: '공룡 관리',
            roads: '관람길 편집',
            build: '건설',
            shuttle: '셔틀 관리',
          }[action]
        }{' '}
        열기
      </button>
      {feature === 27 && (
        <>
          <button type="button" onClick={() => go('roads')}>
            관람길 편집
          </button>
          {grass(first) && (
            <button type="button" onClick={() => go('landscape', first)}>
              초원 꾸미기
            </button>
          )}
        </>
      )}
      {(feature === 42 || feature === 36) && (
        <button type="button" onClick={() => go('research')}>
          연구 열기
        </button>
      )}
    </>
  );
}
