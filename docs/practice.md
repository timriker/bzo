# Practice

A match against bots in the browser, on any map this server holds or any
public bzfs server's, offline once loaded. Nothing goes to a server while it
runs: the game is a Worker in the page. [practice-plan.md](practice-plan.md)
is what is still unbuilt.

## Starting one

- **Home.** The Rooms panel's Practice button lists every map here; Play
  practises the one chosen at the last level ([Offline](#offline) for the
  same with no server).
- **`/list`.** Every map this server holds has a Practice button, and so
  does every bzfs server where the operator set `viewOtherServers`.
- **A link.** The same thing by hand:

```text
https://<this bzo>/?practice=<level>&map=<file>&bots=<n>
```

| Parameter | Values | Otherwise |
| --- | --- | --- |
| `practice` | `easy`, `normal`, `hard` | this browser's last level, at first `normal` |
| `map` | a map file this server lists, or `import-<host>_<port>.bzw` | the last world played |
| `bots` | 0 to 15 | this browser's last count, at first 3 |

The chat says where you are and how to leave: "Offline, against bots, in
hix.bzw. Esc opens Home, where Rooms chooses where to play."
A reload starts the same practice or view over.

The arena is yours, so `/set` and `/reset` work there as an admin's do on a
server, for this page only: `/set _syncTime 1795377240` holds the sky at one
instant. A reload starts from the map's own values again.

## Settings

The Operator panel (O) is anybody's in practice, titled Practice, and sets
their own game rather than the server's. It shows only what practice plays
by: Map, Shot Max Active, All shots ricochet, Jumping, Bot Fill (how many
bots) and Level. Restart starts practice again on the choices, at the link
that plays them.

The level and the number of bots are kept in this browser for every map;
shots, ricochet and jumping are kept for the map they were set on, laid over
the map's own as its options are (`public/js/practice.mjs`). The panel gains
rows as practice gains what they set.

**Map Viewer** is practice with nobody else in it: `?viewmap=<file>`, with
its `cam=` and `pos=`, and Map Viewer as the team on Home, open the map
offline with no bots and you an observer, free to roam or drive. You are not
on the server while you look: its game, chat and voice are not with you.

## The bots

Every bot is Ace (`public/js/autopilot.mjs`). The level is his skill
(`ACE_LEVELS`): how late he reacts and how many of his shots he takes,
raised while he is behind the best foe and lowered while he is ahead. At
hard he plays his best until he is well ahead of everyone, as on a server.

Your own autopilot is on offer too (9), even where a bzfs server sets
`_disableBots`: it runs in your browser and plays nobody real.

## The map's game

The game follows the map:

- **Capture the flag** where two colour teams or more have a base. You join
  the first of them unless you pick another; the bots alternate between your
  team and the rest. Each base has its team flag, and a capture sends it home,
  moves the team scores by the server's rule and kills the losing team.
- **Rabbit Chase** where the map's options say `-rabbit`. Everyone hunts
  until the game makes them the rabbit, picked as `-rabbit` says.
- **Free-for-all** otherwise: rogues where the map allows them, else each bot
  on another team.

Superflags come as the map deals them. A shell, a Laser, a Shock Wave, a
Guided Missile and a Super Bullet fly as they do on the server.

## The map's settings

`/api/practice/<file>` answers with the map and the config this server deals
its maps by; the page lays the map's own `-ms`, options and BZDB over that
from the world it downloads to draw it (`practiceConfig`), as a server
running it would. For a bzfs import that is its server's: jumping only
where its `-j` allows it, ricochet where its `+r` does, and its `-s` count of
flags from every flag its `-f` leaves. For one of this server's maps,
jumping and flags start from this server's settings, and the map's own
options go over them.

An import is fetched first when it is not held here, as `?viewmap=` does. A
bzfs server's plugins do not come with it. `_disableBots` does not either.

The client keeps the answer per map, so the same link opens again with no
server.

## How it runs

`public/js/offline-worker.mjs` answers the page's game connection
(`port-transport.mjs`) as a server would. It plays the way a proxied bzfs
does ([proxy.md](proxy.md)): your client traces every shot and declares its
own death (`clientTracesShots`), and each bot decides its own the same way,
with the same `getShotTankHit`. The game itself -- shells, deaths, spawns,
respawns, tallies, flags and each bot's view -- is `public/js/bot-game.mjs`,
which `scripts/arena.mjs` also runs, bots only and faster than real time,
on any map here or on servers' archived worlds
([import-archive.md](import-archive.md)).

`?loopback` on an ordinary game's URL puts it through the same kind of port
(`loopback-worker.mjs` relays it to the server's socket), which is how the
port is checked against live play.

## Offline

While online, the page keeps every map this server's rooms play, a little
after each `init`, and each map it plays or practices: the world
(`practiceWorld:<map>` in `localStorage`, fetched with
`/api/practice/<map>?keep=1`, which is neither logged nor counted as
practice), its map file and its overview picture (the `bzo-offline` cache,
which an update never drops). Up to 24 are kept, newest first
(`practiceMaps`); a kept map is fetched again after a day. A bzfs server's
imported map is kept only once practiced.

A tab that cannot reach its server falls back to playing on its own -- the
last world played, or else the newest kept map -- and Home stays as it is
online. Its Rooms panel is then Practice offline: a tile for each kept map,
which Play practises at the last level. Online, the Rooms panel's Practice
button lists every map here instead. The tab stays offline until a server
answers.

Each kept map's textures are kept with it: every picture its world names,
from images.bzflag.org or another host as much as from this server, and the
faces, ground and sky every world draws. The service worker hands another
host's picture to the network as ever, and with none answers from the kept
copy.

## Not yet

A dropped flag's flight, a team flag's timeout home, antidotes, the match
clock, a shell through a teleporter, and choosing the pilot or the teams. See
[practice-plan.md](practice-plan.md).
