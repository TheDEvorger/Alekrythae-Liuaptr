import { useCallback, useEffect, useState } from 'react';
import { DashboardPage } from '../ui/pages/DashboardPage';
import { LessonFlow } from '../ui/pages/LessonFlow';
import { LoginPage } from '../ui/pages/LoginPage';
import { api } from './api';
import { navigate, useRoute } from './router';

type Auth =
  | { status: 'loading' }
  | { status: 'offline' }
  | { status: 'anonymous'; local?: boolean }
  | { status: 'teacher'; name: string; capacity: number };

export function App() {
  const route = useRoute();
  const [auth, setAuth] = useState<Auth>({ status: 'loading' });

  const refreshAuth = useCallback(async () => {
    try {
      const me = await api.me();
      setAuth(
        me.authenticated
          ? { status: 'teacher', name: me.name ?? '', capacity: me.roomCapacity }
          : { status: 'anonymous', local: me.loginMode === 'local' },
      );
    } catch {
      setAuth({ status: 'offline' });
    }
  }, []);

  useEffect(() => {
    if (route.name !== 'join') void refreshAuth();
  }, [route.name, refreshAuth]);

  if (route.name === 'join') {
    return <LessonFlow key={route.roomId} kind="student" roomId={route.roomId} invite={route.invite} />;
  }
  if (auth.status === 'loading') return <div className="boot" aria-busy="true" />;
  if (auth.status === 'anonymous' || auth.status === 'offline')
    return (
      <LoginPage
        localMode={auth.status === 'anonymous' && auth.local}
        unavailable={auth.status === 'offline'}
        onLoggedIn={() => void refreshAuth()}
      />
    );
  if (route.name === 'teacher-room') {
    return <LessonFlow key={route.roomId} kind="teacher" roomId={route.roomId} />;
  }
  return (
    <DashboardPage
      teacherName={auth.name}
      capacity={auth.capacity}
      onLogout={async () => {
        await api.logout().catch(() => {});
        void refreshAuth();
        navigate('/');
      }}
    />
  );
}
