/**
 * TanStack Query 쿼리/뮤테이션 정의
 * 타입은 @dino-park/shared에서 import
 */
import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, tokenManager } from '../client';
import { useAuthStore } from '@/stores/useAuthStore';
import type { SeasonPass } from '@/features/season/stores/useSeasonStore';
import { cancelResourceReads, resourcesQueryKey } from './resources';

// ========================================
// Shared Types Import
// ========================================
import { FIRST_EXPEDITION } from '@dino-park/game-data';
import type {
  // Auth
  LoginResponse,
  ProfileResponse,
  TossLoginRequest,
  // User
  UserResponse,
  UserStatsResponse,
  // Park
  ParkResponse,
  ParkSummaryResponse,
  ParkRevenueResponse,
  ParkOperationsResponse,
  SafariTile,
  EditParkFenceRequest,
  MoveParkEntranceRequest,
  BuyShuttleBusRequest,
  SetShuttleRouteRequest,
  StarterParkResponse,
  // Dinosaur
  DinosaurResponse,
  DinosaurListResponse,
  DinosaurCodexResponse,
  CreateDinosaurRequest,
  UpdateDinosaurRequest,
  PlaceDinosaurRequest,
  ExhibitPlacementEstimate,
  FeedDinosaurResponse,
  InteractDinosaurResponse,
  // Building
  BuildingResponse,
  BuildingListResponse,
  CreateBuildingRequest,
  AssignGreatFigureRequest,
  // Economy
  CurrencyResponse,
  ResourcesResponse,
  TransactionListResponse,
  OfflineRevenueResponse,
  // Exploration
  ExplorationResponse,
  ExplorationListResponse,
  ClaimExplorationResponse,
  FirstExpeditionStateResponse,
  // Hatching
  HatchingQueueResponse,
  // Great Figures
  GreatFigureResponse,
  GreatFigureListResponse,
  AvailableGreatFiguresResponse,
  RecruitGreatFigureRequest,
  RecruitGreatFigureResponse,
  GreatFigureAllocationRequest,
  GreatFigurePointsResponse,
  ThemedExhibitionResponse,
  // Story
  PersonalStoriesResponse,
  StoryChapter,
  StoryScene,
  StoryReward,
} from '@dino-park/shared';

// ========================================
// Query Keys
// ========================================
export const queryKeys = {
  // Auth
  auth: ['auth'] as const,
  authProfile: () => [...queryKeys.auth, 'profile'] as const,

  // User
  user: ['user'] as const,
  userMe: () => [...queryKeys.user, 'me'] as const,
  userStats: () => [...queryKeys.user, 'stats'] as const,

  // Park
  park: ['park'] as const,
  parkMe: () => [...queryKeys.park, 'me'] as const,
  parkSummary: () => [...queryKeys.park, 'summary'] as const,
  parkRevenue: () => [...queryKeys.park, 'revenue'] as const,
  parkOperations: () => [...queryKeys.park, 'operations'] as const,
  parkGuide: () => [...queryKeys.park, 'growth', 'guide'] as const,
  parkRecovery: () => [...queryKeys.park, 'recovery'] as const,
  themedExhibition: () => [...queryKeys.park, 'themed-exhibition'] as const,
  exhibitPlacementPreviews: ['exhibit-placement-preview'] as const,

  // Dinosaurs
  dinosaurs: ['dinosaurs'] as const,
  dinosaurList: () => [...queryKeys.dinosaurs, 'list'] as const,
  dinosaurCodex: () => [...queryKeys.dinosaurs, 'codex'] as const,
  dinosaurDetail: (id: string) => [...queryKeys.dinosaurs, id] as const,

  // Buildings
  buildings: ['buildings'] as const,
  buildingList: () => [...queryKeys.buildings, 'list'] as const,
  buildingDetail: (id: string) => [...queryKeys.buildings, id] as const,

  // Great Figures
  greatFigures: ['greatFigures'] as const,
  greatFigureList: () => [...queryKeys.greatFigures, 'list'] as const,
  greatFigureCatalogue: () => [...queryKeys.greatFigures, 'available'] as const,
  greatFigurePoints: () => [...queryKeys.greatFigures, 'points'] as const,

  // Economy
  economy: ['economy'] as const,
  currency: () => [...queryKeys.economy, 'currency'] as const,
  transactions: (page?: number) => [...queryKeys.economy, 'transactions', page] as const,

  // Exploration
  explorations: ['explorations'] as const,
  explorationList: () => [...queryKeys.explorations, 'list'] as const,
  firstExpedition: () => [...queryKeys.explorations, 'first'] as const,
  scoutExpedition: () => [...queryKeys.explorations, 'scouts'] as const,
  research: ['research'] as const,
  firstSynthesis: () => ['milestoneSynthesis'] as const,
  repeatSynthesis: () => [...queryKeys.firstSynthesis(), 'repeat'] as const,
  repeatSynthesisRecipe: (recipeId: string) => [...queryKeys.repeatSynthesis(), recipeId] as const,

  // Hatching
  hatching: ['hatching'] as const,
  hatchingQueue: () => [...queryKeys.hatching, 'queue'] as const,

  // Story
  stories: ['stories'] as const,
  personalStories: () => [...queryKeys.stories, 'personal'] as const,

  // Shop
  shop: ['shop'] as const,
  shopProducts: () => [...queryKeys.shop, 'products'] as const,
  shopDiamondPacks: () => [...queryKeys.shop, 'diamond-packs'] as const,
  shopSpecialPackages: () => [...queryKeys.shop, 'special-packages'] as const,
  shopDaily: () => [...queryKeys.shop, 'daily'] as const,
  shopGold: () => [...queryKeys.shop, 'gold'] as const,

  // Season
  season: ['season'] as const,
  seasonCurrent: () => [...queryKeys.season, 'current'] as const,
  seasonPass: () => [...queryKeys.season, 'pass'] as const,
  seasonChapters: () => [...queryKeys.season, 'chapters'] as const,
  seasonEvents: () => [...queryKeys.season, 'events'] as const,

  // Social
  social: ['social'] as const,
  socialFriends: () => [...queryKeys.social, 'friends'] as const,
  socialRequests: () => [...queryKeys.social, 'requests'] as const,
  socialGifts: () => [...queryKeys.social, 'gifts'] as const,
  socialGuestbook: () => [...queryKeys.social, 'guestbook'] as const,
};

