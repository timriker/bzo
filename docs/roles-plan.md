# Roles plan

A direction, not a decision: how one bzo instance could be any mix of the
jobs bzo does, so a list server, a proxy-only server and a game server are
the same program configured differently. What is built today is
[installation.md](installation.md) ("Several games", "Proxying BZFlag
servers") and [list-server.md](list-server.md).

## Why

bz.rikers.org is the list server and the main development game server at
once. The list's work -- fetching and parsing BZFlag worlds, drawing
pictures, building `/list` -- runs on the thread every game shares, and
showed up as stalls of up to a second in all 45 games. A server that only
proxies, as whammo does, has to serve a map anyway, the empty one, because
there is no way to run no game.

## Roles

Each is switched on in `server.json`; an instance is whatever mix it names.

- **Games**, zero or more. `games` as today, with the main game becoming
  one of them rather than required.
- **Proxies**, zero or more. `proxies` as today.
- **List server**, on one instance of all of them. The key registry,
  validation, the BZFlag world tracker and its pictures, global bans, and
  `/list`. Needs no game.
- **Map library**, optional. See [map-archive-plan.md](map-archive-plan.md),
  "Visibility".

bz.rikers.org would be games, the list server and the library; whammo
proxies alone; a list server on its own, the list server alone.

## The list server knows only what it is told

Today the list server's own rows come from its process -- the code skips
the "round trip to itself" -- and so do its other games' rows and the Local
maps table. Instead it treats every instance alike, itself included: a row
exists because an instance reported and answered the call back. Then
nothing on `/list` depends on what game state happens to share the process,
and moving the list server to its own process or host changes nothing it
shows.

`/api/list-server/list` is the one feed. The HTML `/list` and the lobby
([lobby-plan.md](lobby-plan.md)) both render from it.

## `/list` elsewhere

An instance that is not the list server currently renders the whole list
from that feed. It might instead show its own games and proxies and link
to the list server's `/list`, which saves every instance rebuilding a page
of some 300 rows.

## Steps

1. **No game required.** An instance with no `games` and no main map:
   proxies alone, or the list server alone. Ends the empty-map workaround.
2. **List rendering from the feed.** `/list`'s HTML built by a module of
   its own from `/api/list-server/list` and nothing else -- no registry, no
   tracker, no local maps. Testable on its own, and what the lobby reuses.
   Until step 3, the same module can run in a worker thread so a page view
   holds no game; after it, that is not needed.
3. **The list server in its own process**, on this host under a name of
   its own, then wherever suits. Its stalls are then nobody's game's.
4. **Every row from reports**, the list server's own instance included.
5. **A short `/list` on other instances**, their own rows and a link.

## Open

- Where the map library lives once the list server is separate: with the
  list server, as content beside the pictures, or with each game server.
- Whether the list server keeps the reference copies of BZFlag worlds it
  imports for pictures, or draws and discards them.
