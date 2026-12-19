import { footprintContains } from '@/game/logic/placement';
import { HybridHabitats } from '@/features/dinosaur/components/HybridHabitats';
import { HybridAppearance } from '@/features/dinosaur/components/HybridAppearance';
import { useDinosaurFeeding } from '@/features/dinosaur/useDinosaurFeeding';
import {
  AVIARY_ID,
  MARINE_AQUARIUM_TYPE_ID,
  canAddViewingPlatform,
  applyConstructionResearch,
} from '@dino-park/game-data';
import { Link } from 'react-router-dom';
import {
  calculateMiraBuildingGold,
  calculateMiraBuildingSeconds,
  getViewingPlatformUpgrade,
  getBuildingById,
  hasEditableHabitatFence,
  getGenericBuildingUpgradeQuote,
  getParkEntranceLanes,
  getParkEntranceStats,
  getParkEntranceUpgrade,
  resolveDinosaurSpecies,
  getViewingPlatformStats,
  MAX_VIEWING_PLATFORM_LEVEL,
  RESEARCH_LAB_ID,
  RESEARCH_STORAGE_ID,
  GOLD_VAULT_ID,
  SECURITY_CENTER_TYPE_ID,
  FUEL_DEPOT_TYPE_ID,
  FEED_FACTORY_TYPE_ID,
  getFeedFactoryStats,
  getRequiredGoldVault,
  isMiraBuildingEligible,
} from '@dino-park/game-data';
import {
  type StaffJob,
  FEEDING_GOLD_COST,
  FIRST_HYBRID_SPECIES_ID,
  HABITAT_ENRICHMENT_UNLOCK_LEVEL,
  HABITAT_EXPANSION_LEVEL,
  ICE_CREAM_STALL_ID,
  ICE_CREAM_STALL_UNLOCK_LEVEL,
  habitatCanExpand,
  PARK_ADMISSION,
  PARK_HABITAT_VIEWING,
  PARK_RESORT,
  type BuildingResponse,
  type DinosaurResponse,
  type FirstSynthesisState,
  type ParkOperationsResponse,
  type ParkLeaderId,
  type ParkRecoveryResponse,
  type ResourcesResponse,
} from '@dino-park/shared';
import { Button } from '@/components/ui';
import {
  buildingArtwork,
  dinosaurArtwork,
  getCompletedBuildingArtworkLevel,
  HABITAT_FENCE_UPGRADE_LEVEL,
  hasHabitatFenceUpgrade,
  isParkEntrance,
} from '@/game/parkArtwork';
import {
  useCurrency,
  useInteractDinosaur,
  useRemoveDinosaurFromPark,
  useUpgradeBuilding,
} from '@/api';
import { useGameStore, useUIStore } from '@/stores';
import { formatFacilityCountdown } from '@/utils/facilityCountdown';
import HybridExhibitPanel from './HybridExhibitPanel';
import ParkExhibitManagement from './ParkExhibitManagement';
import ParkResortStatus from './ParkResortStatus';
import ParkIceCreamStatus from './ParkIceCreamStatus';
import SecurityCenterPanel from './SecurityCenterPanel';
import FacilityCountdown from './FacilityCountdown';
import PassiveProductionStatus from './PassiveProductionStatus';
import ExhibitViewingPanel from './ExhibitViewingPanel';
import HabitatKeeperPanel from './HabitatKeeperPanel';
import { useParkHarvest } from './useParkHarvest';
import {
  facilityName,
  feedHarvestAmount,
  previewFeedUpgrade,
  productionInterval,
} from '../feedFactory';
import { describeEntranceAdmission } from '../entranceAdmissionEstimate';
import './ParkPanel.css';

const parkAmenities = [
  'amenity-info-center',
  'decoration-flower-bed',
  'decoration-street-lamp',
  'decoration-dino-statue',
].flatMap((id) => getBuildingById(id) ?? []);
const resortType = getBuildingById(PARK_RESORT.buildingTypeId);
const iceCreamType = getBuildingById(ICE_CREAM_STALL_ID);
const gateRate = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });

interface ParkPanelProps {
  preferredTile?: { x: number; y: number };
  dinosaurs: DinosaurResponse[];
  buildings: BuildingResponse[];
  operations?: ParkOperationsResponse;
  recovery?: ParkRecoveryResponse;
  resources?: ResourcesResponse;
  firstSynthesis?: FirstSynthesisState;
  leaderId?: ParkLeaderId | null;
  canReserveMiraProject?: boolean;
  canChainMiraProject?: boolean;
  resortBuildIssue?: string;
  onShowStaff?: (job: StaffJob) => void;
  onShowResources: () => void;
  onShowPlatformUpgrade?: () => void;
  onShowProduction?: (buildingId: string) => void;
  onEditFence?: (buildingId: string) => void;
  onExpandHabitat?: (buildingId: string) => void;
  onEditHabitat?: (buildingId: string) => void;
  onEditRoads?: () => void;
  onReturnToGrowth?: () => void;
}

