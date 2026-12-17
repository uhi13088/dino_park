import { useEffect, useState } from 'react';
import {
  branchRoundTripSeconds,
  PARK_BRANCH,
  branchMinimumRiders,
  PARK_ISLAND_REGIONS,
  type BranchVehicle,
  type IslandParkParcelOffer,
  type ParkBranchRequest,
  type ParkBranchResponse,
} from '@dino-park/shared';
import { useParkBranchAction } from '@/api/queries/parkParcels';
import './ParkBranch.css';

export type BranchAction = 'visit' | 'build' | 'dinosaurs' | 'paths';
export type BranchSite = NonNullable<ParkBranchResponse['site']>;
const statuses = {
  owned: '부지 확보',
  building: '도로 공사 중',
  ready: '개장 준비',
  open: '개장 중',
  closed: '휴장 중',
};
const amount = new Intl.NumberFormat('ko-KR');
const price = (gold: number) => amount.format(gold) + '골드';

export function roadDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  return (
    [hours && hours + '시간', minutes && minutes + '분', rest && rest + '초']
      .filter(Boolean)
      .join(' ') || '0초'
  );
}

function BranchClock({ until, now, updatedAt }: { until: number; now: number; updatedAt: number }) {
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.ceil((until - now - Math.max(clock - updatedAt, 0)) / 1000);
  return (
    <span role="timer">{seconds > 0 ? roadDuration(seconds) + ' 남음' : '완료 확인 중…'}</span>
  );
}

interface Props {
  branch: ParkBranchResponse;
  updatedAt: number;
  selection: IslandParkParcelOffer;
  options: IslandParkParcelOffer[];
  gold: number;
  onSelect: (id: string) => void;
  onNavigate: (action: BranchAction) => void;
}

