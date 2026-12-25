# Rooms

A room is one of the games a server runs: the main game, each of
`server.json`'s `games` ([installation.md](installation.md#several-games)),
and the rooms players open ([installation.md](installation.md#rooms)). A
browser moves between them on the socket it has, without a reload. What is
still to come is in [rooms-plan.md](rooms-plan.md).

## Ids

A game in `games` is the room named by its key there (`bzo`, `hix-ad`), and
so is a kept room adopted from one (below). The main game is the room named
by its map, without the extension (`hix`). A room a player opens is its
port (`5299`), as a bzfs is. It is opened from
its map and option tokens (`public/js/room-tokens.mjs`):

| Token | Option |
| --- | --- |
| `ctf`, `ffa`, `open`, `rabbit` | game type |
| `2t` ... `4t` | colour teams, the first the map has bases for |
| `+f` / `-f` | superflags |
| `+j` / `-j` | jumping |
| `+r` / `-r` | ricochet |
| `+tk` / `-tk` | team kills |
| `s1` ... `s9` | shots |
| `t15` | time limit, minutes |
| `g5` | score that ends the match |
| `b4` | bots |

`+` is on and `-` off. Tokens are written in that order, so the same
choices make the same spec: `mini-hix 2t -j`. A token wins over the map's
own `options` block. The spec is the room's first title on both lists, and
what Home and Rooms call it.

## Opening a room

`/room <map> [tokens]` moves the player to an open room still playing that
spec, opening one if there is none; once its owner changes its map or
settings, a room plays its spec no more, and the same spec opens another.
A map alone is the standing room that plays it, if there is one
(`/room hix_ad` is `hix-ad`). `/room <port>` moves to that room. `/room`
alone lists the rooms, with their titles.

An opened room has its own port from `rooms.ports`, its own row on BZFlag's
list and its own log, named by port (`logs/room-<port>.log`). Its config
records who opened it: name, address, and BZID and registered callsign when
signed in. Home shows that callsign on the room's tile. Opening, restarting
and closing are logged in `server.log` and in the room's log. It closes
`rooms.idleMinutes` after the last person leaves: off both lists, its port
and bots gone.

An admin closes any room a player opened with `/room close <room>`; anyone
in it moves to the main room first. In a room, `/room idle` says how long
it stays open with nobody in it, and an admin sets that for the room with
`/room idle <minutes|12h|30d|never|default> [port]`. It is the room's
`idleMinutes`, 0 for never; a restart keeps it, and counts a kept room's
idle time across the restart. Kept rooms count against `rooms.max`.

## Kept rooms

A room whose `idleMinutes` is 0 never closes on its own: a server's
standing games, without `server.json`. `/room adopt <game|all>` (admin)
rebuilds `server.json` games as kept rooms, on the same ports and under the
same names, moves their players across and takes them out of `server.json`.
Their settings are then the room's, and a change restarts that room alone.
An admin adds one by opening a room and setting `/room idle never`, and
removes one with `/room close`, neither with a restart.

## Owners

A player signed in when they open a room is admin in it, matched by BZID
wherever they connect from (`creator.bzid` in its config). A room opened by
a guest has no owner, and only the server's admins have rights in it.

An owner has the Operator panel for the room, less the server's rows
(plugins, uploads, recordings, the list key, bans), and its match timer,
map and settings within `rooms.maxBots` and `rooms.maxPlayers`. Of the
operator commands, an owner runs `/countdown`, `/gameover`, `/set`,
`/reset`, `/setteam`, `/setmodel`, `/kill`, `/kick`, `/say`, `/mute`,
`/unmute`, `/mutelist`, `/flag` and `/mv` in the room, and `/room restart`
rebuilds it; an admin names any room by port, `/room restart <port>`. An
owner cannot kick, kill or mute a server admin.

## A room's settings

The Operator panel in a room changes that room's config, never
`server.json`. A setting changed drops the token it replaces, so the
panel's value wins over the map's. A live setting applies at once; any
other, the map included, restarts the room alone: it is rebuilt from its
config on the same port, its bzo players seated in the new game on the
sockets they have, and BZFlag clients disconnected to reconnect to the
port, as after a bzfs restart.

## Restarts

A restart keeps the rooms. The server writes them to `rooms.json` beside
`server.json`, with their ports and configs, on every change to them, so a
kept room outlives a crash; on the way down it writes every game's scores
to its own file (`scores.json` for the main game, `scores-<log name>.json`
for the rest). On start it reopens each room on its
old port, with the idle timer running, and a player who rejoins soon gets
their score back. A page whose room it remembers reconnects into it by its
port, even if it arrives before the room is reopened.

## Moving between rooms

- `init` says which room the socket is in (`room`) and lists every room
  (`rooms`): id, title, map, teams and how many people are playing.
- Home's Rooms panel ([home.md](home.md)), and the XR Player Options'
  Server row, offer the other rooms beside this server's proxied targets.
- Choosing one sends `joinRoom`. The server takes the connection out of its
  game as a disconnect would, seats it in the other, and sends that game's
  `init`; the page builds the new world and joins with its saved name.
- The UDP channel (WebTransport or WebRTC) is the old room's, so the page
  closes it and opens the one the new `init` offers.
- A BZFlag client's room is its port; `joinRoom` is a browser's only.

## The remembered room

The page keeps the room it is in (`localStorage` `room`) and asks for it on
connect (`/?room=<id>` on the WebSocket). A reload, an auto-rejoin after a
restart, or a new tab lands in the same room. A room that has closed is
gone: its port names nothing, and the socket gets the game of the port it
arrived on.
