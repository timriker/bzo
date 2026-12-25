# Many maps on one host

Hosting many games from one bzo process: 50, or every map in the index
(1549). A few always-loaded games run now, from `server.json`'s `games`
([installation.md](installation.md#several-games)); this is the plan for
the rest.

A port is a **game**, and a game has a current map. A map change (the
`mapchange` plugin, a vote) changes the map, not the port. "Map" below means
a game whose map is fixed.

## What a BZFlag client tells the server

Nothing that names the map. The client resolves the name, connects, sends
`BZFLAG\r\n\r\n` (`version.h:31`, `ServerLink.cxx:209`), and the server
answers its version. `MsgEnter` carries callsign, motto, token and version,
with no hostname. 50 DNS names pointing at one address all reach the same
socket, so a BZFlag client can only be told apart by **address or port**.
The list server advertises `host:port` too.

Separate addresses would do it on IPv6, where a host has plenty, but most
BZFlag players use IPv4. That leaves **one port per game**: 50 TCP and 50
UDP ports, all opened by the one process.

bzo clients use the game's port too: it is open anyway, and the port mux
already serves the web app, WebSocket and WebTransport on a BZFlag port. The
game's `/list` row links to `https://bz.rikers.org:5156/`.

## First step: three games

`server.json` names each game, its map and its BZFlag port:

```json
"games": {
  "hix":       { "map": "hix.bzw",       "port": 5156 },
  "hix-ad":    { "map": "hix_ad.bzw",    "port": 5157 },
  "timetrial": { "map": "timetrial.bzw", "port": 5158 }
}
```

A game can set what a single server sets today (style, shots, bots,
plugins); anything it leaves out comes from the top level. 5154 stays the
default game; 4154 is the reference bzfs.

`/list` shows one row per game, as if each were its own server: its own
list server entry (`host:port`) for BZFlag clients, and a bzo link to the
same port (`https://bz.rikers.org:5156/`).

Three always-loaded games are enough to prove the `Game` split, ports,
routing, logs, plugins and `/list`. Loading on demand, the bot pool and the
list policy come after, when the count grows.

## bzo connections

**By port.** Each game's port carries everything for that game, BZFlag and
bzo alike: the port mux (`server/bzflag-server.cjs`) hands a TLS or HTTP
opening to the web app, so a game's port serves the page, its WebSocket and
WebTransport. The socket's game is the port it arrived on. Nothing new goes
on the socket URL. Each game's port hands its connections to the one
`WebSocketServer` tagged with its game, and `acceptConnection` puts the new
`Player` in that game's `players`. `?proxy=`, `?watch=` and `?replay=` go on
working as they do (`server.js:18615`).

**Not by hostname.** A wildcard name per game (`hix.o.bzflag.org`) was
considered and set aside: BZFlag clients still need a port per game, so
names only win readability. If bzo clients ever need 443 to get through a
firewall, one name on 443 with the game in the path (`/hix`) does it
without a wildcard certificate. Games reached that way share one origin.
That needs the gw HAProxy passing TCP 443 to bzo, and UDP 443 for
WebTransport (else the client falls back to WebSocket).

**UDP follows the socket.** WebTransport and WebRTC attach by a token
handed out in `init` over the WebSocket (`webTransportOffer`,
`server.js:18157`), so they land in the socket's game whichever UDP port
they arrive on. WebTransport offers the game's own port.

**Each game is its own origin**, as each `/list` row already is
(`list-server.md`). Sign-in carries over: cookies ignore the port, and the
session cookie is per host. `localStorage` doesn't, so settings, callsign
and the offline cache are kept per game port, and again per DNS name. That's
how bzo instances on separate ports behave today. Sharing settings is the
settings sync idea, not part of this.

A switch of game is a navigation to the other game's URL. Auto-rejoin
reconnects to the same origin, so a restart puts a player back in the game
they were in.

## One process, worlds loaded on demand

Most of 50 maps sit empty most of the time. An empty map needs no world in
memory:

- **Probes.** The handshake, UDP ping, `MsgQueryGame` and `MsgQueryPlayers`
  answer from config and player counts (`bzflag-server.cjs:262`). These are
  what bzfquery and stats sites send. Every port answers them whether or not
  its world is loaded. A map's `options` block can set style, jumping, shots
  and the like, so the map index keeps each map's effective settings and
  world hash, and idle ports answer from those.
- **The world a client downloads is already on disk.** BZFlag clients get
  `<md5>.bwc` (`getWorld` returns a path, `server.js:14635`); bzo clients get
  `<hash>.json` from the map cache. Neither is held in memory.
- **The world the server simulates** (obstacles, teleporters, zones) is only
  needed once a player joins. It loads from the v8 cache
  (`data/cache/live/*.v8`, `server.js:7761`). `getWorld` is already awaited
  before the client's `MsgWantWHash` is answered, so the load fits there,
  after the version reply and well inside the client's 10 s timeout.
- **Unload** a world N minutes after its last human leaves. Bots don't keep a
  map loaded.

Shared once, not per map: bans, sessions and BZIDs, list server keys and
registration, TLS, the web app and its precompressed assets, Node itself.

## Measured

The live server, current map (138 obstacles, `mapSize` 800), 3 fill bots and
4 players, sampled each minute for ten minutes after a restart:

| | MB |
|---|---|
| process RSS | 315 at start, 568 after 10 min, 700+ after hours |
| main JS heap used | 50-62, flat |
| bot worker JS heap used | 21, then climbing to 92 |
| loaded world | ~2 (mesh vertices and texcoords ~0.5 of it) |
| replay buffer | 1-5, capped at 16 (`bzo-recorder.cjs`) |
| 3098 listening sockets | 17 |

What the main heap holds: ~14 MB compiled code, ~6 MB source text
(`server.js` alone 1.9), ~5.6 MB of the 20-odd `.po` translation files, kept
whole by the sliced strings parsed out of them, and the world. Sessions,
bans, scores and players are too small to show.

**Bot route graphs are the growth we can name.** `createRouter`
(`autopilot-world.mjs`) caches one graph per kind: ground, normal jump,
Super Jump, wings, burrowed, each with and without Oscillation Overthruster's
phasing. A bot that picks up a flag builds its kind's graph. Measured on
this map: ~14 MB and ~0.5 s per graph. Each kind a game reaches stays until
the worker ends. Area drives the size (4-unit cells). A `mapSize` 1600 map
should be ~55 MB per graph, but that's an extrapolation, not a measurement.

**Not all of the growth is explained.** Native memory (RSS minus both JS
heaps) went from ~170 to ~340 MB in the same ten minutes. Route graphs are
ArrayBuffers, outside the bot heap figure, so part of that is them. Every
kind at once (up to ten, ~140 MB) would barely cover it, and the bot heap
itself grew by 70 MB as well. RSS hadn't
levelled off at ten minutes and was 700+ MB after hours. Before building on
these numbers: log the bot worker's own `process.memoryUsage()` and find out
whether RSS plateaus. If it doesn't, that's a leak to fix with or without
multi-map.

A second run, every 5 minutes for 40 minutes with the bots idle and nobody
playing, narrows it:

| | 19:56 | 20:06 | 20:21 | 20:36 |
|---|---|---|---|---|
| RSS | 267 | 388 | 422 | 441 |
| main JS heap (used/total) | 53/58 | 61/69 | 62/70 | 66/77 |
| bot worker heap + ArrayBuffers | 19 + 18 | 19 + 18 | 20 + 18 | 19 + 18 |

RSS grew 174 MB while both JS heaps stayed flat and the route graphs (bot
ArrayBuffers) held at 18 MB. So the growth at rest is native memory, not
JavaScript: glibc's arenas, or a native module (WebTransport's quiche,
WebRTC's werift, brotli). It was slowing -- 121, then 34, then 19 MB per
quarter hour -- but hadn't stopped. Memory is to be watched as the work
goes on rather than settled before it; a game per process multiplies
JavaScript state, not this.

The fixed part is native: Node, V8's reserved-but-unused heap, and glibc
arenas per thread (main, bot worker, libuv pool, WebTransport).

`SIGUSR1` is `forceClientReload` here, not the inspector, so heap figures
come from `v8.writeHeapSnapshot`, `worker.getHeapSnapshot` and
`worker.getHeapStatistics`.

## How it scales

| | per |
|---|---|
| code, translations, sessions, bans, BZIDs, Node | process, once |
| idle map | ~10-20 KB and two sockets (estimate) |
| active map: world | 1-20 MB |
| active map: replay buffer | up to 16 MB |
| active map with bots: route graphs | ~14 MB per graph at 800 (~55 at 1600, estimated), times the kinds reached |
| player | small in the heap; WebRTC/WebTransport native state not measured |

Route graphs dominate. Without limits, 20 active big maps whose bots have
touched every flag would hold several GB of them. The replay buffer is next:
16 MB times every active map.

## Bots

Fill bots run in `server/bot-worker.cjs` with their own copy of the world
and route graphs (`public/js/bot-host.mjs`, `nav.mjs`). A game's fill bots,
and the worker with them, exist only while a person is joined: the worker
starts on the first join, the bots come once their routes are built (2 s on
hix, 11 s on TimeTrial), and all of it goes 30 s after the last person
leaves ([installation.md](installation.md#bots)). Routes are rebuilt each
time, not kept on disk: a few seconds without bots is fine.

- Drop a graph kind that no bot has routed on for a while.
- A small pool of bot workers, about one per core, each holding several
  active maps, rather than a V8 isolate and malloc arena per map.

## Plugins

- **Game plugins** (koth, keepaway, ctfoverseer, timelimit, ...): built as a
  plugin host per game, each requiring the plugin afresh, so `this`, events,
  slash commands, timers and options are the game's
  ([plugins.md](plugins.md)). An operator's plugin that keeps state in
  module-level variables would leak across games; the docs say so.
- **Process plugins** (matrix, discord): one instance, one connection,
  loaded in the main game. Matrix hears every game
  ([matrix.md](matrix.md), "Several games"); left is Discord, which still
  hears the main game only. Matrix's BZID links and power levels are already
  global, which fits one shared account list. Open: whether a member in the
  room may send to a game other than the busiest, by replying to a tagged
  line or with a `map:` prefix; commands already pick one with `!use`.
- **Matrix rooms:** a room per map is fine for a handful of maps and
  ridiculous for 1549. Default to one room with each line tagged by map, and
  let `rooms` give a busy map its own room in the existing `space`.
  `groupRooms` stays as it is.

## All 1549 maps

The same design taken to every map in the index.

- **Idle maps:** a config, a metadata row and two sockets each. Estimate
  ~10-20 KB of JS each, plus 17 MB of sockets for all of them: well under
  100 MB in total. File descriptors: 3098, against a limit of 524288.
- **Active maps are bounded by players, not maps.** Without the route graph
  limits above, 20 busy maps with bots could reach several GB. With them,
  roughly world + replay + one or two graphs each: about 1-2 GB on a 15 GB
  host. CPU then limits first: every active map ticks on the one main
  thread.
- **Disk:** bzo world JSON is 30 KB-2 MB per map, the v8 cache about
  0.7 MB, plus `.bwc` and overview. Build on first join and
  prune least recently used, rather than prebuilding 1549 of each.
- **Ports:** 1549 contiguous TCP+UDP pairs. The gw HAProxy forward and any
  UDP NAT need the whole range.
- **The list server is the real limit.** The BZFlag client sorts by
  players (1000 per non-observer), with a random 0-500 tie-break among
  servers with the same count, never by name (`ServerItem.cxx:219`). So
  occupied servers stay on top, but 1549 empty entries would bury every
  other empty server, and that's 1549 ADD requests per refresh. Advertise
  only maps with players plus a few standing ones. The rest stay reachable
  by `host:port` and from bzo's map browser. A BZFlag player can't pick an
  unlisted map they don't know about, which is the cost. A map gets players
  when a bzo player starts it from the browser, and then it's listed.
- **Watching map files:** today the server restarts when its map file
  changes. With 1549 maps, a change reloads that game only, and only when it
  is next loaded.

## The work

[proxy-plan.md](proxy-plan.md#multi-world-is-a-fork-not-a-next-step)
lists it: `server.js`'s top-level game state (`OBSTACLES`,
`TELEPORTER_GRAPH`, `MAP_ZONES`, `players`, `flags`, `GAME_CONFIG`,
`matchClock` ...) moves into a `Game` object, and `broadcastAll` becomes
`game.broadcast`. `server.js` is ~20,000 lines with ~500 top-level
declarations, so sorting process state from game state is most of the
work. In steps:

1. **Memory growth**, measured ("Measured"): native, not JavaScript, and
   slowing. Watched as the work goes on.
2. **Inventory**, below: which of `server.js`'s state is per game, and how
   the modules reach it. Step 3 follows it.
3. **One `Game`, still one map.** Move game state into it a subsystem at a
   time -- world; players and teams; flags and shots; match clock and
   scores; bots; replay recorder -- with `npm run check` after each. No
   behavior change, so each is its own commit. State moves under its
   global's own name (`game.OBSTACLES`), by a scope-aware rewrite that
   leaves same-named locals alone. Done for every subsystem: 1,074
   references; a headless drive, shot and bot game match the code before
   it, anti-cheat warnings included.
4. Per-game logger: each game writes `logs/<map>.log`. Process-wide events
   (bans, list server, startup) stay in `server.log`.
5. Plugin instances per game, as above: a plugin host per game, running
   `Init`, timers and the tick as that game's work. The loader requires a
   plugin afresh on each load, so each host has its own module and `this`.
   Done for the one game. Left for step 7: Matrix and Discord load once, in
   the process's host, not per game.
   `game` itself is now a proxy for the game the work belongs to
   (`currentGame()`), so the same code serves whichever game runs it. A
   lookup through it costs about 90 ns; three active bots make 4,000-16,000
   a second, at most 0.15% of a core.
6. Per-game config. Done: `serverConfig` is a proxy like `game`, reading
   the game's own settings over `server.json`'s
   ([installation.md](installation.md#several-games)). Left: where scores,
   `botStats` and saved replays go, all still one per process.
7. **Several games** from `server.json`'s `games`, worlds always loaded.
   Done. The startup that builds a game is 67 `gameSetup` steps in file
   order, run for the main game as the file loads and again by
   `createGame` for each entry. Each game has its own port, BZFlag world,
   ADD and log; the mux tags a socket with its port's game, and HTTP,
   WebSocket, BZFlag, WebRTC and WebTransport work runs as that game. The
   report carries `games`, each verified at its port like an alternate
   name, and `/list` shows a row per game. Tested with hix, hix-ad and
   TimeTrial on 5156-5158: browsers locally and through the gw, the 2.4.33
   client on hix-ad, the world over HTTP from each port. Flag effects are
   kept per config (`useFlagEffectsSource`), and `TANK`'s dimensions are laid
   in as each game's work starts (`setGameEnterHook`), not after an `await`.
   Left: `[PERF]`
   and `[MEM]` count the main game's players and bot worker only; a map
   file change restarts every game; and TimeTrial's conveyors warn of
   drift for players and bots, not yet checked against TimeTrial as the
   only game.
8. The map index keeps each map's effective settings and world hash; load
   worlds on demand and unload them when empty.
9. Bots: no bots on an empty game (done); a shared worker pool; route
   graphs dropped when unused.
10. List only populated games plus a few standing ones, once there are too
    many to list; the join dialog becomes a game browser.
11. Only if firewalls call for it: 443 for bzo clients, the game in the
    path (`/hix`). [rooms-plan.md](rooms-plan.md) goes further: bzo
    clients stay on 443 and switch games over one socket.

## Inventory

`server.js`'s top-level mutable state, sorted for step 3: 154 bindings,
82 per game, 64 process-wide, 8 to decide.

Per game, by subsystem (the move order in step 3):

- **World:** `MAP_SOURCE`, `OBSTACLES`, `TELEPORTER_GRAPH`, `MAP_ZONES`,
  `WORLD_WEAPONS`, `mapServerOptions` and the other `map*` values,
  `LIVE_MAP`, the teleporter indexes, `BASES_BY_TEAM`, `TEST_SPAWNS`.
- **Players and teams:** `players`, `reservedPlayerNumbers`, `rejoinList`,
  `savedScores`, `rabbitPlayerId`, `playersApiCache`.
- **Flags and shots:** `flags`, `teamFlagTimeouts`, `projectiles`,
  `SHOT_LIMITS`, the game loop's timing.
- **Match clock and scores:** `matchClock`, `teamScores`, `countdown`,
  `pollArbiter`.
- **Bots:** `bots`, `botWorker` and its state, fill settings, `botsIdle`.
- **Recorder:** `recorder`, `recordFile`.
- **Config:** `GAME_CONFIG`, `liveBzdb`, plugin BZDB defaults, plugin flag
  and poll types; and the values fixed at load that follow from them
  (`TEAM_MODE`, `GAME_TYPE`, `CTF_ENABLED`, `SUPER_FLAGS`, ...).
- **Port:** `bzflagServer`, `bzflagWorld`, `bzflagWorldReady`, the BZFlag
  list queue, `bzflagPublicAddr`, the move batches.

Process-wide stay as they are: sessions, bans and the master lists, the
list server and its keys, proxies, the map index and registry, caches,
uploads, the HTTP app, the plugin host.

To decide: `wss`, `UDP_CHANNELS` and `webTransport` (one shared, routed by
port, as "bzo connections" says), `webTransportTokens` (shared: a token
finds its player), `savedConnects`, `botStats`, `replayRooms`.

The hard part is how modules see game state. `messages-play.cjs`,
`messages-operator.cjs` and `bzfs-proxy.cjs` take it once through
`useServer`, copying references into module-level variables (about 105 in
`messages-play` alone); each needs a game passed per call instead.
`PLUGIN_API` is frozen and closes over game globals, so it is built once
per game. `bzflag-server.cjs`, the native translator and the recorder
already take callbacks, so they follow a game by being created per game.

## Trade-offs

- **One crash or restart takes down every game.** That includes every
  deploy and, in development, every nodemon restart on an edit. Separate
  processes would isolate them.
- **One main thread.** Node runs every active game's tick on one core.
  That's fine while a few maps are busy at once. If that stops being true,
  active games can move to `worker_threads` later and still share the
  process-wide lists.
- **Per-map commands.** The operator panel, `/countdown` and `/record` act
  on the caller's game. Bans and admin rights stay global.

## Open questions

- Port range, and its firewall/`upnp` rules.
- Cross-map chat: probably none, matching upstream.