// ========================================
// Auth Queries & Mutations
// ========================================

export function useLogin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: TossLoginRequest) => {
      const response = await api.post<LoginResponse>('/auth/toss/login', data);
      tokenManager.setTokens(response.accessToken, response.refreshToken);
      return response;
    },
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: queryKeys.dinosaurs });
      queryClient.invalidateQueries({ queryKey: queryKeys.auth });
      queryClient.invalidateQueries({ queryKey: queryKeys.user });
      queryClient.invalidateQueries({ queryKey: queryKeys.park });
      queryClient.invalidateQueries({ queryKey: queryKeys.economy });
    },
  });
}

export function useProfile() {
  return useQuery({
    queryKey: queryKeys.authProfile(),
    queryFn: () => api.get<ProfileResponse>('/auth/profile'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      tokenManager.clearTokens();
    },
    onSuccess: () => {
      queryClient.clear();
    },
  });
}

// ========================================
// User Queries & Mutations
// ========================================

export function useUserMe() {
  return useQuery({
    queryKey: queryKeys.userMe(),
    queryFn: () => api.get<UserResponse>('/users/me'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useUserStats() {
  return useQuery({
    queryKey: queryKeys.userStats(),
    queryFn: () => api.get<UserStatsResponse>('/users/me/stats'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useUpdateNickname() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (nickname: string) => api.patch<UserResponse>('/users/me/nickname', { nickname }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.user });
    },
  });
}

export function useUpdateTutorial() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (step: number) =>
      api.patch<UserResponse>('/users/me/tutorial', { tutorialStep: step }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.userMe() });
    },
  });
}

// ========================================
// Park Queries & Mutations
// ========================================

export function useParkMe() {
  return useQuery({
    queryKey: queryKeys.parkMe(),
    queryFn: () => api.get<ParkResponse>('/parks/me'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useParkSummary() {
  return useQuery({
    queryKey: queryKeys.parkSummary(),
    queryFn: () => api.get<ParkSummaryResponse>('/parks/me/summary'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useParkRevenue() {
  return useQuery({
    queryKey: queryKeys.parkRevenue(),
    queryFn: () => api.get<ParkRevenueResponse>('/parks/me/revenue'),
    enabled: tokenManager.isAuthenticated(),
    refetchInterval: 60000, // 1분마다 갱신
  });
}

/** Server settlement is the only source of admission income and the gold balance. */
function syncParkOperations(queryClient: QueryClient, operations: ParkOperationsResponse) {
  const previous = queryClient.getQueryData<ParkOperationsResponse>(queryKeys.parkOperations());
  queryClient.setQueryData<CurrencyResponse>(queryKeys.currency(), (currency) =>
    currency ? { ...currency, gold: operations.gold } : currency,
  );
  const park = queryClient.getQueryData<ParkResponse>(queryKeys.parkMe());
  if (park && park.level !== operations.parkLevel) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.parkMe() });
    void queryClient.invalidateQueries({ queryKey: resourcesQueryKey });
  }
  if (
    previous?.viewingPlatform?.status !== operations.viewingPlatform?.status ||
    previous?.viewingPlatform?.level !== operations.viewingPlatform?.level
  ) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.buildings });
    void queryClient.invalidateQueries({ queryKey: queryKeys.firstExpedition() });
  }
  if (previous?.harbor && previous.harbor.level !== operations.harbor?.level) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.exhibitPlacementPreviews });
  }
  return operations;
}

function useDocumentVisible() {
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return visible;
}

export function useParkOperations() {
  const queryClient = useQueryClient();
  const visible = useDocumentVisible();
  return useQuery({
    queryKey: queryKeys.parkOperations(),
    queryFn: async ({ signal }) =>
      syncParkOperations(
        queryClient,
        await api.get<ParkOperationsResponse>('/parks/me/operations', { signal }),
      ),
    enabled: tokenManager.isAuthenticated() && visible,
    refetchInterval: ({ state }) => {
      const traffic = state.data?.harbor?.traffic;
      if (
        state.error ||
        !state.data?.isOpen ||
        state.data.goldVault?.admissionPaused ||
        traffic?.nextTicketAt == null
      )
        return 5000;
      // Both timestamps come from the server. A ticket only counts on the next confirmed read.
      return Math.max(1000, Math.min(5000, traffic.nextTicketAt - traffic.at));
    },
    refetchIntervalInBackground: false,
    staleTime: 1000,
  });
}

