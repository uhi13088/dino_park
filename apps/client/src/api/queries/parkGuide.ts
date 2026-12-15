import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ParkGuideMissionResponse } from '@dino-park/shared';
import { api, tokenManager } from '../client';
import { queryKeys } from './index';
import { cancelResourceReads, resourcesQueryKey } from './resources';

const guidePath = '/parks/me/growth/guide';

export function useParkGuide() {
  const client = useQueryClient();
  const queryKey = queryKeys.parkGuide();
  const guide = useQuery({
    queryKey,
    enabled: tokenManager.isAuthenticated(),
    queryFn: ({ signal }) => api.get<ParkGuideMissionResponse>(guidePath, { signal }),
    refetchInterval: (query) =>
      query.state.data?.missions.every((mission) => mission.status === 'claimed') ? false : 15000,
    refetchIntervalInBackground: false,
  });
  const claim = useMutation({
    mutationFn: (id: string) =>
      api.post<ParkGuideMissionResponse>(`${guidePath}/${encodeURIComponent(id)}/claim`, {}),
    onMutate: () => Promise.all([client.cancelQueries({ queryKey }), cancelResourceReads(client)]),
    onSuccess: (result) => {
      client.setQueryData(queryKey, result);
      for (const key of [
        resourcesQueryKey,
        queryKeys.currency(),
        queryKeys.parkMe(),
        queryKeys.parkOperations(),
        queryKeys.research,
        queryKeys.firstExpedition(),
        queryKeys.firstSynthesis(),
        queryKeys.scoutExpedition(),
      ])
        void client.invalidateQueries({ queryKey: key });
    },
    onError: () => void client.invalidateQueries({ queryKey }),
  });
  return { guide, claim };
}
