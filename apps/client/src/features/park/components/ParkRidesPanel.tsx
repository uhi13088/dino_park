import { useState } from 'react';
import type { ParkRideVenueView, ParkRidesResponse } from '@dino-park/shared';
import { useUpdateParkRide } from '@/api/queries/parkRides';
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
        <p>탑승 완료 시 접속 중에는 전액, 비접속 중에는 ⅓을 받아요. 1골드 미만은 이월돼요.</p>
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
              <dt>누적 체험료</dt>
              <dd>{gold(focus.totalGold)}</dd>
            </div>
          </dl>
          {focus.unavailableReason && focus.status === 'ACTIVE' && (
            <p className="park-rides__hint">{focus.unavailableReason}</p>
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
              <dt>누적 체험료</dt>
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
                      {name} · 체험료 {gold(ticketGold)}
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

function RideVenueSummary({ venue }: { venue: ParkRideVenueView }) {
  const { label, until } = getRideStatus(venue);
  return (
    <span className="park-rides__state">
      {label} {until && <FacilityCountdown completesAt={until} />}
    </span>
  );
}
