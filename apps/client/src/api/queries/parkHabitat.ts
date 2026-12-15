import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  HabitatExpansionDraft,
  HabitatExpansionState,
  ParkHabitatViewingResponse,
  SaveHabitatExpansionRequest,
} from '@dino-park/shared';
import { api } from '../client';
import { queryKeys } from './index';
import { cancelResourceReads, resourcesQueryKey } from './resources';

const habitatPath = (habitatId: string) => `/parks/me/habitats/${habitatId}`;
const viewingKey = (habitatId: string) =>
  [...queryKeys.park, 'habitat-viewing', habitatId] as const;
const expansionKey = (habitatId: string) => ['habitat-expansion', habitatId] as const;

export function useHabitatExpansion(habitatId: string) {
  return useQuery({
    queryKey: expansionKey(habitatId),
    queryFn: ({ signal }) =>
      api.get<HabitatExpansionState>(`${habitatPath(habitatId)}/expansion`, { signal }),
    staleTime: 0,
  });
}

export function useHabitatExpansionPreview(habitatId: string, draft: HabitatExpansionDraft | null) {
  return useQuery({
    queryKey: [...expansionKey(habitatId), 'preview', draft],
    queryFn: ({ signal }) =>
      api.post<HabitatExpansionState>(`${habitatPath(habitatId)}/expansion/preview`, draft, {
        signal,
      }),
    enabled: !!draft,
  });
}

export function useSaveHabitatExpansion(habitatId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (request: SaveHabitatExpansionRequest) =>
      api.put<HabitatExpansionState>(`${habitatPath(habitatId)}/expansion`, request),
    onMutate: () => cancelResourceReads(client),
    onSuccess: async (state) => {
      client.setQueryData(expansionKey(habitatId), state);
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.buildings }),
        client.invalidateQueries({ queryKey: queryKeys.park }),
        client.invalidateQueries({ queryKey: queryKeys.currency() }),
        client.invalidateQueries({ queryKey: resourcesQueryKey }),
        client.invalidateQueries({ queryKey: queryKeys.exhibitPlacementPreviews }),
      ]);
    },
  });
}

export function useHabitatViewing(habitatId: string, enabled: boolean) {
  return useQuery({
    queryKey: viewingKey(habitatId),
    queryFn: ({ signal }) =>
      api.get<ParkHabitatViewingResponse>(`${habitatPath(habitatId)}/viewing`, { signal }),
    enabled,
  });
}

export function useImproveHabitatViewing(habitatId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (targetLevel: 1 | 2 | 3) =>
      api.put<ParkHabitatViewingResponse>(`${habitatPath(habitatId)}/viewing`, { targetLevel }),
    onMutate: async () => {
      await cancelResourceReads(client);
      await client.cancelQueries({ queryKey: viewingKey(habitatId) });
    },
    onSuccess: (state) => {
      client.setQueryData(viewingKey(habitatId), state);
      void client.invalidateQueries({ queryKey: queryKeys.parkOperations() });
      void client.invalidateQueries({ queryKey: queryKeys.currency() });
      void client.invalidateQueries({ queryKey: resourcesQueryKey });
      void client.invalidateQueries({ queryKey: queryKeys.exhibitPlacementPreviews });
    },
  });
}
