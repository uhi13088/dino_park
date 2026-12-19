import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  HabitatEnrichmentMaterials,
  HabitatEnrichmentPlacement,
  ParkHabitatEnrichmentResponse,
  ParkOperationsResponse,
} from '@dino-park/shared';
import { api } from '../client';
import { queryKeys } from './index';
import { cancelResourceReads, resourcesQueryKey } from './resources';

type HabitatEnrichmentDraft = { revision: number; props: HabitatEnrichmentPlacement[] };

const path = (habitatId: string) => `/parks/me/habitats/${habitatId}/enrichment`;
const key = (habitatId: string) => ['habitat-enrichment', habitatId] as const;

function syncEnrichment(client: QueryClient, state: ParkHabitatEnrichmentResponse) {
  client.setQueryData(key(state.habitatId), state);
  client.setQueryData<ParkOperationsResponse>(queryKeys.parkOperations(), (previous) =>
    previous
      ? {
          ...previous,
          gold: state.gold,
          habitatEnrichments: [
            ...(
              previous.habitatEnrichments ??
              (previous.habitatEnrichment ? [previous.habitatEnrichment] : [])
            ).filter((e) => e.habitatId !== state.habitatId),
            { habitatId: state.habitatId, props: state.props },
          ],
          habitatEnrichment: { habitatId: state.habitatId, props: state.props },
        }
      : previous,
  );
  void client.invalidateQueries({ queryKey: queryKeys.parkOperations() });
  void client.invalidateQueries({ queryKey: queryKeys.currency() });
  void client.invalidateQueries({ queryKey: resourcesQueryKey });
  void client.invalidateQueries({ queryKey: queryKeys.exhibitPlacementPreviews });
}

export function useHabitatEnrichment(habitatId: string, enabled = true) {
  return useQuery({
    queryKey: key(habitatId),
    queryFn: ({ signal }) => api.get<ParkHabitatEnrichmentResponse>(path(habitatId), { signal }),
    enabled,
    staleTime: 0,
    refetchInterval: enabled ? 30_000 : false,
  });
}

export function useHabitatEnrichmentPreview(
  habitatId: string,
  draft: HabitatEnrichmentDraft | null,
) {
  return useQuery({
    queryKey: [...key(habitatId), 'preview', draft] as const,
    queryFn: ({ signal }) =>
      api.post<ParkHabitatEnrichmentResponse>(`${path(habitatId)}/preview`, draft, { signal }),
    enabled: !!draft,
    retry: false,
  });
}

export function useSaveHabitatEnrichment(habitatId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (
      draft: HabitatEnrichmentDraft & {
        quotedGold: number;
        quotedMaterials: HabitatEnrichmentMaterials;
      },
    ) => api.put<ParkHabitatEnrichmentResponse>(path(habitatId), draft),
    onMutate: () =>
      Promise.all([
        cancelResourceReads(client),
        client.cancelQueries({ queryKey: key(habitatId), exact: true }),
      ]),
    onSuccess: (state) => syncEnrichment(client, state),
  });
}

export function useCancelKeeperBooking(habitatId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (revision: number) =>
      api.post<ParkHabitatEnrichmentResponse>(`${path(habitatId)}/keeper`, {
        revision,
        employed: false,
      }),
    onMutate: () =>
      Promise.all([
        cancelResourceReads(client),
        client.cancelQueries({ queryKey: key(habitatId), exact: true }),
      ]),
    onSuccess: (state) => {
      syncEnrichment(client, state);
      void client.invalidateQueries({ queryKey: queryKeys.dinosaurs });
      void client.invalidateQueries({ queryKey: ['park-design'] });
      void client.invalidateQueries({ queryKey: ['park', 'policies'] });
    },
    onError: () => void client.invalidateQueries({ queryKey: key(habitatId), exact: true }),
  });
}
