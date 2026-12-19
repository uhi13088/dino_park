import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ParkIceCreamServiceResponse, ParkOperationsResponse } from '@dino-park/shared';
import { api } from '../client';
import { queryKeys } from './index';
import { cancelResourceReads, resourcesQueryKey } from './resources';

export function useCancelCleanerBooking() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (request: { buildingId: string; revision: number }) =>
      api.post<ParkIceCreamServiceResponse>('/parks/me/ice-cream/cleaner', {
        ...request,
        employed: false,
      }),
    onMutate: () => cancelResourceReads(client),
    onSuccess: (iceCream) => {
      client.setQueryData<ParkOperationsResponse>(
        queryKeys.parkOperations(),
        (previous) => previous && { ...previous, iceCream },
      );
      void client.invalidateQueries({ queryKey: queryKeys.currency() });
      void client.invalidateQueries({ queryKey: resourcesQueryKey });
      void client.invalidateQueries({ queryKey: ['park', 'policies'] });
    },
    onSettled: () => void client.invalidateQueries({ queryKey: queryKeys.parkOperations() }),
  });
}
