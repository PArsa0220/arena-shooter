import { index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import type { Appearance, MatchResults } from "@/game/shared/types";

export const players = pgTable("players", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 16 }).notNull(),
  friendCode: varchar("friend_code", { length: 8 }).notNull().unique(),
  appearance: jsonb("appearance").$type<Appearance>().notNull(),
  steamId: varchar("steam_id", { length: 20 }).unique(),
  steamName: text("steam_name"),
  kills: integer("kills").notNull().default(0),
  deaths: integer("deaths").notNull().default(0),
  assists: integer("assists").notNull().default(0),
  headshots: integer("headshots").notNull().default(0),
  doubleKills: integer("double_kills").notNull().default(0),
  tripleKills: integer("triple_kills").notNull().default(0),
  bestStreak: integer("best_streak").notNull().default(0),
  wins: integer("wins").notNull().default(0),
  matches: integer("matches").notNull().default(0),
  xp: integer("xp").notNull().default(0),
  lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Login tokens (only the SHA-256 hash is stored). */
export const tokens = pgTable("tokens", {
  hash: varchar("hash", { length: 64 }).primaryKey(),
  playerId: uuid("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const friendships = pgTable(
  "friendships",
  {
    playerId: uuid("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    friendId: uuid("friend_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.friendId] })],
);

export const invites = pgTable(
  "invites",
  {
    id: serial("id").primaryKey(),
    fromId: uuid("from_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    toId: uuid("to_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    roomCode: varchar("room_code", { length: 8 }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("invites_to_idx").on(t.toId)],
);

export const matches = pgTable("matches", {
  id: serial("id").primaryKey(),
  roomCode: varchar("room_code", { length: 8 }).notNull(),
  mode: varchar("mode", { length: 12 }).notNull(),
  map: varchar("map", { length: 16 }).notNull(),
  winner: text("winner").notNull(),
  durationSec: integer("duration_sec").notNull(),
  results: jsonb("results").$type<MatchResults>().notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Short lived one-time codes used by the Steam sign-in flow. */
export const authCodes = pgTable("auth_codes", {
  code: varchar("code", { length: 64 }).primaryKey(),
  kind: varchar("kind", { length: 12 }).notNull(),
  playerId: uuid("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at").notNull(),
});

export type PlayerRecord = typeof players.$inferSelect;
