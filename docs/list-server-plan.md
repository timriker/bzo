# List server -- what's left

What bzo supports today is `docs/list-server.md` -- including the two-pane
list and upstream's filter language (#147) and the uptime a `boot` report
gives (#106). This is the remainder: the rest of what #147 wondered a list
could show, and one gap left open in #46's design discussion. Upstream
references are paths under `$HOME/bzflag/`.

## Watch: what is left of it

Built, and described in `docs/proxy.md` under "Watching a server this instance
does not proxy". What that section does not settle:

**Who may, eventually.** It is limited to a signed-in admin of this instance
while it is being tried out. The question the limit defers is whether an
ordinary signed-in player should be able to watch a stranger's server from
here -- which is really a question about how much traffic an operator wants
this instance sending to servers they have no relationship with.

Chat needed nothing, which is worth recording so it is not reopened. bzfs
puts no verification check on `MsgMessage`, but servers configure it: Planet
MoFo relays a watcher's chat and a server set to withhold messaging from
unauthenticated observers does not, while watching works on both. bzo neither
grants nor withholds it, and a target that refuses says so itself -- the
refusal arrives as an ordinary server message and is already shown. Nothing
to build.

**A row still does not say whether watching is worth it.** The pane says it
now -- a server offering no observer slots shows no Observers line -- but the
Watch link is offered anyway, and the row itself gives no sign before you pick
it. None currently refuse, which is why this has not bitten.

## Player counts, rosters, and who is where

Counts are built: the readout pane shows per-team counts and maxima, the score
and time limits and the shake conditions, for a bzfs row off its ping packet
and for a bzo row off its report. None of it joins anything.

Player *names and scores* are not built, and need no join. bzfs answers
`MsgQueryPlayers` (`qp`) on a connection that has not entered
(`sendQueryPlayers`, `bzfs.cxx:3147`), as bzstats uses it:

- **`MsgTeamUpdate`**: each team's size, wins and losses -- the team score.
- **`MsgAddPlayer`** per player playing or observing: type (robot is
  `ComputerPlayer`), team, callsign, motto, wins, losses, team kills.

The tracker already sends `qp` before every join, and keeps only a count of
humans (`countHumans`, `server/remote-world-import.cjs`).

Not in `qp`: autopilot (`MsgAutoPilot` is sent at join, not in reply to
`qp`), registered or not, and a BZID. For a bzfs row those need a join or
the `/settings/` plugin ([server-info-plan.md](server-info-plan.md)).

### Rosters on `/list`

Who is on now, on every server, with what bzo knows about each.

- **bzfs rows**: `qp` on its own connection every 15 minutes, only for a
  server whose BZFlag list entry counts someone. A server that answers
  `/settings/` with players ([server-info-plan.md](server-info-plan.md)
  step 11) is read from that instead, and not sent `qp`. The client is
  `bzflag`; a version only where `/settings/` gives one.
- **bzo rows**: no polling. The instance's report carries its roster, and
  is sent on join, part and autopilot as now, plus a `score` report when a
  score changed, at most once a minute.
- **Proxied rows** (bz.rikers.org:4154): from the proxying bzo, never `qp`
  from the list server. On its 15-minute target dial it also sends `qp` to
  the target, marks the players it carries with their own client, and
  reports the rest as `bzflag`.

Each player, where known:

- **callsign**, a link to the forum profile by BZID
  (`memberlist.php?mode=viewprofile&u=<bzid>`) when the player is
  registered and verified; no BZID column.
- **motto**, as the server holds it.
- **team**, and **kind**: human, robot or autopilot. Observers are listed
  as observers.
- **client**: `desktop`, `mobile`, `vr` or `bzflag`, the scoreboard's `T`
  letter; a bzfs server's players are `bzflag`.
- **version**: the client's own. A bzo browser runs its server's build.
- **score**: wins, losses, team kills.
- **status**: registered, admin (not for HIDEADMIN), paused.
- **on for**: from the server's join time where it reports one (bzo, the
  settings plugin); else from when the list server first saw the player,
  marked as such and reset by a list server restart.

On `/list`:

- **A Players section** beside bzo, BZFlag, maps and replays: every
  player on every row, with the server they are on, filtered and sorted
  as the other lists are, the hash link included.
- **The pane** of a server row lists its players, and keeps the team score
  beside the counts.
- **A callsign term** in the filter language, so a search for a player
  finds the servers they are on.

