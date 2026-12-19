import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  DispatchScoutRequest,
  ExperimentalHybridStart,
  HireScoutRequest,
  ReserveScoutRequest,
  ScoutDiscoveryEstimate,
  ScoutDiscoveryRequest,
  ScoutExpeditionState,
  TrainScoutRequest,
} from '@dino-park/shared';
import { api, tokenManager } from '../client';
import { queryKeys } from './index';
import { synthesisKey } from './hybridMilestone';
import { parkGrowthKey } from './parkGrowth';
import { cancelResourceReads, resourcesQueryKey } from './resources';

const endpoint = '/explorations/scouts';
const scoutKey = queryKeys.scoutExpedition();

export type ScoutAction =
  | { kind: 'survey'; request: ExperimentalHybridStart & { signature: string; scoutId: string } }
  | { kind: 'survey-claim' | 'survey-cancel'; id: string }
  | { kind: 'hire'; request: HireScoutRequest }
  | { kind: 'train'; request: TrainScoutRequest }
  | { kind: 'dispatch'; request: DispatchScoutRequest }
  | { kind: 'reserve'; request: ReserveScoutRequest }
  | {
      kind: 'conditional';
      request: {
        zone: string;
        after: string;
        target: string;
        found: string;
        missed: string;
        gold: number;
        fuel: number;
      };
    }
  | { kind: 'claim'; id: string };

export function useScoutExpedition(enabled = true) {
  return useQuery({
    queryKey: scoutKey,
    enabled: enabled && tokenManager.isAuthenticated(),
    queryFn: ({ signal }) => api.get<ScoutExpeditionState>(endpoint, { signal }),
    staleTime: 2500,
    refetchOnMount: 'always',
    refetchInterval: 12000,
  });
}

export function useDiscoveryEstimate(request: ScoutDiscoveryRequest | undefined) {
  return useQuery({
    queryKey: [...scoutKey, 'discovery', request],
    enabled: !!request && tokenManager.isAuthenticated(),
    queryFn: ({ signal }) =>
      api.post<ScoutDiscoveryEstimate>(endpoint + '/discovery/estimate', request, { signal }),
    staleTime: 0,
    refetchInterval: 12000,
    retry: false,
  });
}

export function useScoutAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (action: ScoutAction) => {
      if (action.kind === 'survey')
        return api.post<ScoutExpeditionState>(endpoint + '/survey/start', action.request);
      if (action.kind === 'survey-claim' || action.kind === 'survey-cancel')
        return api.post<ScoutExpeditionState>(
          endpoint +
            '/survey/' +
            encodeURIComponent(action.id) +
            (action.kind === 'survey-claim' ? '/claim' : '/cancel'),
          {},
        );
      if (action.kind === 'hire')
        return api.post<ScoutExpeditionState>(`${endpoint}/hire`, action.request);
      if (action.kind === 'train')
        return api.post<ScoutExpeditionState>(`${endpoint}/train`, action.request);
      if (action.kind === 'dispatch')
        return api.post<ScoutExpeditionState>(`${endpoint}/dispatch`, action.request);
      if (action.kind === 'reserve')
        return api.post<ScoutExpeditionState>(`${endpoint}/reserve`, action.request);
      if (action.kind === 'conditional')
        return api.post<ScoutExpeditionState>(`${endpoint}/conditional`, action.request);
      return api.post<ScoutExpeditionState>(`${endpoint}/reports/${action.id}/claim`);
    },
    onMutate: () =>
      Promise.all([cancelResourceReads(client), client.cancelQueries({ queryKey: scoutKey })]),
    onSuccess: (state, action) => {
      client.setQueryData(scoutKey, state);
      for (const key of [queryKeys.currency(), queryKeys.parkRecovery(), resourcesQueryKey])
        void client.invalidateQueries({ queryKey: key });
      for (const key of [
        [...scoutKey, 'discovery'],
        ['experimental-hybrids'],
        ['experimental-hybrid-quote'],
        ['survey-estimate'],
      ])
        void client.invalidateQueries({ queryKey: key });
      if (action.kind === 'claim' || action.kind === 'survey-claim') {
        for (const key of [
          queryKeys.dinosaurCodex(),
          queryKeys.firstExpedition(),
          queryKeys.hatching,
          queryKeys.explorationList(),
          queryKeys.userMe(),
          synthesisKey,
          parkGrowthKey,
        ])
          void client.invalidateQueries({ queryKey: key });
      }
    },
  });
}
