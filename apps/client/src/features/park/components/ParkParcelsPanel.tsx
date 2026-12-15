import { useEffect, useState } from 'react';
import type { ParkParcelBounds, ParkParcelsResponse, ParkParcelSide } from '@dino-park/shared';
import {
  useBuyIslandParkParcel,
  useBuyParkParcel,
  useBuyStarterParkParcel,
  useParkParcels,
} from '@/api/queries/parkParcels';
import type { GameEngine } from '@/game/engine/GameEngine';
import { ParkIcon } from './ParkHud';

const directionLabels = { right: '오른쪽 위 ↗', bottom: '오른쪽 아래 ↘' };
const number = new Intl.NumberFormat('ko-KR');
const gold = (amount: number) => `${number.format(amount)}골드`;

interface Props {
  engine: GameEngine;
  isMapReady: boolean;
  firstParcel?: ParkParcelBounds | null;
  hasFirstParcelHabitat: boolean;
  selectedIslandParcelId?: string;
  onSelectIslandParcel: (parcelId: string) => void;
  onBuildHabitat: (area: ParkParcelBounds) => void;
  onConnectRoad: (area: ParkParcelBounds) => void;
  onClose: () => void;
}

export default function ParkParcelsPanel({
  engine,
  isMapReady,
  firstParcel,
  hasFirstParcelHabitat,
  selectedIslandParcelId,
  onSelectIslandParcel,
  onBuildHabitat,
  onConnectRoad,
  onClose,
}: Props) {
  const { data, error, refetch } = useParkParcels();
  const buy = useBuyParkParcel();
  const [selectedSide, setSelectedSide] = useState<ParkParcelSide>();
  const offer = data?.offers.find(({ side }) => side === selectedSide);
  const starter = data?.firstParcel;

  function confirmPurchase() {
    if (!offer || !data) return;
    buy.mutate(
      { side: offer.side, expectedGridSizeX: data.gridSizeX, expectedGridSizeY: data.gridSizeY },
      { onSuccess: () => setSelectedSide(undefined) },
    );
  }

  return (
    <section
      className={`park-world__drawer park-world__drawer--parcels park-hud__plate${
        starter?.status === 'available' ||
        (firstParcel && data && data.parkLevel < data.unlockLevel)
          ? ' park-world__drawer--starter-parcel'
          : ''
      }`}
      aria-label="부지 확장"
    >
      <h2>부지 확장</h2>
      <button
        type="button"
        className="park-world__close"
        aria-label="부지 확장 닫기"
        onClick={onClose}
      >
        <ParkIcon name="close" />
      </button>
      {!data &&
        (error ? (
          <p role="alert">
            부지 정보를 불러오지 못했어요.{' '}
            <button type="button" onClick={() => void refetch()}>
              다시 불러오기
            </button>
          </p>
        ) : (
          <p role="status">구매할 수 있는 부지를 확인하고 있어요…</p>
        ))}
      {data && starter && (
        <StarterParcel data={data} parcel={starter} isMapReady={isMapReady} engine={engine} />
      )}
      {starter?.status === 'purchased' &&
        firstParcel &&
        data &&
        data.parkLevel < data.unlockLevel && (
          <div className="park-parcels__starter-actions">
            <button type="button" onClick={() => onConnectRoad(firstParcel)}>
              관람길 연결
            </button>
            {!hasFirstParcelHabitat && (
              <button
                type="button"
                className="park-rides__action"
                onClick={() => onBuildHabitat(firstParcel)}
              >
                초원 서식지 배치
              </button>
            )}
          </div>
        )}
      {data && data.islandParcels?.length ? (
        <IslandParcels
          data={data}
          selectedId={selectedIslandParcelId}
          onSelect={onSelectIslandParcel}
        />
      ) : (
        data &&
        data.parkLevel < data.unlockLevel &&
        starter?.status !== 'available' && (
          <p>파크 Lv.{data.unlockLevel}부터 경계에 맞닿은 땅을 살 수 있어요.</p>
        )
      )}
      {data && !data.islandParcels?.length && data.parkLevel >= data.unlockLevel && (
        <>
          <p>보유 {gold(data.gold)}</p>
          {data.offers.length > 0 ? (
            <ul className="park-parcels__offers" aria-label="구매 가능한 부지">
              {data.offers.map((item) => (
                <li key={item.side}>
                  <button
                    type="button"
                    aria-pressed={selectedSide === item.side}
                    disabled={buy.isPending}
                    onClick={() => {
                      buy.reset();
                      setSelectedSide(item.side);
                    }}
                  >
                    <strong>{directionLabels[item.side]}</strong>
                    <span>
                      {item.baseGold > item.gold && <del>{gold(item.baseGold)}</del>}
                      {gold(item.gold)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>이 파크에서 구매할 수 있는 부지를 모두 열었어요.</p>
          )}
          {offer && (
            <button
              type="button"
              className="park-rides__action"
              onClick={confirmPurchase}
              disabled={buy.isPending || data.gold < offer.gold}
            >
              {data.gold < offer.gold ? '골드 부족' : buy.isPending ? '확장 중…' : '부지 구매'}
            </button>
          )}
          {buy.error && <p role="alert">{buy.error.message}</p>}
          {buy.isSuccess && <p role="status">파크 경계를 넓혔어요.</p>}
        </>
      )}
    </section>
  );
}

function IslandParcels({
  data,
  selectedId,
  onSelect,
}: {
  data: ParkParcelsResponse;
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  const buy = useBuyIslandParkParcel();
  const selected = data.islandParcels?.find(({ id }) => id === selectedId);
  const onPurchaseSelection = buy.variables?.parcelId === selected?.id;
  const isLevelLocked = data.parkLevel < data.unlockLevel;
  const adjacent = data.islandParcels?.filter(
    ({ status }) => status === 'available' || status === 'adjacent-locked',
  );
  return (
    <div className="park-parcels__island">
      {selected ? (
        <div className="park-parcels__island-selection">
          <div>
            <strong>{selected.name}</strong>
            <p>
              {number.format(selected.tileCount)}칸
              {selected.status === 'owned'
                ? ' · 보유 중'
                : selected.status === 'unconnected'
                  ? ' · 인접 부지 먼저 구매'
                  : selected.status === 'adjacent-locked' && isLevelLocked
                    ? ` · 파크 Lv.${data.unlockLevel}부터`
                    : ''}
            </p>
            {selected.status === 'adjacent-locked' && !isLevelLocked && (
              <p>{selected.unavailableReason}</p>
            )}
          </div>
          {selected.status === 'available' && (
            <button
              type="button"
              className="park-rides__action"
              disabled={buy.isPending || data.gold < selected.gold}
              onClick={() => buy.mutate({ parcelId: selected.id })}
            >
              {buy.isPending && onPurchaseSelection
                ? '확장 중…'
                : data.gold < selected.gold
                  ? `골드 부족 · ${gold(selected.gold)}`
                  : `${gold(selected.gold)} · 구매`}
            </button>
          )}
          {selected.status === 'available' && (
            <small className="park-parcels__island-wallet">보유 {gold(data.gold)}</small>
          )}
        </div>
      ) : (
        <p>지도의 부지를 눌러 확인하세요.</p>
      )}
      {!!adjacent?.length && (
        <ul className="park-parcels__offers" aria-label="인접 부지">
          {adjacent.map((parcel) => (
            <li key={parcel.id}>
              <button
                type="button"
                aria-pressed={selectedId === parcel.id}
                disabled={buy.isPending}
                onClick={() => {
                  buy.reset();
                  onSelect(parcel.id);
                }}
              >
                <strong>{parcel.name}</strong>
                <span>
                  {parcel.status === 'adjacent-locked'
                    ? isLevelLocked
                      ? `Lv.${data.unlockLevel}부터`
                      : '정문 확인'
                    : gold(parcel.gold)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {onPurchaseSelection && buy.error && <p role="alert">{buy.error.message}</p>}
      {onPurchaseSelection && buy.isSuccess && <p role="status">파크 경계를 넓혔어요.</p>}
    </div>
  );
}

type FirstParcel = NonNullable<ParkParcelsResponse['firstParcel']>;
const firstParcelLabels = { 'right-upper': '오른쪽 위 부지', 'right-lower': '오른쪽 아래 부지' };

function StarterParcel({
  data,
  parcel,
  engine,
  isMapReady,
}: {
  data: ParkParcelsResponse;
  parcel: FirstParcel;
  engine: GameEngine;
  isMapReady: boolean;
}) {
  const buy = useBuyStarterParkParcel();
  const [selected, setSelected] = useState<FirstParcel['offers'][number]['id']>();
  const option = parcel.offers.find(({ id }) => id === selected) ?? parcel.offers[0];
  const preview = parcel.status === 'available' ? option?.bounds : undefined;
  useEffect(() => {
    if (!isMapReady || !preview) return;
    engine.previewParcel(preview);
    return () => engine.previewParcel(null);
  }, [engine, isMapReady, preview]);

  if (parcel.status === 'purchased')
    return (
      <p role="status">첫 부지를 확보했어요. 관람길을 이어 새 전시나 시설을 배치할 수 있어요.</p>
    );
  if (parcel.status === 'locked')
    return <p>유진의 첫 부지 · Lv.{parcel.unlockLevel}에서 이구아노돈을 부화해 수령하면 열려요.</p>;

  function confirm() {
    if (!option) return;
    buy.mutate({
      offerId: option.id,
      expectedGridSizeX: data.gridSizeX,
      expectedGridSizeY: data.gridSizeY,
    });
  }

  return (
    <div className="park-parcels__starter">
      <p>
        유진의 첫 부지 · {gold(parcel.gold)} · 보유 {gold(data.gold)}
      </p>
      {parcel.offers.length > 0 ? (
        <>
          <ul className="park-parcels__offers" aria-label="구매 가능한 첫 부지">
            {parcel.offers.map(({ id }) => (
              <li key={id}>
                <button
                  type="button"
                  aria-pressed={option.id === id}
                  disabled={buy.isPending}
                  onClick={() => {
                    buy.reset();
                    setSelected(id);
                  }}
                >
                  <strong>{firstParcelLabels[id]}</strong>
                </button>
              </li>
            ))}
          </ul>
          <div className="park-parcels__starter-actions">
            <p>한 곳을 골라 관람길을 이으세요.</p>
            <button
              type="button"
              className="park-rides__action"
              disabled={!option || buy.isPending || data.gold < parcel.gold}
              onClick={confirm}
            >
              {data.gold < parcel.gold ? '골드 부족' : buy.isPending ? '확장 중…' : '첫 부지 구매'}
            </button>
          </div>
        </>
      ) : (
        <p>오른쪽 파크 경계에 구매할 수 있는 땅이 없어요.</p>
      )}
      {buy.error && <p role="alert">{buy.error.message}</p>}
    </div>
  );
}
