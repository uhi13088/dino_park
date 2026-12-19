import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import MainLayout from '@/components/layout/MainLayout';
import { useAuthStore } from '@/stores';
import HomePage from './HomePage';

const login = vi.hoisted(() => vi.fn());
vi.mock('@/api/client', () => ({
  api: {
    post: (path: string, body: unknown) =>
      path === '/auth/toss/login' ? login(body) : Promise.resolve({}),
  },
  tokenManager: { isAuthenticated: () => false, setTokens: vi.fn() },
}));

const profile = {
  user: { id: 'user', nickname: '신입 사육사', level: 1, exp: 0 },
  currency: { gold: 0, diamond: 0, dna: 0 },
  park: { id: 'park', name: '파크', level: 1 },
};

function openTitle() {
  const router = createMemoryRouter([
    { path: '/', element: <MainLayout />, children: [{ index: true, element: <HomePage /> }] },
    { path: '/park', element: null },
  ]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} future={{ v7_startTransition: true }} />
    </QueryClientProvider>,
  );
  return router;
}

beforeEach(() => {
  useAuthStore.setState(useAuthStore.getInitialState());
  login.mockReset().mockResolvedValue(profile);
});

it('shows the English title without a profile or navigation before the player starts', () => {
  openTitle();
  expect(screen.getByRole('heading', { name: /Dino Park Tycoon/i })).toBeVisible();
  expect(screen.getByRole('button', { name: '게임 시작' })).toBeEnabled();
  expect(screen.queryByRole('banner')).not.toBeInTheDocument();
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  expect(login).not.toHaveBeenCalled();
});

it('takes a returning player directly to their park', async () => {
  useAuthStore.getState().setAuth(profile.user, profile.currency, profile.park);
  const router = openTitle();
  await waitFor(() =>
    expect(router.state.location).toMatchObject({ pathname: '/park', search: '' }),
  );
  expect(login).not.toHaveBeenCalled();
});

it('enters the park once even when start is tapped twice', async () => {
  const router = openTitle();
  const start = screen.getByRole('button', { name: '게임 시작' });
  fireEvent.click(start);
  fireEvent.click(start);
  await waitFor(() =>
    expect(router.state.location).toMatchObject({ pathname: '/park', search: '' }),
  );
  expect(login).toHaveBeenCalledOnce();
  expect(useAuthStore.getState().park).toEqual(profile.park);
});

it('retries a failed start with the same player identity', async () => {
  login.mockRejectedValueOnce(new Error('Connection lost'));
  const router = openTitle();
  fireEvent.click(screen.getByRole('button', { name: '게임 시작' }));
  expect(await screen.findByRole('alert')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/park'));
  expect(login).toHaveBeenCalledTimes(2);
  expect(login.mock.calls[0][0].tossId).toBeTruthy();
  expect(login.mock.calls[1][0].tossId).toBe(login.mock.calls[0][0].tossId);
});
