import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateParkRideRequest,
  ParkRidesResponse,
  SelectParkLeaderRequest,
  UpdateParkRideRequest,
} from '@dino-park/shared';
import { api, tokenManager } from '../client';
import { queryKeys } from '.';
import { cancelResourceReads, resourcesQueryKey } from './resources';

const ridesUrl = '/parks/me/rides';
const ridesKey = [...queryKeys.park, 'rides'] as const;

export function useParkRides(poll = true) {
  return useQuery({
    queryKey: ridesKey,
    queryFn: ({ signal }) => api.get<ParkRidesResponse>(ridesUrl, { signal }),
    enabled: tokenManager.isAuthenticated(),
    refetchInterval: (query) =>
      poll &&
      (query.state.data?.venues.some(
        ({ status, enabled }) => status === 'CONSTRUCTING' || enabled,
      ) ||
        query.state.data?.dinosaurs.some(
          ({ training }) => training?.status === 'training' || training?.status === 'paused',
        ))
        ? 5000
        : false,
  });
}

function useRideMutation<TRequest>(
  request: (data: TRequest) => Promise<ParkRidesResponse>,
  leaderChanged = false,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onMutate: () =>
      Promise.all([
        client.cancelQueries({ queryKey: ridesKey, exact: true }),
        cancelResourceReads(client),
      ]),
    onSuccess: (state) => {
      client.setQueryData(ridesKey, state);
      void client.invalidateQueries({ queryKey: queryKeys.parkOperations() });
      void client.invalidateQueries({ queryKey: queryKeys.currency() });
      void client.invalidateQueries({ queryKey: resourcesQueryKey });
      void client.invalidateQueries({ queryKey: queryKeys.buildings });
      void client.invalidateQueries({ queryKey: queryKeys.transactions() });
      if (leaderChanged) {
        void client.invalidateQueries({ queryKey: queryKeys.scoutExpedition() });
        void client.invalidateQueries({ queryKey: queryKeys.research });
        void client.invalidateQueries({ queryKey: queryKeys.firstSynthesis() });
      }
    },
  });
}

export function useSelectParkLeader() {
  return useRideMutation(
    (data: SelectParkLeaderRequest) => api.patch<ParkRidesResponse>('/parks/me/leader', data),
    true,
  );
}

export function useCreateParkRide() {
  return useRideMutation((data: CreateParkRideRequest) =>
    api.post<ParkRidesResponse>(ridesUrl, data),
  );
}

export function useUpdateParkRide() {
  return useRideMutation(({ id, ...data }: UpdateParkRideRequest & { id: string }) =>
    api.patch<ParkRidesResponse>(`${ridesUrl}/${encodeURIComponent(id)}`, data),
  );
}

export function useTrainParkRide() {
  return useRideMutation((dinosaurId: string) =>
    api.post<ParkRidesResponse>(ridesUrl + '/train', { dinosaurId }),
  );
}