export default function ParkPanel({
  preferredTile,
  dinosaurs,
  buildings,
  operations,
  recovery,
  resources,
  firstSynthesis,
  leaderId,
  canReserveMiraProject,
  canChainMiraProject,
  resortBuildIssue,
  onShowStaff,
  onShowResources,
  onShowPlatformUpgrade,
  onShowProduction,
  onEditFence,
  onExpandHabitat,
  onEditHabitat,
  onEditRoads,
  onReturnToGrowth,
}: ParkPanelProps) {
  const {
    sidePanel,
    activeModal,
    modalData,
    openModal,
    openSidePanel,
    closeSidePanel,
    closeModal,
    showToast,
  } = useUIStore();
  const { startPlacement, selectEntity } = useGameStore();
  const { data: currency } = useCurrency();
  const interact = useInteractDinosaur();
  const withdraw = useRemoveDinosaurFromPark();
  const harvest = useParkHarvest();
  const upgrade = useUpgradeBuilding();
  const dinosaur = dinosaurs.find((item) => item.id === modalData?.dinosaurId);
  const protectedDinosaurId =
    firstSynthesis?.firstExhibition === 'protected' ? firstSynthesis.job?.resultDinosaurId : null;
  const protectedDinosaur = !!dinosaur && dinosaur.id === protectedDinosaurId;
  const freeStarterFeed = !!dinosaur && operations?.starterFeedDinosaurId === dinosaur.id;
  const feed = useDinosaurFeeding(
    resources,
    harvest,
    freeStarterFeed,
    recovery?.status === 'active'
      ? (recovery.loan?.actions.find(
          ({ kind, id, gold }) =>
            kind === 'feed' && id === dinosaur?.id && gold === FEEDING_GOLD_COST,
        )?.coveredGold ?? 0)
      : 0,
  );
  const building = buildings.find((item) => item.id === modalData?.buildingId);
  const showDinosaur = activeModal === 'dinosaur_detail' && dinosaur;
  const showBuilding = activeModal === 'building_detail' && building;
  const showExhibits = sidePanel === 'exhibit_list' && operations;
  if (
    !['dinosaur_list', 'building_list'].includes(sidePanel ?? '') &&
    !showDinosaur &&
    !showBuilding &&
    !showExhibits
  )
    return null;

  const close = () => {
    closeSidePanel();
    closeModal();
    selectEntity(null);
  };
  const place = (item: DinosaurResponse) => {
    closeSidePanel();
    closeModal();
    startPlacement({
      type: 'dinosaur',
      id: item.id,
      speciesId: item.speciesId,
      ...(preferredTile && { preferredTile }),
    });
  };
  const handleFeed = async (id: string, button: HTMLButtonElement) => {
    try {
      await feed.submit(id, button);
    } catch (cause) {
      showToast({
        type: 'error',
        message:
          cause instanceof Error ? cause.message : '먹이를 주지 못했어요. 다시 시도해주세요.',
      });
    }
  };
  const portrait = dinosaur && dinosaurArtwork(dinosaur.speciesId, dinosaur.hybrid);
  const name = dinosaur ? (resolveDinosaurSpecies(dinosaur)?.nameKo ?? dinosaur.speciesId) : '';
  const buildingType = building ? getBuildingById(building.typeId) : undefined;
  const resort = operations?.resort;
  const buildingResort = resort?.buildingId === building?.id ? resort : undefined;
  const stall = operations?.iceCream;
  const buildingStall = stall?.buildingId === building?.id ? stall : undefined;
  const showStallOffer =
    operations &&
    operations.parkLevel >= ICE_CREAM_STALL_UNLOCK_LEVEL &&
    !buildings.some((item) => item.typeId === ICE_CREAM_STALL_ID);
  const levels = new Map(Object.entries(resources?.completedResearch ?? {}));
  const extra = [
    'habitat-carnivore',
    'habitat-desert',
    'habitat-glacier',
    'habitat-volcanic',
    'habitat-pterosaur-dome',
    'habitat-marine-aquarium',
    'research-hatchery',
    PARK_ADMISSION.platformTypeId,
  ].flatMap((id) => {
    const item = getBuildingById(id);
    if (!item) return [];
    const gate = item.unlockCondition.research;
    if (gate && (levels.get(gate.technologyId) ?? 0) < gate.level) return [];
    const count = buildings.filter((b) => b.typeId === id).length;
    if (id === PARK_ADMISSION.platformTypeId && (!count || !canAddViewingPlatform(levels, count)))
      return [];
    if (id === 'habitat-carnivore' && (!levels.has('gene-common-carnivore') || count)) return [];
    if (id === 'research-hatchery' && (count || !levels.has('care-hatch-capacity'))) return [];
    return [item];
  });
  const offeredAmenities = [
    ...extra,
    ...(showStallOffer && iceCreamType ? [iceCreamType] : []),
    ...(operations?.viewingPlatform ? parkAmenities : []),
    ...(resort?.status === 'available' && resortType ? [resortType] : []),
  ];
  const mainGate = building?.typeId === PARK_ADMISSION.entranceTypeId;
  const gate =
    mainGate && operations?.entrance?.id === building?.id ? operations?.entrance : undefined;
  const isPlatform = building?.typeId === PARK_ADMISSION.platformTypeId;
  const isFeedFactory = building?.typeId === FEED_FACTORY_TYPE_ID;
  const isFuelDepot = building?.typeId === FUEL_DEPOT_TYPE_ID;
  const isSecurityCenter = showBuilding && building.typeId === SECURITY_CENTER_TYPE_ID;
  const isAquarium = showBuilding && building.typeId === MARINE_AQUARIUM_TYPE_ID;
  const isAviary = showBuilding && building.typeId === AVIARY_ID;
  const isUpgrading = building?.status.toUpperCase() === 'UPGRADING';
  const isConstructing = building?.status.toUpperCase() === 'CONSTRUCTING';
  const production = resources?.facilities.find(
    (facility) => facility.building?.id === building?.id,
  );
  const job = production?.job;
  const passiveProduction = production?.passive;
  const hasFenceUpgrade = building && hasHabitatFenceUpgrade(building.typeId);
  const eligibleMiraBuilding = !!building && isMiraBuildingEligible(building.typeId);
  const chaining =
    canChainMiraProject &&
    eligibleMiraBuilding &&
    (isConstructing || isUpgrading) &&
    !building?.reservedUpgradeLevel;
  const reserveUpgrade = !!chaining || (!!canReserveMiraProject && eligibleMiraBuilding);
  const reservedUntil = building?.startsAt;
  const reserved = reservedUntil && Date.parse(reservedUntil) > Date.now();
  const hasGenericUpgrade =
    hasFenceUpgrade ||
    isFeedFactory ||
    (leaderId === 'mira' &&
      eligibleMiraBuilding &&
      !isPlatform &&
      !isSecurityCenter &&
      !isAviary &&
      !isAquarium);
  const artworkLevel = building ? getCompletedBuildingArtworkLevel(building) : 1;
  const shownLevel =
    isFeedFactory ||
    isAquarium ||
    isAviary ||
    isSecurityCenter ||
    isPlatform ||
    hasFenceUpgrade ||
    mainGate
      ? artworkLevel
      : building?.level;
  const platformLevel = isPlatform ? artworkLevel : null;
  const platformStats = platformLevel === null ? null : getViewingPlatformStats(platformLevel);
  const entranceUpgrade =
    mainGate && building && !isConstructing && !isUpgrading
      ? getParkEntranceUpgrade(building.level + 1)
      : undefined;
  const gateUnlock =
    entranceUpgrade && (operations?.parkLevel ?? 0) < entranceUpgrade.parkLevel
      ? `파크 Lv.${entranceUpgrade.parkLevel}부터 강화할 수 있어요.`
      : undefined;
  const upgradeMaterials =
    resources?.inventory.filter(
      ({ material }) => (entranceUpgrade?.materials[material] ?? 0) > 0,
    ) ?? [];
  const missingGateMaterials = upgradeMaterials.filter(
    ({ material, amount }) => amount < (entranceUpgrade?.materials[material] ?? 0),
  );
  const gateStats = mainGate ? getParkEntranceStats(artworkLevel) : undefined;
  const gateEstimate =
    entranceUpgrade && gateStats
      ? describeEntranceAdmission(operations, entranceUpgrade.capacity - gateStats.capacity)
      : undefined;
  const upgradeQuote =
    building &&
    buildingType &&
    (hasGenericUpgrade || entranceUpgrade || (chaining && isPlatform)) &&
    (chaining || (!isConstructing && !isUpgrading)) &&
    building.level < buildingType.maxLevel
      ? isPlatform
        ? getViewingPlatformUpgrade(building.level + 1)
        : (entranceUpgrade ?? getGenericBuildingUpgradeQuote(building.typeId, building.level + 1))
      : null;
  const millStats = isFeedFactory ? getFeedFactoryStats(artworkLevel) : undefined;
  const millUpgrade =
    isFeedFactory && upgradeQuote
      ? previewFeedUpgrade(building.level + 1, leaderId, levels, resources)
      : undefined;
  const habitatUpgrade =
    building && upgradeQuote
      ? {
          targetLevel: building.level + 1,
          seconds: calculateMiraBuildingSeconds(
            building.typeId,
            { leaderId, level: operations?.parkLevel ?? resources?.parkLevel },
            millUpgrade?.seconds ??
              applyConstructionResearch(levels, 0, upgradeQuote.seconds).seconds,
            millUpgrade?.minimumDurationSeconds,
          ),
          gold:
            building.nextLevelCost ??
            millUpgrade?.gold ??
            calculateMiraBuildingGold(building.typeId, leaderId, upgradeQuote.gold),
        }
      : null;
  const gold = operations?.gold ?? resources?.gold ?? currency?.gold;
  const needsFeed =
    showDinosaur &&
    dinosaur.isInPark &&
    dinosaur.hunger > 0 &&
    !protectedDinosaur &&
    !dinosaur.isRelief;
  const canAffordFeed = (gold ?? 0) >= feed.gold;
  const canManageKeeper =
    building?.typeId === 'habitat-grassland' &&
    operations &&
    operations.parkLevel >= HABITAT_ENRICHMENT_UNLOCK_LEVEL;
  const canEditHabitat = !!onEditHabitat && !isUpgrading && canManageKeeper;
  const canExpandHabitat =
    !!onExpandHabitat && !isUpgrading && (operations?.parkLevel ?? 0) >= HABITAT_EXPANSION_LEVEL;
  const lacksHabitatUpgradeGold =
    habitatUpgrade && gold !== undefined && gold < habitatUpgrade.gold;
  const millVault =
    millUpgrade &&
    habitatUpgrade &&
    lacksHabitatUpgradeGold &&
    habitatUpgrade.gold > (operations?.goldVault?.capacity ?? Infinity)
      ? getRequiredGoldVault(habitatUpgrade.gold)
      : undefined;
  const habitatUpgradeError =
    typeof upgrade.variables === 'object' && upgrade.variables.id === building?.id
      ? upgrade.error
      : null;
  const title = showDinosaur
    ? dinosaur.nickname || name
    : showBuilding
      ? isFeedFactory && production && resources
        ? facilityName(production, resources.facilities)
        : (buildingType?.nameKo ?? '시설 정보')
      : showExhibits
        ? '전시 구역'
        : sidePanel === 'dinosaur_list'
          ? '내 공룡'
          : '시설·장식';
  const result = dinosaur?.isInPark && feed.data?.id === dinosaur.id ? feed.data : undefined;
  const interactionResult = interact.variables === dinosaur?.id ? interact.data : undefined;
  const interactionError = interact.variables === dinosaur?.id ? interact.error : undefined;
  const withdrawing = withdraw.isPending && withdraw.variables === dinosaur?.id;
  const withdrawFailed = withdraw.isError && withdraw.variables === dinosaur?.id;
  const occupiedHabitat =
    building &&
    buildingType?.category === 'dinosaur' &&
    dinosaurs.some(
      ({ isInPark, positionX, positionY }) =>
        isInPark && footprintContains(building, { x: positionX, y: positionY }),
    );
  const collect = async (button: HTMLButtonElement) => {
    if (!job || !production) return;
    try {
      await harvest.collect(job, production.recipe.material, button.getBoundingClientRect());
    } catch (cause) {
      showToast({
        type: 'error',
        message: cause instanceof Error ? cause.message : '생산품을 수확하지 못했어요.',
      });
    }
  };

  return (
    <section aria-label={title} className="park-context park-panel-surface">
      {harvest.feedback}
      <header className="park-panel-header">
        <h2>{title}</h2>
        <button
          type="button"
          aria-label="관리 패널 닫기"
          onClick={close}
          className="park-panel-close"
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
      </header>
      <div className="park-panel-body">
        {showDinosaur ? (
          <div className="space-y-3">
            <div className="park-context__hero">
              {portrait && (
                <div className="park-context__art">
                  <img
                    src={portrait}
                    className="mix-blend-multiply"
                    alt=""
                    width="104"
                    height="90"
                  />
                </div>
              )}
              <div className={portrait ? 'min-w-0' : 'col-span-full min-w-0'}>
                <p className="park-context__level">
                  {name} · Lv.{dinosaur.level}
                </p>
                <p className="park-context__muted" role="status">
                  {dinosaur.isRelief
                    ? '구호 전시 중'
                    : protectedDinosaur
                      ? '첫 전시 보호 중'
                      : dinosaur.isInPark
                        ? `배치 위치 (${dinosaur.positionX}, ${dinosaur.positionY})`
                        : '배치 대기'}
                </p>
                {dinosaur.isInPark && !protectedDinosaur && !dinosaur.isRelief && (
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-1"
                    disabled={feed.isPending || interact.isPending || withdraw.isPending}
                    aria-busy={withdrawing}
                    onClick={() => withdraw.mutate(dinosaur.id)}
                  >
                    {withdrawing ? '이동 중…' : '배치 대기로'}
                  </Button>
                )}
              </div>
            </div>
            {withdrawFailed && (
              <p role="alert" className="text-sm text-red-700">
                배치 대기로 옮기지 못했어요. 다시 시도해주세요.
              </p>
            )}
            {dinosaur.hybrid && (
              <>
                <HybridAppearance
                  speciesId={dinosaur.speciesId}
                  name={dinosaur.hybrid.species.nameKo}
                  {...dinosaur.hybrid.artwork}
                />
                <HybridHabitats lineage={dinosaur.hybrid} />
              </>
            )}
            {dinosaur.speciesId === FIRST_HYBRID_SPECIES_ID && !protectedDinosaur && (
              <HybridExhibitPanel key={dinosaur.id} selected={dinosaur} dinosaurs={dinosaurs} />
            )}
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              <label htmlFor="dinosaur-hunger">
                배고픔 <strong>{dinosaur.hunger}%</strong>
              </label>
              <label htmlFor="dinosaur-happiness">
                행복도 <strong>{dinosaur.happiness}%</strong>
              </label>
              <meter
                id="dinosaur-hunger"
                className="park-meter w-full"
                min="0"
                max="100"
                value={dinosaur.hunger}
              />
              <meter
                id="dinosaur-happiness"
                className="park-meter w-full"
                min="0"
                max="100"
                value={dinosaur.happiness}
              />
            </div>
            <p className="text-sm text-slate-600">
              {dinosaur.isRelief
                ? '일반 운영을 재개하면 구호 파라가 돌아가요.'
                : protectedDinosaur
                  ? '첫 전시 전까지 무료로 돌봄을 받아요.'
                  : `친밀도 ${dinosaur.intimacy} · 먹이를 주면 배고픔이 줄고 행복도가 올라가요.`}
            </p>
            {result && (
              <p role="status" className="text-sm font-semibold text-green-800">
                잘 먹었어요! 행복도 +{result.happinessGain}, 친밀도 +{result.intimacyGain}
              </p>
            )}
            {!dinosaur.isRelief && (
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="min-h-11 flex-1 text-sm"
                  disabled={feed.isPending || interact.isPending || withdrawing}
                  onClick={() => place(dinosaur)}
                >
                  {protectedDinosaur
                    ? '파크에 전시'
                    : dinosaur.isInPark
                      ? '위치 옮기기'
                      : '배치하기'}
                </Button>
                {!protectedDinosaur && (
                  <Button
                    className="min-h-11 flex-1 bg-green-700 text-sm hover:bg-green-800"
                    isLoading={feed.isPending}
                    disabled={
                      !dinosaur.isInPark ||
                      interact.isPending ||
                      withdrawing ||
                      dinosaur.hunger === 0 ||
                      !canAffordFeed
                    }
                    onClick={({ currentTarget }) => void handleFeed(dinosaur.id, currentTarget)}
                  >
                    {dinosaur.hunger === 0 ? '배불러요' : feed.label}
                  </Button>
                )}
              </div>
            )}
            {dinosaur.isInPark && !protectedDinosaur && !dinosaur.isRelief && (
              <Button
                variant="outline"
                className="min-h-11 w-full text-sm"
                isLoading={interact.isPending}
                disabled={feed.isPending || withdrawing}
                onClick={() => interact.mutate(dinosaur.id)}
              >
                교감하기
              </Button>
            )}
            {interactionResult && (
              <p role="status" className="text-sm text-green-800">
                행복도 +{interactionResult.happinessGain} · 친밀도 +{interactionResult.intimacyGain}
              </p>
            )}
            {interactionError && (
              <p role="alert" className="text-sm text-red-700">
                {interactionError.message}
              </p>
            )}
            {!dinosaur.isInPark && !protectedDinosaur && !dinosaur.isRelief && (
              <p className="text-xs text-slate-600">먼저 파크에 배치한 뒤 먹이를 주세요.</p>
            )}
            {needsFeed && gold !== undefined && !canAffordFeed && (
              <p className="text-sm text-red-700">먹이를 주려면 {feed.gold}골드가 필요해요.</p>
            )}
            {needsFeed && feed.bankPayment > 0 && (
              <p className="text-sm text-green-800">
                은행 결제 {feed.bankPayment.toLocaleString('ko-KR')}골드
                {feed.gold > 0 && <> · 내 골드 {feed.gold.toLocaleString('ko-KR')}골드</>}
              </p>
            )}
          </div>
        ) : showBuilding ? (
          <>
            {!buildingStall && (
              <div className="park-context__hero">
                {buildingArtwork(building.typeId) && (
                  <div className="park-context__art">
                    <img src={buildingArtwork(building.typeId)} alt="" width="104" height="90" />
                  </div>
                )}
                <div className="park-context__details">
                  <div className="park-context__facts">
                    <span className="park-context__level">Lv.{shownLevel}</span>
                    <span
                      className="park-context__muted"
                      aria-label={`지도 좌표 ${building.positionX}, ${building.positionY}`}
                    >
                      ({building.positionX}, {building.positionY})
                    </span>
                  </div>
                  {gateStats ? (
                    <p className="park-context__capacity">
                      검표 창구 <strong>{getParkEntranceLanes(artworkLevel)}곳</strong>
                      {' · '}
                      {gate?.connected === false ? '연결 시 처리 한도' : '처리 한도'}{' '}
                      <strong>
                        {gateRate.format(
                          gate?.connected === false
                            ? gateStats.capacity
                            : (gate?.visitorsPerMinute ?? gateStats.capacity),
                        )}
                        명/분
                      </strong>
                      {' · '}유지비 <strong>{gateStats.maintenanceCost}골드/시간</strong>
                    </p>
                  ) : millStats ? (
                    <div className="park-context__capacity">
                      <p>
                        {isConstructing && '완공 후 '}사료 1개 생산{' '}
                        {productionInterval(millStats.batchSeconds)}
                        {millUpgrade && ' → ' + productionInterval(millUpgrade.batchSeconds)}
                      </p>
                      <p>
                        공장 보관 {millStats.maxLots}개
                        {millUpgrade && ' → ' + millUpgrade.maxLots + '개'}
                      </p>
                      {isUpgrading && <p>Lv.{building.level} 강화 중에도 현재 속도로 생산해요.</p>}
                    </div>
                  ) : (
                    <p>{buildingType?.description}</p>
                  )}
                  {isFuelDepot && resources?.fuel && (
                    <p className="park-context__capacity">
                      연료{' '}
                      <strong>
                        {resources.fuel.amount} / {resources.fuel.capacity}
                      </strong>
                    </p>
                  )}
                  {platformStats && (
                    <p className="park-context__capacity">
                      {isConstructing ? '완공 시 관람석' : '관람석'}{' '}
                      <strong>{platformStats.capacity}석</strong>
                      {' · '}유지비 <strong>{platformStats.maintenanceCost}골드/시간</strong>
                    </p>
                  )}
                </div>
              </div>
            )}
            {(isSecurityCenter || isAviary || isAquarium) && (
              <SecurityCenterPanel
                security={operations?.security}
                dinosaurs={dinosaurs}
                onExpand={
                  canExpandHabitat && isAviary ? () => onExpandHabitat?.(building.id) : undefined
                }
                key={building.id}
                building={building}
                onShowResources={onShowResources}
                onReturnToGrowth={onReturnToGrowth}
              />
            )}
            {buildingResort && <ParkResortStatus resort={buildingResort} />}
            {buildingStall && !isConstructing && operations && (
              <ParkIceCreamStatus
                key={buildingStall.buildingId}
                stall={buildingStall}
                initiallyOpen={modalData?.cleaner === true}
                onManage={onShowStaff && (() => onShowStaff('cleaner'))}
                onEditRoads={onEditRoads}
              />
            )}
            {buildingResort?.status === 'disconnected' && onEditRoads && (
              <Button variant="outline" size="sm" onClick={onEditRoads}>
                관람길 잇기
              </Button>
            )}
            {onEditFence && !isConstructing && hasEditableHabitatFence(building.typeId) && (
              <Button variant="outline" size="sm" onClick={() => onEditFence(building.id)}>
                울타리 편집
              </Button>
            )}
            {(operations?.parkLevel ?? 0) >=
              Math.min(HABITAT_EXPANSION_LEVEL, PARK_HABITAT_VIEWING.unlockParkLevel) &&
              !isConstructing &&
              !isAviary &&
              habitatCanExpand(building.typeId) && (
                <div className="park-context__habitat-tools">
                  {(canExpandHabitat || canEditHabitat) && (
                    <div className="park-context__habitat-actions">
                      {canExpandHabitat && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onExpandHabitat?.(building.id)}
                        >
                          서식지 확장
                        </Button>
                      )}
                      {canEditHabitat && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onEditHabitat?.(building.id)}
                        >
                          서식지 꾸미기
                        </Button>
                      )}
                    </div>
                  )}
                  {hasEditableHabitatFence(building.typeId) &&
                    (operations?.parkLevel ?? 0) >= PARK_HABITAT_VIEWING.unlockParkLevel && (
                      <ExhibitViewingPanel
                        key={building.id}
                        habitatId={building.id}
                        parkGold={gold}
                      />
                    )}
                  {canManageKeeper && (
                    <HabitatKeeperPanel
                      key={`keeper-${building.id}`}
                      habitatId={building.id}
                      initiallyOpen={modalData?.keeper === true}
                      onManage={onShowStaff && (() => onShowStaff('keeper'))}
                    />
                  )}
                </div>
              )}
            {(isConstructing || isUpgrading) &&
              building.completesAt &&
              (reserved && reservedUntil ? (
                <p>
                  공사 예약 · 시작까지 <FacilityCountdown completesAt={reservedUntil} />
                </p>
              ) : (
                <FacilityCountdown completesAt={building.completesAt} />
              ))}
            {building.reservedUpgradeLevel && (
              <p>완공 후 Lv.{building.reservedUpgradeLevel} 강화 예약됨 · 결제 완료</p>
            )}
            {chaining && isPlatform && habitatUpgrade && (
              <p>
                완공 후 Lv.{habitatUpgrade.targetLevel}
                {Object.entries(
                  getViewingPlatformUpgrade(habitatUpgrade.targetLevel)?.materials ?? {},
                )
                  .filter(([, n]) => n)
                  .map(
                    ([m, n]) =>
                      ' · ' + ({ wood: '목재', stone: '석재', metal: '금속' }[m] ?? m) + ' ' + n,
                  )
                  .join('')}
              </p>
            )}
            {entranceUpgrade && habitatUpgrade && (
              <>
                <p className="park-context__capacity mt-2">
                  창구 {getParkEntranceLanes(artworkLevel)} →{' '}
                  <strong>{entranceUpgrade.lanes}곳</strong>
                  {' · '}
                  분당 {gateStats?.capacity}명 → <strong>{entranceUpgrade.capacity}명</strong>
                  {' · '}
                  <strong>{habitatUpgrade.gold.toLocaleString('ko-KR')}골드</strong>
                  {' · '}
                  {formatFacilityCountdown(habitatUpgrade.seconds)}
                </p>
                {upgradeMaterials.length > 0 && (
                  <p className="text-xs">
                    {upgradeMaterials
                      .map(({ material, name }) => `${name} ${entranceUpgrade.materials[material]}`)
                      .join(' · ')}
                  </p>
                )}
                {gateUnlock && <p className="text-xs text-amber-900">{gateUnlock}</p>}
                {gateEstimate && <p className="text-xs">{gateEstimate}</p>}
                {missingGateMaterials.length > 0 && !gateUnlock && (
                  <p className="text-xs text-amber-900">
                    {missingGateMaterials.map(({ name }) => name).join('·')}가 부족해요.
                  </p>
                )}
              </>
            )}
            {habitatUpgrade && !entranceUpgrade && (
              <p className="park-context__capacity mt-2">
                <strong>{habitatUpgrade.gold.toLocaleString('ko-KR')}골드</strong> · 공사{' '}
                <strong>
                  {millUpgrade
                    ? '예상 ' + productionInterval(habitatUpgrade.seconds)
                    : formatFacilityCountdown(habitatUpgrade.seconds)}
                </strong>
                {hasFenceUpgrade &&
                  habitatUpgrade.targetLevel === HABITAT_FENCE_UPGRADE_LEVEL &&
                  ' · 완공 후 울타리 변경'}
              </p>
            )}
            {millUpgrade && (
              <p className="text-xs">
                {millUpgrade.materials
                  .map(({ name, required }) => name + ' ' + required + '개')
                  .join(' · ')}
              </p>
            )}
            {millUpgrade?.issue && <p className="text-xs text-amber-900">{millUpgrade.issue}</p>}
            {lacksHabitatUpgradeGold && (
              <p className="text-xs text-amber-900">
                {millVault
                  ? '강화 비용을 모으려면 파크 금고 Lv.' + millVault.level + '이 필요해요.'
                  : '강화할 골드가 부족해요.'}
              </p>
            )}
            {habitatUpgradeError && (
              <p className="text-xs text-red-800" role="alert">
                {habitatUpgradeError.message || '시설을 강화하지 못했어요. 다시 시도해주세요.'}
              </p>
            )}
            {job && !job.ready && <FacilityCountdown completesAt={job.readyAt} />}
            {passiveProduction && !isConstructing && (
              <PassiveProductionStatus {...passiveProduction} />
            )}
            {job?.claimBlocked && (
              <p className="text-xs text-amber-900">
                {isFuelDepot ? '탐험에서 연료를 쓴 뒤 수령하세요.' : '자원 보관 공간이 부족해요.'}
              </p>
            )}
            {occupiedHabitat && (
              <p className="text-xs text-amber-900">시설을 옮기려면 공룡을 먼저 옮겨주세요.</p>
            )}
          </>
        ) : showExhibits ? (
          <>
            <ParkExhibitManagement
              buildings={buildings}
              dinosaurs={dinosaurs}
              operations={showExhibits}
              onShowDinosaurs={() => openSidePanel('dinosaur_list')}
              onBuild={(typeId) => {
                close();
                startPlacement({
                  type: 'building',
                  typeId,
                  ...(preferredTile && { preferredTile }),
                });
              }}
            />
            {onReturnToGrowth && (
              <Button variant="outline" className="mt-3 min-h-11 w-full" onClick={onReturnToGrowth}>
                성장 목표로 돌아가기
              </Button>
            )}
          </>
        ) : sidePanel === 'dinosaur_list' ? (
          <ul className="space-y-3">
            {firstSynthesis?.firstExhibition === 'needs-restore' && (
              <li>
                <Link className="min-h-11 text-sm underline" to="/exploration?tab=synthesis">
                  첫 영웅 복원
                </Link>
              </li>
            )}
            {dinosaurs.map((item) => (
              <li key={item.id} className="flex items-center gap-3">
                <DinosaurThumbnail dinosaur={item} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {item.nickname || resolveDinosaurSpecies(item)?.nameKo}
                  </p>
                  <p className="text-xs text-slate-600">
                    {item.isRelief
                      ? '구호 전시 중'
                      : item.id === protectedDinosaurId
                        ? '첫 전시 보호 중'
                        : item.isInPark
                          ? '파크에서 지내는 중'
                          : '배치 대기 중'}
                  </p>
                </div>
                <Button
                  variant="outline"
                  className="min-h-11 text-sm"
                  onClick={() => {
                    closeSidePanel();
                    selectEntity({ type: 'dinosaur', id: item.id });
                    openModal('dinosaur_detail', { dinosaurId: item.id });
                  }}
                >
                  {item.isRelief ? '보기' : '돌보기'}
                </Button>
                {!item.isRelief && (
                  <Button className="min-h-11 text-sm" onClick={() => place(item)}>
                    {item.id === protectedDinosaurId
                      ? '전시하기'
                      : item.isInPark
                        ? '옮기기'
                        : '배치하기'}
                  </Button>
                )}
              </li>
            ))}
            {!dinosaurs.length && (
              <li className="py-3 text-sm text-slate-600">아직 돌볼 공룡이 없어요.</li>
            )}
          </ul>
        ) : (
          <>
            {operations && offeredAmenities.length > 0 && (
              <div className="mb-4 border-b border-slate-200 pb-4">
                <h3 className="mb-2 font-semibold">새 시설·장식</h3>
                <ul className="divide-y divide-slate-200" aria-label="건설할 시설과 장식">
                  {offeredAmenities.map(({ id, nameKo, baseCost, unlockCondition }) => {
                    const cost = applyConstructionResearch(
                      levels,
                      calculateMiraBuildingGold(
                        id,
                        leaderId,
                        baseCost ?? unlockCondition.cost.gold,
                      ),
                      0,
                    ).gold;
                    const locked = operations.parkLevel < unlockCondition.parkLevel;
                    const resortIssue =
                      id === PARK_RESORT.buildingTypeId ? resortBuildIssue : undefined;
                    return (
                      <li key={id} className="flex items-center justify-between gap-2 py-2">
                        <div>
                          <p className="font-medium">{nameKo}</p>
                          <p className="text-xs text-slate-700">
                            {locked
                              ? `파크 Lv.${unlockCondition.parkLevel}부터`
                              : (resortIssue ?? `${cost.toLocaleString('ko-KR')}골드`)}
                          </p>
                        </div>
                        <Button
                          variant="outline"
                          className="min-h-11 shrink-0 px-2"
                          aria-label={`${nameKo} 건설 위치 선택`}
                          disabled={locked || operations.gold < cost || !!resortIssue}
                          onClick={() => {
                            close();
                            startPlacement({
                              type: 'building',
                              typeId: id,
                              ...(preferredTile && { preferredTile }),
                            });
                          }}
                        >
                          위치 선택
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            <ul className="space-y-4" aria-label="보유 시설">
              {buildings.map((item) => {
                const isViewingPlatform = item.typeId === PARK_ADMISSION.platformTypeId;
                const mill =
                  item.typeId === FEED_FACTORY_TYPE_ID &&
                  resources?.facilities.find((row) => row.building?.id === item.id);
                const level =
                  isViewingPlatform ||
                  item.typeId === FEED_FACTORY_TYPE_ID ||
                  isParkEntrance(item.typeId) ||
                  hasHabitatFenceUpgrade(item.typeId)
                    ? getCompletedBuildingArtworkLevel(item)
                    : item.level;
                return (
                  <li key={item.id} className="flex items-center gap-3">
                    {buildingArtwork(item.typeId) && (
                      <img
                        className="shrink-0 object-contain"
                        src={buildingArtwork(item.typeId)}
                        alt=""
                        width="70"
                        height="60"
                        loading="lazy"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">
                        {mill && resources
                          ? facilityName(mill, resources.facilities)
                          : (getBuildingById(item.typeId)?.nameKo ?? item.typeId)}
                      </p>
                      <p className="text-sm text-slate-600">
                        Lv.{level} · ({item.positionX}, {item.positionY})
                      </p>
                    </div>
                    {(isViewingPlatform ||
                      isParkEntrance(item.typeId) ||
                      item.typeId === AVIARY_ID ||
                      item.typeId === MARINE_AQUARIUM_TYPE_ID ||
                      item.typeId === SECURITY_CENTER_TYPE_ID ||
                      item.typeId === FEED_FACTORY_TYPE_ID ||
                      item.typeId === FUEL_DEPOT_TYPE_ID ||
                      item.typeId === PARK_RESORT.buildingTypeId) && (
                      <Button
                        variant="outline"
                        className="min-h-11 text-sm"
                        onClick={() => {
                          closeSidePanel();
                          selectEntity({ type: 'building', id: item.id });
                          openModal('building_detail', { buildingId: item.id });
                        }}
                      >
                        {isViewingPlatform
                          ? '관람대 상세'
                          : isParkEntrance(item.typeId)
                            ? '정문 상세'
                            : item.typeId === MARINE_AQUARIUM_TYPE_ID
                              ? '해양관 상세'
                              : item.typeId === AVIARY_ID
                                ? '익룡 돔 상세'
                                : item.typeId === SECURITY_CENTER_TYPE_ID
                                  ? '보안센터 상세'
                                  : item.typeId === FEED_FACTORY_TYPE_ID
                                    ? '사료 공장 상세'
                                    : item.typeId === FUEL_DEPOT_TYPE_ID
                                      ? '연료 보급소 상세'
                                      : '리조트 상세'}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      {showBuilding && (
        <div className="park-context__actions">
          {habitatUpgrade && (
            <Button
              variant="gold"
              className="park-panel-action--primary"
              disabled={
                !!lacksHabitatUpgradeGold ||
                !!millUpgrade?.issue ||
                !!gateUnlock ||
                missingGateMaterials.length > 0
              }
              isLoading={upgrade.isPending}
              onClick={() =>
                upgrade.mutate({
                  id: building.id,
                  targetLevel: habitatUpgrade.targetLevel,
                  ...(reserveUpgrade && { reserve: true }),
                })
              }
            >
              Lv.{habitatUpgrade.targetLevel} {reserveUpgrade ? '강화 예약' : '강화'}
            </Button>
          )}
          {[RESEARCH_LAB_ID, RESEARCH_STORAGE_ID, GOLD_VAULT_ID].some(
            (typeId) => typeId === building.typeId,
          ) && (
            <Link
              to={
                building.typeId === RESEARCH_LAB_ID
                  ? '/research'
                  : `/research?facility=${building.typeId}`
              }
              className="park-panel-action--primary inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-semibold"
              onClick={close}
            >
              {building.typeId === RESEARCH_LAB_ID ? '연구 보기' : '강화 보기'}
            </Link>
          )}
          {production && !isConstructing && (!passiveProduction || job) && (
            <Button
              variant={job?.ready ? 'gold' : 'outline'}
              className="park-panel-action--primary"
              isLoading={harvest.isPending}
              disabled={!!job && (!job.ready || job.claimBlocked)}
              onClick={({ currentTarget }) => {
                if (job?.ready) void collect(currentTarget);
                else if (onShowProduction) onShowProduction(building.id);
                else onShowResources();
              }}
            >
              {isFuelDepot && job
                ? job.ready
                  ? `연료 ${job.quantity}개 수령`
                  : '생산 중'
                : job
                  ? passiveProduction
                    ? `${isFeedFactory ? feedHarvestAmount(job, resources?.feed) : job.quantity}개 수확`
                    : '수확'
                  : '생산 준비'}
            </Button>
          )}
          {isFuelDepot && !isConstructing && (
            <Link to="/exploration" className="resource-panel__scout-link" onClick={close}>
              탐험으로
            </Link>
          )}
          {platformLevel !== null &&
            platformLevel < MAX_VIEWING_PLATFORM_LEVEL &&
            !isConstructing && (
              <Button
                variant="outline"
                className="park-panel-action--primary"
                onClick={onShowPlatformUpgrade ?? onShowResources}
              >
                관람대 확장 보기
              </Button>
            )}
          {!isConstructing && !isUpgrading && (
            <Button
              variant="outline"
              disabled={!!occupiedHabitat}
              onClick={() => {
                close();
                startPlacement(
                  isParkEntrance(building.typeId)
                    ? { type: 'entrance', id: building.id, typeId: building.typeId }
                    : { type: 'building', id: building.id, typeId: building.typeId },
                );
              }}
            >
              {isParkEntrance(building.typeId) ? '입구 옮기기 · 무료' : '시설 옮기기'}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

function DinosaurThumbnail({ dinosaur }: { dinosaur: DinosaurResponse }) {
  const image = dinosaurArtwork(dinosaur.speciesId, dinosaur.hybrid);
  return image ? (
    <img
      src={image}
      alt=""
      width="58"
      height="54"
      loading="lazy"
      className="object-contain mix-blend-multiply"
    />
  ) : null;
}
