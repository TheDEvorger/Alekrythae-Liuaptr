import { randomBytes } from 'node:crypto';

/** 128-bit (default) cryptographically random, URL-safe identifier. */
export function randomId(prefix = '', bytes = 16): string {
  return `${prefix}${randomBytes(bytes).toString('base64url')}`;
}

export type IdFactory = (prefix?: string) => string;
export const defaultIds: IdFactory = (prefix = '') => randomId(prefix);
