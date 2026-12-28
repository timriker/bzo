# Installing and running a bzo server

Everything needed to put a bzo server on the internet: install it, configure
it, put it behind a reverse proxy, list it, and point it at BZFlag servers you
already run. `README.md` is what bzo *is*; this is how to run one.

## Install with Docker

### Quick start with docker compose

Use [compose.yml](../compose.yml):

```bash
docker compose up -d
```

This starts the server on port 5154, BZFlag's IANA port, and stores runtime
config in `./data/server.json`. A `bzflag` block makes `listen` a BZFlag port
as well (see **Ports** below).

On first start, the server copies [example-server.json](../example-server.json)
to the configured runtime path if no config exists.

Its `bzdb` block is upstream's command-line `-set`: world variables by
upstream's names and as upstream writes the values, `"_tankSpeed": "30"` or
`"_shotRange": "_shotSpeed * 3.5"`. A map's own `-set` lines go over it, and
`/set` and `/reset` change it while the server runs. [docs/bzdb.md](bzdb.md)
lists the variables bzo reads, with their defaults.

Then open:

- `http://localhost:5154`

The image is multi-arch (`linux/amd64` and `linux/arm64`), so Docker will pull the
correct variant for your host by default.

If you need to force an architecture, set `platform` in compose:

```yaml
services:
  bzo:
    image: ghcr.io/timriker/bzo:latest
    platform: linux/amd64 # or linux/arm64
    volumes:
      - ./data:/data
```

### Direct docker run

```bash
docker run -d \
  --name bzo \
  -p 5154:5154 -p 5154:5154/udp \
  -v bzo-data:/data \
  ghcr.io/timriker/bzo:latest
```

Port 5154 TCP serves the web app. BZFlag clients use it too, TCP and UDP,
once server.json has a `bzflag` block (**On the BZFlag list** below).

The image defaults to `SERVER_CONFIG_PATH=/data/server.json`.

To force a specific architecture when running directly:

```bash
docker run -d \
  --name bzo \
  --platform linux/amd64 \
  -p 5154:5154 -p 5154:5154/udp \
  -v bzo-data:/data \
  ghcr.io/timriker/bzo:latest
```

Use `--platform linux/arm64` on ARM hosts if you want to pin that explicitly.

### Docker data persistence

- Persist server settings and runtime config by mounting `/data` (already done in
  `compose.yml`).
