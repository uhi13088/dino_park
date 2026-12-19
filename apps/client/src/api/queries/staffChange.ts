import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { StaffJob } from '@dino-park/shared';
import { api } from '../client';
import { queryKeys } from './index';
import { cancelResourceReads, resourcesQueryKey } from './resources';

type StaffChange = { job: StaffJob; revision: number; targetCount: number };

export function useChangeParkStaff() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (change: StaffChange) => api.post<{ ok: true }>('/parks/me/staff', change),
    retry: false,
    onMutate: () => cancelResourceReads(client),
    // Always use the server's next preview, also after a stale comparison.
    onSettled: async () => {
      await Promise.all(
        [
          queryKeys.parkOperations(),
          queryKeys.currency(),
          resourcesQueryKey,
          queryKeys.dinosaurs,
          ['habitat-enrichment'],
          ['park-design'],
          ['park', 'policies'],
        ].map((queryKey) => client.invalidateQueries({ queryKey })),
      );
    },
  });
}

export function useDismissStaffAdvice() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (job: StaffJob) =>
      api.post<{ ok: true }>('/parks/me/staff/advice/dismiss', { job }),
    retry: false,
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.parkOperations() }),
        client.invalidateQueries({ queryKey: ['park', 'policies'] }),
      ]);
    },
  });
}
