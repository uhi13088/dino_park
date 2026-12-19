import { Navigate, Outlet, useMatch } from 'react-router-dom';
import { useEffect, useRef } from 'react';
import BottomNav from './BottomNav';
import TopBar from './TopBar';
import { ToastContainer } from '@/components/ui';
import { useAuthStore } from '@/stores';
import { useProfile, useCollectOfflineRevenue } from '@/api';
import LoadingOverlay from './LoadingOverlay';
import ParkEntry from '@/features/park/components/ParkEntry';

/**
 * 메인 레이아웃
 * - 상단: TopBar (재화, 레벨)
 * - 중앙: 콘텐츠 영역
 * - 하단: BottomNav (네비게이션)
 */
export default function MainLayout() {
  const { setAuth, isAuthenticated } = useAuthStore();
  const { data: profileData } = useProfile();
  const { mutate: collectOfflineRevenue } = useCollectOfflineRevenue();
  const isTitle = useMatch('/') !== null;
  const parkOwnsChrome = useMatch('/park/*') !== null;
  const explorationOwnsChrome = useMatch('/exploration') !== null;
  const researchOwnsChrome = useMatch('/research/*') !== null;
  const storyOwnsChrome = useMatch('/story') !== null;
  const usesSharedChrome =
    !parkOwnsChrome && !explorationOwnsChrome && !researchOwnsChrome && !storyOwnsChrome;

  // 프로필 데이터 동기화
  useEffect(() => {
    if (profileData) {
      setAuth(profileData.user, profileData.currency, profileData.park);
    }
  }, [profileData, setAuth]);

  // 오프라인 수익 수령 (앱 진입 시)
  const collecting = useRef(false);
  useEffect(() => {
    if (!isAuthenticated) collecting.current = false;
    else if (!collecting.current) {
      collecting.current = true;
      collectOfflineRevenue();
    }
  }, [isAuthenticated, collectOfflineRevenue]);

  // 로그아웃 이벤트 리스너
  useEffect(() => {
    const handleLogout = () => {
      useAuthStore.getState().logout();
      window.location.href = '/';
    };

    window.addEventListener('auth:logout', handleLogout);
    return () => window.removeEventListener('auth:logout', handleLogout);
  }, []);

  if (isTitle)
    return (
      <main className="relative h-full">
        <Outlet />
      </main>
    );
  if (!isAuthenticated) return <Navigate to="/" replace />;

  return (
    <ParkEntry>
      <div className="flex h-full flex-col bg-gradient-to-b from-sky-400 to-sky-200">
        {/* 상단 바 */}
        {usesSharedChrome && <TopBar />}

        {/* 메인 콘텐츠 */}
        <main className="relative flex-1 overflow-hidden">
          <Outlet />
        </main>

        {/* 하단 네비게이션 */}
        {usesSharedChrome && <BottomNav />}

        {/* 토스트 컨테이너 */}
        <ToastContainer />

        {/* 로딩 오버레이 */}
        <LoadingOverlay />
      </div>
    </ParkEntry>
  );
}
