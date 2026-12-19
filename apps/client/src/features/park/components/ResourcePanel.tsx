import { reduceCost } from '@dino-park/game-data';
function bulkPrice(price: number | undefined, discount = 0) {
  return price === undefined ? undefined : reduceCost(price, discount);
}
import { useMutation } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { MaterialOrder, ResourcesResponse } from '@dino-park/shared';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  BASIC_PURCHASE_STOCK_LIMIT,
  EARLY_RESOURCES,
  FUEL_BUY_PRICE,
  FEED_FACTORY_UNLOCK_LEVELS,
  FEED_FACTORY_MAX_LEVEL,
  getFeedFactoryLimit,
  getMaterialBulkBuyPrice,
  getMaterialPurchaseCost,
  getProductionDurationSeconds,
  getViewingPlatformStats,
} from '@dino-park/game-data';
import type { PurchaseResourceRequest } from '@dino-park/shared';
import { Button } from '@/components/ui';
import { useUpgradeBuilding } from '@/api';
import {
  cancelResourceReads,
  usePurchaseResource,
  useResources,
  useStartResourceProduction,
} from '@/api/queries/resources';
import { createRequestId } from '@/utils/requestId';
import { buildingArtwork } from '@/game/parkArtwork';
import { facilityName, feedHarvestAmount, productionInterval } from '../feedFactory';
import PassiveProductionStatus from './PassiveProductionStatus';
import PlatformAdmissionPreview, { type PlatformImpact } from './PlatformAdmissionPreview';
import './ParkPanel.css';
import ResearchQualityPanel from './ResearchQualityPanel';
import { useParkHarvest } from './useParkHarvest';
import './ResourcePanel.css';

interface Props {
  onPlaceBuilding: (typeId: string) => void;
  onInspectFactory?: (buildingId: string) => void;
  onClose?: () => void;
  focusPlatformUpgrade?: boolean;
  focusPurchase?: boolean;
  focusQuality?: boolean;
  focusFuel?: boolean;
  scoutReturnPath?: string;
  focusProduction?: string;
  originQuery?: string;
  admissionImpact?: PlatformImpact | null;
  platformExhibitName?: string;
  isParkOpen?: boolean;
  admissionPaused?: boolean;
}

type PurchasableMaterial = PurchaseResourceRequest['material'];

