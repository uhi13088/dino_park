import { useState } from 'react';
import type { ParkRideVenueView, ParkRidesResponse } from '@dino-park/shared';
import { PARK_DINOSAUR_RIDES, parkRideProceeds } from '@dino-park/shared';
import { useUpdateParkRide, useTrainParkRide } from '@/api/queries/parkRides';
import { useUIStore } from '@/stores';
import FacilityCountdown from './FacilityCountdown';
import { ParkIcon } from './ParkHud';

const number = new Intl.NumberFormat('ko-KR');
const gold = (amount: number) => `${number.format(amount)}골드`;

function getRideStatus(venue: ParkRideVenueView) {
  if (venue.status === 'CONSTRUCTING') return { label: '공사 중', until: venue.completesAt };
  const now = Date.now();
  if (venue.currentRideEndsAt && Date.parse(venue.currentRideEndsAt) > now)
    return { label: '탑승 중', until: venue.currentRideEndsAt };
  if (!venue.enabled) return { label: '운영 중지', until: null };
  if (venue.unavailableReason) return { label: '운영 대기', until: null };
  if (venue.nextAvailableAt && Date.parse(venue.nextAvailableAt) > now)
    return { label: '다음 회차 준비', until: venue.nextAvailableAt };
  return { label: '손님 대기', until: null };
}

interface Props {
  data?: ParkRidesResponse;
  error?: string;
  buildingId?: string;
  builderAvailable: boolean;
  onRetry: () => void;
  onClose: () => void;
  onInspect: (buildingId?: string) => void;
  onBuild: (dinosaurId: string) => void;
}