export function useSetParkOpen() {
  const queryClient = useQueryClient();
  return useMutation({
    // A delayed pre-mutation heartbeat must not replace the confirmed new state.
    onMutate: () => queryClient.cancelQueries({ queryKey: queryKeys.parkOperations() }),
    mutationFn: (isOpen: boolean) =>
      api.patch<ParkOperationsResponse>('/parks/me/open', { isOpen }),
    onSuccess: (operations) => {
      syncParkOperations(queryClient, operations);
      queryClient.setQueryData(queryKeys.parkOperations(), operations);
      void queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
    },
  });
}

export function useUpgradeParkHarbor() {
  const queryClient = useQueryClient();
  return useMutation({
    onMutate: () => cancelResourceReads(queryClient),
    mutationFn: (targetLevel: 2 | 3) =>
      api.post<ParkOperationsResponse>('/parks/me/harbor/upgrade', { targetLevel }),
    onSuccess: (operations) => {
      syncParkOperations(queryClient, operations);
      queryClient.setQueryData(queryKeys.parkOperations(), operations);
      void queryClient.invalidateQueries({ queryKey: resourcesQueryKey });
      void queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
    },
  });
}

export function useEditParkFence() {
  const queryClient = useQueryClient();
  return useMutation({
    onMutate: () => queryClient.cancelQueries({ queryKey: queryKeys.parkOperations() }),
    mutationFn: (request: EditParkFenceRequest) =>
      api.patch<ParkOperationsResponse>('/parks/me/fences', request),
    onSuccess: (operations) => {
      syncParkOperations(queryClient, operations);
      queryClient.setQueryData(queryKeys.parkOperations(), operations);
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.park, 'safari'] });
    },
  });
}

export function useEditParkRoads() {
  const client = useQueryClient();
  const operationsKey = queryKeys.parkOperations();
  return useMutation({
    onMutate: () => client.cancelQueries({ queryKey: operationsKey }),
    mutationFn: (edits: { add: SafariTile[]; remove: SafariTile[] }) =>
      api.patch<ParkOperationsResponse>('/parks/me/roads', edits),
    onSuccess: async (operations) => {
      await client.cancelQueries({ queryKey: operationsKey });
      syncParkOperations(client, operations);
      client.setQueryData(operationsKey, operations);
      void client.invalidateQueries({ queryKey: [...queryKeys.park, 'safari'] });
      void client.invalidateQueries({ queryKey: queryKeys.exhibitPlacementPreviews });
    },
  });
}

type ShuttleAction =
  | { kind: 'buy'; request: BuyShuttleBusRequest }
  | { kind: 'route'; exhibitId: string; request: SetShuttleRouteRequest };

export function useParkShuttleAction() {
  const queryClient = useQueryClient();
  return useMutation({
    onMutate: () => cancelResourceReads(queryClient),
    mutationFn: (action: ShuttleAction) =>
      action.kind === 'buy'
        ? api.post<ParkOperationsResponse>('/parks/me/shuttle/vehicles', action.request)
        : api.put<ParkOperationsResponse>(
            `/parks/me/shuttle/routes/${encodeURIComponent(action.exhibitId)}`,
            action.request,
          ),
    onSuccess: async (operations, action) => {
      await cancelResourceReads(queryClient);
      syncParkOperations(queryClient, operations);
      queryClient.setQueryData(queryKeys.parkOperations(), operations);
      queryClient.setQueryData<ResourcesResponse>(resourcesQueryKey, (resources) =>
        resources ? { ...resources, gold: operations.gold } : resources,
      );
      if (action.kind === 'buy')
        void queryClient.invalidateQueries({ queryKey: queryKeys.economy });
    },
  });
}

export function useMoveParkEntrance() {
  const queryClient = useQueryClient();
  return useMutation({
    // A delayed pre-mutation heartbeat must not replace the confirmed new state.
    onMutate: () => queryClient.cancelQueries({ queryKey: queryKeys.parkOperations() }),
    mutationFn: (position: MoveParkEntranceRequest) =>
      api.patch<ParkOperationsResponse>('/parks/me/entrance', position),
    onSuccess: (operations) => {
      syncParkOperations(queryClient, operations);
      queryClient.setQueryData(queryKeys.parkOperations(), operations);
      void queryClient.invalidateQueries({ queryKey: queryKeys.buildings });
    },
  });
}

export function useUpdateParkName() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (name: string) => api.patch<ParkResponse>('/parks/me/name', { name }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.park });
    },
  });
}

// ========================================
// Dinosaur Queries & Mutations
// ========================================

export function useDinosaurs() {
  return useQuery({
    queryKey: queryKeys.dinosaurList(),
    queryFn: () => api.get<DinosaurListResponse>('/dinosaurs'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useDinosaurCodex() {
  const userId = useAuthStore((state) => state.user?.id);
  return useQuery({
    queryKey: [...queryKeys.dinosaurCodex(), userId],
    queryFn: () => api.get<DinosaurCodexResponse>('/dinosaurs/codex'),
    enabled: tokenManager.isAuthenticated() && !!userId,
  });
}

export function useClaimStarterPark() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<StarterParkResponse>('/parks/me/starter'),
    onSuccess: async () => {
      // An initial list read may still be in flight with an empty park snapshot.
      // Cancel it before refetching, including idempotent StrictMode claims.
      await Promise.all([
        queryClient.cancelQueries({ queryKey: queryKeys.dinosaurs }),
        queryClient.cancelQueries({ queryKey: queryKeys.buildings }),
      ]);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.dinosaurs }),
        queryClient.invalidateQueries({ queryKey: queryKeys.buildings }),
        queryClient.invalidateQueries({ queryKey: queryKeys.park }),
      ]);
    },
  });
}