**Cross-server presence is a new kind of data**, and the plan should say so
before collecting it. "Who is online and where" means the list server
continuously knows where each player is. Upstream's list server does not do
this; bzstats builds it by scraping `qp`. Callsigns and scores are what any
client sees, so showing who is on now exposes nothing new. Keeping it is
what is new: the roster is current only, never a trail, until "JSON or a
database" below is decided. A bzfs server is not asked if it is in
`excludeServers` or excludes bzo; server-check.md names `qp` among the
visits.

## JSON or a database

The store holds three records of eight fields plus the *latest* status, and
nothing historical (`server/list-server.cjs`). JSON is fine for that
indefinitely.

What it cannot grow into is history: scores over time, availability over a
window, a presence trail. That is append-only time series and it is the only
requirement here that forces the question. So the decision is not JSON versus
SQLite in the abstract -- it is whether history is wanted.

Uptime already showed where the line falls. "Up since" is one timestamp on a
record JSON holds without complaint, and it is built. "Up 99% of the last
week" is the same question asked of a session log, and nothing here keeps one:
`failCount` and `lastChecked` from `validateListServerKey` are the crude
version, a count and a single most-recent time, which cannot answer it.

## Admin capabilities beyond revoke

A local admin (`adminGroups`) can revoke any registered key
(`DELETE /api/list-server/keys/:id`), which drops that row from `/list`'s
bzo-servers table the next time it would have reported. Two related things an
admin cannot do:

- **Force-unlist a live row without revoking its key.** Revoking is the only
  lever today, and it also ends that server's ability to report at all --
  there is no "hide this row but leave the registration alone" action.
- **Edit someone else's registered URL.** An admin can only revoke and let the
  operator re-register; there is no in-place edit.

Neither came up as a real need while building this -- they were open questions
in the original design discussion, not requests from an actual operator.
Worth adding if either becomes one.

## A BZFlag list server

The designated server answering bzfs and the BZFlag client as
my.bzflag.org's `/db/` does, so either can be pointed at it. Neither needs
an upstream change: bzfs takes `-publiclist <url>` and `-publickey <key>`
(`CmdLineOptions.cxx:1057`), and the client takes `-list <url>` or the
`list` BZDB variable (`bzflag.cxx:267`).

On 2026-11-30 my.bzflag.org's list fell from 242 servers to 98 in a few
hours, across 15 owners and every 2.4 build, including servers that still
answered. A second list that bzfs and clients can be pointed at is the
answer to that, beside everything bzo already does with the list.

What each side sends (upstream source):

- **bzfs ADD** (`ListServerConnection.cxx:374`), every 15 minutes
  (`ListServerReAddTime`, `bzfs.cxx:84`) and on each join and part:
  `nameport`, `version`, `gameinfo` (the ping packet as hex), `build`,
  `key`, `advertgroups`, `title`, its `groups`, and `checktokens` -- each
  joining player's `callsign@ip=token`. The reply is lines: `TOKGOOD:
  callsign:GROUP...` or `TOKBAD: callsign` per player, `BZID: id callsign`,
  `OWNER: name`, or `ERROR: ...`. **Player sign-in rides on the ADD**: a
  bzfs pointed here checks every global login through this server.
- **bzfs REMOVE**: `nameport` and `key`.
- **Client LIST** (`ServerList.cxx:273`): `version`, and `callsign` and
  `password` when the player has one. The reply is one line per server:
  `nameport version gameinfo ip title`.
- **Client GETTOKEN** (`ServerAuth.cxx:37`): `callsign`, `password` and the
  `nameport` it is about to join; the reply is `TOKEN: ...` or `NOTOK: ...`.

What bzo would need:

1. **Keys for bzfs.** The same `/list#keys` registration, given a
   `host:port` rather than an https URL, owned by the signed-in BZID. It is
   validated as the importer already reaches a server -- the BZFlag
   handshake and a ping -- rather than by the bzo challenge, and the
   nameport must resolve to the address that sends the ADD. bzfs passes it
   as `-publickey`.
2. **ADD, REMOVE and LIST** at a `/db/`-shaped URL, in upstream's reply
   text. Entries expire as upstream's do when the ADDs stop. This
   server's bans apply: an ADD from a banned address or owner gets
   `ERROR:` with the reason.
3. **Token checks passed through.** `checktokens` and `groups` go on to
   my.bzflag.org's `CHECKTOKENS` and its `TOKGOOD`/`TOKBAD`/`BZID` lines
   come back unchanged. Tokens are bzflag.org's, issued for the nameport,
   so only bzflag.org can check them; bzo holds no accounts.