export default function ParkRidesPanel({
  data,
  error,
  buildingId,
  builderAvailable,
  onRetry,
  onClose,
  onInspect,
  onBuild,
}: Props) {
  const focus = data?.venues.find((venue) => venue.buildingId === buildingId);
  const [chosenDinosaur, setChosenDinosaur] = useState('');
  const update = useUpdateParkRide();
  const showToast = useUIStore((state) => state.showToast);
  const builtSpecies = new Set(data?.venues.map(({ speciesId }) => speciesId));
  const ownCandidates =
    data?.dinosaurs.filter(({ speciesId }) => !builtSpecies.has(speciesId)) ?? [];
  const buildCandidates = ownCandidates.filter(({ unavailableReason }) => !unavailableReason);
  const chosen = buildCandidates.find(({ id }) => id === chosenDinosaur) ?? buildCandidates[0];
  const spareVenue = !!data && data.venues.length < data.venueLimit;
  const validAssignments = focus
    ? (data?.dinosaurs ?? []).filter(
        (candidate) =>
          candidate.speciesId === focus.speciesId &&
          (candidate.id === focus.dinosaurId || !candidate.unavailableReason),
      )
    : [];
  const save = (request: Parameters<typeof update.mutate>[0]) =>
    update.mutate(request, {
      onError: (cause) =>
        showToast({
          type: 'error',
          message: cause instanceof Error ? cause.message : '체험관을 변경하지 못했어요.',
        }),
    });

  return (
    <section
      className="park-world__drawer park-world__drawer--rides park-hud__plate"
      aria-label="체험관"
    >
      <header className="park-rides__header">
        <h2>{focus ? `${focus.speciesName} 체험관` : '체험관'}</h2>
        <button
          type="button"
          className="park-world__close"
          aria-label="체험관 닫기"
          onClick={onClose}
        >
          <ParkIcon name="close" />
        </button>
      </header>
      {!data &&
        (error ? (
          <p role="alert">
            {error}{' '}
            <button type="button" onClick={onRetry}>
              다시 불러오기
            </button>
          </p>
        ) : (
          <p role="status">체험관을 확인하고 있어요…</p>
        ))}
      {data && data.leaderId !== 'mateo' && <p>파크 리더가 마테오일 때 이용할 수 있어요.</p>}
      {data?.leaderId === 'mateo' && (
        <p>
          본점 유료 손님 {100 / PARK_DINOSAUR_RIDES.interestPercent}명 중 1명이 체험을 원해요. 탑승
          후 운영비를 뺀 수입을 받아요. 비접속 중에는 수입의 ⅓을 받고 소수점은 이월돼요.
        </p>
      )}
      {data?.leaderId === 'mateo' && focus && (
        <>
          <div className="park-rides__detail-line">
            <button type="button" className="park-rides__back" onClick={() => onInspect()}>
              전체 체험관
            </button>
            <RideVenueSummary venue={focus} />
          </div>
          <dl className="park-rides__numbers">
            <div>
              <dt>체험료</dt>
              <dd>{gold(focus.ticketGold)}</dd>
            </div>
            <div>
              <dt>누적 탑승</dt>
              <dd>{number.format(focus.totalRiders)}명</dd>
            </div>
            <div>
              <dt>누적 수입</dt>
              <dd>{gold(focus.totalGold)}</dd>
            </div>
          </dl>
          <p className="park-rides__hint">
            한 번 탈 때 운영비 {gold(focus.ticketGold - parkRideProceeds(focus.ticketGold))} · 수입{' '}
            {gold(parkRideProceeds(focus.ticketGold))}
          </p>
          {focus.unavailableReason && focus.status === 'ACTIVE' && (
            <p className="park-rides__hint">{focus.unavailableReason}</p>
          )}
          {focus.walkingRoute && !focus.unavailableReason && (
            <WalkingRoute route={focus.walkingRoute} />
          )}
          {focus.status === 'ACTIVE' && (
            <div className="park-rides__manage park-rides__manage--assignment">
              <label>
                배정 공룡
                <select
                  className="park-rides__select"
                  value={focus.dinosaurId ?? ''}
                  disabled={update.isPending || validAssignments.length === 0}
                  onChange={(event) => {
                    if (event.target.value) save({ id: focus.id, dinosaurId: event.target.value });
                  }}
                >
                  {(!focus.dinosaurId ||
                    !validAssignments.some(({ id }) => id === focus.dinosaurId)) && (
                    <option value={focus.dinosaurId ?? ''}>
                      {focus.dinosaurName ?? '공룡 선택'}
                    </option>
                  )}
                  {validAssignments.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="park-rides__action"
                disabled={update.isPending}
                onClick={() => save({ id: focus.id, enabled: !focus.enabled })}
              >
                {focus.enabled ? '운영 중지' : '운영 재개'}
              </button>
            </div>
          )}
        </>
      )}
      {data?.leaderId === 'mateo' && !focus && (
        <>
          <dl className="park-rides__numbers">
            <div>
              <dt>시설</dt>
              <dd>
                {data.venues.length}/{data.venueLimit}
              </dd>
            </div>
            <div>
              <dt>누적 탑승</dt>
              <dd>{number.format(data.totalRiders)}명</dd>
            </div>
            <div>
              <dt>누적 수입</dt>
              <dd>{gold(data.totalGold)}</dd>
            </div>
          </dl>
          {data.venues.length > 0 && (
            <ul className="park-rides__list">
              {data.venues.map((venue) => (
                <li key={venue.id}>
                  <button type="button" onClick={() => onInspect(venue.buildingId)}>
                    <strong>{venue.speciesName}</strong>
                    <RideVenueSummary venue={venue} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {spareVenue && chosen && <RidePreview data={data} ticket={chosen.ticketGold} />}
          {spareVenue && chosen && (
            <div className="park-rides__manage">
              <label>
                공룡 선택
                <select
                  className="park-rides__select"
                  value={chosen.id}
                  onChange={(event) => setChosenDinosaur(event.target.value)}
                >
                  {buildCandidates.map(({ id, name, ticketGold }) => (
                    <option key={id} value={id}>
                      {name} · 수입 {gold(parkRideProceeds(ticketGold))}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="park-rides__action"
                disabled={!builderAvailable || data.gold < data.constructionGold}
                onClick={() => onBuild(chosen.id)}
              >
                체험관 배치 · {gold(data.constructionGold)}
              </button>
              <p className="park-rides__hint">
                {data.gold < data.constructionGold
                  ? '건설 골드가 부족해요.'
                  : !builderAvailable
                    ? '다른 공사가 끝나면 시작할 수 있어요.'
                    : `공사 ${data.constructionSeconds}초 · 탑승 ${data.rideSeconds}초 · 다음 회차까지 ${data.restSeconds}초`}
              </p>
            </div>
          )}
          {spareVenue && !chosen && (
            <p className="park-rides__hint">
              {ownCandidates[0]?.unavailableReason ??
                '전시 중인 공룡이 필요해요. 관람길과 돌봄 상태를 확인해주세요.'}
            </p>
          )}
          <RideTraining data={data} />
          {!spareVenue && (
            <p className="park-rides__hint">
              {data.nextVenueLevel
                ? `파크 Lv.${data.nextVenueLevel}에 시설 자리가 하나 더 열려요.`
                : '지을 수 있는 시설을 모두 배치했어요.'}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function WalkingRoute({ route }: { route: NonNullable<ParkRideVenueView['walkingRoute']> }) {
  return (
    <p className="park-rides__hint">
      38번 · 첫 관람부터 탑승과 정문 귀환까지
      <br />
      {route.shortest === null
        ? '안내할 첫 전시가 없어요. 관람길 연결과 직접 관리 설정을 확인하세요.'
        : route.feasible === 0
          ? `걸어서 최소 ${route.shortest}초가 필요해요. 체류 시간이 ${route.visit}초라서 체험관을 정문 쪽으로 옮기거나 길을 줄여야 해요.`
          : `체류 ${route.visit}초 안에 가능한 첫 전시 ${route.feasible}/${route.total}곳 · 최단 ${route.shortest}초예요. 대기 시간은 별도예요.`}
    </p>
  );
}

function RideVenueSummary({ venue }: { venue: ParkRideVenueView }) {
  const { label, until } = getRideStatus(venue);
  return (
    <span className="park-rides__state">
      {label} {until && <FacilityCountdown completesAt={until} />}
    </span>
  );
}

function RidePreview({ data, ticket }: { data: ParkRidesResponse; ticket: number }) {
  const active = data.venues.filter(
    (v) => v.enabled && v.status === 'ACTIVE' && !v.unavailableReason,
  );
  const hourly = (prices: number[]) => {
    const riders = Math.min(
      data.interestedPerHour,
      Math.floor(3600 / (data.rideSeconds + data.restSeconds)) * prices.length,
    );
    const income = prices.length
      ? Math.round(
          (prices.reduce((sum, price) => sum + parkRideProceeds(price), 0) * riders) /
            prices.length,
        )
      : 0;
    return { riders, income };
  };
  const prices = active.map((v) => v.ticketGold);
  const before = hourly(prices);
  const after = hourly([...prices, ticket]);
  const gain = after.income - before.income;
  return (
    <p className="park-rides__hint">
      체험권 {gold(ticket)} · 운영비 {gold(ticket - parkRideProceeds(ticket))}
      <br />
      접속 1시간 예상 · 전체 {before.riders}→{after.riders}명, {gain >= 0 ? '+' : ''}
      {gold(gain)}
      <br />
      손님을 고르게 나눠 받을 때예요. 이동·대기 시간이 길면 실제 탑승은 줄어요.
    </p>
  );
}

function RideTraining({ data }: { data: ParkRidesResponse }) {
  const mutation = useTrainParkRide();
  const [selected, setSelected] = useState('');
  const showToast = useUIStore((state) => state.showToast);
  const list = data.dinosaurs.filter((d) => d.training);
  const candidate =
    list.find((d) => d.training?.status === 'training' || d.training?.status === 'paused') ??
    list.find((d) => d.id === selected) ??
    list.find((d) => d.training?.status === 'available') ??
    list[0];
  const plan = candidate?.training;
  if (!plan)
    return data.parkLevel >= 10 ? (
      <p className="park-rides__hint">
        중형 이상 초식 공룡을 더 모으면 여기서 탑승 훈련 후보를 확인할 수 있어요.
      </p>
    ) : null;
  const active = plan.status === 'training' || plan.status === 'paused';
  const ready = plan.status === 'completed';
  return (
    <div className="park-rides__manage">
      <label>
        탑승 훈련
        <select
          className="park-rides__select"
          disabled={active || mutation.isPending}
          value={candidate.id}
          onChange={(e) => setSelected(e.target.value)}
        >
          {list.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
              {d.training?.status === 'completed' ? ' · 완료' : ''}
            </option>
          ))}
        </select>
      </label>
      {active || ready ? (
        <strong>
          {ready
            ? '훈련 완료'
            : (plan.status === 'paused' ? '일시 정지' : '훈련 중') +
              ' · ' +
              Math.ceil(plan.remainingSeconds / 60) +
              '분 남음'}
        </strong>
      ) : (
        <button
          type="button"
          className="park-rides__action"
          disabled={mutation.isPending || plan.status !== 'available' || data.gold < plan.gold}
          onClick={() =>
            mutation.mutate(candidate.id, {
              onError: (cause) =>
                showToast({
                  type: 'error',
                  message: cause instanceof Error ? cause.message : '훈련을 시작하지 못했어요.',
                }),
            })
          }
        >
          {plan.status === 'locked'
            ? '훈련 대기'
            : plan.seconds / 60 + '분 훈련 · ' + gold(plan.gold)}
        </button>
      )}
      <p className="park-rides__hint">
        {plan.reason ??
          (ready
            ? '완료한 개체는 다시 훈련하지 않아도 돼요.'
            : active
              ? '상태가 나빠지면 훈련이 멈추고 회복하면 이어져요.'
              : data.gold < plan.gold
                ? '훈련비가 부족해요.'
                : '한 번에 한 마리씩 훈련해요.')}{' '}
        {active && plan.reason ? '돌보면 추가 결제 없이 이어져요.' : ''}
      </p>
    </div>
  );
}
