# Server info plan

Issue #211. How the list check could learn a server's variables, version
and guest access without `bzo-list` joining it. Proposed to operators on the
forum, [Server settings without join/part
spam](https://forums.bzflag.org/viewtopic.php?p=182181). What bzo does today
is in [server-check.md](server-check.md) and [list-server.md](list-server.md).

## Why

The world hash and the world itself already come without a join
(`MsgQueryGame`, `MsgWantSettings`, `MsgWantWHash`, `MsgGetWorld`). The join
is for the three things bzfs gives only a player it has accepted:

- **BZDB variables**, sent as `MsgSetVar` in `addPlayer` (`bzfs.cxx:2364`);
- **the build**, from `/serverquery`. bzfs already sends it to the list
  server on every ADD (`build=`, `ListServerConnection.cxx:392`). The
  my.bzflag.org script matches the archived `bzflag-web/bzfls/bzfls.php`
  (same hand-written JSON, field order and `text/plain`), not `bzfls2`. That
  code stores it in `servers.build`, but LIST never selects it: the JSON's
  `version` is the protocol, `BZFS0221`. Adding
  `build` to LIST's `json` fields ends this one with no server change;
  bzo already reads fields by name;
- **guest access**: watch, chat (a private message to itself) and spawn
  (one `MsgAlive`).

A join shows as join/part spam, needs the server empty, and costs a slot.
It is also how bz.rikers.org checks bzo's own games: 45 of its own, plus gus
and orin-bzo, are joined like any bzfs.

Three ways, usable separately or together: two from the forum post, and one
that needs no change to any server.

## 1. Variables in the `ws` reply (bzfs core)

The 2.4 client sends `MsgWantSettings` before `MsgEnter` (`nf`, `ws`, `wh`,
the world, then enter; `playing.cxx:2144`), and handles `MsgSetVar` whether
entered or not. So:

- **On `ws`**: send `MsgGameSettings` as now, then the BZDB dump, and set a
  per-connection flag, `varsSent`.
- **`addPlayer`**: send the dump only if `varsSent` is unset, then set it.
- **`onGlobalChanged`** (`/set`, plugins): send to connections with
  `varsSent`, not to playing ones. Today `broadcastMessage` skips any
  connection not yet playing (`realPlayerWithNet`), so a `/set` between `ws`
  and the join is lost.

Every client gets the variables exactly once. Connections that never send
`ws` (`bzfquery`, solo robots, other tools) see no change. A list reads BZDB
by sending `ws` and hanging up. Works with every current client, so it can
go into 2.4 and 2.6 alike. It says nothing about guest access or version.

## 2. Settings as JSON over HTTP (plugin, today's 2.4)

bzfs already serves HTTP on the game port to a plugin that registers a
virtual directory (`bzhttp_RegisterVDir`, `include/bzfsHTTPAPI.h`), as
`fastmap` does. A `settings` plugin answers

```text
GET http://<host>:<port>/settings/
```

with:

```json
{
  "version": "2.4.30...",
  "protocol": "BZFS0221",
  "bzdb": { "_tankSpeed": "25", "_gravity": "-9.8" },
  "groups": {
    "EVERYONE": ["spawn", "talk", "privateMessage"],
    "VERIFIED": ["spawn", "talk", "privateMessage"]
  },
  "plugins": ["fastmap", "settings"]
}
```

- **No slot, nothing in chat.** Bans still apply.
- **`bzdb`**: every variable, as bzfs sends any joining client unfiltered
  (`PackVars`). Nothing new is exposed.
- **`groups`**: `EVERYONE` and `VERIFIED` only, what any player needs to
  know. Other groups are for their members, not advertised.
- **`plugins`**: only if `EVERYONE` or `VERIFIED` holds `LISTPLUGINS`. A
  plugin that kicks guests can disagree with `EVERYONE`'s permissions; the
  list says which might.
- **Without the plugin**, a server answers with bzfs's HTML index (other
  HTTP plugins loaded) or, after the 2.5 s non-player timeout
  (`bzfs.cxx:6032`), `BZFS0221`. Either is a miss. Loading `fastmap` ends
  the 2.5 s wait and is worth recommending for its own sake.
