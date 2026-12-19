import { useEffect, useState } from 'react';
import type { ParkParcelBounds, ParkParcelsResponse, ParkParcelSide } from '@dino-park/shared';
import {
  useBuyIslandParkParcel,
  useBuyParkParcel,
  useBuyStarterParkParcel,
  useParkParcels,
} from '@/api/queries/parkParcels';
import type { GameEngine } from '@/game/engine/GameEngine';
import { PARK_BRANCH } from '@dino-park/shared';
import ParkBranchPanel, { type BranchAction } from './ParkBranchPanel';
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
  onBranchNavigate?: (action: BranchAction) => void;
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
  onBranchNavigate,
  onBuildHabitat,
  onConnectRoad,
  onClose,
}: Props) {
  const { data, error, refetch, dataUpdatedAt } = useParkParcels();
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
      {starter?.creditGold && (
        <p>
          유진 지원 · 다음 인접 부지 가격에서 {gold(starter.creditGold)}를 뺐어요.
          {starter.offers.length > 0 && ' 무료 부지를 선택하면 이 할인은 사라져요.'}
        </p>
      )}
      {data && starter && (starter.status !== 'purchased' || data.parkLevel < data.unlockLevel) && (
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
          updatedAt={dataUpdatedAt}
          onNavigate={onBranchNavigate}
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
  updatedAt,
  onNavigate,
  selectedId,
  onSelect,
}: {
  data: ParkParcelsResponse;
  updatedAt: number;
  onNavigate?: (action: BranchAction) => void;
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
  const { branch } = data;
  const site = branch?.site;
  const unlocked = data.parkLevel >= PARK_BRANCH.unlockLevel;
  const options =
    data.islandParcels?.filter(
      ({ id, status }) => status === 'unconnected' && branch?.offers[id],
    ) ?? [];
  const branchId = site?.parcelIds[0] ?? options[0]?.id;
  const homeId =
    adjacent?.[0]?.id ?? data.islandParcels?.find(({ id }) => !site?.parcelIds.includes(id))?.id;
  const inBranch =
    !!selected &&
    unlocked &&
    !!(site
      ? site.parcelIds.includes(selected.id)
      : selected.status === 'unconnected' && branch?.offers[selected.id]);
  return (
    <div className="park-parcels__island">
      {onNavigate && (branch || !unlocked) && (
        <div className="park-branch-tabs" role="group" aria-label="부지 유형">
          <button
            type="button"
            aria-pressed={!inBranch}
            disabled={!homeId}
            onClick={() => homeId && onSelect(homeId)}
          >
            인접 확장
          </button>
          <button
            type="button"
            aria-pressed={inBranch}
            disabled={!branchId || !unlocked}
            onClick={() => branchId && onSelect(branchId)}
          >
            {site ? '내 지점' : unlocked ? '새 지점' : `지점 Lv.${PARK_BRANCH.unlockLevel}`}
          </button>
        </div>
      )}
      {onNavigate && branch && selected && inBranch ? (
        <ParkBranchPanel
          key={selected.id}
          branch={branch}
          updatedAt={updatedAt}
          gold={data.gold}
          selection={selected}
          options={options}
          onSelect={onSelect}
          onNavigate={onNavigate}
        />
      ) : selected ? (
        <div className="park-parcels__island-selection">
          <div>
            <strong>{selected.name}</strong>
            <p>
              {number.format(selected.tileCount)}칸
              {selected.status === 'owned'
                ? ' · 보유 중'
                : selected.status === 'unconnected'
                  ? site
                    ? ' · 지점은 한 곳만 열 수 있어요'
                    : ' · 인접 부지 먼저 구매'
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
      {!inBranch && !!adjacent?.length && (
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
      <p>유진의 첫 부지 · 한 곳 무료</p>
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
              {data.gold < parcel.gold ? '골드 부족' : buy.isPending ? '확장 중…' : '무료로 확장'}
            </button>
          </div>
        </>
      ) : (
        <p>첫 부지 후보는 이미 보유한 땅과 겹쳐요.</p>
      )}
      {buy.error && <p role="alert">{buy.error.message}</p>}
    </div>
  );
}