function countdown(milliseconds: number) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}분 ${String(seconds % 60).padStart(2, '0')}초`;
}

export default function ResourcePanel({
  onPlaceBuilding,
  onInspectFactory,
  onClose,
  focusPlatformUpgrade,
  focusPurchase,
  focusQuality,
  focusFuel,
  scoutReturnPath,
  focusProduction,
  originQuery,
  admissionImpact,
  platformExhibitName,
  isParkOpen = false,
  admissionPaused,
}: Props) {
  const client = useQueryClient();

  const order = useMutation({
    mutationFn: (request: MaterialOrder) =>
      api.post<ResourcesResponse>('/resources/target-order', request),
    onSettled: () => client.invalidateQueries(),
  });
  const origin = new URLSearchParams(originQuery);
  const goal = origin.get('goal');
  const need = Number(origin.get('need'));
  const resources = useResources();
  const purchase = usePurchaseResource();
  const start = useStartResourceProduction();
  const harvest = useParkHarvest();
  const upgrade = useUpgradeBuilding();
  const [quantities, setQuantities] = useState<Partial<Record<PurchasableMaterial, number>>>({});
  const [lots, setLots] = useState<Record<string, number>>({});
  const [now, setNow] = useState(Date.now);
  const [working, setWorking] = useState(false);
  const inFlight = useRef(false);
  const upgradeSection = useRef<HTMLElement>(null);
  const inventoryHeading = useRef<HTMLHeadingElement>(null);
  const productionSection = useRef<HTMLElement>(null);
  const pendingPurchase = useRef<{
    material: PurchasableMaterial;
    quantity: number;
    id: string;
  }>();
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const state = resources.data;
  const mills =
    state?.facilities.filter(({ recipe, building }) => recipe.material === 'feed' && building) ??
    [];
  const millLimit = getFeedFactoryLimit(state?.parkLevel ?? 0);
  const nextMillLevel = FEED_FACTORY_UNLOCK_LEVELS[millLimit];
  const focus = focusFuel ? 'fuel' : focusProduction;
  const focusedFacility = focus
    ? (state?.facilities.find(({ building }) => building?.id === focus) ??
      state?.facilities.find(
        ({ recipe, job }) => recipe.material === focus && job?.ready && !job.claimBlocked,
      ) ??
      state?.facilities.find(({ recipe }) => recipe.material === focus))
    : undefined;
  const platform = state?.platformUpgrade;
  const platformBuildingId = platform?.buildingId;
  const platformReserve = !!platform?.canReserve && !platform.available;
  const showAdmissionImpact =
    admissionImpact &&
    platform?.buildingId === admissionImpact.buildingId &&
    platform.level === admissionImpact.fromLevel &&
    platform.targetLevel === admissionImpact.toLevel;
  useEffect(() => {
    if (focusPlatformUpgrade && platformBuildingId) upgradeSection.current?.focus();
  }, [focusPlatformUpgrade, platformBuildingId]);
  const hasInventory = !!state;
  useEffect(() => {
    if (focusPurchase && hasInventory) inventoryHeading.current?.focus();
  }, [focusPurchase, hasInventory]);
  useEffect(() => {
    if ((focusProduction || focusFuel) && hasInventory) productionSection.current?.focus();
  }, [focusProduction, focusFuel, hasInventory]);
  const platformStats = platform ? getViewingPlatformStats(platform.level) : null;
  const targetPlatformStats = platform?.targetLevel
    ? getViewingPlatformStats(platform.targetLevel)
    : null;
  const platformTimeLeft = platform?.completesAt ? Date.parse(platform.completesAt) - now : 0;
  const platformStartTimeLeft = platform?.startsAt ? Date.parse(platform.startsAt) - now : 0;
  const run = async (action: () => Promise<unknown>, message?: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setWorking(true);
    setNotice(null);
    setFailure(null);
    try {
      await cancelResourceReads(client);
      await action();
      await resources.refetch();
      if (message) setNotice(message);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : '저장하지 못했어요. 다시 시도해주세요.');
      await resources.refetch();
    } finally {
      inFlight.current = false;
      setWorking(false);
    }
  };

  const buyMaterial = async (
    material: PurchasableMaterial,
    quantity: number,
    quotedGold?: number,
  ) => {
    let request = pendingPurchase.current;
    if (request?.material !== material || request.quantity !== quantity) {
      request = { material, quantity, id: createRequestId() };
      pendingPurchase.current = request;
    }
    await purchase.mutateAsync({
      material,
      quantity,
      requestId: request.id,
      ...(quotedGold !== undefined && { quotedGold }),
    });
    pendingPurchase.current = undefined;
  };

  return (
    <section className="resource-panel park-panel-surface" role="region" aria-label="기본 자원">
      {harvest.feedback}
      <header className="park-panel-header">
        <h2>기본 자원</h2>
        {onClose && (
          <button
            type="button"
            className="park-panel-close"
            aria-label="기본 자원 닫기"
            disabled={working}
            onClick={onClose}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        )}
      </header>
      {state?.targetOrder && (
        <p role="status">
          {state.targetOrder.title} · {state.targetOrder.message}
          {state.targetOrder.pending && (
            <Button
              disabled={order.isPending}
              onClick={() =>
                order.mutate({
                  cancel: true,
                  buildingId: state.targetOrder!.buildingId,
                  requestId: createRequestId(),
                  revision: state.targetOrder!.revision,
                  goal: '',
                  maxGold: 0,
                  previous: '',
                  lots: 0,
                })
              }
            >
              예약 취소
            </Button>
          )}
        </p>
      )}
      {order.error && <p role="alert">{order.error.message}</p>}
      {notice && (
        <p className="resource-panel__notice" role="status">
          {notice}
        </p>
      )}
      {failure && (
        <p className="resource-panel__failure" role="alert">
          {failure}
        </p>
      )}
      <div className="resource-panel__body park-panel-body">
        {resources.isPending ? (
          <p role="status">자원을 확인하고 있어요…</p>
        ) : resources.error ? (
          <div role="alert">
            <p>자원을 불러오지 못했어요.</p>
            <Button variant="outline" onClick={() => void resources.refetch()}>
              다시 시도
            </Button>
          </div>
        ) : state ? (
          <>
            {focusQuality || state.researchMaterials?.length ? (
              <ResearchQualityPanel resources={state} focused={focusQuality} />
            ) : null}
            <dl className="resource-panel__balance">
              <div>
                <dt>보유 골드</dt>
                <dd>{state.gold.toLocaleString()}</dd>
              </div>
              <div>
                <dt>종류별 보관 한도</dt>
                <dd>{state.capacityPerMaterial}개</dd>
              </div>
            </dl>
            {platform && platformStats && (
              <section
                className="resource-panel__upgrade"
                aria-label="관람대 확장"
                ref={upgradeSection}
                tabIndex={-1}
              >
                <div className="resource-panel__upgrade-title">
                  <h3>관람대 Lv.{platform.level}</h3>
                  {platform.targetLevel && <span>확장 후 Lv.{platform.targetLevel}</span>}
                </div>
                {showAdmissionImpact && (
                  <div className="resource-panel__impact">
                    <PlatformAdmissionPreview
                      impact={admissionImpact}
                      exhibitName={platformExhibitName}
                      isParkOpen={isParkOpen}
                      admissionPaused={admissionPaused}
                    />
                  </div>
                )}
                {platform.completesAt ? (
                  <>
                    <p className="resource-panel__hint">
                      {platformStartTimeLeft > 0
                        ? `공사 예약 · 시작까지 ${countdown(platformStartTimeLeft)}`
                        : `${platform.targetLevel ? `Lv.${platform.targetLevel} 확장 중` : '관람대 건설 중'} · ${platformTimeLeft > 0 ? countdown(platformTimeLeft) : '완공 상태 확인 중'}`}
                    </p>
                    {platform.targetLevel && (
                      <p>
                        현재 관람석 {platformStats.capacity}석 · 완공 후 {platform.targetCapacity}석
                      </p>
                    )}
                  </>
                ) : platform.targetLevel ? (
                  <>
                    <p>
                      완공 후 관람석 {platformStats.capacity}석 → {platform.targetCapacity}석
                      {platform.targetLevel === 5 && ' · 지붕·안내 표지 확장'}
                    </p>
                    {targetPlatformStats && (
                      <p>
                        시간당 유지비 {platformStats.maintenanceCost} →{' '}
                        {targetPlatformStats.maintenanceCost}골드
                      </p>
                    )}
                    <p className="resource-panel__cost">
                      {platform.cost.gold.toLocaleString()}골드 · 목재 {platform.cost.wood}개 · 석재{' '}
                      {platform.cost.stone}개
                      {platform.cost.metal ? ` · 금속 ${platform.cost.metal}개` : ''}
                      {platform.seconds > 0 && ` · ${Math.ceil(platform.seconds / 60)}분`}
                    </p>
                    {platform.reason && <p className="resource-panel__hint">{platform.reason}</p>}
                    <Button
                      isLoading={upgrade.isPending}
                      disabled={working || (!platform.available && !platformReserve)}
                      onClick={() => {
                        const { buildingId, targetLevel } = platform;
                        if (targetLevel === null) return;
                        void run(
                          () =>
                            upgrade.mutateAsync({
                              id: buildingId,
                              targetLevel,
                              ...(platformReserve && { reserve: true }),
                            }),
                          platformReserve
                            ? `관람대 Lv.${targetLevel} 확장을 예약했어요.`
                            : `관람대 Lv.${targetLevel} 확장을 시작했어요.`,
                        );
                      }}
                    >
                      관람대 Lv.{platform.targetLevel}로 {platformReserve ? '확장 예약' : '확장'}
                    </Button>
                  </>
                ) : (
                  <p>
                    관람석 {platformStats.capacity}석{platform.reason && ` · ${platform.reason}`}
                  </p>
                )}
              </section>
            )}
            {origin.has('back') && (
              <Link
                to={'/research' + (origin.get('back')?.startsWith('?') ? origin.get('back') : '')}
              >
                연구로 돌아가기
              </Link>
            )}
            {origin.get('resume') === 'experiment' && (
              <Link to="/research/hybrids?resume=experiment">실험으로 돌아가기</Link>
            )}
            <h3 ref={inventoryHeading} tabIndex={-1}>
              재료함
            </h3>
            <div className="resource-panel__inventory">
              {state.inventory.map((item) => {
                const quantity =
                  quantities[item.material] ??
                  Math.max(1, (state.platformUpgrade?.cost[item.material] ?? 1) - item.amount);
                const bulkBuyPrice = bulkPrice(
                  getMaterialBulkBuyPrice(item.material, state.parkLevel),
                  item.procurementPercent,
                );
                const total = getMaterialPurchaseCost(
                  item.buyPrice,
                  bulkBuyPrice,
                  item.amount,
                  quantity,
                );
                const valid =
                  Number.isInteger(quantity) &&
                  quantity > 0 &&
                  quantity + item.amount <= state.capacityPerMaterial;
                return (
                  <div className="resource-panel__material" key={item.material}>
                    <div>
                      <strong>{item.name}</strong>
                      <span>
                        {item.amount} / {state.capacityPerMaterial}개
                      </span>
                      <small>
                        {bulkBuyPrice === undefined
                          ? `1개 ${item.buyPrice}골드`
                          : `보유 ${BASIC_PURCHASE_STOCK_LIMIT}개까지 ${item.buyPrice}골드/개 · 이후 ${bulkBuyPrice}골드/개`}
                      </small>
                    </div>
                    <label>
                      <span className="sr-only">{item.name} 구매 수량</span>
                      <input
                        type="number"
                        min="1"
                        max={state.capacityPerMaterial - item.amount}
                        step="1"
                        value={quantity}
                        onChange={(event) =>
                          setQuantities((current) => ({
                            ...current,
                            [item.material]: Number(event.target.value),
                          }))
                        }
                        disabled={working}
                      />
                    </label>
                    <Button
                      variant="outline"
                      disabled={working || !valid || state.parkLevel < 2 || state.gold < total}
                      onClick={() =>
                        void run(
                          () => buyMaterial(item.material, quantity, total),
                          `${item.name} ${quantity}개를 구매했어요.`,
                        )
                      }
                    >
                      {item.name} 구매 · {Number.isFinite(total) ? total.toLocaleString() : 0}골드
                    </Button>
                  </div>
                );
              })}
            </div>
            <h3>생산 시설</h3>
            <div className="resource-panel__facilities">
              {state.facilities.map((facility) => {
                const selectedLots = lots[facility.typeId] ?? 1;
                const quantity = facility.recipe.batchQuantity * selectedLots;
                const cost = facility.recipe.batchCost * selectedLots;
                const isFuel = facility.recipe.material === 'fuel';
                const isFeed = facility.recipe.material === 'feed';
                const material = state.inventory.find(
                  (item) => item.material === facility.recipe.material,
                );
                const fuel = isFuel ? state.fuel : undefined;
                if (!material && !fuel && !isFeed && !facility.unavailableReason) return null;
                const materialName =
                  material?.name ??
                  EARLY_RESOURCES.find(({ id }) => id === facility.recipe.material)?.name ??
                  (isFeed ? '사료' : '연료');
                const room =
                  isFuel || (material?.amount ?? 0) + quantity <= state.capacityPerMaterial;
                const fuelQuantity = quantities.fuel ?? 1;
                const fuelSpace = fuel ? Math.max(0, fuel.capacity - fuel.amount) : 0;
                const fuelCost = fuelQuantity * FUEL_BUY_PRICE;
                const canBuyFuel =
                  Number.isInteger(fuelQuantity) && fuelQuantity > 0 && fuelQuantity <= fuelSpace;
                const { building, job, passive, recipe } = facility;
                const name = facilityName(facility, state.facilities);
                const cycleDuration = productionInterval(getProductionDurationSeconds(recipe, 1));
                const constructionMaterials = state.inventory.flatMap(
                  ({ material, name, amount }) => {
                    const required = facility.constructionMaterials?.[material] ?? 0;
                    return required ? [{ name, required, amount }] : [];
                  },
                );
                const missingMaterials = constructionMaterials.filter(
                  ({ required, amount }) => required > amount,
                );
                const unavailableReason =
                  facility.unavailableReason ??
                  (missingMaterials.length
                    ? `${missingMaterials.map(({ name }) => name).join('·')}가 부족해요.`
                    : undefined);
                const startTimeLeft = building?.startsAt ? Date.parse(building.startsAt) - now : 0;
                const upgradingMill =
                  isFeed &&
                  (building?.status.toUpperCase() === 'UPGRADING' ||
                    (building?.status.toUpperCase() === 'ACTIVE' && startTimeLeft > 0));
                const harvestable = job && isFeed ? feedHarvestAmount(job, state.feed) : undefined;
                const focused = facility === focusedFacility;
                return (
                  <article
                    className="resource-panel__facility"
                    aria-label={name}
                    key={building?.id ?? facility.typeId}
                    ref={focused ? productionSection : undefined}
                    tabIndex={focused ? -1 : undefined}
                  >
                    <div className="resource-panel__facility-title">
                      {buildingArtwork(facility.typeId) && (
                        <img src={buildingArtwork(facility.typeId)} alt="" width="60" height="48" />
                      )}
                      <div>
                        <h4>
                          {name}
                          {isFeed && building && ' · Lv.' + (building.level ?? 1)}
                        </h4>
                        {mills[0] === facility && (
                          <p>
                            공장 {mills.length} / {millLimit}곳
                            {nextMillLevel &&
                              mills.length === millLimit &&
                              ' · 파크 Lv.' + nextMillLevel + '에 1곳 추가'}
                          </p>
                        )}
                        {focused &&
                          material &&
                          need > 0 &&
                          (() => {
                            const missing = Math.max(0, need - material.amount);
                            const ready =
                              job?.ready && !job.claimBlocked
                                ? Math.min(
                                    job.quantity,
                                    state.capacityPerMaterial - material.amount,
                                  )
                                : 0;
                            const left = Math.max(0, missing - ready);
                            const lots = Math.min(
                              recipe.maxLots,
                              Math.ceil(left / recipe.batchQuantity),
                            );
                            return (
                              <p>
                                목표 {need}개 · 수확 가능 {ready}개 · 수확 후 {left}개 부족
                                {left > 0 && (
                                  <>
                                    {' '}
                                    · 구매{' '}
                                    {getMaterialPurchaseCost(
                                      material.buyPrice,
                                      bulkPrice(
                                        getMaterialBulkBuyPrice(material.material, state.parkLevel),
                                        material.procurementPercent,
                                      ),
                                      material.amount + ready,
                                      left,
                                    )}
                                    골드
                                    {passive
                                      ? ' · 자동 생산 중'
                                      : job && !job.ready
                                        ? ' · 주문 ' + job.quantity + '개 진행 중'
                                        : ' · 생산 ' +
                                          lots * recipe.batchQuantity +
                                          '개 ' +
                                          Math.ceil(
                                            getProductionDurationSeconds(recipe, lots) / 60,
                                          ) +
                                          '분 ' +
                                          lots * recipe.batchCost +
                                          '골드'}
                                  </>
                                )}
                              </p>
                            );
                          })()}
                        {focused &&
                          goal &&
                          building?.status === 'ACTIVE' &&
                          material &&
                          !passive &&
                          !state.targetOrder?.pending &&
                          need <= state.capacityPerMaterial &&
                          (() => {
                            const lots = Math.min(
                              recipe.maxLots,
                              Math.ceil(
                                (need - material.amount - (job?.quantity ?? 0)) /
                                  recipe.batchQuantity,
                              ),
                            );
                            const maxGold = lots * recipe.batchCost;
                            return (
                              lots > 0 && (
                                <Button
                                  size="sm"
                                  disabled={order.isPending || (!job && state.gold < maxGold)}
                                  onClick={() =>
                                    order.mutate({
                                      cancel: false,
                                      goal,
                                      buildingId: building.id,
                                      previous: job?.id ?? '',
                                      maxGold,
                                      lots,
                                      requestId: createRequestId(),
                                      revision: state.targetOrder?.revision ?? '',
                                    })
                                  }
                                >
                                  {job ? '현재 주문 수확 후 1건 예약' : '목표 자재 1건 생산'} ·{' '}
                                  {lots}회분 {maxGold}골드
                                </Button>
                              )
                            );
                          })()}
                        <p>
                          {fuel
                            ? `연료 ${fuel.amount} / ${fuel.capacity}`
                            : passive || isFeed
                              ? `${cycleDuration}마다 ${materialName} ${recipe.batchQuantity}개 자동 생산`
                              : `${materialName} 생산 · 대기 유지비 없음`}
                        </p>
                        {passive && !isFeed && <p>생산비 없음</p>}
                        {isFeed && !building && <p>보관 {recipe.maxLots}개 · 생산비 없음</p>}
                        {mills[0] === facility && state.feed && (
                          <p>
                            파크 사료 재고 {state.feed.amount} / {state.feed.capacity}개
                          </p>
                        )}
                      </div>
                    </div>
                    {fuel && (
                      <div className="resource-panel__material">
                        <small>1개 {FUEL_BUY_PRICE}골드</small>
                        <label>
                          <span className="sr-only">연료 구매 수량</span>
                          <input
                            type="number"
                            min={1}
                            max={Math.max(1, fuelSpace)}
                            step={1}
                            value={fuelQuantity}
                            disabled={working || fuelSpace === 0}
                            onChange={(event) =>
                              setQuantities((current) => ({
                                ...current,
                                fuel: Number(event.target.value),
                              }))
                            }
                          />
                        </label>
                        <Button
                          variant="outline"
                          disabled={
                            working || !canBuyFuel || state.parkLevel < 2 || state.gold < fuelCost
                          }
                          onClick={() =>
                            void run(
                              () => buyMaterial('fuel', fuelQuantity),
                              `연료 ${fuelQuantity}개를 구매했어요.`,
                            )
                          }
                        >
                          연료 구매 · {Number.isFinite(fuelCost) ? fuelCost.toLocaleString() : 0}
                          골드
                        </Button>
                      </div>
                    )}
                    {!building ? (
                      <>
                        <p>
                          {facility.cost.toLocaleString()}골드
                          {constructionMaterials.map(({ name, required }) => (
                            <span key={name}>
                              {' '}
                              · {name} {required}개
                            </span>
                          ))}
                          {' · 건설 '}
                          {isFeed
                            ? productionInterval(facility.constructionSeconds)
                            : Math.ceil(facility.constructionSeconds / 60) + '분'}{' '}
                          · 파크 Lv.
                          {facility.unlockLevel}
                        </p>
                        {unavailableReason && (
                          <p className="resource-panel__hint">{unavailableReason}</p>
                        )}
                        <Button
                          disabled={
                            working ||
                            !!unavailableReason ||
                            state.parkLevel < facility.unlockLevel ||
                            state.gold < facility.cost
                          }
                          onClick={() => onPlaceBuilding(facility.typeId)}
                        >
                          {name} 배치 · {facility.cost.toLocaleString()}골드
                        </Button>
                      </>
                    ) : building.status.toUpperCase() !== 'ACTIVE' && !upgradingMill ? (
                      <p role="status">
                        {startTimeLeft > 0
                          ? `공사 예약 · 시작까지 ${countdown(startTimeLeft)}`
                          : `건설 중 · ${building.completesAt ? countdown(Date.parse(building.completesAt) - now) : '완공 확인 중'}`}
                      </p>
                    ) : passive || job || isFeed ? (
                      <>
                        {upgradingMill && (
                          <p role="status">
                            {startTimeLeft > 0
                              ? '강화 예약 · 시작까지 ' + countdown(startTimeLeft)
                              : '강화 중 · ' +
                                (building.completesAt
                                  ? productionInterval(
                                      Math.max(
                                        0,
                                        Math.ceil((Date.parse(building.completesAt) - now) / 1000),
                                      ),
                                    )
                                  : '완공 확인 중')}
                            {' · 기존 속도 유지'}
                          </p>
                        )}
                        {passive ? (
                          <PassiveProductionStatus {...passive} />
                        ) : job ? (
                          <p role="status">
                            {job.ready ? '생산 완료' : '생산 중'} · {materialName} {job.quantity}개
                            {!job.ready && ` · ${countdown(Date.parse(job.readyAt) - now)}`}
                          </p>
                        ) : null}
                        {job?.claimBlocked && (
                          <p className="resource-panel__hint">
                            {isFuel
                              ? '완료된 연료를 보관 중이에요. 탐험에서 연료를 쓴 뒤 수령하세요.'
                              : isFeed
                                ? '공장에 사료를 보관 중이에요. 공룡에게 먹이를 준 뒤 수확하세요.'
                                : '완료된 생산품을 보관 중이에요. 자재를 사용해 공간을 만든 뒤 수령하세요.'}
                          </p>
                        )}
                        {job && harvestable !== undefined && job.quantity > harvestable && (
                          <p className="resource-panel__hint">
                            창고에 들어가지 않는 사료 {job.quantity - harvestable}개는 공장에
                            남아요.
                          </p>
                        )}
                        {job && (
                          <Button
                            disabled={working || !job.ready || job.claimBlocked}
                            onClick={({ currentTarget }) => {
                              const anchor = currentTarget.getBoundingClientRect();
                              void run(() => harvest.collect(job, recipe.material, anchor));
                            }}
                          >
                            {materialName}{' '}
                            {harvestable !== undefined
                              ? harvestable
                              : isFuel || job.claimBlocked
                                ? job.quantity
                                : Math.min(
                                    job.quantity,
                                    state.capacityPerMaterial - (material?.amount ?? 0),
                                  )}
                            개 {passive ? '수확' : '수령'}
                          </Button>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="resource-panel__production-choice">
                          <label htmlFor={`production-lots-${facility.typeId}`}>생산량</label>
                          <select
                            id={`production-lots-${facility.typeId}`}
                            disabled={working}
                            value={selectedLots}
                            onChange={(event) =>
                              setLots((current) => ({
                                ...current,
                                [facility.typeId]: Number(event.target.value),
                              }))
                            }
                          >
                            {Array.from({ length: facility.recipe.maxLots }, (_, i) => i + 1).map(
                              (value) => (
                                <option key={value} value={value}>
                                  {value}회분 · {facility.recipe.batchQuantity * value}개
                                </option>
                              ),
                            )}
                          </select>
                        </div>
                        <p>
                          {cost > 0 ? `${cost.toLocaleString()}골드` : '생산비 없음'} · 생산{' '}
                          {countdown(
                            getProductionDurationSeconds(facility.recipe, selectedLots) * 1000,
                          )}
                        </p>
                        {!room && (
                          <p className="resource-panel__hint">
                            완성 후 창고에 들어가는 만큼 수확하고 나머지는 시설에 보관해요.
                          </p>
                        )}
                        <Button
                          disabled={working || state.gold < cost}
                          onClick={() =>
                            void run(
                              () =>
                                start.mutateAsync({ buildingId: building.id, lots: selectedLots }),
                              `${facility.name} 생산을 시작했어요.`,
                            )
                          }
                        >
                          {materialName} {quantity}개 생산 시작
                        </Button>
                      </>
                    )}
                    {isFeed && building && onInspectFactory && (
                      <Button
                        variant="outline"
                        className={job ? 'ml-2' : ''}
                        onClick={() => onInspectFactory(building.id)}
                      >
                        {!upgradingMill &&
                        building.status.toUpperCase() === 'ACTIVE' &&
                        building.level !== undefined &&
                        building.level < FEED_FACTORY_MAX_LEVEL
                          ? '강화 보기'
                          : '공장 상세'}
                      </Button>
                    )}
                    {fuel && (
                      <Link
                        to={scoutReturnPath ?? '/exploration'}
                        className="resource-panel__scout-link"
                        onClick={onClose}
                      >
                        탐험으로
                      </Link>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