- `SERVER_CONFIG_PATH` defaults to `/data/server.json`.
- `/data` holds what wants to survive an image upgrade: `server.json` and
  the state files beside it, the maps, replays and plugins added to the
  bundled ones (`/data/maps`, `/data/replays`, `/data/plugins`), map
  textures (`/data/img`, see [bzw.md](bzw.md)), tank models
  (`/data/obj`, see
  [tank-model-format.md](tank-model-format.md#server-models)), and
  `/data/cache`. Logs are in `/data/logs` (`data/logs` from source):
  `server.log` for the server itself and one file per game, `main.log` and
  one per name in `games`; each is cleared at startup, and the console --
  `docker logs` -- has every line, a game's tagged with its name. The cache is
  where parsed worlds, their overview pictures and the world hashes bzo has
  collected from other servers live -- rebuilding it means downloading every
  listed server's world again, which is why it is not inside the image.
  `CACHE_PATH` moves it elsewhere; it is much the largest.
- The container runs as UID/GID `1000:1000`; for bind mounts, ensure the host
  `./data` directory is writable by that user (for example `chown -R 1000:1000 ./data`).

### Persisting custom maps (optional)

Built-in maps ship inside the image at `/app/maps`.

Runtime map uploads and operator-managed custom maps are stored in a writable
runtime maps directory that defaults to `$(dirname $SERVER_CONFIG_PATH)/maps`.
With the default Docker settings, this is `/data/maps`, which is already
persisted by the existing `./data:/data` volume.

No extra volume is required for operator uploads to persist across restarts.

If you want to override the runtime map directory, set `MAPS_PATH`:

```yaml
services:
  bzo:
    image: ghcr.io/timriker/bzo:latest
    environment:
      SERVER_CONFIG_PATH: /data/server.json
      MAPS_PATH: /data/maps
    volumes:
      - ./data:/data
```

You can still provide static read-only maps in the image path, but uploaded maps
should go to the runtime directory.

Replays work the same way: the bundled sample ships at `/app/replays`, uploads
go to `$(dirname $SERVER_CONFIG_PATH)/replays`, and `REPLAYS_PATH` overrides
that. The Operator panel deletes only what it uploaded, which it records in
`uploads.json` beside `server.json`. Plugins too: bzo's own at `/app/plugins`,
an operator's in `$(dirname $SERVER_CONFIG_PATH)/plugins` (`PLUGINS_PATH`),
where one of the same name wins. The Operator panel uploads plugins there
only where `"pluginUpload": true` is in `server.json`: a plugin runs as the
server, with every right the server's user has, so it is off unless turned
on. An upload is written off, and runs once an admin switches it on.

### Map textures

A map whose textures are not stock and not on images.bzflag.org -- one made
for players who installed its pictures -- can be hosted with them: put the
PNGs in `$(dirname $SERVER_CONFIG_PATH)/img` (`data/img`, or `/data/img` in
Docker), keeping any subdirectories the map's names use. Each is served at
`/img/`, if it is at most 4 MB and 2048 pixels a side. How a map names one is
in [bzw.md](bzw.md#materials).

Browsers load them from whichever address they opened the server at, so
nothing more is needed for them.

A BZFlag client loads a map's `/img/` texture from
`http://<publicAddr>/img/...` -- the address it is listed under (`bzflag` in
`server.json`), else `publicUrl`'s host -- and only once the player allows
that host. With neither set, the name is sent bare and the server logs how
many textures that leaves out. By default it fetches textures from
images.bzflag.org alone; a player adds a line such as `allow bz.example.org`
above `deny *` in `DownloadAccess.txt`:

| System | File |
| --- | --- |
| Linux | `~/.bzf/DownloadAccess.txt` |
| macOS | `~/Library/Application Support/BZFlag/DownloadAccess.txt` |
| Windows | `%LOCALAPPDATA%\BZFlag\DownloadAccess.txt` |

Until then the client shows the plain texture and a "local denial" message.
A bare texture name is sent to it as the map wrote it, so a player who
installed the map's pictures sees them as before.

## Install from source

### Prerequisites

- Node.js 22.12 or later and npm, as Ubuntu 26.04 ships them:
  `sudo apt install nodejs npm`

### Setup

```bash
npm install
```

A checkout keeps the operator's own files in `data/`, laid out as the image's
`/data` is: `data/server.json` and its state, `data/maps`, `data/replays`,
`data/plugins`, `data/img`, `data/obj` and `data/cache`. `maps/`, `replays/` and
`plugins/` hold only what ships with bzo. If `data/server.json` does not
exist, the server creates it from [example-server.json](../example-server.json)
on first start.

A checkout from before this keeps `server.json` at the top, which the server
still reads there. `npm run move-data` moves it, its state, the cache and every
file git does not track in `maps/`, `replays/` and `plugins/` into `data/`
(`--dry-run` lists them first). Under `npm run dev`, restart it afterwards so
nodemon watches the new config.

### Run

Production:

```bash
npm start
```

Development:

```bash
npm run dev
```

Then open:

- `http://localhost:5154`

### Small hosts

Under 1 GiB of RAM the server runs its background work (map builds, brotli
compression) one job at a time, and logs `[MEM]` at start. A host that small
also wants:

- `node server.js` rather than `npm run dev` or `npm start`: npm and nodemon
  hold about 70 MB between them. Restart it by hand after an update.
- Less swapping, so a garbage collection does not wait on disk:

  ```bash
  echo vm.swappiness=10 | sudo tee /etc/sysctl.d/90-swappiness.conf
  sudo sysctl --system
  ```

- On Ubuntu, no release check at login, which takes about 70 MB:
  `sudo chmod -x /etc/update-motd.d/91-release-upgrade`.

## Configuration

Runtime configuration lives in `data/server.json` by default.

You can override the path with:

```bash
SERVER_CONFIG_PATH=/path/to/server.json npm start
```

See [example-server.json](../example-server.json) for the supported shape,
and [bzfs-options.md](bzfs-options.md) for the key each bzfs option became.
`"mapFile": "random"` generates a world as bzfs does, tuned by a
`randomWorld` block -- see **Generated worlds** in [bzw.md](bzw.md).

### Ports

`listen` is the game's one port, and the only one to forward, TCP and UDP:

- **TCP:** the web app over HTTP, or HTTPS when `https` is set (HTTP/2
  where the browser offers it, HTTP/1.1 otherwise), its WebSockets, and
  BZFlag clients -- told apart by their opening bytes.
- **UDP:** BZFlag's ping and movement link, WebTransport and WebRTC, told
  apart by each datagram's first bytes.

Each is on wherever it can be, and `false` turns one off and stops offering
it to clients: `"bzflag": false` refuses BZFlag clients and their pings,
`"webtransport": false` and `"webrtc": false` keep browsers off those paths.
A `bzflag` block is only for its own settings -- the list, UPnP, the world
cache.

```json
"listen": "[::]:5154"
```

An address and port is written `host:port`, with an IPv6 address in
brackets: `[::]:5154`. `:::5154`, as `ss` prints it, means the same, and a
bare `5154` is every interface. `::` is every interface in both families: an
IPv4 peer arrives on it as itself, so IPv4 BZFlag clients still connect.
The `LISTEN` and `PORT` environment variables override `listen`. Without one
the server listens on `[::]:5154`.

A player on the server's own network who uses its public name reaches it
through the router's loop-back (NAT reflection): the router has to forward
UDP that way as well as TCP, for every network it serves, a DMZ included.

WebTransport answers HTTP/3 on the port's UDP, with the `https`
certificate, so it is off without `https`. Browsers reach it
directly, not through a reverse proxy, so the certificate has to name the
host they use. A browser opens it on `bzflag.publicAddr`'s port, or
`listen`'s; `"webTransportPort": 443` names another, for a front that
forwards UDP 443 to the BZFlag port beside the page's own TCP 443. A browser
with WebTransport carries its UDP channel over it,
before WebRTC ([network.md](network.md)), and `/wt-test.html` tests a
device's path to it ([port-mux-plan.md](port-mux-plan.md)). It needs the
optional `@fails-components/webtransport` packages, which `npm install`
brings, with a prebuilt native module that needs glibc 2.38 or later (Ubuntu
24.04 and on); without them the log says so and HTTP/3 stays off.

### Several games

`games` runs more games beside the main one, each on a port of its own,
TCP and UDP, to forward as `listen`'s is:

```json
"games": {
  "hix": { "map": "hix.bzw", "port": 5156, "title": "hix" },
  "timetrial": { "map": "timetrial.bzw", "port": 5158 }
}
```

A game takes any setting server.json has, over server.json's own; a block
(`bots`, `bzdb`, `plugins`) changes what it names and keeps the rest. Each
is a server of its own to its players: its own row on `/list`, its own
entry on BZFlag's list at `bzflag.publicAddr`'s host and the game's port,
and its own log. A browser plays the room it was last in, else the game whose
port it opened the page on, and moves between them without a reload
([rooms.md](rooms.md)).
Sign-ins and bans are the server's, shared by every game, and so are Matrix
and Discord, one connection each: Matrix bridges every game ([matrix.md](matrix.md),
"Several games"), Discord the main game only. WebTransport and WebRTC stay
on `listen`'s port whichever game a player is in. An Operator panel change
made in a game is saved in its `games` entry. `/room adopt` makes them kept
rooms instead, saved in `rooms.json` ([rooms.md](rooms.md#kept-rooms)).

### Rooms

`rooms` lets players open rooms of their own with `/room <map> [tokens]`
([rooms.md](rooms.md)). Without `max` there are none.

```json
"rooms": {
  "max": 10,
  "ports": [5205, 5299],
  "perAddress": 2,
  "idleMinutes": 5,
  "maxBots": 6,
  "maxPlayers": 16,
  "maxBotsTotal": 60,
  "maxPlayersTotal": 200
}
```

`max` rooms open at once, each on the highest free port in `ports` (TCP and
UDP, to forward as `listen`'s is) -- the far end from `games`, whose ports a
BZFlag player saves, at most `perAddress` opened from one address. A
room closes `idleMinutes` after the last person leaves; bots do not keep it
open. `maxBots` and `maxPlayers` cap what a room may ask for, and its
Bot Fill row offers no more than `maxBots`. `maxBotsTotal` and
`maxPlayersTotal` cap bots and people across every game the server runs,
rooms or not: a fill that would pass it is held there, and a person past it
is told the server is full. Either left out is no limit.

### Voice

Voice is peer to peer and on by default; `"voice": false` turns it off.
With no `voiceIceServers` it connects only players on one network or with
public IPv6. STUN alone connects most players; a TURN relay reaches the rest
(mobile carriers, strict NATs). For a coturn server
with `use-auth-secret`, list its URLs without a username and set
`voiceTurnSecret` to its `static-auth-secret`:

```json
"voiceIceServers": [
  { "urls": ["stun:turn.example.org:3478"] },
  { "urls": ["turn:turn.example.org:3478?transport=udp",
             "turn:turn.example.org:3478?transport=tcp",
             "turns:turn.example.org:443?transport=tcp"] }
],
"voiceTurnSecret": "same value as coturn's static-auth-secret"
```

Each player then gets their own credential, valid for 24 hours.

Phones keep voice on IPv4: some carriers (Verizon, at least) drop a phone's
whole data connection when a WebRTC call runs over its IPv6. Give them the
same servers by a name with no IPv6 address, or they reach the relay over
IPv6 anyway:

```json
"voiceIceServersIpv4": [
  { "urls": ["stun:turn4.example.org:3478"] },
  { "urls": ["turn:turn4.example.org:3478?transport=udp",
             "turn:turn4.example.org:3478?transport=tcp",
             "turns:turn4.example.org:443?transport=tcp"] }
]
```

The TLS name has to be on the relay's certificate too.

### UDP channel

Moves and shots can ride UDP instead of the WebSocket, as upstream sends
them, so a lost packet costs one message rather than holding back every one
behind it. A browser tries WebTransport first (above), then a WebRTC data
channel; both are on by default, sharing the port's UDP, so nothing more is
forwarded than that port. The `webrtc` block, optional, takes its STUN
servers:

```json
"webrtc": { "iceServers": ["stun:host:3478"] }
```

 WebRTC is IPv4 only: some carriers drop a
phone's data connection when WebRTC runs over its IPv6. No certificate is
needed, and the reverse proxy is not involved. The server learns its public
address from those STUN servers, or else the `stun:` entries of
`voiceIceServersIpv4`. It runs on werift, an optional package. A player
whose channel does not open plays on the WebSocket as before, and
`/playerlist` shows `h3+`, `rtc+` or `turn+` for one whose channel did.
[network.md](network.md) has the details.

With `voiceTurnSecret`, each player also gets the IPv4 voice relays'
`turn:...?transport=udp` for the channel, with its own credential: WebRTC
takes the relay only when no direct path works. `?udp=rtc`, `?udp=turn` (the
relay alone), `?udp=h3` or `?udp=ws` on the game's URL holds one browser to
one path, for testing.

## Behind a reverse proxy

Terminate TLS at the proxy and serve the game over `https://`; the client uses
`wss://` for its WebSocket whenever the page is HTTPS. WebXR needs a secure
context, so this is not optional for headsets.

A reverse proxy carries TCP only, and speaks HTTP/1.1 to bzo: players get
HTTP/2 as far as the proxy, and WebTransport not at all. The UDP of the
BZFlag port -- BZFlag, WebTransport, WebRTC -- has to reach it directly, so
forward that port's UDP past the proxy. A TCP proxy with PROXY headers
(below) leaves TLS and HTTP/2 to bzo instead.

Apache's `mod_proxy` sends `X-Forwarded-For`, `X-Forwarded-Host` and
`X-Forwarded-Server` on its own, but **not** `X-Forwarded-Proto` or
`X-Forwarded-Port`. Add them in the HTTPS vhost, with `mod_headers` enabled, or
the server logs every connection as plain HTTP:

```apache
RequestHeader set X-Forwarded-Proto "https"
RequestHeader set X-Forwarded-Port  "443"
# mod_proxy appends to X-Forwarded-For, so pin it to the real peer rather than
# letting a client prepend an address of its choosing.
RequestHeader set X-Forwarded-For   "expr=%{REMOTE_ADDR}"
```

`set` rather than `add`, so a header a client sent cannot survive the hop.

### Behind a TCP proxy

A TCP proxy in front of `listen` -- HAProxy, nginx's `stream` module -- can
name each client with a PROXY header, v1 or v2 (HAProxy's `send-proxy` or
`send-proxy-v2`). List the proxies allowed to send one:

```json
"proxyProtocolFrom": ["192.168.12.1"]
```

From those addresses or CIDR blocks a header is read and the connection is
the client's from then on -- web app, HTTPS, BZFlag, and the BZFlag UDP link,
which has to come from that client's address or, through the router's
loop-back, from the proxy's own. A connection from one without a
header stays the proxy's own. A header from anyone else is refused and
logged. Anything else that reaches the port from a listed address, such as a
router's NAT reflection, can name any client it likes.

### Admin without a login

`"localAdmin": true` makes a connection from this machine an operator without
a bzflag.org login -- for a headless test client, not for a public box. A
loopback peer counts only with no `X-Forwarded-*` header, since a same-host
proxy makes every request arrive from `127.0.0.1`.

`adminWhitelist` widens it to more addresses: a list of IPv4 or IPv6
addresses or CIDR blocks (`"192.168.1.0/24"`, `"2001:db8::/32"`). A direct
connection is judged by its own address. One through the proxy needs
`publicUrl`: at startup the server calls itself there, once with a forged
`X-Forwarded-For`, and trusts the header only if the proxy replaced or
appended to it as above, and only on connections from the address that call
arrived from. A connection from any other peer that carries forwarding
headers is never admin, so a client on the BZFlag port cannot claim an
address. Until that probe passes, no forwarded address is admin. Bad
entries are logged and refused, and the log warns when the whitelist names
non-loopback addresses but `localAdmin` is off, since it then does nothing.
A whitelisted operator can also read and revoke list-server keys
(`docs/list-server.md`).

## Listing your server

A bzo server is listed by registering one key with the designated bzo list
server -- `bz.rikers.org` unless you have changed `listServerUrl` -- and
pasting that key into this server's Operator panel.

1. Set `publicUrl` in `server.json` to this server's own `https://` URL. The
   list server calls it back, so it has to be reachable.
2. Open `https://bz.rikers.org/list#keys`, log in with your bzflag.org forum
   account, and register a key for that same URL.
3. In bzo, open the Operator panel and paste it into the List Server Key row.
   It takes effect at once; no restart.

Your row appears on every bzo instance's `/list`. A `bzfs` server's key is a
different key from <https://my.bzflag.org/listkeys/> and does not go here.

`docs/list-server.md` has the protocol, the validation callback, key lifetime
and what a row carries.

### Visiting BZFlag servers

`/list` shows the BZFlag servers on the public list. `"viewOtherServers": true`
lets your players open their maps too -- View map, Practice and Import on
`/list`, and `?viewmap=` -- with this server joining each as `bzo-view` to
fetch its world. Off, those rows only launch BZFlag, and only your own maps
and proxy targets open here. [server-check.md](server-check.md) says what an
operator of one sees and how often. Only the list server makes background
checks, so its `excludeServers` (`host` or `host:port`) is the one that
leaves a server out of them.

### On the BZFlag list

A `bzflag` block also lists the server where BZFlag clients look, with a
`bzfs` key from <https://my.bzflag.org/listkeys/>:

```json
"bzflag": {
  "publicAddr": "your.host:5154",
  "publicKey": "<key>"
}
```

The list shows server.json's `title` with the map's name after it. The
`listen` port, TCP and UDP, has to be reachable at `publicAddr`, and the host
name has to resolve to this server's IPv4 address. BZFlag clients join and
play beside bzo's own; [docs/bzflag-clients.md](bzflag-clients.md) has the
details.

Behind a home router, `"upnp": true` in the block asks it to forward the
port, as bzfs's `-UPnP` does: `publicAddr`'s port (5154 without one) to
`listen`'s, TCP and UDP, on a one-hour lease renewed every half hour and
removed on shutdown. Without a `publicAddr` the router's external address is
listed, by its reverse-DNS name where that name resolves back to it. Under
Docker it needs host networking.

### HTTPS

The BZFlag port answers the web app too, plain or over TLS, so a reverse
proxy points at `listen` as before. HTTPS on it needs a certificate and
key, PEM files beside `server.json` or absolute -- a headset will not run
WebXR without it:

```json
"https": { "cert": "fullchain.pem", "key": "privkey.pem" }
```

It serves HTTP/2 where the browser offers it.
[port-mux-plan.md](port-mux-plan.md) has how the port tells its traffic
apart.

## Proxying BZFlag servers

A bzo instance can carry a browser into an ordinary `bzfs` game. Name each
server in `proxies`, from the name players see to the address bzo dials:

```json
"proxies": {
  "example.org:5154": "127.0.0.1:5154",
  "my-test:5155":     "192.168.12.20:5155"
}
```

The key is the identity -- for a listed server, exactly the `host:port` the
public BZFlag list carries. The value is private on purpose: a forwarded
global login only verifies when bzfs sees the connection arrive from
127/8, 10/8, 172.16/12 or 192.168/16, so **bzo has to run inside its target's
network**, which in practice means on the same host. Each target gets a row
on `/list` and a link of its own:

```text
https://your-bzo.example.com/?proxy=example.org_5154
```

`docs/proxy.md` has what a proxied player gets, what they do not, and why.

## Tank model

The model a player is in until they pick one in the entry dialog:

```json
"tankModel": "angry"
```

Any id the tank picker offers, a server's own model in `data/obj/` included
([tank-model-format.md](tank-model-format.md#server-models)); left out, or
naming a model that is not offered, it is the stock tank. A player's own pick
is kept per server and always wins. An operator changes it live from the
panel's Tank Model row; it reaches players as they next load the page.

## Bots

The server can keep its game at a size with bots of its own:

```json
"bots": { "fill": 4, "pilot": "ace", "model": "bzflag" }
```

That is four players: a bot for each place people leave empty, and none once
four people are playing. Observers watch rather than take a place. The bots
come only once somebody joins, as a player or an observer, after a few
seconds spent working out their routes, and leave 30 seconds after the last
person does. `pilot` is `roger` (upstream's
autopilot), `ace`, or `idle`: a bot that never drives, turns or fires, and
goes only where the world carries it -- a target, or a model on show.
`model` is the tank model every bot joins in, any id the tank picker offers
-- a server's own model in `data/obj/` included -- and the server's
`tankModel` when it is left out or names a model that is not offered. A bot
takes the highest free player slot and is named for it (`Ace41`); the fill
drops one from the biggest team, its lowest slot first, and one that comes
back -- or returns after a restart -- has its own slot and score again.

Players choose for themselves within that: `/bots <count|on|off>` sets how
many places bots fill, up to `fill`. Alone, a player's word is enough; with
anyone else joined it is a `bots` poll, which a majority of the signed-in
players present carries with just one vote besides the starter's. Once the
game is empty it goes back to `fill`.

An operator changes it live with `/bot fill <n> [pilot]`, adds bots outside
the fill with `/bot add [pilot] [team] [count]`, removes them with
`/bot remove <name|all>`, and sees what is running with `/bot`.
`/bot pause` holds every bot and every player's autopilot still until
`/bot resume`; it is not saved, so a restart ends it.
`"disableBots": true`, or `-disableBots` or `_disableBots` in a map's
options, turns all of it off, autopilot included; `"disableBots": false`
keeps it on over the map's. `AGENTS.md` (the `docs/bots-plan.md`
paragraph) has how they work.

## Chat filter

`"filterChat": true` masks swearing in chat and `"filterCallsigns": true`
screens callsigns and mottos at join, in any language, letting real words
such as "hello" through; `"badwords"` names a list of your own.
[chat-filter.md](chat-filter.md) has how it works, and `/filter` for the
callsigns let past it.

## Kicks and bans

An admin's `/kick <player> <reason>` removes a player, and
`/idban <player|+bzid> <duration> <reason>` bans a signed-in player's
bzflag.org account, as on a BZFlag server: `30m`, `1h`, `1w2d`, `forever`,
or `short` for server.json's `banTime` (300 minutes by default).
`/idbanlist` and `/idunban <bzid>` read and lift them. `/ban <player|ip>
<duration> <reason>` bans an address or a block -- `1.2.3.4`, `1.2.*.*`,
`1.2.0.0/16`, an IPv6 `2001:db8::/32` -- and a named player's BZID with it;
`/banlist`, `/checkip <ip>` and `/unban <ip>` go with it. Behind a reverse
proxy bzo bans only an address its startup check of that proxy vouches for
([ban-plan.md](ban-plan.md)). Bans are kept in
`bans.json` beside `server.json`, each address as a CIDR block. A kicked
or banned browser stays off until its player presses a key, taps or pulls
a trigger, rather than rejoining by itself.

BZFlag's master ban list is fetched at startup and daily, as a BZFlag
server's is, and applies beside the server's own bans; `/banlist` marks
its entries `(m)`. `/masterban list|reload|flush` manages it.
`"masterBans": false` turns it off, and `masterBanURL` names another list,
or several. A server that lists on a bzo list server also follows that
server's bans and its copy of the master list, in one file checked every
15 minutes ([list-server.md](list-server.md#abuse-resistance)). The Operator panel's
Bans section lists both and adds or removes the server's own, and so does
`/list#bans` for an admin, where a ban's reason and length can be edited.

## Polls

Players vote as on a BZFlag server: `/poll kick <player>`, `/poll flagreset`,
`/poll kill <player>` and `/poll set <variable> <value>`, then `/vote yes|no`,
and an admin's `/veto`. Signed-in players may start kick and flag reset polls
and vote; kill and set polls are an admin's, as in BZFlag's default groups,
and only an admin may poll against an admin. A poll needs two votes
besides its starter's and 50.1% in favour; a `bots` poll (`/bots`, under
Bots) needs only one. server.json's `poll` block takes
BZFlag's `-poll` settings, and `"voteTime": 0` turns polls off:

```json
"poll": { "voteTime": 60, "vetoTime": 2, "votesRequired": 2, "votePercentage": 50.1, "voteRepeatTime": 300 }
```

## Discord

The bundled `discord` plugin mirrors a game's chat to a Discord channel and
back, and lets members link their BZFlag account for roles:
[discord.md](discord.md). The bundled `matrix` plugin mirrors chat to a Matrix
room and back: [matrix.md](matrix.md).

## Updating

### Source installs

There is no built-in self-update path for source installs.

To update, download a newer release or pull newer source, then run:

```bash
npm install
```

### Docker installs

Docker is the recommended update path.

Manual update:

```bash
docker compose pull
docker compose up -d
```

or:

```bash
docker pull ghcr.io/timriker/bzo:latest
```

If you want automatic container updates, use your preferred container update
manager. That is not built into the game itself.
