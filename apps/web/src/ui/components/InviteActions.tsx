import { useState } from 'react';
import { tr } from '../i18n/tr';
import { absoluteInviteUrl, whatsappShareUrl } from '../invite';
import { Icon } from './Icon';

/** "Copy link" + "Send via WhatsApp" for one lesson invite. */
export function InviteActions({
  title,
  invitePath,
  className = '',
}: {
  title: string;
  invitePath: string | undefined;
  className?: string;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle');
  if (!invitePath) return null;
  const url = absoluteInviteUrl(invitePath);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setState('copied');
    } catch {
      setState('error');
    }
    setTimeout(() => setState('idle'), 2_500);
  };

  return (
    <div className={`invite-actions ${className}`}>
      <a
        className="btn btn--whatsapp"
        href={whatsappShareUrl(title, url)}
        target="_blank"
        rel="noopener noreferrer"
      >
        <Icon name="send" size={16} /> {tr.invite.whatsapp}
      </a>
      <button className="btn" onClick={() => void copy()} title={tr.dashboard.copyInvite}>
        <Icon name={state === 'copied' ? 'check' : 'link'} size={16} />
        {state === 'copied'
          ? tr.dashboard.copied
          : state === 'error'
            ? tr.errors.generic
            : tr.dashboard.copyInvite}
      </button>
    </div>
  );
}
