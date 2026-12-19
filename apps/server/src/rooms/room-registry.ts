import { Room } from './room';
import type { IdFactory } from '../util/ids';

export class RoomRegistry {
  private readonly rooms = new Map<string, Room>();

  constructor(
    private readonly ids: IdFactory,
    private readonly now: () => number = Date.now,
  ) {}

  create(title: string): Room {
    const room = new Room(this.ids('r'), title, this.now());
    this.rooms.set(room.id, room);
    return room;
  }

  get(id: string): Room | undefined {
    return this.rooms.get(id);
  }

  delete(id: string): boolean {
    return this.rooms.delete(id);
  }

  list(): Room[] {
    return [...this.rooms.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  get size(): number {
    return this.rooms.size;
  }

  /**
   * Rooms have no maximum lesson duration ("unlimited"); they are only
   * collected after nobody has been connected for `idleTtlMs`.
   */
  collectIdle(idleTtlMs: number): Room[] {
    const t = this.now();
    const expired: Room[] = [];
    for (const room of this.rooms.values()) {
      if (room.hasConnectedSessions()) {
        room.lastActiveAt = t;
      } else if (t - room.lastActiveAt > idleTtlMs) {
        expired.push(room);
      }
    }
    return expired;
  }
}
