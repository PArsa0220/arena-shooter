import type { Appearance, Command, Difficulty, MapId, ModeId, ServerMsg } from "@/game/shared/types";
import { Room, type Member } from "@/server/game/room";
import type { Connection, NetStatus } from "./net";

export interface OfflineMatch {
  name: string;
  appearance: Appearance;
  mode: ModeId;
  map: MapId;
  /** Players to fill the arena with, including you. */
  bots: number;
  difficulty: Difficulty;
}

/**
 * Offline play: the same room and bot code the dedicated server runs, ticking inside this tab.
 * Nothing is fetched, so no account and no connection are needed.
 */
export class LocalConnection implements Connection {
  readonly offline = true;
  ping = 0;
  private readonly room: Room;
  private readonly member: Member;

  constructor(match: OfflineMatch, onMessage: (msg: ServerMsg) => void, onStatus?: (status: NetStatus) => void) {
    const players = Math.max(0, Math.floor(match.bots));
    this.room = new Room("OFFLINE", {
      name: "Offline practice",
      mode: match.mode,
      map: match.map,
      maxPlayers: Math.max(2, players),
      isPrivate: true,
      botFill: players,
      difficulty: match.difficulty,
    });
    this.member = this.room.join(null, match.name, match.appearance);
    // Messages are deferred so the engine has finished starting before the first one arrives.
    this.room.attach(this.member, {
      send: (data) => queueMicrotask(() => onMessage(JSON.parse(data) as ServerMsg)),
      close: () => {},
    });
    queueMicrotask(() => onStatus?.("connected"));
  }

  send(cmd: Command) {
    this.room.input(this.member, [cmd], 0);
  }

  chat(text: string) {
    this.room.chat(this.member, text);
  }

  flush() {}

  close() {
    this.room.destroy();
  }
}
