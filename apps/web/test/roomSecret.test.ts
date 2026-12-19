import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acceptRoomSecret,
  beginRoomSecretCleanup,
  ensureRoomSecret,
  forgetRoomSecret,
  getRoomSecret,
} from '../src/core/rtc/roomSecret';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    get length() {
      return values.size;
    },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (name: string) => values.get(name) ?? null,
    setItem: (name: string, value: string) => {
      values.set(name, value);
    },
    removeItem: (name: string) => {
      values.delete(name);
    },
  };
}

const local = memoryStorage();
const session = memoryStorage();
vi.stubGlobal('localStorage', local);
vi.stubGlobal('sessionStorage', session);
afterAll(() => vi.unstubAllGlobals());

const STUDENT_KEY = 'a'.repeat(43);

beforeEach(() => {
  local.values.clear();
  session.values.clear();
});

describe('room encryption key lifetime', () => {
  it('keeps the teacher key across calls until the room is forgotten', () => {
    const secret = ensureRoomSecret('room_one1');
    expect(ensureRoomSecret('room_one1')).toBe(secret);
    forgetRoomSecret('room_one1');
    expect(getRoomSecret('room_one1')).toBeNull();
    expect(local.values.size).toBe(0);
  });

  it("forgets a student's tab copy as well", () => {
    expect(acceptRoomSecret('room_one1', STUDENT_KEY)).toBe(true);
    forgetRoomSecret('room_one1');
    expect(getRoomSecret('room_one1')).toBeNull();
  });

  it('removes keys of rooms the server no longer lists and keeps active ones', () => {
    const kept = ensureRoomSecret('room_live');
    ensureRoomSecret('room_gone1');
    ensureRoomSecret('room_gone2');
    const cleanUp = beginRoomSecretCleanup();
    expect(cleanUp(['room_live', 'room_other'])).toBe(2);
    expect(getRoomSecret('room_live')).toBe(kept);
    expect(getRoomSecret('room_gone1')).toBeNull();
    expect(getRoomSecret('room_gone2')).toBeNull();
  });

  it('never removes a key created while the room list request was in flight', () => {
    const cleanUp = beginRoomSecretCleanup();
    const fresh = ensureRoomSecret('room_new1'); // created after the list request started
    expect(cleanUp([])).toBe(0);
    expect(getRoomSecret('room_new1')).toBe(fresh);
  });

  it('leaves unrelated storage entries alone', () => {
    local.setItem('derslink:debug', '1');
    local.setItem('liuaptr:encryption:', 'x'); // malformed room id
    ensureRoomSecret('room_gone1');
    expect(beginRoomSecretCleanup()([])).toBe(1);
    expect(local.getItem('derslink:debug')).toBe('1');
    expect(local.getItem('liuaptr:encryption:')).toBe('x');
  });
});