function syncDinosaurPlacement(client: QueryClient, dinosaur: DinosaurResponse) {
  client.setQueryData(queryKeys.dinosaurDetail(dinosaur.id), dinosaur);
  client.setQueryData<DinosaurListResponse>(queryKeys.dinosaurList(), (current) =>
    current
      ? {
          ...current,
          dinosaurs: current.dinosaurs.map((item) => (item.id === dinosaur.id ? dinosaur : item)),
        }
      : current,
  );
}

export function useDinosaurPlacementPreview(
  dinosaurId: string | undefined,
  tile: { x: number; y: number },
  enabled: boolean,
) {
  const parkId = useAuthStore((state) => state.park?.id);
  return useQuery({
    queryKey: [...queryKeys.exhibitPlacementPreviews, parkId, dinosaurId, tile.x, tile.y],
    queryFn: ({ signal }) => {
      const query = new URLSearchParams({
        positionX: String(tile.x),
        positionY: String(tile.y),
      });
      return api.get<ExhibitPlacementEstimate>(
        `/dinosaurs/${dinosaurId}/placement-preview?${query}`,
        { signal },
      );
    },
    enabled: enabled && !!parkId && !!dinosaurId,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export function usePlaceDinosaur() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...position }: PlaceDinosaurRequest & { id: string }) =>
      api.post<DinosaurResponse>(`/dinosaurs/${id}/place`, position),
    onSuccess: (dinosaur) => {
      syncDinosaurPlacement(queryClient, dinosaur);
      if (dinosaur.speciesId === FIRST_EXPEDITION.speciesId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.firstExpedition() });
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.dinosaurList() });
      queryClient.invalidateQueries({ queryKey: queryKeys.park });
      void queryClient.invalidateQueries({ queryKey: queryKeys.firstSynthesis() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.exhibitPlacementPreviews });
    },
  });
}

export function useRemoveDinosaurFromPark() {
  const queryClient = useQueryClient();
  const affectedKeys = [
    queryKeys.dinosaurs,
    queryKeys.park,
    queryKeys.firstSynthesis(),
    queryKeys.exhibitPlacementPreviews,
  ];
  return useMutation({
    mutationFn: (id: string) => api.post<DinosaurResponse>(`/dinosaurs/${id}/remove`),
    onMutate: () =>
      Promise.all(affectedKeys.map((queryKey) => queryClient.cancelQueries({ queryKey }))),
    onSuccess: (dinosaur) => {
      syncDinosaurPlacement(queryClient, dinosaur);
      for (const queryKey of [...affectedKeys, queryKeys.currency()]) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
  });
}

export function useDinosaur(id: string) {
  return useQuery({
    queryKey: queryKeys.dinosaurDetail(id),
    queryFn: () => api.get<DinosaurResponse>(`/dinosaurs/${id}`),
    enabled: tokenManager.isAuthenticated() && !!id,
  });
}

export function useCreateDinosaur() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: CreateDinosaurRequest) => api.post<DinosaurResponse>('/dinosaurs', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.dinosaurs });
      queryClient.invalidateQueries({ queryKey: queryKeys.parkSummary() });
    },
  });
}

export function useUpdateDinosaur() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, ...data }: { id: string } & UpdateDinosaurRequest) =>
      api.patch<DinosaurResponse>(`/dinosaurs/${id}`, data),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.dinosaurDetail(variables.id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.dinosaurList() });
    },
  });
}

export function useFeedDinosaur() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (target: string | { id: string; stockOnly: true }) =>
      typeof target === 'string'
        ? api.post<FeedDinosaurResponse>(`/dinosaurs/${target}/feed`)
        : api.post<FeedDinosaurResponse>(`/dinosaurs/${target.id}/feed`, { stockOnly: true }),
    onMutate: () => cancelResourceReads(queryClient),
    onError: () => {
      // A keeper may have used the displayed stock while the panel was open.
      queryClient.invalidateQueries({ queryKey: resourcesQueryKey });
      queryClient.invalidateQueries({ queryKey: queryKeys.dinosaurList() });
    },
    onSuccess: (dinosaur) => {
      const { id } = dinosaur;
      queryClient.setQueryData<DinosaurListResponse>(queryKeys.dinosaurList(), (current) =>
        current
          ? {
              ...current,
              dinosaurs: current.dinosaurs.map((item) => (item.id === id ? dinosaur : item)),
            }
          : current,
      );
      queryClient.invalidateQueries({ queryKey: queryKeys.dinosaurDetail(id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.dinosaurList() });
      queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
      queryClient.invalidateQueries({ queryKey: queryKeys.parkOperations() });
      queryClient.invalidateQueries({ queryKey: queryKeys.parkRecovery() });
      queryClient.invalidateQueries({ queryKey: resourcesQueryKey });
    },
  });
}

export function useInteractDinosaur() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api.post<InteractDinosaurResponse>(`/dinosaurs/${id}/interact`),
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.dinosaurDetail(id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.dinosaurList() });
      queryClient.invalidateQueries({ queryKey: queryKeys.parkOperations() });
    },
  });
}

