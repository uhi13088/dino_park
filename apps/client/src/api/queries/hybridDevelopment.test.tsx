import type { PropsWithChildren } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../client';
import { useExperimentalHybridAction } from './experimentalHybrid';
import { parkGrowthKey } from './parkGrowth';
import { useRepeatSynthesisAction } from './repeatSynthesis';

afterEach(() => vi.restoreAllMocks());

describe('hybrid growth receipts', () => {
  it.each(['experimental', 'fixed'])(
    'refreshes the current stage after a %s claim',
    async (route) => {
      const client = new QueryClient();
      const key = [...parkGrowthKey, 20];
      client.setQueryData(key, { choices: { freshAction: 'needed' } });
      vi.spyOn(api, 'post').mockResolvedValue({ job: { status: 'succeeded' } });
      const { result } = renderHook(
        () => ({
          experimental: useExperimentalHybridAction(),
          fixed: useRepeatSynthesisAction('ankylodocus'),
        }),
        {
          wrapper: ({ children }: PropsWithChildren) => (
            <QueryClientProvider client={client}>{children}</QueryClientProvider>
          ),
        },
      );
      await act(async () => {
        const request = { kind: 'claim', id: 'job' } as const;
        if (route === 'experimental') await result.current.experimental.mutateAsync(request);
        else await result.current.fixed.mutateAsync(request);
      });
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
      client.clear();
    },
  );
});
