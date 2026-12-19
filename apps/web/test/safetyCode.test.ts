import { describe, expect, it } from 'vitest';
import { SAFETY_CODE_LENGTH, computeSafetyCode } from '../src/core/rtc/safetyCode';

const sdp = (fp: string) => `v=0\r\na=fingerprint:sha-256 ${fp}\r\n`;
const A = sdp('11:22:33:44:55:66:77:88');
const B = sdp('AA:BB:CC:DD:EE:FF:00:11');
const M = sdp('99:99:99:99:99:99:99:99');

describe('computeSafetyCode', () => {
  it('is identical on both ends (order independent)', async () => {
    const alice = await computeSafetyCode(A, B);
    const bob = await computeSafetyCode(B, A);
    expect(alice).toBe(bob);
    expect(alice!.split(' ')).toHaveLength(SAFETY_CODE_LENGTH);
  });

  it('differs when a man-in-the-middle substitutes a certificate', async () => {
    const aliceSeesMallory = await computeSafetyCode(A, M);
    const bobSeesMallory = await computeSafetyCode(B, M);
    expect(aliceSeesMallory).not.toBe(bobSeesMallory);
  });

  it('returns null without fingerprints', async () => {
    expect(await computeSafetyCode('v=0', B)).toBeNull();
  });
});
