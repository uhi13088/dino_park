import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  calculateMiraBuildingGold,
  dinosaurWelfareIssueMessage,
  FEED_FACTORY_TYPE_ID,
  getBuildingById,
  getRequiredGoldVault,
  getTechnology,
  GOLD_VAULT_ID,
  habitatTypesForSpecies,
  isMiraBuildingEligible,
  SECURITY_CENTER_TYPE_ID,
} from '@dino-park/game-data';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  FIRST_HYBRID_LAB_ID,
  FIRST_HYBRID_SPECIES_ID,
  getIslandParcel,
  getParkLevelExperience,
  getOwnedParkTiles,
  type StaffJob,
  ICE_CREAM_STALL_ID,
  ICE_CREAM_STALL_UNLOCK_LEVEL,
  MAX_PARK_LEVEL,
  ownsParkTile,
  PARK_ADMISSION,
  PARK_BRANCH,
  PARK_DINOSAUR_RIDES,
  PARK_LEADER_BENEFITS,
  PARK_LEADERS,
  PARK_RESORT,
  PARK_SAFARI,
  PARK_SHUTTLE,
  type DinosaurResponse,
  type ParkGrowthStage,
  type ParkParcelBounds,
} from '@dino-park/shared';
import { useGameEngine } from '@/hooks';
import { useAuthStore, useGameStore, useUIStore } from '@/stores';
import {
  useClaimStarterPark,
  useSetParkOpen,
  useCompleteBuilding,
  useFirstExpedition,
  useClaimHatchingEgg,
  useParkMe,
} from '@/api';
import { useFirstSynthesis } from '@/api/queries/hybridMilestone';
import { useParkShuttleAction, useUpgradeParkHarbor } from '@/api/queries';
import ParkDesign, { DesignLink } from '../components/ParkDesign';
import { DesignMarkers } from '../components/DesignMarkers';
import ParkPolicies, { PolicyNotice, usePolicies } from '../components/ParkPolicies';
import ParkRoutine from '../components/ParkRoutine';
import { DesignOutlineWarning } from '../components/DesignOutlineWarning';
import { useResources } from '@/api/queries/resources';
import { useResearch } from '@/api/queries/research';
import { useParkParcels } from '@/api/queries/parkParcels';
import { useParkRecovery, useParkRecoveryAction } from '@/api/queries/parkRecovery';
import { useParkSafari } from '@/api/queries/safari';
import { useCreateParkRide, useParkRides } from '@/api/queries/parkRides';
import { Button } from '@/components/ui';
import { HybridHabitats } from '@/features/dinosaur/components/HybridHabitats';
import { footprintContains } from '@/game/logic/placement';
import { getParkEntranceFrame } from '@/game/engine/ParkExterior';
import type { GameEngineEvents } from '@/game/engine/GameEngine';
import { createRequestId } from '@/utils/requestId';
import {
  currentParkGrowthStage,
  isMidgameGrowthStage,
  parseParkGrowthStage,
  storyReturnHref,
} from '@/utils/parkGrowthNavigation';
import ParkPanel from '../components/ParkPanel';
import ParkFenceEditor from '../components/ParkFenceEditor';
import ParkRoadEditor from '../components/ParkRoadEditor';
import HabitatExpansionEditor from '../components/HabitatExpansionEditor';
import HabitatEnrichmentEditor from '../components/HabitatEnrichmentEditor';
import StaffEmployment from '../components/StaffEmployment';
import ParkOperationsPanel from '../components/ParkOperationsPanel';
import ParkShuttlePanel from '../components/ParkShuttlePanel';
import ParkHarborPanel from '../components/ParkHarborPanel';
import ResourcePanel from '../components/ResourcePanel';
import ParkGrowthPanel from '../components/ParkGrowthPanel';
import ParkProjectsPanel from '../components/ParkProjectsPanel';
import ParkGuideMissions from '../components/ParkGuideMissions';
import ParkMidgameGrowthPanel from '../components/ParkMidgameGrowthPanel';
import ExhibitPlacementPreview from '../components/ExhibitPlacementPreview';
import ParkHud, { FirstPlatformAction, ParkIcon, type ParkHudPanel } from '../components/ParkHud';
import ParkMeadowLink, { firstMeadowHref } from '../components/ParkMeadowLink';
import FirstChapterLink from '../components/FirstChapterLink';
import FirstChapterFlow from '@/features/story/components/FirstChapterFlow';
import ParkEntrancePin from '../components/ParkEntrancePin';
import ParkHarvestMarkers from '../components/ParkHarvestMarkers';
import ParkBranchMap from '../components/ParkBranchMap';
import ParkParcelsPanel from '../components/ParkParcelsPanel';
import ParkRidesPanel from '../components/ParkRidesPanel';
import ParkRideMarkers from '../components/ParkRideMarkers';
import ParkIslandOverview from '../components/ParkIslandOverview';
import './ParkHud.css';
import './ParkPlacement.css';

const entranceDirections = {
  bottom: { arrow: '↘', label: '오른쪽 아래' },
  right: { arrow: '↗', label: '오른쪽 위' },
  top: { arrow: '↖', label: '왼쪽 위' },
  left: { arrow: '↙', label: '왼쪽 아래' },
};
const islandPanKeys: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const resortCost = getBuildingById(PARK_RESORT.buildingTypeId)?.unlockCondition.cost;

