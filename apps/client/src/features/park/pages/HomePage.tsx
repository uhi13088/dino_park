import { useRef } from 'react';
import { Navigate } from 'react-router-dom';
import { useLogin } from '@/api';
import TitleScreen from '@/components/ui/TitleScreen';
import { useAuthStore } from '@/stores';

export default function HomePage() {
  const { isAuthenticated, setAuth } = useAuthStore();
  const login = useLogin();
  const loginId = useRef<string>();
  const starting = useRef(false);

  if (isAuthenticated) {
    return <Navigate to="/park" replace />;
  }

  const handleStart = () => {
    if (starting.current) return;
    starting.current = true;
    // 응답이 끊겨 다시 시도해도 같은 파크에 접속한다.
    loginId.current ??= 'test_user_' + Date.now();
    login.mutate(
      { tossId: loginId.current, nickname: '신입 사육사' },
      {
        onSuccess: ({ user, currency, park }) => setAuth(user, currency, park),
        onError: () => {
          starting.current = false;
        },
      },
    );
  };

  return (
    <TitleScreen
      onStart={login.isPending ? undefined : handleStart}
      error={login.isError}
      offline={login.isPaused}
    />
  );
}
