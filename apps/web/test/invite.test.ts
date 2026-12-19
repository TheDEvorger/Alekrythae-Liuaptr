import { afterAll, describe, expect, it, vi } from 'vitest';
import { absoluteInviteUrl, whatsappShareUrl } from '../src/ui/invite';

const values = new Map<string, string>();
const storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => {
    values.set(key, value);
  },
};
vi.stubGlobal('localStorage', storage);
vi.stubGlobal('sessionStorage', storage);
afterAll(() => vi.unstubAllGlobals());

describe('WhatsApp invite link', () => {
  const url = absoluteInviteUrl('/j/room_abc123#tok.en-_value', 'https://brave-otter.trycloudflare.com');

  it('builds the absolute invite URL with the token kept in the fragment', () => {
    expect(url).toMatch(
      /^https:\/\/brave-otter.trycloudflare.com\/j\/room_abc123#tok.en-_value~[A-Za-z0-9_-]{43}$/,
    );
    expect(new URL(url).pathname).toBe('/j/room_abc123');
    expect(absoluteInviteUrl('/j/room_abc123#tok.en-_value', 'https://brave-otter.trycloudflare.com')).toBe(
      url,
    );
  });

  it('encodes the whole message so the # (and the token after it) survives wa.me', () => {
    const share = new URL(whatsappShareUrl('Matematik & Fizik', url));
    expect(share.origin).toBe('https://wa.me');
    expect(share.hash).toBe(''); // nothing leaked into wa.me's own fragment
    const text = share.searchParams.get('text') ?? '';
    expect(text).toContain('"Matematik & Fizik"');
    expect(text.endsWith(url)).toBe(true);
  });

  it('keeps a published address when the teacher panel is on loopback and includes the encryption key', () => {
    expect(
      absoluteInviteUrl(
        'https://brave-otter.trycloudflare.com/j/room_abc123#tok.en-_value',
        'http://127.0.0.1:8080',
      ),
    ).toBe(url);
    expect(absoluteInviteUrl(url, 'http://127.0.0.1:8080')).toBe(url);
  });
});