- **`players`** (step 11): who is on, so a list needs no `qp` either.
  Per player, from `bz_BasePlayerRecord` and its calls: `callsign`,
  `team`, `type` (human or robot), `motto` (`bz_getPlayerMotto`), `wins`,
  `losses`, `teamKills`, `version` (`clientVersion`, which `qp` lacks),
  `bzid` for a verified player, `verified`, `admin` (not for a player
  holding HIDEADMIN), `spawned`, `paused` (`bz_isPlayerPaused`), `idle`
  (`bz_getIdleTime`), and `joined` from the plugin's own
  `bz_ePlayerJoinEvent`, absent for a player on before it loaded. Never an
  IP address. Autopilot has no API, so it stays bzo's.
- **Later**, the rest the handshakes give -- list text, owner, counts,
  map hash and URL -- to replace the other polling for bzstats and
  similar tools.

## 3. Permissions on today's join (no change anywhere)

Built: [proxy.md](proxy.md) "Guest access" says what the join asks now.

Until a server has the plugin, the join it already gets can ask instead of
test. None of this has a message type: each is a slash command sent as
`MsgMessage` to the server, dispatched before the `TALK` check
(`bzfs.cxx:1528`), and answered with private server lines. Tested as a guest
observer on the reference bzfs (:4154, 2.4.33):

| Command | Guest gets |
|---|---|
| `/serverquery` | `BZFS Version: <build>` |
| `/groupperms EVERYONE` | `EVERYONE:`, `Allows`, one permission per line (`spawn`, `talk`, `privateMessage`, ...); a `Denies` block where set |
| `/groupperms VERIFIED` | the same for `VERIFIED` |
| `/grouplist` | every group name, local ones included |
| `/listplugins` | the list, or "You do not have permission to view loaded plug-ins." |
| `/showperms`, `/showgroup` | "You are not identified" |

`/groupperms` and `/grouplist` check no permission at all. A verified player
holds `EVERYONE`'s and `VERIFIED`'s together (`Permissions.cxx:50`, `:142`),
so `VERIFIED` lists only what registration adds.

So the join sends `/serverquery`, `/groupperms EVERYONE` and
`/groupperms VERIFIED`, and `/listplugins` only when `EVERYONE` allows
`listPlugins` or `plugins` -- a guest without it is refused, and asking
anyway is noise in the server's log. It records the two allow and deny lists
and the plugins. `/grouplist` is not sent: other groups are for their
members, not for a list to collect.

This replaces the chat probe outright: `talk` and `privateMessage` are in the
answer. The spawn probe stays only where the plugins include one that may
refuse a guest a declared `spawn`.

## In bzo: all three

bzo's games give the same answers as a patched bzfs with the plugin:

- **`/settings/`** on every game port, from the same plugin as bzfs's:
  `plugins/settings.cjs`, bundled and on by default, written against the
  same API calls as the C++ one, so the two answer alike and the JavaScript
  one is the reference. bzo enforces its groups itself, so for bzo the
  answer is exact.
- **The `ws` dump** on bzo's BZFlag side (`server/bzflag-native.cjs`), with
  `varsSent` as above, so a tool that knows only proposal 1 reads bzo too.
- **The slash commands**: built. bzo answers `/serverquery`, `/grouplist`,
  `/groupperms`, `/showperms`, `/showgroup` and `/listplugins` in
  upstream's layout, from the `EVERYONE` and `VERIFIED` sets `hasPerm`
  already uses (`server.js`). bzo's one change to upstream's defaults is
  `listPlugins` in `EVERYONE`. Admin groups are not listed.

With this, the list check never joins a bzo game.

## The list check

The tracker (`server/bzfs-worlds.cjs`), on the schedule the join keeps
today:

- **Variables**: kept from the `ws` it already sends on its no-join
  connection whenever `MsgSetVar` follows. On a patched bzfs that needs
  nothing more.
