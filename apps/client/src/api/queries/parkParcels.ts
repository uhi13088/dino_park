import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ParkBranchRequest,
  ParkParcelsResponse,
  PurchaseParkFirstParcelRequest,
  PurchaseParkParcelRequest,
} from '@dino-park/shared';
import { api, tokenManager } from '../client';
import { queryKeys } from '.';
import { cancelResourceReads, resourcesQueryKey } from './resources';
import { safariKey } from './safari';

const parcelsUrl = '/parks/me/parcels';
const parcelsKey = [...queryKeys.park, 'parcels'] as const;

export function useParkParcels(enabled = true, watchBranch = false) {
  return useQuery({
    queryKey: parcelsKey,
    queryFn: ({ signal }) => api.get<ParkParcelsResponse>(parcelsUrl, { signal }),
    enabled: enabled && tokenManager.isAuthenticated(),
    staleTime: 0,
    refetchInterval: ({ state }) => {
      const branch = state.data?.branch;
      const site = branch?.site;
      if (!watchBranch || !branch || !site) return false;
      if (site.status === 'building' && site.completesAt)
        return Math.max(1000, site.completesAt - branch.now + 250);
      if (site.returnUntil && site.returnUntil > branch.now)
        return Math.max(1000, Math.min(15000, site.returnUntil - branch.now + 250));
      return site.status === 'open' ? 15000 : false;
    },
  });
}

export function useParkBranchAction() {
  return usePurchaseParcel<ParkBranchRequest>(`${parcelsUrl}/branch`);
}

export function useBuyParkParcel() {
  return usePurchaseParcel<PurchaseParkParcelRequest>(parcelsUrl);
}

export function useBuyIslandParkParcel() {
  return usePurchaseParcel<{ parcelId: string }>(`${parcelsUrl}/island`);
}

export function useBuyStarterParkParcel() {
  return usePurchaseParcel<PurchaseParkFirstParcelRequest>(`${parcelsUrl}/starter`);
}

function usePurchaseParcel<Request>(url: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (request: Request) => api.post<ParkParcelsResponse>(url, request),
    onMutate: () =>
      Promise.all([
        client.cancelQueries({ queryKey: parcelsKey, exact: true }),
        cancelResourceReads(client),
      ]),
    onSuccess: (data) => {
      client.setQueryData(parcelsKey, data);
      void client.invalidateQueries({ queryKey: queryKeys.parkMe() });
      void client.invalidateQueries({ queryKey: queryKeys.parkOperations() });
      void client.invalidateQueries({ queryKey: safariKey });
      void client.invalidateQueries({ queryKey: queryKeys.exhibitPlacementPreviews });
      void client.invalidateQueries({ queryKey: queryKeys.buildings });
      void client.invalidateQueries({ queryKey: queryKeys.currency() });
      void client.invalidateQueries({ queryKey: resourcesQueryKey });
      void client.invalidateQueries({ queryKey: queryKeys.transactions() });
    },
    onError: () => void client.invalidateQueries({ queryKey: parcelsKey }),
  });
}