export default function ParkPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const compareHybrid = params.get('compareHybrid');
  const requestedPanel = params.get('panel');
  const returnToGrowth = requestedPanel === 'growth';
  const requestedResourceTab = requestedPanel === 'resources' ? params.get('tab') : null;
  const requestedFuelMission = requestedResourceTab === 'fuel' ? params.get('mission') : null;
  const requestedFuelSpot = requestedResourceTab === 'fuel' ? params.get('spot') : null;
  const [resourceTabFocus, setResourceTabFocus] = useState<'quality' | 'fuel'>();
  const [scoutReturnPath, setScoutReturnPath] = useState<string>();
  const requestedGrowthStage = parseParkGrowthStage(params.get('stage'));
  const returnChapter = params.get('returnChapter');
  const requestedFacility = params.get('facility');
  const requestedOperations = requestedPanel === 'operations';
  const growthTrigger = useRef<HTMLButtonElement>(null);
  const shuttleTrigger = useRef<HTMLButtonElement>(null);
  const harborTrigger = useRef<HTMLButtonElement>(null);
  const operationsDrawer = useRef<HTMLDivElement>(null);
  const shuttlePurchase = useRef<string>();
  const [hudPanel, setHudPanel] = useState<ParkHudPanel | null>(null);
  const [rideBuildingFocus, setRideBuildingFocus] = useState<string>();
  const [designEntry, setDesignEntry] = useState<{ zone?: string; feature?: number }>({});
  const [staffJob, setStaffJob] = useState<StaffJob>();
  const [operationsDetail, setOperationsDetail] = useState<
    'shuttle' | 'harbor' | 'policies' | 'design' | 'staff' | null
  >(null);
  const [fenceTarget, setFenceTarget] = useState<{ habitatId?: string }>();
  const closeFenceEditor = useCallback(() => setFenceTarget(undefined), []);
  const [editingRoads, setEditingRoads] = useState(false);
  const [roadPreview, setRoadPreview] = useState<{ x: number; y: number }[]>();
  const closeRoadEditor = useCallback(() => setEditingRoads(false), []);
  const [expansionId, setExpansionId] = useState<string>();
  const closeHabitatExpansion = useCallback(() => setExpansionId(undefined), []);
  const [enrichmentId, setEnrichmentId] = useState<string>();
  const closeHabitatEnrichment = useCallback(() => setEnrichmentId(undefined), []);
  const editingHabitat = !!expansionId || !!enrichmentId;
  const islandRequested = params.get('view') === 'island';
  const [showingIsland, setShowingIsland] = useState(islandRequested);
  const [selectedIslandParcelId, setSelectedIslandParcelId] = useState<string>();
  const islandTrigger = useRef<HTMLButtonElement>(null);
  const [guideDismissed, setGuideDismissed] = useState(false);
  const [resourceOrigin, setResourceOrigin] = useState<string>();
  const [productionFocus, setProductionFocus] = useState<string>();
  const { data: parkData } = useParkMe();
  const [branchTarget, setBranchTarget] = useState(false);
  const { data: parcelData, dataUpdatedAt: parcelUpdatedAt } = useParkParcels(
    showingIsland || hudPanel === 'parcels' || (parkData?.level ?? 0) >= PARK_BRANCH.unlockLevel,
    true,
  );
  const branchSite = parcelData?.branch?.site;
  const { data: safari } = useParkSafari((parkData?.level ?? 0) >= PARK_SAFARI.unlockParkLevel);
  const { data: resources } = useResources();
  const [historyOnly, setHistoryOnly] = useState(false);
  const [growthStage, setGrowthStage] = useState<ParkGrowthStage>(5);
  const [admissionFocus, setAdmissionFocus] = useState<'research' | 'platform' | 'purchase' | null>(
    null,
  );
  const firstExpedition = useFirstExpedition();
  const firstExpeditionStage = firstExpedition.data?.stage;
  const firstSynthesis = useFirstSynthesis(
    firstExpeditionStage === 'complete' ||
      firstExpeditionStage === 'placement' ||
      (parkData?.level ?? 0) >= 5,
  );
  const claimHatch = useClaimHatchingEgg();
  const rides = useParkRides();
  const refreshRides = rides.refetch;
  const { mutateAsync: createRide, isPending: creatingRide } = useCreateParkRide();
  const {
    sidePanel,
    activeModal,
    openSidePanel,
    closeSidePanel,
    openModal,
    closeModal,
    showToast,
  } = useUIStore();
  const openRides = useCallback(
    (buildingId?: string) => {
      setRideBuildingFocus(buildingId);
      setGuideDismissed(true);
      closeSidePanel();
      closeModal();
      setHudPanel('rides');
      void refreshRides();
    },
    [closeSidePanel, closeModal, refreshRides],
  );
  const {
    containerRef,
    placementPanelRef,
    isReady,
    error,
    engine,
    handleMapKeyDown,
    isPlacing,
    isSavingPlacement,
    isPlacementReady,
    targetTile,
    relocatingFacility,
    confirmPlacement,
    selectDinosaurHabitat,
    canConfirmPlacement,
    placementIssue,
    checkingDinosaurPlacement,
    dinosaurPlacementUnavailable,
    refreshDinosaurPreview,
    dinosaurPlacementEstimate,
    welfare,
    rotateEntrance,
    movingParkEntrance,
    rotateBuilding,
    regularBuildingPlacement,
    isBuildingMirrored,
    dinosaursQuery,
    buildingsQuery,
    operationsQuery,
  } = useGameEngine(
    safari,
    { create: createRide, creating: creatingRide, open: openRides },
    branchSite,
  );
  useEffect(() => {
    if (!sidePanel && !activeModal) setBranchTarget(false);
  }, [sidePanel, activeModal]);
  const [renderMode, setRenderMode] = useState<'2d' | 'loading' | '3d'>('loading');
  const [retryModels, setRetryModels] = useState(0);
  useEffect(() => {
    if (!isReady) return;
    let active = true;
    setRenderMode('loading');
    void engine
      .enable3D(() => {
        if (active) setRenderMode('2d');
      })
      .then((ready) => {
        if (active && ready) setRenderMode('3d');
      });
    return () => {
      active = false;
      engine.disable3D();
    };
  }, [engine, isReady, retryModels]);
  useEffect(() => {
    if (isReady) engine.set3DEditing(showingIsland);
  }, [engine, showingIsland, isReady]);
  const parkCameraBeforeIsland = useRef<ReturnType<typeof engine.getCameraState>>();
  const parcelBounds = operationsQuery.data?.earlyParcel;
  const islandParcelIds = operationsQuery.data?.islandParcelIds ?? parkData?.islandParcelIds;
  const islandParcelOffers = parcelData?.islandParcels;
  const branchOffers = parcelData?.branch?.offers;
  const ownedTiles = useMemo(() => {
    if (!parkData) return undefined;
    return getOwnedParkTiles(parkData.gridSizeX, parkData.gridSizeY, parcelBounds, islandParcelIds)
      .length;
  }, [islandParcelIds, parcelBounds, parkData]);
  const { cancelPlacement, selectEntity, startPlacement, placementData, showGrid, toggleGrid } =
    useGameStore();
  const constructionUnlock =
    placementData?.type === 'building' && !placementData.id
      ? getBuildingById(placementData.typeId ?? '')?.unlockCondition
      : undefined;
  const neededResearch = constructionUnlock?.research;
  const constructionResearch = useResearch(!!neededResearch);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const parkIdentity = useAuthStore((state) => state.park);
  const currency = useAuthStore((state) => state.currency);
  const {
    mutate: claimStarter,
    isPending,
    isSuccess: starterReady,
    error: starterError,
  } = useClaimStarterPark();
  const { data: recovery } = useParkRecovery(
    !!operationsQuery.data && !isPending,
    hudPanel === 'operations' || operationsQuery.data?.canOpen === false,
  );
  const recoveryAction = useParkRecoveryAction();
  const setParkOpen = useSetParkOpen();
  const upgradeHarbor = useUpgradeParkHarbor();
  const shuttleAction = useParkShuttleAction();
  const focusShuttleDestination = useCallback(
    (exhibitId: string | null) => engine.setShuttleFocus(exhibitId),
    [engine],
  );
  const completeBuilding = useCompleteBuilding();
  const clearIslandView = useCallback(() => {
    setShowingIsland(false);
    setSelectedIslandParcelId(undefined);
    if (!islandRequested) return;
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('view');
        return next;
      },
      { replace: true },
    );
  }, [islandRequested, setParams]);
  const loadedParkLevel = operationsQuery.data?.parkLevel ?? parkData?.level;
  const returnGrowthStage =
    requestedGrowthStage ??
    (loadedParkLevel === undefined ? undefined : currentParkGrowthStage(loadedParkLevel));
  const openGrowth = useCallback(
    (stage?: ParkGrowthStage) => {
      setHistoryOnly(false);
      if (stage) setGrowthStage(stage);
      setAdmissionFocus(null);
      setHudPanel(null);
      cancelPlacement();
      closeModal();
      openSidePanel('growth');
    },
    [cancelPlacement, closeModal, openSidePanel],
  );
  useEffect(() => {
    if (!isAuthenticated) return;
    // StrictMode can tear down the mutation observer during the first mount.
    let active = true;
    queueMicrotask(() => {
      if (active) claimStarter();
    });
    return () => {
      active = false;
    };
  }, [isAuthenticated, claimStarter]);

  useEffect(() => {
    if (isReady && showingIsland && !isPlacing) engine.fitIsland();
  }, [engine, isPlacing, isReady, showingIsland]);

  useEffect(() => {
    if (!isReady || !showingIsland || hudPanel !== 'parcels' || !islandParcelOffers) return;
    engine.previewIslandParcels(
      islandParcelOffers.flatMap((offer) => {
        const parcel = getIslandParcel(offer.id);
        return parcel
          ? [
              {
                bounds: parcel.bounds,
                available: offer.status === 'available' || !!branchOffers?.[offer.id],
                selected: offer.id === selectedIslandParcelId,
              },
            ]
          : [];
      }),
    );
    return () => engine.previewIslandParcels([]);
  }, [
    engine,
    hudPanel,
    isReady,
    islandParcelOffers,
    selectedIslandParcelId,
    showingIsland,
    branchOffers,
  ]);

  useEffect(() => {
    if (!isReady || !showingIsland || hudPanel !== 'parcels' || !islandParcelOffers) return;
    const select = ({ gridX, gridY }: GameEngineEvents['tile:click']) => {
      const picked = islandParcelOffers.find(({ id }) =>
        ownsParkTile(0, 0, null, gridX, gridY, [id]),
      );
      if (picked) setSelectedIslandParcelId(picked.id);
    };
    engine.on('tile:click', select);
    return () => engine.off('tile:click', select);
  }, [engine, hudPanel, isReady, islandParcelOffers, showingIsland]);

  useEffect(() => {
    if (!isAuthenticated || !['leader', 'rides', 'parcels'].includes(requestedPanel ?? '')) return;
    if (requestedPanel === 'rides') openRides();
    else {
      setGuideDismissed(true);
      setHudPanel(requestedPanel === 'parcels' ? 'parcels' : 'leader');
    }
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('panel');
        return next;
      },
      { replace: true },
    );
  }, [isAuthenticated, openRides, requestedPanel, setParams]);

  useEffect(() => {
    if (
      !isAuthenticated ||
      (requestedResourceTab !== 'supply' &&
        requestedResourceTab !== 'quality' &&
        requestedResourceTab !== 'fuel')
    )
      return;
    setResourceTabFocus(requestedResourceTab === 'supply' ? undefined : requestedResourceTab);
    setScoutReturnPath(
      requestedFuelMission && requestedFuelSpot
        ? `/exploration?${new URLSearchParams({ mission: requestedFuelMission, spot: requestedFuelSpot })}`
        : undefined,
    );
    setResourceOrigin(requestedResourceTab === 'supply' ? location.search : undefined);
    setProductionFocus(
      requestedResourceTab === 'supply'
        ? (new URLSearchParams(location.search).get('material') ?? undefined)
        : undefined,
    );
    setAdmissionFocus(null);
    setHudPanel(null);
    closeModal();
    cancelPlacement();
    openSidePanel('resources');
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('panel');
        next.delete('tab');
        if (requestedResourceTab === 'supply')
          for (const key of ['goal', 'need', 'material', 'resume', 'back']) next.delete(key);
        if (requestedResourceTab === 'fuel') {
          next.delete('mission');
          next.delete('spot');
        }
        return next;
      },
      { replace: true },
    );
  }, [
    isAuthenticated,
    requestedResourceTab,
    requestedFuelMission,
    requestedFuelSpot,
    closeModal,
    cancelPlacement,
    openSidePanel,
    setParams,
  ]);

  useEffect(() => {
    if (isPlacing) {
      clearIslandView();
      closeSidePanel();
      setHudPanel(null);
    }
    if (activeModal) {
      setHudPanel(null);
      clearIslandView();
    }
  }, [activeModal, clearIslandView, isPlacing, closeSidePanel]);

  useEffect(() => {
    if (!isAuthenticated || (requestedPanel !== 'build' && requestedPanel !== 'dinosaurs')) return;
    cancelPlacement();
    closeModal();
    setGuideDismissed(true);
    if (requestedPanel === 'build') {
      closeSidePanel();
      setHudPanel('build');
    } else {
      setHudPanel(null);
      openSidePanel('dinosaur_list');
    }
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('panel');
        return next;
      },
      { replace: true },
    );
  }, [
    cancelPlacement,
    closeModal,
    closeSidePanel,
    isAuthenticated,
    openSidePanel,
    requestedPanel,
    setParams,
  ]);

  useEffect(() => {
    if (!isAuthenticated || !returnToGrowth || compareHybrid || returnGrowthStage === undefined)
      return;
    openGrowth(returnGrowthStage);
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('panel');
        next.delete('stage');
        return next;
      },
      { replace: true },
    );
  }, [isAuthenticated, returnToGrowth, returnGrowthStage, compareHybrid, openGrowth, setParams]);

  useEffect(() => {
    if (
      !isAuthenticated ||
      !buildingsQuery.data ||
      !operationsQuery.data ||
      (!requestedFacility && !requestedOperations)
    )
      return;
    cancelPlacement();
    closeModal();
    closeSidePanel();
    if (requestedFacility && getBuildingById(requestedFacility)) {
      const owned = buildingsQuery.data.buildings
        .filter(({ typeId }) => typeId === requestedFacility)
        .sort((a, b) => b.level - a.level)[0];
      setHudPanel(null);
      if (owned) openModal('building_detail', { buildingId: owned.id });
      else startPlacement({ type: 'building', typeId: requestedFacility });
    } else {
      setHudPanel('operations');
    }
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('facility');
        next.delete('panel');
        return next;
      },
      { replace: true },
    );
  }, [
    isAuthenticated,
    buildingsQuery.data,
    operationsQuery.data,
    requestedFacility,
    requestedOperations,
    cancelPlacement,
    closeModal,
    closeSidePanel,
    openModal,
    setParams,
    startPlacement,
  ]);

  useEffect(() => {
    if (!isAuthenticated || !compareHybrid || !dinosaursQuery.data) return;
    const dinosaur = dinosaursQuery.data.dinosaurs.find(
      ({ id, speciesId }) => id === compareHybrid && speciesId === FIRST_HYBRID_SPECIES_ID,
    );
    if (dinosaur) {
      cancelPlacement();
      setHudPanel(null);
      closeSidePanel();
      openModal('dinosaur_detail', { dinosaurId: dinosaur.id });
    } else {
      if (dinosaursQuery.isFetching) return;
      if (!dinosaursQuery.isFetchedAfterMount) {
        void dinosaursQuery.refetch();
        return;
      }
    }
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('compareHybrid');
        return next;
      },
      { replace: true },
    );
  }, [
    isAuthenticated,
    compareHybrid,
    dinosaursQuery.data,
    dinosaursQuery.isFetching,
    dinosaursQuery.isFetchedAfterMount,
    dinosaursQuery.refetch,
    cancelPlacement,
    closeSidePanel,
    openModal,
    setParams,
  ]);

  useEffect(() => {
    if (hudPanel !== 'operations') engine.releaseArrivalDrawer();
  }, [engine, hudPanel]);

  const operations = operationsQuery.data;
  // Observe play on the map, so a player needn't leave the policy panel open
  // while waiting for help. The open panel already follows the same query.
  usePolicies(
    true,
    !!(
      isAuthenticated &&
      !error &&
      rides.data?.leaderId &&
      operations &&
      hudPanel !== 'operations' &&
      operations.isOpen
    ),
  );
  const investmentQuery = useResearch(
    isAuthenticated &&
      !error &&
      hudPanel === 'operations' &&
      !!operations?.isOpen &&
      operations.parkLevel >= 20 &&
      !!operations.goldVault?.admissionPaused,
  );

  if (!isAuthenticated) return <Navigate to="/" replace />;
  if (error)
    return (
      <div
        role="alert"
        className="flex h-full items-center justify-center bg-red-50 p-6 text-center text-red-800"
      >
        파크를 열지 못했어요. {error.message}
      </div>
    );
  const dinosaurs = dinosaursQuery.data?.dinosaurs ?? [];
  const buildings = buildingsQuery.data?.buildings ?? [];
  const fenceHabitat = fenceTarget?.habitatId
    ? buildings.find(({ id }) => id === fenceTarget.habitatId)
    : undefined;
  const liveInvestment =
    investmentQuery.data?.gold === operations?.gold &&
    !investmentQuery.isError &&
    !investmentQuery.isFetching
      ? investmentQuery.data
      : undefined;
  const expandingHabitat = expansionId && buildings.find(({ id }) => id === expansionId);
  const enrichingHabitat = enrichmentId && buildings.find(({ id }) => id === enrichmentId);
  const firstParcelLand = operations?.earlyParcel;
  const hasFirstParcelHabitat =
    !!firstParcelLand &&
    buildings.some(
      ({ typeId, positionX, positionY }) =>
        typeId === 'habitat-grassland' &&
        positionX >= firstParcelLand.x &&
        positionX < firstParcelLand.x + firstParcelLand.width &&
        positionY >= firstParcelLand.y &&
        positionY < firstParcelLand.y + firstParcelLand.height,
    );
  const leaderId = rides.data?.leaderId ?? null;
  const leader = leaderId ? PARK_LEADERS[leaderId] : null;
  const firstHybridExhibited = !!firstSynthesis.data?.job?.exhibitedAt;
  const parkError =
    starterError || dinosaursQuery.error || buildingsQuery.error || operationsQuery.error;
  const dataError = parkError || firstExpedition.error;
  const savingOperation =
    setParkOpen.isPending ||
    completeBuilding.isPending ||
    claimHatch.isPending ||
    recoveryAction.isPending;
  const refreshNotice = dataError && (
    <div
      role="alert"
      className={`${operations ? 'rounded-lg' : 'park-world__error'} flex items-center justify-between gap-3 bg-red-50 px-3 py-2 text-sm text-red-800`}
    >
      <p>
        {parkError ? '파크' : '탐험'} 정보를 갱신하지 못했어요. {dataError.message}
      </p>
      <Button
        variant="ghost"
        className="min-h-11 shrink-0 text-sm"
        onClick={() => {
          if (starterError && !isPending) claimStarter();
          for (const query of [dinosaursQuery, buildingsQuery, operationsQuery, firstExpedition]) {
            if (query.isError && !query.isFetching) void query.refetch();
          }
        }}
      >
        다시 시도
      </Button>
    </div>
  );
  const openPanel = (type: 'dinosaur_list' | 'building_list' | 'exhibit_list') => {
    cancelPlacement();
    closeModal();
    setHudPanel(null);
    openSidePanel(type);
  };
  const preparePlacement = () => {
    setFenceTarget(undefined);
    setEditingRoads(false);
    setRoadPreview(undefined);
    setExpansionId(undefined);
    setEnrichmentId(undefined);
    clearIslandView();
    setHudPanel(null);
    setOperationsDetail(null);
    closeModal();
    closeSidePanel();
  };
  const openIceCream = () => {
    const stall = buildings.find((building) => building.typeId === ICE_CREAM_STALL_ID);
    if (!stall) {
      openPanel('building_list');
      return;
    }
    cancelPlacement();
    preparePlacement();
    selectEntity({ type: 'building', id: stall.id });
    openModal('building_detail', { buildingId: stall.id });
  };
  const editFence = (habitatId?: string) => {
    preparePlacement();
    cancelPlacement();
    setFenceTarget({ habitatId });
  };
  const editRoads = () => {
    preparePlacement();
    cancelPlacement();
    engine.fitParkForEditing();
    setGuideDismissed(true);
    setEditingRoads(true);
  };
  const expandHabitat = (id: string) => {
    const habitat = buildings.find((building) => building.id === id);
    if (!habitat) return;
    preparePlacement();
    cancelPlacement();
    setGuideDismissed(true);
    engine.focusTile(habitat.positionX + 1, habitat.positionY + 1);
    setExpansionId(id);
  };
  const editHabitat = (id: string) => {
    const habitat = buildings.find((building) => building.id === id);
    if (!habitat) return;
    preparePlacement();
    cancelPlacement();
    setGuideDismissed(true);
    engine.focusTile(habitat.positionX + 1, habitat.positionY + 1);
    setEnrichmentId(id);
  };
  const openStaff = (job?: StaffJob) => {
    if (!operations?.staffTeams?.length) return openPanel('dinosaur_list');
    closeSidePanel();
    closeModal();
    setHudPanel('operations');
    setStaffJob(job);
    setOperationsDetail('staff');
  };
  const openFirstParcelRoads = (area: ParkParcelBounds) => {
    editRoads();
    engine.focusTile(area.x + (area.width - 1) / 2, area.y + (area.height - 1) / 2);
  };
  const placeFirstParcelHabitat = (area: ParkParcelBounds) => {
    preparePlacement();
    startPlacement({ type: 'building', typeId: 'habitat-grassland', preferredTile: area });
  };
  const placeDinosaur = (dinosaur: DinosaurResponse) => {
    preparePlacement();
    startPlacement({ type: 'dinosaur', id: dinosaur.id, speciesId: dinosaur.speciesId });
  };
  const reportFailure = (cause: unknown) => {
    showToast({
      type: 'error',
      message: cause instanceof Error ? cause.message : '저장하지 못했어요. 다시 시도해주세요.',
    });
  };
  const openResources = () => {
    setResourceTabFocus(undefined);
    setScoutReturnPath(undefined);
    setHudPanel(null);
    setAdmissionFocus(null);
    setResourceOrigin(undefined);
    setProductionFocus(undefined);
    cancelPlacement();
    closeModal();
    openSidePanel('resources');
  };
  const openExhibitCare = () => {
    const exhibitedIds = operations?.admission?.exhibitedDinosaurIds ?? [];
    const exhibits = dinosaurs.filter(({ id, isInPark }) => isInPark && exhibitedIds.includes(id));
    const exhibit =
      exhibits.find(({ speciesId }) => speciesId === FIRST_HYBRID_SPECIES_ID) ?? exhibits[0];
    if (!exhibit) {
      openPanel('dinosaur_list');
      return;
    }
    cancelPlacement();
    closeSidePanel();
    openModal('dinosaur_detail', { dinosaurId: exhibit.id });
  };
  const openAdmissionResearch = () => {
    if (
      operations?.entrance &&
      (operations.entrance.level !== undefined || operations.admission?.entranceResearchCompleted)
    ) {
      cancelPlacement();
      closeSidePanel();
      openModal('building_detail', { buildingId: operations.entrance.id });
      return;
    }
    openGrowth(5);
    setAdmissionFocus('research');
  };
  const openPlatformUpgrade = () => {
    openResources();
    setAdmissionFocus('platform');
  };
  const closeGrowth = () => {
    closeSidePanel();
    if (growthTrigger.current) growthTrigger.current.focus();
    else setHudPanel('operations');
  };
  const selectGrowthStage = (stage: ParkGrowthStage) => {
    setAdmissionFocus(null);
    setGrowthStage(stage);
  };
  const manageGrowthBuilding = (typeId: string) => {
    if (typeId === PARK_ADMISSION.platformTypeId && operations?.viewingPlatform) {
      openPlatformUpgrade();
      return;
    }

    const building = buildings
      .filter((item) => item.typeId === typeId)
      .sort((a, b) => b.level - a.level)[0];
    preparePlacement();
    if (building) openModal('building_detail', { buildingId: building.id });
    else startPlacement({ type: 'building', typeId });
  };
  const openGrowthFacility = () => {
    if (growthStage === 5) {
      openPanel('building_list');
      return;
    }
    if (growthStage === 6) {
      if (!operations || operations.viewingPlatform) openPlatformUpgrade();
      else {
        preparePlacement();
        startPlacement({ type: 'building', typeId: PARK_ADMISSION.platformTypeId });
      }
      return;
    }

    const securityCenter = buildings
      .filter((item) => item.typeId === SECURITY_CENTER_TYPE_ID)
      .sort((a, b) => b.level - a.level)[0];
    preparePlacement();
    if (securityCenter) {
      cancelPlacement();
      openModal('building_detail', { buildingId: securityCenter.id });
    } else {
      startPlacement({ type: 'building', typeId: SECURITY_CENTER_TYPE_ID });
    }
  };
  const buildingPlacement = placementData?.type === 'building';
  const dinosaurPlacement = placementData?.type === 'dinosaur';
  const placingHybrid = dinosaurPlacement
    ? dinosaurs.find(({ id }) => id === placementData.id)?.hybrid
    : undefined;
  const hybridTypes = habitatTypesForSpecies(placingHybrid?.species);
  const hybridHabitats = placingHybrid
    ? buildings.filter((building) => hybridTypes.includes(building.typeId))
    : [];
  const ridePlacement = buildingPlacement && !!placementData.rideDinosaurId;
  const welfareWarning = welfare?.status === 'warning';
  const welfareBlocked = welfare?.status === 'blocked';
  const placementBuilding = buildingPlacement
    ? getBuildingById(placementData.typeId ?? '')
    : undefined;
  const productionPlacement =
    buildingPlacement && !placementData.id
      ? resources?.facilities.find(
          ({ typeId, building }) => !building && typeId === placementBuilding?.id,
        )
      : undefined;
  const constructionMaterials = productionPlacement?.constructionMaterials;
  const placementMaterials =
    resources?.inventory.flatMap(({ material, name, amount }) => {
      const required = constructionMaterials?.[material] ?? 0;
      return required ? [{ name, required, amount }] : [];
    }) ?? [];
  const missingPlacementMaterials = placementMaterials.filter(
    ({ required, amount }) => required > amount,
  );
  const placingMill =
    buildingPlacement && !placementData.id && placementBuilding?.id === FEED_FACTORY_TYPE_ID;
  let productionBuildIssue = productionPlacement?.unavailableReason;
  if (placingMill && !productionPlacement)
    productionBuildIssue = resources
      ? '지금은 사료 공장을 더 지을 수 없어요.'
      : '사료 공장 건설 조건을 확인하고 있어요.';
  else if (
    placingMill &&
    productionPlacement &&
    resources &&
    resources.parkLevel < productionPlacement.unlockLevel
  )
    productionBuildIssue =
      '파크 Lv.' + productionPlacement.unlockLevel + '부터 사료 공장을 지을 수 있어요.';
  else if (!productionBuildIssue && missingPlacementMaterials.length)
    productionBuildIssue =
      missingPlacementMaterials.map(({ name }) => name).join('·') + '가 부족해요.';
  const resortPlacement = placementBuilding?.id === PARK_RESORT.buildingTypeId;
  const builderTotal = firstSynthesis.data?.builderSlots ?? 1;
  const activeProjects = buildings.filter(({ status }) =>
    ['CONSTRUCTING', 'UPGRADING'].includes(status.toUpperCase()),
  );
  const reservedProject = activeProjects.find(
    ({ startsAt }) => startsAt && Date.parse(startsAt) > Date.now(),
  );
  const harborCompletesAt = operations?.harbor?.upgrade?.completesAt;
  const harborConstructing = !!harborCompletesAt && Date.parse(harborCompletesAt) > Date.now();
  const busyCount = activeProjects.length - Number(!!reservedProject) + Number(harborConstructing);
  let resortBuildIssue: string | undefined;
  if (operations?.resort?.status === 'available' && resortCost) {
    const insufficientStock = resources?.inventory.filter(
      ({ material, amount }) => amount < (resortCost.materials?.[material] ?? 0),
    );
    if (!resources) resortBuildIssue = '보유 재화를 확인하고 있어요.';
    else if (operations.gold < resortCost.gold) resortBuildIssue = '골드가 부족해요.';
    else if (insufficientStock?.length)
      resortBuildIssue = `${insufficientStock.map(({ name }) => name).join('·')}가 부족해요.`;
    else if (busyCount >= builderTotal) resortBuildIssue = '사용할 수 있는 건설자가 없어요.';
  }
  const placementCost =
    (ridePlacement ? rides.data?.constructionGold : undefined) ??
    productionPlacement?.cost ??
    calculateMiraBuildingGold(
      placementBuilding?.id ?? '',
      leaderId,
      placementBuilding?.baseCost ?? placementBuilding?.unlockCondition.cost.gold ?? 0,
    );
  const researchedLevel = constructionResearch.data?.technologies.find(
    ({ id }) => id === neededResearch?.technologyId,
  )?.completedLevel;
  const researchNotReady = neededResearch && (researchedLevel ?? 0) < neededResearch.level;
  const neededVault =
    neededResearch &&
    operations &&
    operations.gold < placementCost &&
    placementCost > (operations.goldVault?.capacity ?? Infinity)
      ? getRequiredGoldVault(placementCost)
      : undefined;
  const constructionUnlockIssue =
    neededResearch &&
    constructionUnlock &&
    (operations?.parkLevel ?? 0) < constructionUnlock.parkLevel
      ? `파크 Lv.${constructionUnlock.parkLevel}부터 지을 수 있어요.`
      : researchNotReady
        ? `${getTechnology(neededResearch.technologyId)?.name ?? '필요한 기술'} Lv.${neededResearch.level} 연구를 먼저 완료하세요.`
        : neededVault
          ? `파크 금고 Lv.${neededVault.level} 필요 · 보관 한도 ${neededVault.effect.toLocaleString('ko-KR')}골드`
          : undefined;
  const researchReturnParams = returnChapter
    ? { returnChapter, ...(requestedGrowthStage && { stage: String(requestedGrowthStage) }) }
    : {};
  const recoveryPurchases = recovery?.status === 'active' ? recovery.loan?.actions : undefined;
  const placementLoan =
    buildingPlacement && !placementData.id
      ? recoveryPurchases?.find(
          ({ kind, id, gold }) =>
            kind === 'building' && id === placementBuilding?.id && gold === placementCost,
        )
      : undefined;
  const placementBankPayment = placementLoan?.coveredGold ?? 0;
  const firstHybridPlacement = placementData?.speciesId === FIRST_HYBRID_SPECIES_ID;
  const protectedHybridPlacement =
    firstSynthesis.data?.firstExhibition === 'protected' &&
    placementData?.id === firstSynthesis.data.job?.resultDinosaurId;
  const canAffordPlacement =
    !buildingPlacement ||
    (((ridePlacement ? rides.data?.gold : operations?.gold) ?? 0) + placementBankPayment >=
      placementCost &&
      (!resortPlacement || !resortBuildIssue) &&
      !productionBuildIssue &&
      !constructionUnlockIssue);
  const placementTone =
    !isPlacementReady || isSavingPlacement || checkingDinosaurPlacement
      ? 'pending'
      : canConfirmPlacement && canAffordPlacement
        ? welfareWarning
          ? 'warning'
          : 'available'
        : 'blocked';
  let placementStatus = placementIssue ?? '겹치지 않는 위치와 길·테두리 연결을 확인해주세요.';
  if (isSavingPlacement) placementStatus = '배치를 저장하고 있어요…';
  else if (!isPlacementReady) placementStatus = '지도를 준비하고 있어요…';
  else if (checkingDinosaurPlacement) placementStatus = '사육 조건을 확인하고 있어요…';
  else if (welfareWarning) placementStatus = '배치 가능 · 스트레스 주의';
  else if (welfareBlocked) placementStatus = '배치 불가';
  else if (!canAffordPlacement)
    placementStatus =
      (resortPlacement && resortBuildIssue) ||
      productionBuildIssue ||
      constructionUnlockIssue ||
      '건설에 필요한 골드를 더 모아주세요.';
  else if (canConfirmPlacement)
    placementStatus = dinosaurPlacement ? '배치 가능' : '이 위치에 배치할 수 있어요.';
  const platformImpact = operations?.admission?.platformImpact;
  const platformHabitat = buildings.find(({ id }) => id === platformImpact?.exhibitId);
  const habitatName = platformHabitat && getBuildingById(platformHabitat.typeId)?.nameKo;
  const platformExhibitName =
    platformHabitat &&
    buildings.some(
      ({ id, typeId }) => id !== platformHabitat.id && typeId === platformHabitat.typeId,
    )
      ? `${habitatName ?? '전시 구역'} (${platformHabitat.positionX}, ${platformHabitat.positionY})`
      : habitatName;
  const level = operations?.parkLevel ?? parkData?.level ?? parkIdentity?.level ?? 1;
  const expPercent =
    level >= MAX_PARK_LEVEL
      ? 100
      : parkData?.level === level
        ? Math.min(100, Math.max(0, (parkData.exp / getParkLevelExperience(level)) * 100))
        : 0;
  const miraQueueFree = !reservedProject && !activeProjects.some((b) => b.reservedUpgradeLevel);
  const canReserveMiraProject =
    leaderId === 'mira' &&
    level >= PARK_LEADER_BENEFITS.miraQueueParkLevel &&
    busyCount >= builderTotal &&
    miraQueueFree;
  const reservesPlacement =
    canReserveMiraProject &&
    buildingPlacement &&
    !placementData.id &&
    !!placementBuilding &&
    isMiraBuildingEligible(placementBuilding.id);
  const showGuide =
    !!operations &&
    !operations.isOpen &&
    level <= 1 &&
    !firstHybridExhibited &&
    !guideDismissed &&
    !sidePanel &&
    !activeModal;
  const visiblePanel =
    isPlacing || editingRoads || editingHabitat
      ? null
      : (hudPanel ?? (showGuide ? 'operations' : null));
  const showMapControls =
    !showingIsland &&
    !activeModal &&
    !sidePanel &&
    !visiblePanel &&
    !fenceTarget &&
    !editingRoads &&
    !editingHabitat;
  const entrance = operations?.entrance;
  const entranceFrame =
    parkData &&
    entrance &&
    !showingIsland &&
    !isPlacing &&
    !activeModal &&
    !sidePanel &&
    !fenceTarget &&
    !editingRoads &&
    !editingHabitat &&
    (!visiblePanel || visiblePanel === 'operations')
      ? getParkEntranceFrame(
          parkData.gridSizeX,
          parkData.gridSizeY,
          entrance,
          parcelBounds,
          islandParcelIds,
        )
      : null;
  const expeditionStage = firstExpedition.data?.stage;
  const firstMeadowRelevant =
    expeditionStage === 'locked' || expeditionStage === 'available' || expeditionStage === 'reward';
  const toggleHudPanel = (panel: ParkHudPanel, forceOpen = false) => {
    closeSidePanel();
    closeModal();
    setGuideDismissed(true);
    setOperationsDetail(null);
    setHudPanel(!forceOpen && visiblePanel === panel ? null : panel);
  };
  const openIsland = () => {
    parkCameraBeforeIsland.current = engine.getCameraState();
    setShowingIsland(true);
  };
  const closeIsland = (destination: 'previous' | 'home' | 'park' = 'previous') => {
    const previousCamera = parkCameraBeforeIsland.current;
    parkCameraBeforeIsland.current = undefined;
    if (destination === 'park') engine.fitPark();
    else if (destination === 'home' || !previousCamera) engine.fitParkHome();
    else {
      engine.setZoom(previousCamera.zoom);
      engine.moveCamera(previousCamera.x, previousCamera.y);
    }
    clearIslandView();
    if (hudPanel === 'parcels') setHudPanel(null);
  };
  const returnFromIsland = (destination: 'previous' | 'home' = 'previous') => {
    closeIsland(destination);
    requestAnimationFrame(() =>
      (islandTrigger.current ?? containerRef.current)?.focus({ preventScroll: true }),
    );
  };
  const startRide = (dinosaurId: string) => {
    preparePlacement();
    startPlacement({
      type: 'building',
      typeId: PARK_DINOSAUR_RIDES.buildingTypeId,
      rideDinosaurId: dinosaurId,
    });
  };
  const startPlatform = () => {
    preparePlacement();
    startPlacement({ type: 'building', typeId: PARK_ADMISSION.platformTypeId });
  };
  const para = dinosaurs.find((d) => d.speciesId === 'parasaurolophus' && !d.isRelief);
  const showOperations = () => toggleHudPanel('operations', true);
  const openDesign = (zone?: string, feature?: number) => {
    showOperations();
    setDesignEntry({ zone, feature });
    setOperationsDetail('design');
  };
  const canTellStory =
    level <= 3 &&
    starterReady &&
    isReady &&
    !dataError &&
    !savingOperation &&
    !isPlacing &&
    !isSavingPlacement &&
    !activeModal &&
    !sidePanel &&
    !showingIsland &&
    !editingHabitat &&
    !editingRoads &&
    !fenceTarget &&
    (!visiblePanel || (visiblePanel === 'operations' && !operationsDetail)) &&
    recovery?.status !== 'active';
  const entranceDirection = entranceDirections[targetTile.side ?? 'bottom'];
  const entranceRotationControl = movingParkEntrance && (
    <Button
      className="park-move__rotate min-h-11 text-sm"
      variant="secondary"
      aria-label="입구 방향 회전"
      aria-description={`현재 ${entranceDirection.label} 방향`}
      disabled={!isPlacementReady || isSavingPlacement}
      onClick={rotateEntrance}
    >
      <span className="park-move__arrow" aria-hidden="true">
        {entranceDirection.arrow}
      </span>
      회전
    </Button>
  );
  const buildingRotationControl = regularBuildingPlacement && (
    <Button
      className="park-move__rotate min-h-11 text-sm"
      variant="secondary"
      aria-label="시설 방향 회전"
      aria-pressed={isBuildingMirrored}
      disabled={!isPlacementReady || isSavingPlacement}
      onClick={rotateBuilding}
    >
      <span className="park-move__arrow" aria-hidden="true">
        ↔
      </span>
      회전
    </Button>
  );

  return (
    <div className="park-world" data-view={showingIsland ? 'island' : 'park'}>
      {canTellStory && operations && firstExpedition.data && (
        <FirstChapterFlow
          operations={operations}
          paraPlaced={para?.isInPark}
          expedition={firstExpedition.data}
          actions={{
            welcome: { label: '파라 배치하기', run: () => para && placeDinosaur(para) },
            admission: {
              label: operations.canOpen ? '개장 준비하기' : '파라 돌보기',
              run: showOperations,
            },
            platform: operations.firstVisitorsGoal.rewarded
              ? { label: '관람대 자리 고르기', run: startPlatform }
              : {
                  label: '입장 현황 보기',
                  hint: `유료 손님 ${operations.firstVisitorsGoal.target}명을 맞으면 관람대를 지을 수 있어요.`,
                  run: showOperations,
                },
            scout: {
              label: '초원 조사하기',
              run: () => {
                preparePlacement();
                navigate(firstMeadowHref);
              },
            },
            hatch: {
              label: '첫 알 확인하기',
              run: () => navigate('/exploration?hatch=iguanodon'),
            },
            place: {
              label: '이구아노돈 배치하기',
              run: () => {
                const baby = firstExpedition.data?.dinosaur;
                if (baby) placeDinosaur(baby);
              },
            },
          }}
        />
      )}
      {returnChapter &&
        !(returnChapter === 'chapter-1' && level <= 3 && visiblePanel === 'operations') &&
        !isPlacing &&
        !activeModal &&
        sidePanel === null && (
          <Link
            className="park-hud__plate park-world__story-return"
            to={storyReturnHref(returnChapter, requestedGrowthStage)}
          >
            ← 스토리
          </Link>
        )}
      {isPlacing && relocatingFacility ? (
        <section aria-label="시설 이동">
          <button
            type="button"
            className="park-hud__plate park-move__cancel"
            aria-label="이동 취소"
            disabled={isSavingPlacement}
            onClick={cancelPlacement}
          >
            <ParkIcon name="close" />
          </button>
          <p id="placement-help" className="sr-only" role="status">
            {placementIssue ?? '시설을 새 위치까지 끌어 놓으세요.'}
          </p>
          <div className="park-move__actions">
            {level >= 28 && buildingPlacement && placementData.typeId && (
              <DesignOutlineWarning
                target={targetTile}
                typeId={placementData.typeId}
                building={buildings.find((b) => b.id === placementData.id)}
                moving
              />
            )}
            {movingParkEntrance ? entranceRotationControl : buildingRotationControl}
            <Button
              className="park-move__confirm min-h-11 text-sm"
              disabled={!canConfirmPlacement}
              isLoading={isSavingPlacement}
              onClick={() => void confirmPlacement()}
            >
              이동
            </Button>
          </div>
        </section>
      ) : isPlacing ? (
        <section
          ref={placementPanelRef}
          id="placement-help"
          className="park-page__placement park-placement"
          aria-label="배치 안내"
          data-tone={placementTone}
        >
          <header className="park-placement__heading">
            <h1>
              {buildingPlacement
                ? `${placementBuilding?.nameKo ?? '시설'} 건설`
                : firstHybridPlacement
                  ? '스테고케라톱스 전시'
                  : placingHybrid
                    ? '공룡 배치 · 서식지 선택'
                    : '공룡 배치'}
            </h1>
            <button
              type="button"
              className="park-placement__close"
              aria-label="배치 취소"
              disabled={isSavingPlacement}
              onClick={cancelPlacement}
            >
              <ParkIcon name="close" />
            </button>
          </header>
          <div className="park-placement__body">
            {level >= 28 && buildingPlacement && placementData.typeId && (
              <DesignOutlineWarning target={targetTile} typeId={placementData.typeId} />
            )}
            {buildingPlacement && (
              <p className="park-placement__position">
                선택 ({targetTile.x}, {targetTile.y})
              </p>
            )}
            {!placingHybrid && (
              <p className="park-placement__instruction">
                {resortPlacement
                  ? '완공 뒤 관람길을 정문까지 이으면 숙박을 시작할 수 있어요.'
                  : buildingPlacement
                    ? '지도에서 시설을 놓을 위치를 고르세요.'
                    : protectedHybridPlacement
                      ? '첫 전시 보호 중 · 관람길로 연결된 초식 하이브리드 서식지를 고르세요.'
                      : firstHybridPlacement
                        ? '관람길과 연결된 초식 하이브리드 서식지를 고르세요.'
                        : '지도에서 공룡을 놓을 칸을 고르세요.'}
              </p>
            )}
            {placingHybrid && (
              <div className="min-w-0">
                {hybridHabitats.length > 0 ? (
                  <select
                    aria-label="전시할 서식지"
                    className="min-h-11 w-full rounded-lg border border-amber-800/40 bg-amber-50 px-2 text-xs font-semibold"
                    disabled={!isPlacementReady || isSavingPlacement}
                    value={
                      hybridHabitats.find((habitat) => footprintContains(habitat, targetTile))
                        ?.id ?? ''
                    }
                    onChange={(event) => selectDinosaurHabitat(event.target.value)}
                  >
                    <option disabled value="">
                      서식지 선택
                    </option>
                    {hybridHabitats.map((habitat) => (
                      <option key={habitat.id} value={habitat.id}>
                        {getBuildingById(habitat.typeId)?.nameKo} Lv.{habitat.level} (
                        {habitat.positionX}, {habitat.positionY})
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="park-placement__instruction">
                    전시할 수 있는 서식지를 먼저 지어 주세요.
                  </p>
                )}
                <HybridHabitats lineage={placingHybrid} />
              </div>
            )}
            {placementMaterials.length > 0 && (
              <p className="park-placement__instruction">
                {placementMaterials
                  .map(({ name, required }) => `${name} ${required}개`)
                  .join(' · ')}
              </p>
            )}
            {researchNotReady && neededResearch && (
              <Link
                className="park-placement__instruction underline"
                to={`/research?${new URLSearchParams({ ...researchReturnParams, technology: neededResearch.technologyId, level: String(neededResearch.level) })}`}
              >
                필수 연구 보기
              </Link>
            )}
            {!researchNotReady && neededVault && (
              <Link
                className="park-placement__instruction underline"
                to={`/research?${new URLSearchParams({ ...researchReturnParams, facility: GOLD_VAULT_ID, level: String(neededVault.level) })}`}
              >
                파크 금고 강화 보기
              </Link>
            )}
            {placementBankPayment > 0 && (
              <p className="park-placement__instruction">
                은행 결제 {placementBankPayment.toLocaleString('ko-KR')}골드
                {placementCost > placementBankPayment && (
                  <>
                    {' '}
                    · 내 골드 {(placementCost - placementBankPayment).toLocaleString('ko-KR')}골드
                  </>
                )}
              </p>
            )}
            <p className="park-placement__keys">방향키로 이동 · Enter로 확정 · Esc로 취소</p>
            {reservesPlacement && (
              <p className="park-placement__instruction">
                지금 비용을 내고 건설자가 비면 자동으로 공사를 시작해요.
              </p>
            )}
            {welfareWarning && (
              <ul
                id="dinosaur-welfare-reasons"
                aria-label="예상 스트레스 원인"
                className="park-placement__welfare"
              >
                {welfare.issues.map((issue) => (
                  <li key={`${issue.code}:${issue.dinosaurId ?? issue.speciesId ?? ''}`}>
                    {dinosaurWelfareIssueMessage(issue)}
                  </li>
                ))}
              </ul>
            )}
            {firstHybridExhibited && !welfareBlocked && (
              <ExhibitPlacementPreview
                buildingTypeId={
                  isPlacementReady && buildingPlacement ? placementData.typeId : undefined
                }
                dinosaurEstimate={dinosaurPlacementEstimate}
                tile={targetTile}
                dinosaurs={dinosaurs}
                admissionPaused={!!operations?.isOpen && operations.goldVault?.admissionPaused}
              />
            )}
            {!firstHybridExhibited && !welfareBlocked && dinosaurPlacementEstimate?.explanation && (
              <p className="park-placement__instruction">{dinosaurPlacementEstimate.explanation}</p>
            )}
          </div>
          <footer className="park-placement__footer">
            <p className="park-placement__status" role="status">
              {placementStatus}
              {welfareBlocked && <span className="park-placement__detail">{placementIssue}</span>}
            </p>
            <div className="park-placement__actions">
              {movingParkEntrance ? entranceRotationControl : buildingRotationControl}
              {dinosaurPlacementUnavailable ? (
                <Button
                  className="park-placement__confirm min-h-11 text-sm"
                  onClick={() => void refreshDinosaurPreview()}
                >
                  다시 확인
                </Button>
              ) : (
                <Button
                  className="park-placement__confirm min-h-11 text-sm"
                  aria-describedby={welfareWarning ? 'dinosaur-welfare-reasons' : undefined}
                  disabled={isSavingPlacement || !canConfirmPlacement || !canAffordPlacement}
                  isLoading={isSavingPlacement}
                  onClick={() => void confirmPlacement(reservesPlacement)}
                >
                  {buildingPlacement
                    ? `${reservesPlacement ? '공사 예약' : `${placementBuilding?.nameKo ?? '시설'} 건설`} · ${placementCost.toLocaleString()}골드`
                    : '공룡 배치 확정'}
                </Button>
              )}
            </div>
          </footer>
        </section>
      ) : operations && visiblePanel === 'operations' ? (
        <div
          ref={operationsDrawer}
          className={`park-world__drawer park-world__drawer--operations park-panel-surface${!hudPanel && showGuide ? ' park-world__drawer--opening-guide' : ''}${operationsDetail ? ` park-world__drawer--${operationsDetail}` : ''}`}
        >
          {operationsDetail === 'staff' && !!operations.staffTeams?.length ? (
            <StaffEmployment
              teams={operations.staffTeams}
              initialJob={staffJob}
              busy={savingOperation || !!parkError || recovery?.status === 'active'}
              parkLevel={operations.parkLevel}
              payroll={operations.staffHourlyGold ?? 0}
              onBack={() => setOperationsDetail(null)}
              onClose={() => toggleHudPanel('operations')}
            />
          ) : operationsDetail === 'design' ? (
            <ParkDesign
              initial={designEntry.zone}
              feature={designEntry.feature}
              back={() => setOperationsDetail(null)}
              close={() => toggleHudPanel('operations')}
              go={(action, id) => {
                setOperationsDetail(null);
                if (action === 'roads') return editRoads();
                if (action === 'rides') return openRides();
                if (action === 'animals') return openPanel('dinosaur_list');
                if (action === 'keeper') return openStaff('keeper');
                if (action === 'landscape') return id ? editHabitat(id) : openPanel('exhibit_list');
                if (action === 'policies' || action === 'shuttle')
                  return setOperationsDetail(action);
                if (action === 'build') return toggleHudPanel('build');
                if (action === 'research' || action === 'exploration' || action === 'figures')
                  navigate(action === 'figures' ? '/great-figures' : '/' + action);
              }}
            />
          ) : operationsDetail === 'policies' ? (
            <ParkPolicies
              onBack={() => setOperationsDetail(null)}
              onClose={() => toggleHudPanel('operations')}
              onAction={(row) => {
                setOperationsDetail(null);
                const id = row.id;
                if (id === 3 || id === 21) {
                  editRoads();
                  setRoadPreview(row.roadAdditions);
                  if (row.tile) engine.focusTile(row.tile.x, row.tile.y);
                  return;
                }
                if (id === 7) {
                  const candidate = buildings.find((b) => b.id === row.target);
                  if (!candidate) return openPanel('exhibit_list');
                  preparePlacement();
                  selectEntity({ type: 'building', id: candidate.id });
                  engine.focusTile(candidate.positionX + 1, candidate.positionY + 1);
                  openModal('building_detail', { buildingId: candidate.id });
                  return;
                }
                if (id === 47) return;
                if ([1, 17, 30, 31].includes(id)) {
                  const ref = row.target;
                  if (ref && getBuildingById(ref)) {
                    if (id === 31 || row.action === 'build') {
                      preparePlacement();
                      startPlacement({ type: 'building', typeId: ref, preferredTile: row.tile });
                    } else manageGrowthBuilding(ref);
                  } else if (id === 17 && !ref) manageGrowthBuilding('operation-vault');
                  else if (id === 31) {
                    preparePlacement();
                    setHudPanel('build');
                  } else {
                    preparePlacement();
                    navigate('/research' + (ref ? '?technology=' + encodeURIComponent(ref) : ''));
                  }
                  return;
                }
                if ([19, 39].includes(id) && operations.harbor)
                  return setOperationsDetail('harbor');
                if (
                  [6, 25].includes(id) &&
                  operations.shuttle &&
                  level >= PARK_SHUTTLE.minimumParkLevel
                )
                  return setOperationsDetail('shuttle');
                if ([16, 33].includes(id)) return openResources();
                if (id === 24 && level >= ICE_CREAM_STALL_UNLOCK_LEVEL) return openIceCream();
                if ([2, 32, 37, 48].includes(id) && row.target) return openStaff('keeper');
                if (id === 46)
                  return leaderId === 'mateo' ? openRides() : openPanel('dinosaur_list');
                if (id === 34) {
                  preparePlacement();
                  setSelectedIslandParcelId(branchSite?.parcelIds[0] ?? row.target);
                  if (!showingIsland) openIsland();
                  toggleHudPanel('parcels', true);
                  return;
                }
                const route = [4, 8, 14, 22, 29, 49].includes(id)
                  ? '/exploration' +
                    (row.target && row.action === '조사 확인'
                      ? '?spot=' + encodeURIComponent(row.target)
                      : '')
                  : [10, 15].includes(id)
                    ? '/exploration?hatch=' + encodeURIComponent(row.target ?? '')
                    : [20, 23, 35, 41, 45, 50].includes(id)
                      ? '/research/hybrids'
                      : [40, 43].includes(id) && level >= PARK_SAFARI.unlockParkLevel
                        ? '/park/safari?tool=' +
                          (id === 40 ? 'barrier' : 'stop') +
                          (id === 43 && row.tile && row.status === 'ready'
                            ? '&x=' + row.tile.x + '&y=' + row.tile.y
                            : '')
                        : id === 42
                          ? '/great-figures'
                          : undefined;
                if (route) {
                  preparePlacement();
                  navigate(route);
                  return;
                }
                openPanel('exhibit_list');
              }}
            />
          ) : operationsDetail === 'harbor' && operations.harbor ? (
            <ParkHarborPanel
              harbor={operations.harbor}
              resort={operations.resort}
              resortBuildIssue={resortBuildIssue}
              onBuildResort={() => {
                preparePlacement();
                startPlacement({ type: 'building', typeId: PARK_RESORT.buildingTypeId });
              }}
              onShowResort={(id) => {
                preparePlacement();
                openModal('building_detail', { buildingId: id });
              }}
              busy={upgradeHarbor.isPending}
              onUpgrade={upgradeHarbor.mutateAsync}
              onBack={() => {
                setOperationsDetail(null);
                requestAnimationFrame(() => harborTrigger.current?.focus());
              }}
              onClose={() => toggleHudPanel('operations')}
            />
          ) : operationsDetail === 'shuttle' && operations.shuttle ? (
            <ParkShuttlePanel
              operations={{ ...operations, shuttle: operations.shuttle }}
              buildings={buildings}
              dinosaurs={dinosaurs}
              busy={shuttleAction.isPending || !!parkError}
              onBuy={async () => {
                // Retain the request key if the response is lost after the purchase commits.
                const requestId = (shuttlePurchase.current ??= createRequestId());
                await shuttleAction.mutateAsync({ kind: 'buy', request: { requestId } });
                shuttlePurchase.current = undefined;
              }}
              onRouteChange={(exhibitId, request) =>
                shuttleAction.mutateAsync({ kind: 'route', exhibitId, request })
              }
              onDestinationFocus={focusShuttleDestination}
              onBack={() => {
                setOperationsDetail(null);
                requestAnimationFrame(() => shuttleTrigger.current?.focus());
              }}
              onClose={() => toggleHudPanel('operations')}
            />
          ) : (
            <ParkOperationsPanel
              policies={
                leaderId && (
                  <>
                    <PolicyNotice
                      quiet={!!operations.staffAdvice}
                      onOpen={() => setOperationsDetail('policies')}
                    />
                    <DesignLink level={level} onOpen={() => openDesign()} />
                  </>
                )
              }
              investment={liveInvestment?.investment}
              platformBudget={liveInvestment?.platformBudget}
              platformQuote={resources?.platformUpgrade}
              onInvestment={(advice) => {
                preparePlacement();
                if (advice.kind === 'hybrid')
                  navigate('/research/hybrids?resume=experiment', {
                    state: { investmentKey: advice.id },
                  });
                else
                  navigate(
                    '/research?' +
                      new URLSearchParams({
                        [advice.kind === 'tech' ? 'technology' : 'facility']: advice.id,
                      }),
                  );
              }}
              routine={
                <ParkRoutine buildings={buildings} herd={dinosaurs ?? []} resources={resources} />
              }
              guideMissions={!firstHybridExhibited && <ParkGuideMissions compact />}
              storyLink={level <= 3 && <FirstChapterLink stage={expeditionStage} />}
              operations={operations}
              leaderId={leaderId}
              dinosaurs={dinosaurs}
              recovery={recovery}
              recoveryBusy={recoveryAction.isPending}
              onStartRecovery={() => void recoveryAction.mutateAsync('start').catch(reportFailure)}
              onResumeNormal={() => {
                void recoveryAction
                  .mutateAsync('resume')
                  .then(() =>
                    showToast({ type: 'success', message: '일반 운영을 다시 시작했어요.' }),
                  )
                  .catch(reportFailure);
              }}
              onRecoveryAction={(action) => {
                if (action === 'dinosaur') {
                  const advice = recoveryPurchases?.find(({ kind }) => kind === 'feed');
                  if (advice) {
                    preparePlacement();
                    openModal('dinosaur_detail', { dinosaurId: advice.id });
                  } else openPanel('dinosaur_list');
                }
                if (action === 'construction') {
                  const advice = recoveryPurchases?.find(({ kind }) => kind === 'building');
                  if (advice) {
                    preparePlacement();
                    startPlacement({ type: 'building', typeId: advice.id });
                  } else toggleHudPanel('build', true);
                }
                if (action === 'exploration') {
                  const advice = recoveryPurchases?.find(({ kind }) => kind === 'dispatch');
                  preparePlacement();
                  navigate(
                    advice
                      ? `/exploration?${new URLSearchParams({
                          tab: 'drive',
                          mission: advice.id,
                          ...(advice.spotId && { spot: advice.spotId }),
                        })}`
                      : '/exploration',
                  );
                }
              }}
              onClose={() => toggleHudPanel('operations')}
              busy={savingOperation || !!parkError}
              openBusy={savingOperation || operationsQuery.isError}
              refreshNotice={refreshNotice}
              onEditFence={() => editFence()}
              onEditRoads={editRoads}
              onOpenChange={(isOpen) => {
                void setParkOpen
                  .mutateAsync(isOpen)
                  .then((state) => {
                    if (
                      state.isOpen &&
                      state.totalVisitors === 0 &&
                      state.harbor?.openingElapsedSeconds !== undefined
                    ) {
                      engine.frameFirstBoat(
                        hudPanel ? (operationsDrawer.current?.offsetWidth ?? 0) : 0,
                      );
                    }
                  })
                  .catch(reportFailure);
              }}
              onPlaceDinosaur={placeDinosaur}
              onCareDinosaur={(dinosaur) => {
                preparePlacement();
                openModal('dinosaur_detail', { dinosaurId: dinosaur.id });
              }}
              onMoveEntrance={() => {
                if (!operations.entrance) return;
                preparePlacement();
                startPlacement({ type: 'entrance', id: operations.entrance.id });
              }}
              onRecoverEntrance={
                starterReady && !operationsQuery.isFetching && !operations.entrance
                  ? () => claimStarter()
                  : undefined
              }
              onBuildPlatform={startPlatform}
              onCompletePlatform={(id) => {
                void completeBuilding.mutateAsync(id).catch(reportFailure);
              }}
              onShowBuildings={() => openPanel('building_list')}
              firstExpedition={firstExpedition.isError ? undefined : firstExpedition.data}
              onFirstParcel={
                leaderId === 'yujin' && !operations.earlyParcel
                  ? () => toggleHudPanel('parcels')
                  : undefined
              }
              onExplore={() => {
                preparePlacement();
                navigate(firstMeadowRelevant ? firstMeadowHref : '/exploration');
              }}
              onClaimHatch={(id) => {
                void claimHatch.mutateAsync(id).catch(reportFailure);
              }}
              onShowResources={openResources}
              onVault={() => manageGrowthBuilding('operation-vault')}
              onPurchaseResources={() => {
                openResources();
                setAdmissionFocus('purchase');
              }}
              firstHybridExhibited={firstHybridExhibited}
              onManageDemand={openExhibitCare}
              onManageEntrance={openAdmissionResearch}
              onManageExhibits={() => openPanel('exhibit_list')}
              onViewPlatformUpgrade={openPlatformUpgrade}
              platformExhibitName={platformExhibitName}
              onShowGrowth={() => openGrowth(currentParkGrowthStage(operations.parkLevel))}
              growthTrigger={growthTrigger}
              onShowShuttle={
                operations.shuttle &&
                (operations.parkLevel >= PARK_SHUTTLE.minimumParkLevel - 1 ||
                  operations.shuttle.ownedBusCount > 0)
                  ? () => setOperationsDetail('shuttle')
                  : undefined
              }
              shuttleTrigger={shuttleTrigger}
              onShowHarbor={operations.harbor ? () => setOperationsDetail('harbor') : undefined}
              onShowStaff={openStaff}
              onShowIceCream={
                operations.parkLevel >= ICE_CREAM_STALL_UNLOCK_LEVEL
                  ? () => openIceCream()
                  : undefined
              }
              harborTrigger={harborTrigger}
              onFirstHybrid={() => {
                preparePlacement();
                navigate(
                  firstSynthesis.data?.job?.exhibitedAt
                    ? '/exploration?tab=repeat'
                    : firstSynthesis.data?.job
                      ? '/exploration?tab=synthesis'
                      : '/exploration',
                );
              }}
            />
          )}
        </div>
      ) : null}
      {!operations && refreshNotice}
      <div
        ref={containerRef}
        role="region"
        aria-label={showingIsland ? '섬 전체 지도' : '파크 지도'}
        tabIndex={0}
        aria-describedby={
          isPlacing
            ? 'placement-help'
            : !showingIsland && operations?.isOpen
              ? 'park-map-visitors'
              : undefined
        }
        aria-busy={isPlacing && (!isPlacementReady || isSavingPlacement)}
        onKeyDown={(event) => {
          if (showingIsland && event.key === 'Escape') {
            event.preventDefault();
            returnFromIsland();
            return;
          }
          if (event.target !== event.currentTarget) return;
          if (editingHabitat) return;
          if (!showingIsland) {
            if (constructionUnlockIssue && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault();
              return;
            }
            handleMapKeyDown(event, reservesPlacement);
            return;
          }
          const camera = engine.getCameraState();
          if (event.key === '+' || event.key === '=') engine.zoomBy(1.25);
          else if (event.key === '-') engine.zoomBy(0.8);
          else if (islandPanKeys[event.key]) {
            const [x, y] = islandPanKeys[event.key];
            engine.moveCamera(camera.x + (x * 52) / camera.zoom, camera.y + (y * 52) / camera.zoom);
          } else return;
          event.preventDefault();
        }}
        data-testid="park-map"
        data-render-mode={showingIsland ? '2d' : renderMode}
        className="park-page__map absolute inset-0 overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-green-900"
      >
        {(!isReady || isPending) && (
          <div
            role="status"
            className="absolute inset-0 z-30 flex items-center justify-center bg-sky-300 text-lg font-semibold text-sky-950"
          >
            파크를 준비하고 있어요…
          </div>
        )}
        {!isPlacing && operations?.isOpen && (
          <p id="park-map-visitors" className="sr-only">
            {operations.admission?.exhibits.some(({ visitors }) => visitors !== undefined)
              ? '전시 앞에 손님이 모여요. 주황색 느낌표는 대기 줄이에요.'
              : '지도 속 방문객은 관람 연출이에요'}
          </p>
        )}
        {showMapControls && isReady && firstMeadowRelevant && !isPlacing && (
          <ParkMeadowLink engine={engine} mapRef={containerRef} />
        )}
        {level >= 25 &&
          leaderId &&
          isReady &&
          showMapControls &&
          !isPlacing &&
          !showingIsland &&
          !visiblePanel && (
            <DesignMarkers engine={engine} mapRef={containerRef} open={openDesign} />
          )}
        {isReady && entrance && entranceFrame && (
          <ParkEntrancePin
            engine={engine}
            mapRef={containerRef}
            x={entranceFrame.center.x}
            y={entranceFrame.center.y}
            onOpen={() => openModal('building_detail', { buildingId: entrance.id })}
          />
        )}
        {showMapControls && isReady && !isPlacing && resources && (
          <ParkHarvestMarkers
            engine={engine}
            mapRef={containerRef}
            buildings={buildings}
            facilities={resources.facilities}
            feed={resources.feed}
          />
        )}
        {showMapControls && isReady && !isPlacing && rides.data?.venues.length ? (
          <ParkRideMarkers
            engine={engine}
            mapRef={containerRef}
            venues={rides.data.venues}
            onOpen={openRides}
          />
        ) : null}
        {isReady && parcelData?.branch && (
          <ParkBranchMap
            engine={engine}
            mapRef={containerRef}
            data={parcelData}
            updatedAt={parcelUpdatedAt}
            buildings={buildingsQuery.data?.buildings}
            fenceLayout={operations?.fenceLayout}
            safari={safari}
            selectedId={
              showingIsland && visiblePanel === 'parcels' ? selectedIslandParcelId : undefined
            }
            overview={showingIsland}
            canOpen={!isPlacing && (showMapControls || (showingIsland && !visiblePanel))}
            onOpen={() => {
              if (!branchSite) return;
              setSelectedIslandParcelId(branchSite.parcelIds[0]);
              if (!showingIsland) openIsland();
              toggleHudPanel('parcels', true);
            }}
          />
        )}
        {showingIsland && isReady && (
          <ParkIslandOverview
            engine={engine}
            mapRef={containerRef}
            ownedTiles={ownedTiles}
            onReturn={() => returnFromIsland('home')}
            onOpenParcels={() => {
              if (!islandParcelOffers?.length && !!parcelData) closeIsland('park');
              toggleHudPanel('parcels', true);
            }}
          />
        )}
        {(showMapControls || showingIsland || editingRoads || editingHabitat) && (
          <div
            className="park-hud__plate park-hud__zoom"
            role="group"
            aria-label={showingIsland ? '섬 지도 도구' : '파크 지도 도구'}
          >
            {isReady && !showingIsland && renderMode === '2d' && (
              <button
                type="button"
                className="park-hud__models"
                aria-label="3D 다시 시도"
                title="3D 다시 시도"
                onClick={() => setRetryModels((n) => n + 1)}
              >
                3D ↻
              </button>
            )}
            <button
              type="button"
              disabled={!isReady}
              aria-label={showingIsland ? '섬 지도 확대' : '지도 확대'}
              onClick={() => engine.zoomBy(1.25)}
            >
              <ParkIcon name="plus" />
            </button>
            <button
              type="button"
              disabled={!isReady}
              aria-label={showingIsland ? '섬 지도 축소' : '지도 축소'}
              onClick={() => engine.zoomBy(0.8)}
            >
              <ParkIcon name="minus" />
            </button>
            {renderMode === '3d' && showMapControls && !isPlacing && (
              <>
                <button
                  type="button"
                  aria-label="지도 회전"
                  title="45° 회전 · 두 손가락으로 비틀거나 Shift를 누르고 좌우로 드래그"
                  onClick={() => engine.rotateCamera()}
                >
                  <ParkIcon name="turn" />
                </button>
                <button
                  type="button"
                  aria-label="시점 기울이기"
                  title="시점 기울이기 · 두 손가락으로 함께 위아래로 끌거나 Shift를 누르고 위아래로 드래그"
                  onClick={() => engine.cycleCameraTilt()}
                >
                  <ParkIcon name="tilt" />
                </button>
              </>
            )}
            <button
              ref={islandTrigger}
              type="button"
              disabled={!isReady || isPlacing || editingRoads || editingHabitat}
              aria-label={showingIsland ? '내 파크로 돌아가기' : '섬 전체 보기'}
              title={showingIsland ? '내 파크로 돌아가기' : '섬 전체 보기'}
              onClick={() => {
                if (showingIsland) returnFromIsland();
                else openIsland();
              }}
            >
              <ParkIcon name={showingIsland ? 'home' : 'fit'} />
            </button>
          </div>
        )}
        {!showingIsland && (
          <ParkPanel
            onShowStaff={operations?.staffTeams?.length ? openStaff : undefined}
            preferredTile={branchTarget ? branchSite?.gate : undefined}
            dinosaurs={dinosaurs}
            buildings={buildings}
            operations={operations}
            recovery={recovery}
            resources={resources}
            firstSynthesis={firstSynthesis.data}
            leaderId={leaderId}
            canReserveMiraProject={canReserveMiraProject}
            canChainMiraProject={
              leaderId === 'mira' && level >= PARK_LEADER_BENEFITS.miraChainLevel && miraQueueFree
            }
            onEditFence={editFence}
            onExpandHabitat={expandHabitat}
            onEditHabitat={editHabitat}
            onShowResources={openResources}
            resortBuildIssue={resortBuildIssue}
            onEditRoads={editRoads}
            onShowPlatformUpgrade={openPlatformUpgrade}
            onShowProduction={(id) => {
              openResources();
              setResourceOrigin(undefined);
              setProductionFocus(id);
            }}
            onReturnToGrowth={growthStage === 5 ? undefined : () => openGrowth(growthStage)}
          />
        )}
        {fenceTarget && (!fenceTarget.habitatId || fenceHabitat) && operations && !isPlacing && (
          <ParkFenceEditor
            engine={engine}
            bounds={{ width: parkData?.gridSizeX ?? 20, height: parkData?.gridSizeY ?? 20 }}
            buildings={buildings}
            dinosaurs={dinosaurs}
            safari={safari}
            operations={operations}
            habitat={fenceHabitat}
            onClose={closeFenceEditor}
          />
        )}
        {editingRoads && operations && !isPlacing && (
          <ParkRoadEditor
            initialAdditions={roadPreview}
            branchGate={branchSite?.gate}
            engine={engine}
            mapRef={containerRef}
            operations={operations}
            bounds={{ width: parkData?.gridSizeX ?? 20, height: parkData?.gridSizeY ?? 20 }}
            onClose={closeRoadEditor}
          />
        )}
        {expandingHabitat && operations && !isPlacing && (
          <HabitatExpansionEditor
            key={expandingHabitat.id}
            engine={engine}
            mapRef={containerRef}
            operations={operations}
            bounds={{ width: parkData?.gridSizeX ?? 20, height: parkData?.gridSizeY ?? 20 }}
            habitat={expandingHabitat}
            onClose={closeHabitatExpansion}
          />
        )}
        {enrichingHabitat && !isPlacing && (
          <HabitatEnrichmentEditor
            key={enrichingHabitat.id}
            habitatId={enrichingHabitat.id}
            engine={engine}
            mapRef={containerRef}
            onClose={closeHabitatEnrichment}
          />
        )}
        {!showingIsland && !isPlacing && sidePanel === 'resources' && (
          <ResourcePanel
            onClose={closeSidePanel}
            focusPlatformUpgrade={admissionFocus === 'platform'}
            focusPurchase={admissionFocus === 'purchase'}
            focusQuality={resourceTabFocus === 'quality'}
            focusFuel={resourceTabFocus === 'fuel'}
            scoutReturnPath={scoutReturnPath}
            originQuery={resourceOrigin}
            focusProduction={productionFocus}
            onInspectFactory={(buildingId) => {
              preparePlacement();
              selectEntity({ type: 'building', id: buildingId });
              openModal('building_detail', { buildingId });
            }}
            admissionImpact={firstHybridExhibited ? platformImpact : null}
            platformExhibitName={platformExhibitName}
            isParkOpen={!!operations?.isOpen}
            admissionPaused={operations?.goldVault?.admissionPaused}
            onPlaceBuilding={(typeId) => {
              preparePlacement();
              startPlacement({ type: 'building', typeId });
            }}
          />
        )}
      </div>
      {!relocatingFacility && !fenceTarget && !editingRoads && !editingHabitat && (
        <ParkHud
          leaderId={rides.data?.leaderId}
          level={level}
          expPercent={expPercent}
          isOpen={operations?.isOpen}
          operationAlerts={
            operations
              ? Number(
                  !operations.canOpen ||
                    (!operations.isOpen && !operations.firstVisitorsGoal.rewarded) ||
                    (operations.isOpen && !!operations.roadSuggestion) ||
                    !!dataError,
                ) +
                Number(
                  operations.canOpen &&
                    operations.isOpen &&
                    !!operations.goldVault?.admissionPaused,
                ) +
                Number(
                  operations.canOpen && (recovery?.status === 'available' || !!recovery?.canResume),
                )
              : 0
          }
          gold={operations?.gold ?? resources?.gold ?? currency?.gold}
          goldCapacity={operations?.goldVault?.capacity}
          inventory={resources?.inventory}
          builders={{ available: Math.max(0, builderTotal - busyCount), total: builderTotal }}
          panel={visiblePanel}
          isPlacing={isPlacing}
          onPanel={toggleHudPanel}
          onResources={openResources}
        />
      )}
      {visiblePanel === 'leader' && (
        <section
          className="park-world__drawer park-world__drawer--leader park-hud__plate"
          aria-label="파크 리더 정보"
        >
          <h2>{leader ? leader.name : '파크 리더'}</h2>
          <button
            type="button"
            className="park-world__close"
            aria-label="파크 리더 닫기"
            onClick={() => toggleHudPanel('leader')}
          >
            <ParkIcon name="close" />
          </button>
          {leader ? (
            <div className="park-leader-profile">
              <DesignLink level={level} onOpen={() => openDesign()} />
              <p>
                <strong>{leader.role}</strong> · {leader.description}
              </p>
              <div className="park-hud__quick-items">
                {leaderId === 'alex' && (
                  <button type="button" onClick={() => openPanel('dinosaur_list')}>
                    내 공룡
                  </button>
                )}
                {leaderId === 'mira' && (
                  <button type="button" onClick={() => toggleHudPanel('build')}>
                    건설
                  </button>
                )}
                {leaderId === 'leo' && <Link to="/exploration">탐험</Link>}
                {leaderId === 'ines' && <Link to="/research">연구</Link>}
                {leaderId === 'yujin' && (
                  <button type="button" onClick={() => toggleHudPanel('parcels')}>
                    부지 확장
                  </button>
                )}
                {leaderId === 'sora' && (
                  <button type="button" onClick={() => toggleHudPanel('operations')}>
                    입장 진단
                  </button>
                )}
                {leaderId === 'nadia' && (
                  <button type="button" onClick={openResources}>
                    자원 시설
                  </button>
                )}
                {leaderId === 'mateo' && (
                  <button type="button" onClick={() => openRides()}>
                    체험관
                  </button>
                )}
              </div>
            </div>
          ) : rides.isError ? (
            <p role="alert">
              리더 정보를 불러오지 못했어요.{' '}
              <button type="button" onClick={() => void rides.refetch()}>
                다시 불러오기
              </button>
            </p>
          ) : (
            <p role="status">리더 정보를 확인하고 있어요…</p>
          )}
        </section>
      )}
      {(visiblePanel === 'build' || visiblePanel === 'menu') && (
        <section
          className="park-world__drawer park-world__drawer--quick park-hud__plate"
          aria-label={visiblePanel === 'build' ? '건설 메뉴' : '파크 메뉴'}
        >
          <h2>{visiblePanel === 'build' ? '건설' : '파크 메뉴'}</h2>
          <button
            type="button"
            className="park-world__close"
            aria-label="파크 메뉴 닫기"
            onClick={() => toggleHudPanel(visiblePanel)}
          >
            <ParkIcon name="close" />
          </button>
          <div className="park-hud__quick-items">
            {visiblePanel === 'build' ? (
              <>
                <FirstPlatformAction
                  operations={operations}
                  onShowOperations={() => toggleHudPanel('operations')}
                  onBuild={startPlatform}
                />
                <button type="button" disabled={!operations} onClick={editRoads}>
                  도로
                </button>
                <button type="button" onClick={() => toggleHudPanel('parcels')}>
                  부지 확장
                </button>
                {firstHybridExhibited && (
                  <button type="button" onClick={() => openPanel('exhibit_list')}>
                    서식지 건설
                  </button>
                )}
                <button type="button" onClick={openResources}>
                  자원 시설
                </button>
                {rides.data?.leaderId === 'mateo' && (
                  <button type="button" onClick={() => openRides()}>
                    체험관
                  </button>
                )}
                <button type="button" onClick={() => openPanel('building_list')}>
                  시설·장식
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={() => openPanel('dinosaur_list')}>
                  내 공룡
                </button>
                {rides.data?.leaderId === 'mateo' && (
                  <button type="button" onClick={() => openRides()}>
                    체험관
                  </button>
                )}
                <Link to="/park/safari">사파리 관리</Link>
                <Link to="/story">스토리</Link>
                <Link to="/shop">상점</Link>
                <Link to="/">홈</Link>
                <button type="button" aria-pressed={showGrid} onClick={toggleGrid}>
                  격자
                </button>
              </>
            )}
          </div>
        </section>
      )}
      {visiblePanel === 'parcels' && (
        <ParkParcelsPanel
          engine={engine}
          isMapReady={isReady}
          firstParcel={firstParcelLand}
          hasFirstParcelHabitat={hasFirstParcelHabitat}
          selectedIslandParcelId={selectedIslandParcelId}
          onSelectIslandParcel={(id) => {
            setSelectedIslandParcelId(id);
            if (!showingIsland) openIsland();
          }}
          onBranchNavigate={(action) => {
            if (!branchSite) return;
            if (action === 'paths') editRoads();
            else {
              preparePlacement();
              cancelPlacement();
              if (action === 'build' || action === 'dinosaurs') {
                setBranchTarget(true);
                openPanel(action === 'build' ? 'building_list' : 'dinosaur_list');
              }
            }
            const plot = getIslandParcel(branchSite.parcelIds[0]);
            const focus = plot?.center ?? branchSite.gate;
            engine.focusTile(focus.x, focus.y);
          }}
          onBuildHabitat={placeFirstParcelHabitat}
          onConnectRoad={openFirstParcelRoads}
          onClose={() => {
            setSelectedIslandParcelId(undefined);
            toggleHudPanel('parcels');
          }}
        />
      )}
      {visiblePanel === 'rides' && (
        <ParkRidesPanel
          data={rides.data}
          error={rides.error?.message}
          buildingId={rideBuildingFocus}
          builderAvailable={busyCount < builderTotal}
          onClose={() => {
            setRideBuildingFocus(undefined);
            toggleHudPanel('rides');
          }}
          onRetry={() => void rides.refetch()}
          onInspect={setRideBuildingFocus}
          onBuild={startRide}
        />
      )}
      {!isPlacing &&
        sidePanel === 'growth' &&
        (level === 50 && !historyOnly ? (
          <ParkProjectsPanel
            resources={openResources}
            close={closeGrowth}
            history={() => {
              setGrowthStage(49);
              setHistoryOnly(true);
            }}
            operations={() => {
              closeSidePanel();
              setHudPanel('operations');
            }}
            animal={(dinosaurId) => {
              preparePlacement();
              openModal('dinosaur_detail', { dinosaurId });
            }}
            habitat={(buildingId) => {
              preparePlacement();
              openModal('building_detail', { buildingId });
            }}
          />
        ) : isMidgameGrowthStage(growthStage) ? (
          <ParkMidgameGrowthPanel
            onDesign={(n) => openDesign(undefined, n)}
            guideMissions={
              <>
                {level === 50 && (
                  <button className="park-growth__link" onClick={() => setHistoryOnly(false)}>
                    재건 목표로
                  </button>
                )}
                <ParkGuideMissions stage={growthStage} />
              </>
            }
            key={growthStage}
            stage={growthStage}
            onStageChange={selectGrowthStage}
            onClose={closeGrowth}
            onManageBuilding={manageGrowthBuilding}
            onCareDinosaur={(dinosaurId) => {
              preparePlacement();
              openModal('dinosaur_detail', { dinosaurId });
            }}
            onManageHabitat={(buildingId) => {
              preparePlacement();
              openModal('building_detail', { buildingId });
            }}
            onShowConstruction={() => openPanel('building_list')}
            onShowOperations={() => toggleHudPanel('operations')}
          />
        ) : (
          <ParkGrowthPanel
            guideMissions={
              <>
                {level === 50 && (
                  <button className="park-growth__link" onClick={() => setHistoryOnly(false)}>
                    재건 목표로
                  </button>
                )}
                <ParkGuideMissions stage={growthStage} />
              </>
            }
            key={growthStage}
            isParkOpen={!!operations?.isOpen}
            canRepeatSynthesis={firstHybridExhibited}
            stage={growthStage}
            onStageChange={selectGrowthStage}
            focusEntranceResearch={growthStage === 5 && admissionFocus === 'research'}
            onClose={closeGrowth}
            onShowFacilities={openGrowthFacility}
            onShowExhibits={() => openPanel('exhibit_list')}
            onShowResources={openResources}
            onPrepareLab={() => {
              if (buildings.some((building) => building.typeId === FIRST_HYBRID_LAB_ID)) {
                openPanel('building_list');
              } else {
                preparePlacement();
                startPlacement({ type: 'building', typeId: FIRST_HYBRID_LAB_ID });
              }
            }}
          />
        ))}
    </div>
  );
}