- **`/settings/`**: asked when variables, version or guest access are due.
  When it answers, all three come from it.
- **Neither**: the join runs, asking as in proposal 3 rather than probing. A
  `/settings/` miss is remembered for a month, so a server without the
  plugin gets one extra request a month.
- **Recorded**: `everyone` and `verified`, each an allow and a deny list,
  and `plugins` where the server lets a guest see them. Guest watch, chat
  and spawn on `/list` are read from `everyone`, shown as declared.
- **The spawn probe** runs only where `plugins` names one known to refuse
  guests, or the plugins could not be seen.
- **bzo servers**: never joined; their answer is final.

## Steps

1. **`build` in the BZFlag list's JSON**, in the script my.bzflag.org runs;
   the tracker takes the version from the list and stops asking
   `/serverquery`.
2. **The join asks** -- built; see [proxy.md](proxy.md) "Guest access".
3. **bzo answers** the permission commands -- built, as above.
4. **bzo's plugin API** -- built; [plugins.md](plugins.md) "API" and
   "Web pages". It gained the calls the plugin needs:
   `bz_getBZDBVarList`, `bz_getServerVersion`, `bz_getProtocolVersion`,
   `bz_getGroupList`, `bz_getGroupPerms`, `bz_groupAllowPerm` and
   `bz_getLoadedPlugins`. And a plugin's pages answer at upstream's
   `/<name>/` as well as `/plugins/<name>/`, where no bzo page has the name.
5. **`plugins/settings.cjs`**, on by default in bzo -- built;
   [plugins.md](plugins.md) "Bundled plugins".
6. **The tracker reads `/settings/` first** -- built; [proxy.md](proxy.md)
   "Guest access". Joining only without it. This
   alone ends the joins on bz.rikers.org's games, gus and orin-bzo.
7. **The C++ `settings` plugin** -- built: `$HOME/bzflag/plugins/settings`,
   a port of the JavaScript one, in that tree's build, and loaded by the
   reference bzfs on :4154. Both answer in one shape: `protocol` as
   `BZFS0221`, and `plugins` by name, as upstream's `bz_getLoadedPlugins`
   gives them.
8. **The `ws` patch** to bzfs, 2.4 and 2.6, and the same in bzo's BZFlag
   side; the tracker keeps variables from `ws`.
9. **Upstream PRs** for both, asking for the plugin in 2.6's default
   configuration ([bzflag-2.6-plan.md](bzflag-2.6-plan.md)).
10. **server-check.md** recommends the plugin -- built: no `bzo-list`
    join on a server that answers.
11. **`players` in `/settings/`**, for `/list`'s rosters
    ([list-server-plan.md](list-server-plan.md) "Rosters on `/list`"):
    built in bzo's plugin, with `bz_getPlayerMotto` and `bz_isPlayerPaused`
    in its plugin API; the C++ one in BZFlag-Dev/bzflag#412 to follow.

## Open

- **bzfs's HTTP replies.** `bzfsHTTPAPI.cxx` ends its status and header
  lines with a bare `\n`, not `\r\n`, and follows the body with a stray
  `\n\n`. curl reads that; a strict HTTP client such as Node's `fetch`
  refuses it, which made every fastmap download fail until bzo read these
  replies itself (`server/http-get.cjs`). Worth fixing upstream with the
  plugin.

- **Operator uptake.** The forum post asks whether operators would run the
  plugin; no answers yet.
- **Guest access in the `ws` path.** Proposal 1 carries only variables; a
  further message for permissions and version is a separate change.
- **The exclusion recheck.** The monthly join asking whether a server
  still excludes bzo is the one join `/settings/` does not replace. The
  plugin could say whether the asking address is banned
  (`bz_getBanListSize`, `bz_getBanItem`), but that tells anyone whether
  they are banned; perhaps a PR of its own.
- **Which plugins refuse guests.** A short list the tracker trusts
  `plugins` against, or always probing when `plugins` is absent.