export function useDeleteDinosaur() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api.delete(`/dinosaurs/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.dinosaurs });
      queryClient.invalidateQueries({ queryKey: queryKeys.parkSummary() });
    },
  });
}

// ========================================
// Building Queries & Mutations
// ========================================

export function useBuildings() {
  return useQuery({
    queryKey: queryKeys.buildingList(),
    queryFn: () => api.get<BuildingListResponse>('/buildings'),
    enabled: tokenManager.isAuthenticated(),
    refetchInterval: (query) =>
      query.state.data?.buildings.some(({ status }) =>
        ['CONSTRUCTING', 'UPGRADING'].includes(status.toUpperCase()),
      )
        ? 5000
        : false,
  });
}

export function useBuilding(id: string) {
  return useQuery({
    queryKey: queryKeys.buildingDetail(id),
    queryFn: () => api.get<BuildingResponse>(`/buildings/${id}`),
    enabled: tokenManager.isAuthenticated() && !!id,
  });
}

export function useCreateBuilding() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: CreateBuildingRequest) => api.post<BuildingResponse>('/buildings', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.buildings });
      queryClient.invalidateQueries({ queryKey: queryKeys.park });
      queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
      queryClient.invalidateQueries({ queryKey: queryKeys.research });
      queryClient.invalidateQueries({ queryKey: resourcesQueryKey });
    },
  });
}

export function useMoveBuilding() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...position
    }: {
      id: string;
      positionX: number;
      positionY: number;
      isMirrored?: boolean;
    }) => api.patch<BuildingResponse>(`/buildings/${id}/position`, position),
    onMutate: () => client.cancelQueries({ queryKey: queryKeys.parkOperations() }),
    onSuccess: async (_, { id }) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.buildingDetail(id) }),
        client.invalidateQueries({ queryKey: queryKeys.buildings }),
        client.invalidateQueries({ queryKey: queryKeys.park }),
        client.invalidateQueries({ queryKey: resourcesQueryKey }),
      ]);
    },
  });
}

export function useCompleteBuilding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<{ completed: boolean; building: BuildingResponse }>(`/buildings/${id}/complete`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.buildings });
      void queryClient.invalidateQueries({ queryKey: queryKeys.park });
      void queryClient.invalidateQueries({ queryKey: resourcesQueryKey });
      void queryClient.invalidateQueries({ queryKey: queryKeys.research });
    },
  });
}

export function useUpgradeBuilding() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (
      upgrade:
        | string
        | {
            id: string;
            targetLevel: number;
            reserve?: boolean;
            research?: import('@dino-park/shared').TechnologyPrerequisite;
          },
    ) =>
      typeof upgrade === 'string'
        ? api.post<BuildingResponse>(`/buildings/${upgrade}/upgrade`)
        : api.post<BuildingResponse>(`/buildings/${upgrade.id}/upgrade`, {
            targetLevel: upgrade.targetLevel,
            ...(upgrade.reserve && { reserve: true }),
            ...(upgrade.research && { research: upgrade.research }),
          }),
    onMutate: () => cancelResourceReads(queryClient),
    onSuccess: async (building) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.buildingDetail(building.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.buildingList() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.park }),
        queryClient.invalidateQueries({ queryKey: resourcesQueryKey }),
        queryClient.invalidateQueries({ queryKey: queryKeys.currency() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.research }),
      ]);
    },
  });
}

function useRefreshFigureSupport() {
  const client = useQueryClient();
  return () =>
    Promise.all(
      [
        queryKeys.greatFigures,
        queryKeys.currency(),
        queryKeys.park,
        queryKeys.buildings,
        queryKeys.research,
        queryKeys.explorations,
      ].map((queryKey) => client.invalidateQueries({ queryKey })),
    );
}

export function useAssignGreatFigure() {
  const refresh = useRefreshFigureSupport();

  return useMutation({
    mutationFn: ({
      buildingId,
      greatFigureId,
    }: { buildingId: string } & AssignGreatFigureRequest) =>
      api.post<BuildingResponse>(`/buildings/${buildingId}/assign-figure`, { greatFigureId }),
    onSuccess: refresh,
  });
}

export function useUnassignGreatFigure() {
  const refresh = useRefreshFigureSupport();

  return useMutation({
    mutationFn: (buildingId: string) => api.post(`/buildings/${buildingId}/unassign-figure`),
    onSuccess: refresh,
  });
}

export function useDeleteBuilding() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api.delete(`/buildings/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.buildings });
      queryClient.invalidateQueries({ queryKey: queryKeys.parkSummary() });
    },
  });
}

// ========================================
// Economy Queries & Mutations
// ========================================

export function useCurrency() {
  return useQuery({
    queryKey: queryKeys.currency(),
    queryFn: () => api.get<CurrencyResponse>('/economy/currency'),
    enabled: tokenManager.isAuthenticated(),
    refetchInterval: 60000,
  });
}

export function useTransactions(page = 1, limit = 20) {
  return useQuery({
    queryKey: queryKeys.transactions(page),
    queryFn: () =>
      api.get<TransactionListResponse>(`/economy/transactions?page=${page}&limit=${limit}`),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useCollectOfflineRevenue() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => api.post<OfflineRevenueResponse>('/economy/offline-revenue'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
      queryClient.invalidateQueries({ queryKey: queryKeys.transactions() });
    },
  });
}

// ========================================
// Exploration Queries & Mutations
// ========================================

export function useExplorations() {
  const visible = useDocumentVisible();
  return useQuery({
    queryKey: queryKeys.explorationList(),
    queryFn: async () => {
      const result = await api.get<ExplorationListResponse | ExplorationResponse[]>(
        '/explorations',
      );
      return Array.isArray(result) ? { explorations: result } : result;
    },
    enabled: tokenManager.isAuthenticated() && visible,
    refetchInterval: 10000,
    refetchIntervalInBackground: false,
  });
}

