import { useEffect, useState } from 'react';
import { acceptRoomSecret } from '../core/rtc/roomSecret';

export type Route =
  | { name: 'home' }
  | { name: 'teacher-room'; roomId: string }
  | { name: 'join'; roomId: string; invite: string | null };

const ID = '([A-Za-z0-9_-]{6,64})';
const inviteKey = (roomId: string) => `derslink:invite:${roomId}`;

export function parseRoute(loc: Location = window.location): Route {
  let m = new RegExp(`^/r/${ID}/?$`).exec(loc.pathname);
  if (m) return { name: 'teacher-room', roomId: m[1]! };
  m = new RegExp(`^/j/${ID}/?$`).exec(loc.pathname);
  if (m) {
    const roomId = m[1]!;
    const [fromHash = '', secret] = loc.hash.replace(/^#/, '').split('~');
    if (secret) acceptRoomSecret(roomId, secret);
    if (fromHash) {
      // Keep the secret out of the address bar (screen shares, screenshots, history sync).
      sessionStorage.setItem(inviteKey(roomId), fromHash);
      history.replaceState(null, '', loc.pathname);
    }
    return { name: 'join', roomId, invite: fromHash || sessionStorage.getItem(inviteKey(roomId)) };
  }
  return { name: 'home' };
}

export function navigate(path: string): void {
  history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute());
  useEffect(() => {
    const onPop = () => setRoute(parseRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  return route;
}
