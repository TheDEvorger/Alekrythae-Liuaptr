/**
 * Invite link helpers. The invite token lives in the URL fragment (`/j/<id>#<token>`),
 * so link-preview crawlers (WhatsApp, Telegram, ...) never send it to our server.
 */
import { tr } from './i18n/tr';
import { ensureRoomSecret } from '../core/rtc/roomSecret';

export const absoluteInviteUrl = (invitePath: string, origin: string = location.origin): string => {
  const url = new URL(invitePath, origin);
  const roomId = /^\/j\/([A-Za-z0-9_-]{6,64})$/.exec(url.pathname)?.[1];
  if (roomId && url.hash && !url.hash.includes('~')) url.hash += `~${ensureRoomSecret(roomId)}`;
  return url.href;
};

/**
 * Universal WhatsApp share link: opens the WhatsApp app on phones and WhatsApp Desktop/Web on
 * computers with the message pre-filled; the teacher only picks the student and taps send.
 */
export const whatsappShareUrl = (lessonTitle: string, inviteUrl: string): string =>
  `https://wa.me/?text=${encodeURIComponent(tr.invite.message(lessonTitle, inviteUrl))}`;