4. **One list for clients.** LIST answers with this server's own bzfs
   registrations and the bzo rows, plus the copy of my.bzflag.org's list
   `/list` already keeps, so a client pointed here sees every server.
5. **GETTOKEN, the hard part.** A client pointed here sends its bzflag.org
   **password** here, for LIST and for every join's token. bzo would pass it
   to my.bzflag.org and never keep it, but players would be trusting this
   server with their passwords. Options: pass it through, documented; or
   answer LIST without sign-in and send no tokens, so a client pointed here
   joins as a guest. That is a decision before building it.

Size: about one to two weeks. ADD/REMOVE/LIST and expiry a few days, bzfs
keys and their validation a day or two, the token pass-through a day, and
testing against the real bzfs and client (`/usr/games/bzfs`, `~/bzflag`'s
2.4.33 build) the rest. Advertise groups (`advertgroups` other than
EVERYONE) need the player's groups at LIST time, so they wait on the
GETTOKEN decision.

### Options if my.bzflag.org stays unreliable

Possibilities, not decisions. Each keeps BZIDs as they are, since bans,
groups, keys and links here are all keyed by BZID.

- **Failover.** The list itself can fail over to this server's own copy
  as soon as it exists (above). Sign-in can't, while bzflag.org alone holds
  the accounts.
- **A phpBB of our own, caching accounts.** If GETTOKEN passes through here
  (option 5 above), each successful login could be kept in our own phpBB as
  upstream keeps it -- the same BZID, callsign and groups, the password
  stored only as phpBB's own hash, never in plain text. While my.bzflag.org
  answers, it stays the authority; when it doesn't, this server checks
  tokens and passwords against its copy. Only people who have signed in
  through here are covered, and holding password hashes needs saying so
  plainly to players first.
- **Federated sign-in.** phpBB can link an account to an outside login --
  Google and Facebook in its core OAuth support, GitHub, Apple, Matrix and
  others through extensions or OpenID Connect -- so a player could sign in
  without a bzflag.org password at all. The linked login maps to the same
  BZID.
- **Working on the current phpBB instead.** With access to bzflag.org's own
  phpBB, the same things are simpler and safer done there: federation added
  to the one account database, and a read-only replica of it here for
  failover, rather than a second copy built up from logins. That keeps one
  source of truth for BZIDs and groups, and no password ever passes through
  bzo.

## Map downloads

Held: not to be built until the forum discussion on offering maps for
download has progressed.

A map's name in the `/list` map pane would link to the map file itself, for
download, only when its `metadata` block has a `license` that is open --
one that lets anyone copy, change and pass the file on. Public Domain,
CC0, CC BY and CC BY-SA, and the GPL family qualify; a NonCommercial (NC)
or NoDerivatives (ND) licence does not, nor does a map with no `license`, a
licence bzo cannot read, or a statement such as "All rights reserved". Any
other map keeps its name as it is now, linked to where it was published.

## Vector overview pictures

An overview picture (`server/map-overview.cjs`) is a 256-pixel grid written
as merged rectangles, so an arc or a cylinder comes out as a staircase. It
would draw a map's shapes as SVG shapes instead while that stays small: a
box or base as a rotated `<rect>`, a pyramid or tetra by its footprint as a
`<polygon>`, a cylinder, cone or sphere as an `<ellipse>`, an arc as a
`<path>` with arc segments, each filled by the same elevation bands as now,
in the same draw order.

The size decides: a map whose vector picture would pass a byte budget is
drawn on the grid as now. Meshes are what grow it, a face apiece, so a
mesh-heavy map keeps the grid; one with a few meshes among primitives might
draw the primitives as shapes and the meshes on the grid in the same
picture. The budget is set from measured sizes over the cached worlds, near
what the grid already costs, so `/list` loads no heavier.

A new picture means a new file for every cached world, so the overview
cache is redrawn once, in the background, as the map trickle does now.

## Order of work

1. **Rosters**, current only: the roster in bzo's report and `score`
   reports, the proxy's, `qp` for bzfs rows, then the Players section,
   the pane and a callsign search; `players` in `/settings/` beside it.
2. **Presence and history**, behind the database decision, which availability-
   over-a-window is the test for.
3. **A BZFlag list server**, above, once the GETTOKEN question is decided.
4. **Vector overview pictures**, any time: they need no decision first.

Watch is built (above), ahead of this order rather than in it: it was wanted
for testing, and it turned out to need no new policy -- only the map
importer's own rule and a narrower gate.
