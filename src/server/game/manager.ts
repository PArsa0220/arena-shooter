import { randomBytes } from "node:crypto";
import { MAP_IDS } from "@/game/shared/config";
import type { Appearance, MapId, ModeId, RoomSettings, RoomSummary } from "@/game/shared/types";
import { randomCode } from "../auth";
import { Room, type Member, type RoomReporter } from "./room";
import { saveMatch, saveStats } from "./stats";

const databaseReporter: RoomReporter = {
  playerStats: (dbId, stats, won, finished) => void saveStats(dbId, stats, won, finished),
  matchResult: (code, mode, map, durationSec, results) => void saveMatch(code, mode, map, durationSec, results),
};

interface Session {
  code: string;
  memberId: number;
  playerId: string;
}

const MAX_ROOMS = 40;

/** The dedicated game server: owns every room and session in this Node process. */
class Manager {
  private rooms = new Map<string, Room>();
  private sessions = new Map<string, Session>();
  private sweeper: ReturnType<typeof setInterval> | null = null;

  create(settings: RoomSettings): Room {
    if (this.rooms.size >= MAX_ROOMS) throw new Error("The server is full. Try again in a minute.");
    let code = randomCode(5);
    while (this.rooms.has(code)) code = randomCode(5);
    const room = new Room(code, settings, databaseReporter);
    this.rooms.set(code, room);
    if (!this.sweeper) {
      this.sweeper = setInterval(() => this.sweep(), 2000);
      this.sweeper.unref?.();
    }
    return room;
  }

  get(code: string) {
    return this.rooms.get(code.trim().toUpperCase());
  }

  quickPlay(mode?: ModeId, map?: MapId): Room {
    const open = [...this.rooms.values()]
      .filter(
        (r) =>
          !r.settings.isPrivate && r.humans < r.settings.maxPlayers &&
          (!mode || r.settings.mode === mode) && (!map || r.settings.map === map),
      )
      .sort((a, b) => b.humans - a.humans);
    if (open[0]) return open[0];
    const pickedMode = mode ?? (Math.random() < 0.6 ? "ffa" : "tdm");
    return this.create({
      name: "Public Arena",
      mode: pickedMode,
      map: map ?? MAP_IDS[Math.floor(Math.random() * MAP_IDS.length)],
      maxPlayers: 16,
      isPrivate: false,
      botFill: 8,
      difficulty: "normal",
    });
  }

  join(room: Room, playerId: string, name: string, app: Appearance) {
    const member = room.join(playerId, name, app);
    const session = randomBytes(24).toString("hex");
    this.sessions.set(session, { code: room.code, memberId: member.id, playerId });
    return { session, memberId: member.id, code: room.code };
  }

  resolve(session: unknown): { room: Room; member: Member } | null {
    if (typeof session !== "string") return null;
    const entry = this.sessions.get(session);
    if (!entry) return null;
    const room = this.rooms.get(entry.code);
    const member = room?.members.get(entry.memberId);
    return room && member ? { room, member } : null;
  }

  leave(session: string) {
    const found = this.resolve(session);
    found?.room.remove(found.member.id);
    this.sessions.delete(session);
  }

  list(): RoomSummary[] {
    return [...this.rooms.values()]
      .filter((r) => !r.settings.isPrivate && r.humans > 0)
      .map((r) => r.summary())
      .sort((a, b) => b.humans - a.humans);
  }

  online() {
    let n = 0;
    for (const r of this.rooms.values()) n += r.humans;
    return n;
  }

  /** The room a profile is currently playing in, if any. */
  roomOf(playerId: string): Room | null {
    for (const s of this.sessions.values()) {
      if (s.playerId === playerId) return this.rooms.get(s.code) ?? null;
    }
    return null;
  }

  private sweep() {
    const now = Date.now();
    for (const [id, session] of this.sessions) {
      const found = this.resolve(id);
      if (!found) {
        this.sessions.delete(id);
        continue;
      }
      const m = found.member;
      const disconnected = !m.listener && now - m.detachedAt > 10000;
      const idle = now - m.lastInputAt > 5 * 60000;
      if (disconnected || idle) {
        found.room.remove(session.memberId);
        this.sessions.delete(id);
      }
    }
    for (const [code, room] of this.rooms) {
      if (room.humans > 0) room.emptySince = null;
      else {
        room.emptySince ??= now;
        if (now - room.emptySince > 20000) {
          room.destroy();
          this.rooms.delete(code);
        }
      }
    }
  }
}

// One instance per process, shared by every route handler bundle.
const globalStore = globalThis as typeof globalThis & { __crateClash?: Manager };
export const arena = (globalStore.__crateClash ??= new Manager());