export default function ParkBranchPanel({
  branch,
  updatedAt,
  selection,
  options,
  gold,
  onSelect,
  onNavigate,
}: Props) {
  const { site, revision, now } = branch;
  const { mutate, isPending, error } = useParkBranchAction();
  const parcelId = site?.parcelIds[0] ?? selection.id;
  const offer = branch.offers[selection.id];
  const road = site?.road ?? offer;
  const returning = !!site?.returnUntil && site.returnUntil > now;
  const clock = (until: number) => <BranchClock until={until} now={now} updatedAt={updatedAt} />;
  const run = (action: ParkBranchRequest['action'], quotedGold = 0, vehicle?: BranchVehicle) =>
    mutate({ action, quotedGold, parcelId, revision, ...(vehicle && { vehicle }) });
  const paid = (action: 'build' | 'buy', label: string, cost: number) => (
    <button
      type="button"
      className="park-rides__action"
      disabled={isPending || gold < cost}
      onClick={() => run(action, cost)}
    >
      {label} · {price(cost)}
    </button>
  );

  return (
    <section className="park-branch" aria-label="지점 운영" aria-busy={isPending}>
      {!site && road && (
        <>
          <select
            aria-label="새 지점 부지"
            value={selection.id}
            disabled={isPending}
            onChange={({ target }) => onSelect(target.value)}
          >
            {Object.entries(PARK_ISLAND_REGIONS).map(([id, name]) => {
              const plots = options.filter((p) => p.region === id);
              return plots.length ? (
                <optgroup key={id} label={name}>
                  {plots.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.tileCount}칸
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
          </select>
          <div className="park-branch__estimate">
            <strong>매표소 포함 · 부지 한 곳</strong>
            <span>보유 {price(gold)}</span>
          </div>
          {paid('buy', '부지만 매입', selection.gold)}
          {gold < selection.gold && <p>{price(selection.gold - gold)} 부족</p>}
          <p>
            연결도로 예상 {price(road.cost)} · {roadDuration(road.seconds)}. 공사는 나중에 시작해도
            돼요.
          </p>
          <small>지점은 한 곳만 열 수 있어요. 중간에 지나는 땅은 매입되지 않아요.</small>
        </>
      )}
      {site && (
        <>
          <div className="park-branch__row">
            <strong>{selection.name}</strong>
            <span className="park-branch__status">{statuses[site.status]}</span>
            <button type="button" onClick={() => onNavigate('visit')}>
              지도에서 보기
            </button>
          </div>
          {site.status === 'owned' ? (
            <>
              <p>
                연결도로 {road.length}칸 · {roadDuration(road.seconds)} · 보유 {price(gold)}
              </p>
              {paid('build', '연결도로 착공', road.cost)}
              {gold < road.cost && <p>{price(road.cost - gold)} 부족</p>}
            </>
          ) : site.status === 'building' ? (
            <strong>{site.completesAt && clock(site.completesAt)}</strong>
          ) : (
            <>
              <div className="park-branch__row">
                <span>
                  관람 {site.visitors}/{site.capacity}명 · 이동 {site.inTransit}명
                </span>
                {site.status === 'open' ? (
                  <button type="button" disabled={isPending} onClick={() => run('close')}>
                    지점 휴장
                  </button>
                ) : (
                  <button
                    type="button"
                    className="park-rides__action"
                    disabled={
                      isPending ||
                      !!site.unavailableReason ||
                      !site.vehicle ||
                      returning ||
                      !site.exhibitIds.length
                    }
                    onClick={() => run('open')}
                  >
                    {site.status === 'closed' ? '지점 재개장' : '지점 개장'}
                  </button>
                )}
              </div>
              {site.status === 'closed' && returning && site.returnUntil && (
                <p>전원 복귀까지 {clock(site.returnUntil)}</p>
              )}
              {(site.status === 'open' || site.status === 'closed') && (
                <p>
                  누적 입장 {amount.format(site.totalVisitors)}명 · 입장료{' '}
                  {price(site.admissionGold)} · 운행비 {price(site.operatingGold)}
                </p>
              )}
              {site.unavailableReason && <p role="status">{site.unavailableReason}</p>}
            </>
          )}
          <div className="park-branch__links">
            <button type="button" onClick={() => onNavigate('build')}>
              시설 건설
            </button>
            <button type="button" onClick={() => onNavigate('dinosaurs')}>
              공룡 배치
            </button>
            <button type="button" onClick={() => onNavigate('paths')}>
              관람길 연결
            </button>
          </div>
          {!site.exhibitIds.length ? (
            <p>매표소 옆 칸부터 무료 관람길을 놓고 공룡을 전시한 서식지까지 이으세요.</p>
          ) : (
            <p>
              연결 전시 {site.exhibitIds.length}곳 · 정원 {site.capacity}명
            </p>
          )}
          {site.status === 'owned' || site.status === 'building' ? (
            <small>
              완공 후 왕복 차량을 준비해 직접 개장하세요. 개장 전에도 사육비와 배정한 직원의
              인건비가 들어요.
            </small>
          ) : (
            <>
              <div className="park-branch__estimate">
                <strong>왕복 {roadDuration(branchRoundTripSeconds(road.length))}</strong>
                <span>보유 {price(gold)}</span>
              </div>
              <div className="park-branch__vehicles">
                {(Object.keys(PARK_BRANCH.vehicles) as BranchVehicle[]).map((kind) => {
                  const { name, seats, price: cost, goldPerTrip } = PARK_BRANCH.vehicles[kind];
                  const minimum = branchMinimumRiders(goldPerTrip);
                  const assigned = kind === site.vehicle;
                  const charge = site.vehicles.includes(kind) ? 0 : cost;
                  return (
                    <button
                      key={kind}
                      type="button"
                      aria-pressed={assigned}
                      disabled={
                        isPending ||
                        assigned ||
                        returning ||
                        site.status === 'open' ||
                        gold < charge
                      }
                      onClick={() => run('assign', charge, kind)}
                    >
                      <strong>
                        {name} · {seats}석
                      </strong>
                      <span>{minimum}명부터 출발</span>
                      <span>왕복 {price(goldPerTrip)}</span>
                      <span>
                        {assigned ? '배차 중' : charge ? '구매 ' + price(charge) : '다시 배차'}
                      </span>
                    </button>
                  );
                })}
              </div>
              <small>
                {site.status === 'open'
                  ? '차량 교체는 휴장 후 복귀가 끝나면 가능해요.'
                  : '구매하면 바로 배차돼요. 손님을 실어 나를 때 운행비가 들어요.'}
              </small>
            </>
          )}
        </>
      )}
      {error && <p role="alert">{error.message}</p>}
      {isPending && <p role="status">처리 중…</p>}
    </section>
  );
}