export function useClaimExploration() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api.post<ClaimExplorationResponse>(`/explorations/${id}/claim`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.explorations });
      queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
      queryClient.invalidateQueries({ queryKey: queryKeys.hatching });
    },
  });
}

// The first expedition owns its mission, egg and tutorial state on the server.
function syncFirstExpedition(queryClient: QueryClient, state: FirstExpeditionStateResponse) {
  queryClient.setQueryData<CurrencyResponse>(queryKeys.currency(), (currency) =>
    currency ? { ...currency, gold: state.gold } : currency,
  );
  return state;
}

export function useFirstExpedition() {
  const queryClient = useQueryClient();
  const visible = useDocumentVisible();
  return useQuery({
    queryKey: queryKeys.firstExpedition(),
    queryFn: async ({ signal }) =>
      syncFirstExpedition(
        queryClient,
        await api.get<FirstExpeditionStateResponse>('/explorations/first', { signal }),
      ),
    enabled: tokenManager.isAuthenticated() && visible,
    refetchInterval: ({ state }) => {
      const stage = state.data?.stage;
      if (stage === 'hatching') return 1000;
      // The platform transition above refreshes the locked mission immediately.
      return stage === 'locked' || stage === 'complete' ? 30_000 : 5000;
    },
    refetchIntervalInBackground: false,
    staleTime: 1000,
  });
}

function useFirstExpeditionMutation<T>(
  request: (variables: T) => Promise<FirstExpeditionStateResponse>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onMutate: async () => {
      // A pre-action read must not overwrite a claimed egg or its balance.
      await Promise.all([
        queryClient.cancelQueries({ queryKey: queryKeys.firstExpedition() }),
        queryClient.cancelQueries({ queryKey: resourcesQueryKey }),
        queryClient.cancelQueries({ queryKey: queryKeys.parkOperations() }),
        queryClient.cancelQueries({ queryKey: queryKeys.currency() }),
      ]);
    },
    onSuccess: (state) => {
      queryClient.setQueryData(
        queryKeys.firstExpedition(),
        syncFirstExpedition(queryClient, state),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.hatching });
      void queryClient.invalidateQueries({ queryKey: queryKeys.userMe() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.scoutExpedition() });
      if (state.dinosaur || state.hatchedDinosaur) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.dinosaurs });
        void queryClient.invalidateQueries({ queryKey: queryKeys.park });
      }
    },
  });
}

export function useClaimFirstExpedition() {
  return useFirstExpeditionMutation((id: string) =>
    api.post<FirstExpeditionStateResponse>(`/explorations/first/${id}/claim`),
  );
}
export function useStartHatchingEgg() {
  return useFirstExpeditionMutation((id: string) =>
    api.post<FirstExpeditionStateResponse>(`/explorations/hatching/${id}/start`),
  );
}
export function useClaimHatchingEgg() {
  return useFirstExpeditionMutation((id: string) =>
    api.post<FirstExpeditionStateResponse>(`/explorations/hatching/${id}/claim`),
  );
}

// ========================================
// Great Figure Queries & Mutations
// ========================================

