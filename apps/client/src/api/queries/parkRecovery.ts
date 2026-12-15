import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ParkRecoveryResponse } from '@dino-park/shared';
import { api, tokenManager } from '../client';
import { queryKeys } from './index';
import { cancelResourceReads, resourcesQueryKey } from './resources';

const recoveryKey = queryKeys.parkRecovery();
const recoveryPath = '/parks/me/recovery';

export function useParkRecovery(enabled: boolean, observing: boolean) {
  return useQuery({
    queryKey: recoveryKey,
    queryFn: ({ signal }) => api.get<ParkRecoveryResponse>(recoveryPath, { signal }),
    enabled: tokenManager.isAuthenticated() && enabled,
    refetchInterval: (query) =>
      observing || query.state.data?.status === 'active' || query.state.data?.status === 'available'
        ? 5000
        : false,
    refetchIntervalInBackground: false,
  });
}

export function useParkRecoveryAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (action: 'start' | 'resume') =>
      api.post<ParkRecoveryResponse>(`${recoveryPath}/${action}`),
    onMutate: () =>
      Promise.all([
        client.cancelQueries({ queryKey: recoveryKey }),
        client.cancelQueries({ queryKey: queryKeys.dinosaurs }),
        client.cancelQueries({ queryKey: queryKeys.buildings }),
        cancelResourceReads(client),
      ]),
    onSuccess: async (state) => {
      client.setQueryData(recoveryKey, state);
      await Promise.all(
        [
          queryKeys.park,
          queryKeys.dinosaurs,
          queryKeys.buildings,
          queryKeys.exhibitPlacementPreviews,
          queryKeys.currency(),
          queryKeys.firstSynthesis(),
          queryKeys.firstExpedition(),
          resourcesQueryKey,
        ].map((queryKey) => client.invalidateQueries({ queryKey })),
      );
    },
    onError: () => void client.invalidateQueries({ queryKey: recoveryKey }),
  });
}
