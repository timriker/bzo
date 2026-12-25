# Rooms plan

Games a player starts from the client, rather than games an operator lists
in `server.json`. A room has a map and options, a BZFlag port while it is
open, a row on the bzo and BZFlag lists, and it closes a while after the
last person leaves. The screens are in [ui-plan.md](ui-plan.md#flow).

Builds on [multi-map-plan.md](multi-map-plan.md): a room is a `Game`
created at run time instead of at startup, and worlds load on demand as
its step 8 describes. Rooms are also how bzo scales to every map in the
index and how offline play joins the same model: a game is a room, wherever
it runs.

## What a room is

- A map from the map index, and options: mode (capture the flag, free for
  all, rabbit, hunt), flags, jumping, ricochet, shots, bots, time limit.
- An id and a name, both made from the map and options (below).
- A BZFlag port from a pool, held while the room is open.
- An owner: the player who created it, who runs it (see "Owned rooms").
- Open or unlisted. An unlisted room is joined by its link and never
  reaches either list.

## Naming rooms

A room is named by what it plays: the map, then short option tokens for
whatever differs from the map's own defaults.

A first set, in the order an id writes them; options people change often
can earn a token later:

| Token | Option |
| --- | --- |
| `ctf`, `ffa`, `open`, `rabbit` | game type: capture the flag, team free for all, free for all with no teams, rabbit chase |
| `2t` ... `4t` | colour teams in play |
| `+f` / `-f` | superflags |
| `+j` / `-j` | jumping |
| `+r` / `-r` | ricochet |
| `+tk` / `-tk` | team kills |
| `s1` ... `s9` | shots |
| `t15` | time limit, minutes |
| `g5` | score or captures that end the match |
| `b4` | bots |

`+` always means on and `-` off. bzfs's own switches are not that tidy --
its `-j` *turns on* jumping and `+r` ricochet (`CmdLineOptions.cxx:825`,
`:1091`) -- so bzo borrows the letters, not the signs.

The same tokens serve as:

- **The id**, in a fixed order with the map's defaults dropped:
  `mini-hix`, `mini-hix 4t -j`; as a link, `/r/mini-hix/4t/-j`. The same
  choices always make the same id, whoever makes them and whenever.
- **The title** on both lists: `mini-hix 4t -j`. BZFlag caps a title at 127
  characters (`CmdLineOptions.cxx:1044`); a set of options too long for it
  keeps the map and the first tokens and ends in a short hash, and the id
  does the same. The list's own flags already say jumping, ricochet and
  CTF to a BZFlag client, so the title can stay short.
- **A winner after it.** A plugin may add a few words after any room's
  title on both lists (`bz_setPublicDescriptionSuffix`): the laptimer adds
  today's fastest registered player (`hix today Tim 1:02.3`). Other rooms
  name the player in front right now -- the top scorer, or the rabbit in a
  rabbit chase -- always a player, never a team, to show the room is
  played. Over 127 characters, the words after the title are cut, never the
  title.
- **What a player types**: `/room mini-hix 4t -j` joins that room, or
  creates it if it is not open; the Create screen writes the same tokens.
- **A search** on the Rooms screen and `/list`: `hix -j` finds every hix
  room without jumping.
- **The name spelled out** on the Rooms screen: "Mini Hix · 4 teams · no
  jumping".

What this buys:

- **No duplicates.** Creating a room that is already open joins it instead.
- **A stored room can come back.** The id names everything needed to build
  it, so a room that closed, or a restart, does not strand a player whose
  page remembers it.

Two kinds of room fall outside it:

- **Unlisted rooms** take a random code (`k7q2xd`), so a private game never
  meets strangers who chose the same options.
- **Standing rooms** from `server.json` take only a base name there
  (`hix`, `night-race`) and never close. Their options are the server's and
  do not change, so the lists carry the base name alone; the Home and Rooms
  screens show the options beside it. `server.json`'s `games` become these,
  so there is one kind of game. One of them is `default`: the room a server
  runs for whatever map is being worked on, whose map and options change
  with the server's config rather than with its id. bz.rikers.org runs `empty`, the
  main game and where a page with no room waits, and `bzo`, both with no
  bots, then hix, mini-hix, hix_ad and Night Race.

## Owned rooms

A room is its port, as a bzfs is, and its creator runs it. The options
name how it was created, not what it is now.

- **The port is the room.** The link is `/r/<port>`, the page remembers the
  port, and the log is `room-<port>.log`. The tokens become how a room is
  created and what it is first titled, not what it is.
- **The owner is the creator, by BZID.** A creator signed in when they
  opened the room is admin in it, matched by BZID wherever they connect
  from; the room's config records it (`creator`). A guest's room has no
  owner: only the server's admins have rights in it. Admin in a room covers
  the map, every game setting, the match timer, bots, and restarting the
  room. Server-wide things stay the server's admins': bans, map upload, room
  limits, plugins, other games. The server's admins keep everything, in
  every room.
- **A room's settings are the room's.** They live in its config and
  `rooms.json`, never in `server.json`. That includes an admin applying
  them from inside a room.
- **A restart is the room's**, never the process's. The room closes and is
  rebuilt on the same port from its new config. bzo clients wait and rejoin
  that port as they do after a server restart. BZFlag clients lose the
  connection and reconnect to the port, as they would to a restarted bzfs.
- **Joining by options** (`/room mini-hix 4t`): an open listed room whose
  current settings match, else a new one. Two rooms may then play the same
  thing, since an owner may change theirs.

## Joining the remembered room

The page keeps the id of the room it was last in (`localStorage`), with the
map and options it was made from. On load:

- **Open:** join it straight away, skipping Home, as a reload or an
  auto-rejoin does now. This is what keeps testing on several devices
  cheap.
- **Closed, named by its options:** create it again and join it. Of
  several players who were in it, the first to come back creates it and the
  rest simply join. A player who finds themselves alone in it decides
  whether to stay or move.
- **Closed, an unlisted code:** Home, saying the room has closed.
- **Nothing kept:** Home, or the `default` room on a server that runs one.

A link names a room (`/r/<id>`) and wins over what is kept.

## Lifetime

1. **Create.** The client sends the map and options. The server checks them
   against the limits below, builds the `Game` (`createGame`), takes a
   port from the pool and opens its listeners.
2. **Announce.** An open room sends `ADD` to the BZFlag list for its port
   and appears in the bzo list report's `games`, as `server.json` games do.
3. **Run.** Like any game. Bots fill to the room's setting, never keep it
   open on their own.
4. **Idle.** When the last human leaves -- observers count, bots do not --
   a timer starts: 5 minutes. A join stops it.
5. **Close.** The timer runs out: `REMOVE` from the BZFlag list, the room
   leaves the bzo report, the listeners close, the port goes back to the
   pool and the `Game` is dropped. Its log stays; a saved replay stays.

## Restarts

The open rooms survive a restart:

- The server keeps a list of its open rooms (`data/`): id, map, options,
  port, and each player's score. Written when a room opens or closes and as
  scores change, at most every few seconds.
- On start it reopens them on the same ports, with the idle timer running,
  so a room nobody returns to closes as it would have.
- A bzo client that loses its connection waits for its room, polling as the
  reload does now (`reloadWhenServerIsUp`), and rejoins it once it is up.
- A player who rejoins within a few minutes gets their score back, matched
  by BZID when verified, else by callsign and the page's own id. After that
  the score is dropped.

## Ports

BZFlag clients can only be told apart by port
([multi-map-plan.md](multi-map-plan.md#what-a-bzflag-client-tells-the-server)),
so every room needs one while it is open. The pool is a range the front
proxy already forwards, TCP and UDP; bz.rikers.org's gw passes 5001-5299.
`server.json` names the range. A full pool refuses a new room with a
message, rather than queueing it.

Listeners coming and going is new: today every game's port opens at
startup and stays. Opening one is the mux's existing setup for a port;
closing it has to end that port's BZFlag sessions cleanly, which only
happens when nobody is left anyway.

## bzo clients: one connection, many rooms

bzo clients stay on 443, one origin, and move between rooms over the socket
they have, where today a socket's game is the port it arrived on and a game
switch is a page navigation.

- A socket carries the game it is in, set at connect from the port or the
  link (`/r/<room>`), and changed by a `joinRoom` message.
- `joinRoom` leaves the old game as a disconnect would (scores, flags,
  shots), enters the new one as a join, and sends that game's `init`. The
  client swaps worlds without a reload only for the Map Viewer (issue #68);
  a live map change still reloads the page. A room switch builds on the Map
  Viewer's swap, extended to the rest of `init`'s state (config, players,
  flags, scores).
- WebTransport and WebRTC attach by a token for the socket
  (`webTransportOffer`), so they follow the socket into the new game.
- One origin means one `localStorage`: settings, callsign and the offline
  cache stop being per port. A room's own link (`/r/<room>`) still opens it
  directly.
- A room's port also serves bzo clients, as every game's port does, for a
  link shared from the BZFlag list.

## Offline

Rooms are a server's. A device with no server plays practice against bots on
the maps it has kept, from the same Home: see
[practice-plan.md](practice-plan.md), step 6.

## Limits

Rooms cost the server a world, bots and a port, so creating one is bounded.
The limits live in `server.json`, and only an admin changes them:

- Rooms open at once, and rooms per creator. Guests may host, identified by
  address; more sign-in choices (other accounts than the forum's) will
  widen what a signed-in player may do later.
- Players across all rooms, and per room.
- Bots a room's creator may add, per room and across the server.
- A creation rate per address, as joins have.
- Memory: no new room past a resident-memory ceiling, since each room holds
  a world and a bot worker.
- Map size: a map past a size limit refused as a room, or kept to rooms an
  admin opens; the largest cost seconds and hundreds of MB to parse.
- Maps from the index only. An uploaded map is a separate question.
- Room names pass the chat filter, and an admin can close any room.

Built: rooms open, per address, players and bots per room and across the
server ([installation.md](installation.md#rooms)), and admin close. Still
to come: the creation rate, memory and map size.

## Steps

1. `joinRoom` between the games `server.json` already runs: one socket,
   switching games, world rebuilt from `init`. Built:
   [rooms.md](rooms.md).
2. Rooms created at run time from a map and options, named by their
   options, closed 5 minutes after the last human leaves; the remembered
   room joined on load. Built, with step 3: [rooms.md](rooms.md).
3. Ports from the pool, opened and closed with the room; `ADD` and `REMOVE`
   on the BZFlag list; rows in the bzo report. Built.
4. Dropped: Create opens a server room straight away, and offline play is
   practice's ([practice-plan.md](practice-plan.md), step 6).
5. Limits and admin close. Built: [rooms.md](rooms.md).
6. Restarts: the open rooms saved and reopened, clients waiting for their
   room, scores kept for a quick rejoin. Built.

7. Room settings saved to the room, not `server.json`, and a restart
   that rebuilds one room on its port with clients rejoining it. Built:
   [rooms.md](rooms.md#a-rooms-settings).
8. Owners: `creator` in the room's config, matched by BZID, and the
   Operator panel and commands scoped to the owner's room. Built:
   [rooms.md](rooms.md#owners).
9. The port as the room's id: the remembered port, joining by options as
   "Owned rooms" says. Built: [rooms.md](rooms.md#ids). A `/r/<port>`
   link is still to come; `/?room=<port>` serves meanwhile.
10. Standing games as rooms: a kept room, `idleMinutes` 0, set and
    cleared by an admin, and `/room adopt` to move `server.json` games
    into `rooms.json`. Built: [rooms.md](rooms.md#kept-rooms). `server.json`
    `games` stay for operators who want them in the config file.

## Open

- How Home, Rooms and Create map onto XR: a 3D lobby
  ([lobby-plan.md](lobby-plan.md)) or something like it, after the Settings
  row below.

## XR for now

A headset joins the `default` room, and changes rooms from the Settings
menu it already has: a Room row listing the open rooms, which sends
`joinRoom`. Home, Rooms and Create come to XR later, once how they map
there is settled.
