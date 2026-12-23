# Crate Clash

A 3D online arena shooter for 2 to 16 players that runs in Chrome or Edge on Windows.

It is **not an Unreal Engine 5 project**. It is built with Three.js (graphics), Next.js (game server and
menus) and PostgreSQL (profiles, friends, stats).

## What is in the game

- 4 modes: Free For All, Team Deathmatch, King of the Hill, Gun Game
- 3 maps: Sunny Meadows, Dusty Outpost, Frostbite Village
- 5 weapons, headshots, rocket jumping, jump pads, health and power-up pickups
- Quick Play against bots (instant, offline in the tab, uses your chosen mode, map, bots and difficulty), public and private rooms with join codes and invite links
- Friend codes, online status, in-game invites, text chat
- Character customization, kill feed, multi-kill and streak callouts, scoreboard, leaderboard
- First and third person, four graphics presets

## Run your own dedicated server

Needs Node 20.9 or newer and PostgreSQL. Set `DATABASE_URL` in `.env`, then:

```
npm install
npx drizzle-kit push --dialect postgresql --schema ./src/db/schema.ts --url <your database url>
npm run build
npm start
```

That one Node process is the dedicated server. Live rooms are held in its memory, so run a **single
instance** on a normal server or PC. Serverless hosting will not work. Stats and profiles persist in the
database; matches in progress do not survive a restart.

| Variable | Needed | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `APP_URL` | if behind a proxy | Public address, used for Steam sign-in redirects |
| `STEAM_API_KEY` | no | Shows the Steam display name after linking |

In Edge or Chrome you can install the game as an app from the address bar.

## Controls

WASD move, Shift run, Space jump, mouse aim, left click shoot, right click zoom, 1-5 or wheel weapons,
Q last weapon, R reload, V first/third person, Tab scoreboard, Enter chat, Esc menu.

To try friends and invites on one PC, open a second window with `?guest=2` added to the address.

## How multiplayer works

- The server is authoritative: clients send inputs, never positions, health or hits.
- Movement physics in `src/game/shared` runs on both sides, for client prediction and reconciliation.
- Other players are interpolated 100 ms behind; hit detection rewinds to what the shooter saw.
- The server limits simulated time per client, so sending inputs faster does not speed a player up.
- Transport is Server-Sent Events (server to client) and batched HTTP POSTs (client to server).

## Steam

"Sign in through Steam" uses Steam OpenID to link an account. Achievements, Steam lobbies, the overlay
and store release are not included; those need a Steamworks app ID and a native build.

## Layout

```
src/game/shared   maps, weapons, physics (used by client and server)
src/game/client   renderer, characters, effects, audio, netcode
src/server/game   rooms, bots, matchmaking, stats
src/app/api       HTTP and streaming endpoints
src/components    menus and HUD
```
