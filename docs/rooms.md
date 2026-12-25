# Rooms

A room is one of the games a server runs: the main game, each of
`server.json`'s `games` ([installation.md](installation.md#several-games)),
and the rooms players open ([installation.md](installation.md#rooms)). A
browser moves between them on the socket it has, without a reload. What is
still to come is in [rooms-plan.md](rooms-plan.md).

## Ids

A game in `games` is the room named by its key there (`bzo`, `hix-ad`). The
main game is the room named by its map, without the extension (`hix`). A
room a player opens is named by its map and option tokens
(`public/js/room-tokens.mjs`):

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
choices make the same id: `mini-hix 2t -j`. A token wins over the map's own
`options` block. The id is the room's title on both lists.

## Opening a room

`/room <map> [tokens]` moves the player to that room, opening it if it is
not open. A map alone is the standing room that plays it, if there is one
(`/room hix_ad` is `hix-ad`). `/room` alone lists the rooms.

An opened room has its own port from `rooms.ports`, its own row on BZFlag's
list and its own log (`logs/room-<id>.log`). It closes `rooms.idleMinutes`
after the last person leaves: off both lists, its port and bots gone.

An admin closes any room a player opened with `/room close <room>`; anyone
in it moves to the main room first.

## Restarts

A restart keeps the rooms players opened. On the way down the server writes
them to `rooms.json` beside `server.json`, with their ports, and every
game's scores to its own file (`scores.json` for the main game,
`scores-<log name>.json` for the rest). On start it reopens each room on its
old port, with the idle timer running, and a player who rejoins soon gets
their score back. A page whose room it remembers reconnects into it, on the
old port even if it arrives before the room is reopened.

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
opened again from its id, so whoever comes back first opens it and the rest
join; an id that names no map here is ignored, and the socket gets the game
of the port it arrived on.