export function useGreatFigures() {
  return useQuery({
    queryKey: queryKeys.greatFigureList(),
    staleTime: 0,
    queryFn: () => api.get<GreatFigureListResponse>('/great-figures'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useAvailableGreatFigures() {
  return useQuery({
    queryKey: queryKeys.greatFigureCatalogue(),
    queryFn: () => api.get<AvailableGreatFiguresResponse>('/great-figures/available'),
    staleTime: 0,
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useGreatFigurePoints() {
  return useQuery({
    queryKey: queryKeys.greatFigurePoints(),
    queryFn: () => api.get<GreatFigurePointsResponse>('/great-figures/points'),
    staleTime: 0,
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useAllocateGreatFigurePoints() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (request: GreatFigureAllocationRequest) =>
      api.post<GreatFigurePointsResponse>('/great-figures/points/allocate', request),
    onSuccess: (wallet) => {
      queryClient.setQueryData(queryKeys.greatFigurePoints(), wallet);
      void queryClient.invalidateQueries({ queryKey: queryKeys.greatFigureCatalogue() });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.greatFigures });
    },
  });
}

export function useThemedExhibition() {
  return useQuery({
    queryKey: queryKeys.themedExhibition(),
    queryFn: () => api.get<ThemedExhibitionResponse>('/parks/themed-exhibition'),
    staleTime: 0,
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useSetThemedExhibition() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (enabled: boolean | 'giant-footprints') =>
      api.put<ThemedExhibitionResponse>(
        '/parks/themed-exhibition',
        typeof enabled === 'boolean' ? { enabled } : { enabled: true, program: enabled },
      ),
    onSuccess: (state) => {
      queryClient.setQueryData(queryKeys.themedExhibition(), state);
      void queryClient.invalidateQueries({ queryKey: queryKeys.greatFigures });
      void queryClient.invalidateQueries({ queryKey: queryKeys.parkOperations() });
    },
  });
}

export function useRecruitGreatFigure() {
  const refresh = useRefreshFigureSupport();

  return useMutation({
    mutationFn: ({ figureId }: RecruitGreatFigureRequest) =>
      api.post<RecruitGreatFigureResponse>(`/great-figures/${figureId}/recruit`),
    onSuccess: refresh,
  });
}

export function useLevelUpGreatFigure() {
  const refresh = useRefreshFigureSupport();

  return useMutation({
    mutationFn: ({ figureId, level }: { figureId: string; level: number }) =>
      api.post<GreatFigureResponse>(`/great-figures/${figureId}/levelup`, { expectedLevel: level }),
    onSettled: refresh,
  });
}

// ========================================
// Hatching Queries
// ========================================

export function useHatchingQueue(enabled = true) {
  const visible = useDocumentVisible();
  return useQuery({
    queryKey: queryKeys.hatchingQueue(),
    queryFn: async () => {
      const result = await api.get<HatchingQueueResponse | HatchingQueueResponse['queue']>(
        '/explorations/hatching',
      );
      return Array.isArray(result) ? { queue: result } : result;
    },
    enabled: enabled && tokenManager.isAuthenticated() && visible,
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
  });
}

// ========================================
// Story Queries & Mutations
// ========================================

export interface StoryChapterEntry {
  chapter: Pick<StoryChapter, 'id' | 'title' | 'titleKo' | 'order' | 'unlockCondition'> & {
    totalScenes?: number;
  };
  isUnlocked: boolean;
  isStarted: boolean;
  currentSceneId?: string | null;
  readThrough?: number;
  isCompleted: boolean;
  completedScenes?: number;
  unlockRequirement?: string;
}

export interface StoryRequirement {
  firstStep?: 'admission' | 'platform' | 'scout' | 'hatch' | 'place';
  message: string;
  kind: 'research' | 'facility' | 'exploration' | 'operations';
  technologyId?: string;
  facilityId?: string;
  missionId?: string;
  level?: number;
}

export interface StoryPlaybackState {
  currentScene: StoryScene | null;
  readThrough?: number;
  releasedIguanodon?: boolean;
  requirement?: StoryRequirement | null;
  isChapterComplete?: boolean;
  rewards?: StoryReward[];
}

export function useStoryChapters() {
  return useQuery({
    queryKey: queryKeys.stories,
    queryFn: () => api.get<StoryChapterEntry[]>('/stories/chapters'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function usePersonalStories() {
  return useQuery({
    queryKey: queryKeys.personalStories(),
    queryFn: () => api.get<PersonalStoriesResponse>('/stories/personal'),
    enabled: tokenManager.isAuthenticated(),
    staleTime: 0,
    refetchInterval: ({ state }) =>
      state.data?.glacier.assignment && !state.data.glacier.assignment.ready ? 15_000 : false,
  });
}

export function usePersonalStoryAction() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (
      action:
        | { route: 'glacier/dispatch'; scoutId: string }
        | { route: 'glacier/claim'; assignmentId: string }
        | { route: 'legacy-exhibit'; exhibitId: string },
    ) => {
      const { route, ...body } = action;
      return api.post<PersonalStoriesResponse>(`/stories/personal/${route}`, body);
    },
    onSuccess: (state) => {
      queryClient.setQueryData(queryKeys.personalStories(), state);
      void queryClient.invalidateQueries({ queryKey: queryKeys.scoutExpedition() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.authProfile() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.greatFigures });
    },
  });
}

export function useStartChapter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (chapterId: string) =>
      api.post<StoryPlaybackState>(`/stories/chapters/${chapterId}/start`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.stories }),
  });
}

export function useAdvanceScene() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: queryKeys.stories,
    mutationFn: ({
      chapterId,
      sceneId,
      choiceId,
      readThrough,
    }: {
      chapterId: string;
      sceneId: string;
      choiceId?: string;
      readThrough?: number;
    }) =>
      api.post<StoryPlaybackState>(`/stories/chapters/${chapterId}/advance`, {
        sceneId,
        choiceId,
        readThrough,
      }),
    onSuccess: (state, { chapterId, readThrough }) => {
      if (chapterId === 'chapter-1') {
        // The next screen can mount before the chapter list is fetched again.
        queryClient.setQueryData<StoryChapterEntry[]>(queryKeys.stories, (entries) =>
          entries?.map((entry) =>
            entry.chapter.id === chapterId
              ? {
                  ...entry,
                  isStarted: true,
                  currentSceneId: state.currentScene?.id,
                  readThrough: state.readThrough,
                  isCompleted: !!state.isChapterComplete,
                }
              : entry,
          ),
        );
      }
      if (readThrough !== undefined) return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.stories });
      void queryClient.invalidateQueries({ queryKey: queryKeys.greatFigures });
    },
  });
}

// ========================================
// Shop Queries & Mutations
// ========================================

export function useShopProducts() {
  return useQuery({
    queryKey: queryKeys.shopProducts(),
    queryFn: () => api.get<{ products: unknown[] }>('/shop/products'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useDiamondPacks() {
  return useQuery({
    queryKey: queryKeys.shopDiamondPacks(),
    queryFn: () => api.get<{ packs: unknown[] }>('/shop/products/diamonds'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useSpecialPackages() {
  return useQuery({
    queryKey: queryKeys.shopSpecialPackages(),
    queryFn: () => api.get<{ packages: unknown[] }>('/shop/special-packages'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useDailyShop() {
  return useQuery({
    queryKey: queryKeys.shopDaily(),
    queryFn: () => api.get<{ items: unknown[]; refreshTime: string; seed: string }>('/shop/daily'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useGoldShop() {
  return useQuery({
    queryKey: queryKeys.shopGold(),
    queryFn: () => api.get<{ items: unknown[] }>('/shop/gold-shop'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function usePurchaseIAP() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: { productId: string; receipt: string; platform: string }) =>
      api.post<{ success: boolean; rewards: unknown[] }>('/shop/purchase', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
      queryClient.invalidateQueries({ queryKey: queryKeys.shop });
    },
  });
}

export function usePurchaseDailyItem() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: { itemId: string; slot: number }) =>
      api.post<{ success: boolean; item: unknown }>('/shop/daily/purchase', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
      queryClient.invalidateQueries({ queryKey: queryKeys.shopDaily() });
    },
  });
}

export function usePurchaseGoldShopItem() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (itemId: string) =>
      api.post<{ success: boolean; gold: number }>(`/shop/gold-shop/${itemId}/purchase`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
      queryClient.invalidateQueries({ queryKey: queryKeys.shopGold() });
    },
  });
}

export function useClaimAdReward() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (adType: string) =>
      api.post<{ success: boolean; rewards: unknown[] }>('/shop/ads/claim', { adType }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
    },
  });
}

// ========================================
// Season Queries & Mutations
// ========================================

export function useCurrentSeason() {
  return useQuery({
    queryKey: queryKeys.seasonCurrent(),
    queryFn: () =>
      api.get<{
        season: unknown;
        isActive: boolean;
        daysRemaining: number;
      }>('/seasons/current'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useSeasonPass() {
  return useQuery({
    queryKey: queryKeys.seasonPass(),
    queryFn: () => api.get<SeasonPass>('/seasons/pass'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useSeasonChapters() {
  return useQuery({
    queryKey: queryKeys.seasonChapters(),
    queryFn: () => api.get<{ chapters: unknown[] }>('/seasons/chapters'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useSeasonEvents() {
  return useQuery({
    queryKey: queryKeys.seasonEvents(),
    queryFn: () => api.get<{ events: unknown[] }>('/seasons/events'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useClaimSeasonReward() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: { level: number; isPremium: boolean }) =>
      api.post<{ success: boolean; rewards: unknown[] }>(`/seasons/pass/claim/${data.level}`, {
        isPremium: data.isPremium,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.seasonPass() });
      queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
    },
  });
}

export function useUpgradeSeasonPass() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => api.post<{ success: boolean }>('/seasons/pass/upgrade'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.seasonPass() });
    },
  });
}

export function useCompleteSeasonChapter() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (chapterId: string) =>
      api.post<{ success: boolean; rewards: unknown[] }>(`/seasons/chapters/${chapterId}/complete`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.seasonChapters() });
      queryClient.invalidateQueries({ queryKey: queryKeys.seasonPass() });
      queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
    },
  });
}

// ========================================
// Social Queries & Mutations
// ========================================

export function useFriends() {
  return useQuery({
    queryKey: queryKeys.socialFriends(),
    queryFn: () =>
      api.get<{
        friends: unknown[];
        onlineCount: number;
      }>('/social/friends'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useFriendRequests() {
  return useQuery({
    queryKey: queryKeys.socialRequests(),
    queryFn: () =>
      api.get<{
        received: unknown[];
        sent: unknown[];
      }>('/social/friends/requests'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useGifts() {
  return useQuery({
    queryKey: queryKeys.socialGifts(),
    queryFn: () =>
      api.get<{
        gifts: unknown[];
        canSendToday: number;
      }>('/social/gifts'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useGuestbook() {
  return useQuery({
    queryKey: queryKeys.socialGuestbook(),
    queryFn: () => api.get<{ entries: unknown[] }>('/social/guestbook'),
    enabled: tokenManager.isAuthenticated(),
  });
}

export function useSendFriendRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (userId: string) =>
      api.post<{ success: boolean }>('/social/friends/request', { targetUserId: userId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.socialRequests() });
    },
  });
}

export function useAcceptFriendRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (requestId: string) =>
      api.post<{ success: boolean }>(`/social/friends/requests/${requestId}/accept`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.socialFriends() });
      queryClient.invalidateQueries({ queryKey: queryKeys.socialRequests() });
    },
  });
}

export function useRejectFriendRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (requestId: string) =>
      api.post<{ success: boolean }>(`/social/friends/requests/${requestId}/reject`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.socialRequests() });
    },
  });
}

export function useRemoveFriend() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (friendId: string) =>
      api.delete<{ success: boolean }>(`/social/friends/${friendId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.socialFriends() });
    },
  });
}

export function useSendGift() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: { friendId: string; giftType: string }) =>
      api.post<{ success: boolean }>('/social/gifts', {
        receiverId: data.friendId,
        giftItemId: data.giftType,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.socialGifts() });
      queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
    },
  });
}

export function useClaimGift() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (giftId: string) =>
      api.post<{ success: boolean; rewards: unknown[] }>(`/social/gifts/${giftId}/claim`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.socialGifts() });
      queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
    },
  });
}

export function useClaimAllGifts() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => api.post<{ success: boolean; rewards: unknown[] }>('/social/gifts/claim-all'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.socialGifts() });
      queryClient.invalidateQueries({ queryKey: queryKeys.currency() });
    },
  });
}

export function useVisitFriendPark() {
  return useMutation({
    mutationFn: (friendId: string) =>
      api.post<{
        park: unknown;
        dinosaurs: unknown[];
        buildings: unknown[];
      }>(`/social/friends/${friendId}/visit`),
  });
}

export function useLeaveGuestbook() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: { friendId: string; message: string }) =>
      api.post<{ success: boolean }>(`/social/friends/${data.friendId}/guestbook`, {
        message: data.message,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.socialGuestbook() });
    },
  });
}

export function useSearchUsers() {
  return useMutation({
    mutationFn: (query: string) =>
      api.get<{ users: unknown[] }>(`/social/search?q=${encodeURIComponent(query)}`),
  });
}
