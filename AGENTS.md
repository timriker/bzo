# AGENTS.md

Canonical instructions and project memory for AI coding agents working in this
repository. `CLAUDE.md` and `.github/copilot-instructions.md` both point here, so
Claude Code, GitHub Copilot, and any other agent read the same file.

## Reference: upstream BZFlag

The upstream BZFlag C++ source is checked out at `$HOME/bzflag/`. **Consult it
before designing or fixing gameplay logic.** bzo mirrors BZFlag except where the
web, mobile, or XR platform makes the upstream approach nonsensical (input
methods, rendering stack, network transport, UI shell).

Useful subtrees: `src/obstacle/` (obstacle geometry and collision),
`src/game/Intersect.cxx` (rect/circle primitives), `src/bzfs/` (server),
`src/bzflag/` (client), `include/`.

Prefer upstream naming too -- see `docs/tank-model-format.md` for tank part names.

### Capability, not cost

`public/js/capabilities.mjs` reads what the machine can do from the
renderer's own WebGL context, and answers only **can this run here**, never
**is this fast enough here**. Where a capability is missing, disable the feature
*and* the UI that offers it -- a row that promises what the context cannot draw
is worse than a row that is plainly unavailable. Stencil bits gate the projected
shadow pass; fragment uniform vectors gate dynamic lighting. Every launch logs
the full set as `renderer.capabilities` in `server.log`, which is how the
measurements for a future render level get collected.

Do not add a second GL context to probe with. The renderer's own context
answers everything, and a spare one is a real cost on a phone.

### Intentional deviations from BZFlag

These are deliberate. Do not "fix" them without being asked.

- **Server bots take the highest free player slots.** Upstream gives a
  server-side player the lowest, like anyone else. A bot here counts down from
  the top of the player limit (never 216 or above, a 2.4 client's array) and
  is named for its slot, so the same bot comes back to the same slot and its
  score waits for it with no time limit. See `getBotPlayerNumber`.
- **Clients rejoin without waiting for a click.** BZFlag makes the player
  confirm before respawning; bzo respawns automatically after the same 5 second
  delay.
- **A BZFlag client's movement findings are logged, not refused.** Its physics
  are its own client's, and bzo's still differ from them, so refusing would
  punish honest players. A hacked client can send illegal moves, and those
  should be refused in the end; not yet. For now watch the warnings in
  server.log, track which are honest physics differences, and bring bzo's
  physics closer to the client's until a finding means cheating.
- **The second team on a map is placed across from the first.** Upstream picks
  evenly among the teams that tie (`autoTeamSelect`, `bzfs.cxx:1902`), which
  leaves two of the three remaining teams as neighbours of the first: the team
  across the map comes up only a third of the time. bzo weights that one choice
  by the squared distance between the two teams' bases, which on a map with its
  bases at the compass points makes the far team exactly twice as likely as
  either neighbour -- 50/25/25. Only that choice: once two teams are populated
  there is no single team across the map, and a player joining teams that
  already exist is picked as upstream picks. Distance never overrides the
  balancing, only the even pick among candidates that already tie.
- **An open menu or a hidden window pauses the tank.** Upstream pauses when its
  window is iconified and resumes when it is restored (`pausedByUnmap`,
  `playing.cxx:124`). `document.hidden` is the browser's word for iconified and
  bzo pauses on it; bzo also hangs the same behaviour on the menus, which are
  the other thing that covers the screen here -- Settings, Audio, Help,
  Operator, Entry and the XR menu alike, since they all arrive as
  `INPUT_CONTEXT.DIALOG` or `INPUT_CONTEXT.ENTRY`. Walking from one into
  another holds the pause, because the context never leaves; leaving the last
  of them is what lifts it. Unlike upstream, which hides the countdown for a
  pause the window manager asked for, bzo counts it down in front of the menu
  that started it. The rest is upstream's: the pause is remembered as bzo's
  own, so closing a menu never resumes a pause the player took with the pause
  key, and the pause key is ignored while bzo holds it. Both sources reconcile
  through one `syncAutoPause()` rather than each toggling a pause: hiding the
  window while a menu is open and showing it again leaves the tank paused,
  because the menu still is. The pause countdown itself lives on the server,
  unlike upstream's, because the server is what decides whether a tank may be
  hit -- so the client keeps a copy of it, and `public/js/pause.mjs` holds the
  rules over both, which is what stops the two ways to pause drifting apart.
  The tank stops only once the pause lands (`stopsTank`): through the
  countdown it drives and is carried, as upstream's does, whoever asked.

  **A pause belongs to the life it was taken in, and the asking outlives it.**
  Upstream abandons a countdown the moment the tank stops being alive
  (`playing.cxx:6866`) and so does bzo, on both ends: the server drops its
  countdown and its pause in `respawn()` without sending anything, and the client
  drops its copy off the same fact rather than waiting to be told. The next life
  then asks again for whatever is still true -- a menu still in front of the
  game, or the countdown the player was in when they died -- and the pause key
  calls that off like any other. Unlike upstream, self destruct counts down too
  (`Q`, five seconds, `cmdDestruct`), and it ends by asking the server to do the
  killing rather than blowing the tank up where it stands.

  A window that is merely unfocused is not paused for, because it is still on
  screen and upstream does not pause for that either. Sound is not muted while
  paused, which upstream does do: the game is meant to keep playing behind a
  menu, and one of the menus is the audio settings.
- **Virtual controls hide under the same menus.** The on-screen joystick's
  `#controlsOverlay` sits at `z-index: 9999`, above every dialog, so a phone
  with it enabled would otherwise get an overlay in front of the menu it just
  opened and touches the menu never receives. `setInputContext` re-asks on
  every `INPUT_CONTEXT.DIALOG`/`ENTRY` transition rather than a dialog
  remembering to put the overlay back: the answer is always `enabled && not a
  menu context`, so leaving the last menu shows it again exactly when it was
  on before, with nothing to restore.
- **A dialog does not hand a touch device its keyboard by default.** Upstream
  has no dialog focus to speak of; bzo's `showDialog` focuses the first
  control so a physical keyboard can tab through a panel, and the Operator
  panel picks its MOTD field specially for that reason. On a touch device
  (`isMobile` in `input.js`) that field is the one thing worth avoiding: a
  focused text input opens the on-screen keyboard over the panel that was just
  asked to open, so the close button gets the focus there instead.
- **Clients reconnect directly when the server restarts**, rather than dropping
  to a menu -- unless the client code itself changed, in which case they reload.
  The server hashes `public/` and Three's build directory by content at boot and
  sends that id in the `init` message; a page keeps the id it booted with and
  reloads on any `init` carrying a different one. Without it a tab reconnects
  across restart after restart and can run code from before the edit
  indefinitely, which is how an unattended test client ends up reporting stats
  nobody can attribute. Editing `server.json` or a map does not change the id,
  so those restarts stay silent. The same id keys the service worker's cache, so
  a reload reaches new textures and audio rather than the copies a cache keyed
  to the release version would have kept alive. A new worker carries over the
  old cache's assets whose content digest (their ETag, and
  `/api/asset-digests`) is unchanged, so only edited files are fetched again.

- **bzo does not mirror BZFlag's client display options.** Upstream exposes
  `useFancyEffects`, `spawnEffect`, `shotEffect`, `deathEffect`, `landEffect`,
  `ricoEffect`, `tpEffect` and friends as ReadWrite BZDB, largely so the game
  degrades on old hardware. bzo needs hardware-accelerated WebGL to run at all,
  so that tradeoff does not apply -- but the direction that points is toward
  upstream's **best**-looking variant, not its default. **Implement the
  highest quality option upstream has for a given effect, and ship no
  setting for it, unless a measurement shows a real frame-rate cost** -- in
  which case the cheaper variant is what ships, still with no toggle. Do not
  default to upstream's own default on the assumption that it is the safe
  choice: upstream picked its defaults for hardware from a decade before
  bzo's, and a look most players immediately turn up in their own client is
  the one worth having here from the start.

  Render levels chosen from the hardware -- a low/balanced/high policy, scaled
  pixel ratio, budgeted effects -- are wanted **eventually**, and are what
  will eventually carry the cheaper fallback automatically on the hardware
  that needs it, rather than a manual setting. Nothing here has been measured
  on the machines that matter, and a policy built on guesses is worse than
  none: it hides the cost it claims to manage. Frame *interval* in particular
  is not the measurement to build on, since a vsync-limited client reports its
  refresh rate however much headroom it has. Land the measurements first.
- **A pyramid's base cap keeps a box's "roof" look, not upstream's "pyrwall".**
  `CustomPyramid.cxx:53-57` paints all five of a pyramid's faces -- its four
  slanted sides and its base -- with the same "pyrwall" texture, at the same
  -8 texsize every face there gets. bzo's sides match that, but its base cap
  intentionally keeps bzo's own "roof" texture, at a box cap's tighter -2
  scale, matching what a box's own two caps wear instead. Deliberate, not a
  parity gap -- do not "fix" the base cap to match upstream's `pyrwall`
  again; see `PYRAMID_ROOF_TEXTURE_SCALE` in `public/js/render-world.js`.
- **The `title` texture reads Battlezone Online, bzo's address and version.**
  A map naming `title` puts up the client's own title picture: a BZFlag
  client shows BZFlag, bzflag.org and its release, a bzo client shows bzo's
  art (`scripts/gen-title.sh`, from `src/empty-title.png`) with the address
  the page was loaded from and its version stamped on as it loads
  (`stampTitle`, `public/js/texture.js`).
- **Tanks are selectable OBJ models, not one compiled-in model.** BZFlag draws
  one tank, compiled in at three LODs from `src/geometry/models/tank/` and
  varied only by `animatedTreads` and `treadStyle`. It also ships
  `misc/tank.obj`, which nothing loads -- `misc/Makefile.am` packages it and no
  code reads it. bzo loads several models from
  `public/obj/` and lets the player choose; `docs/tank-model-format.md` defines
  the part-naming contract, which keeps upstream's `body`/`turret`/`barrel`/
  `ltread`/`rtread` names. The death explosion throws the tank's own parts, so
  it differs from upstream's as a consequence. Accepted for now -- do not report
  the model set or the explosion as parity gaps.

  **A tank comes from an OBJ file.** A stand-in would report a broken model as
  working and leave the fault to be found in play. A model missing its parts
  is kept out of the picker as the server lists `public/obj/`, and reaching
  `createTank` with one is a console error. Do not add a procedural tank or
  substitute another model for one that failed -- the rule the audio has.

  **A model is how a tank looks, never how it plays.** Every model is
  upstream's stock tank in the game and on the wire: the same hit box, the
  same floor, and the same muzzle -- `getStockMuzzle` in
  `public/js/collision.mjs`, which is `Player::getMuzzle` (Player.cxx:224) --
  so a shot leaves from the same point whichever model fired it. Nothing a
  model's geometry measures may reach a shot, a move or a hit test;
  `test:shots` fails if it does. Where a model's barrel is not where the stock
  muzzle is, the model is wrong: refit the model, do not move the muzzle.

- **The sky is upstream's** (#166). `public/js/daylight.mjs` is `daylight.cxx`
  ported line for line: the sun and moon from a Julian day, Greenwich sidereal
  time and the world's `_latitude`/`_longitude` (west positive), the light and
  ambient colours off the sun's height, the four sky colours and the sunset
  band. The clock is the real instant, or the one `_syncTime` freezes, read
  off the wall clock every browser shares -- so every screen shows the same
  sky with nothing sent -- and the sky moves when it has moved 4 s, as
  `playing.cxx` does. There is no client-side place or time: `_syncLocation`
  is always on.

  The renderer draws it as `BackgroundRenderer` does, ahead of the world by
  render order and without depth: the colour pyramid around the eye
  (`drawSky`, its turn toward the sun included), then upstream's 400 stars
  (`public/js/stars.mjs`, from `stars.cxx`) turned by `getCelestialTransform` and
  shown while the sun is down, then the sun and the phased moon -- the flat
  strip `makeCelestialLists` builds, lit edge to the sun, added to the sky.
  The pyramid and the stars follow the eye at the far plane's reach. The sun
  lights the world while it is up, the moon while only it is up, and only the
  sun casts shadows (`areShadowsCast`).

  server.json `"sky": "minecraft"` keeps bzo's older day clock instead:
  `worldTime` 0..23999 sweeping a fixed arc with the moon opposite, full and
  unphased, under one flat sky colour; `timeOfDay` (the starting hour, random
  when unset) and `daySpeed` (72 the default 20-minute day) set it, and the
  server reads it off the wall clock (`currentWorldTime`) so every joiner is
  told the same time.

- **The sky's clouds are upstream's flat layer** (`buildCloudLayer`, from
  `BackgroundRenderer.cxx:1829`): `clouds.png` 120 tank heights up across the
  whole ground plane, drawn with the mountains in the depth-test-off pass, and
  switched by `_drawClouds`. bzo's own puff clouds -- five to twelve spheres
  each, real geometry a tank can fly into, with ordinary depth testing on
  purpose (`_getCloudMaterial`) -- are a bzo setting, server.json's
  `puffClouds`, off by default. Either way the server sends each world a
  `cloudBase`, a jump above its tallest obstacle, which is where a sky beacon
  hangs from. With puffs on, their close-up z-fight against something right
  up against a cloud is accepted (issue #92's "to a lesser extent"); do not
  "fix" it by copying the mountain's no-zbuffer approach, which would paint a
  puff over the whole scene.

- **The radar range is not saved between sessions.** BZFlag persists
  `displayRadarRange` with the rest of BZDB. bzo starts every session at
  upstream's `0.5` default (Medium) instead, because a headset has no key,
  scroll wheel, or on-screen control to zoom the radar with -- a level left
  behind by a desktop session would strand a headset player at a range they
  cannot change.
- **Three surfaces point at what upstream points at with one.** Upstream marks
  the player's own team flags and the antidote on the heading tape alone
  (`prepareTheHUD`, `playing.cxx:6820`). It rings nothing on the radar, and the
  only tank it ever singles out there is the *hunted* one, whose blip flashes
  cyan every fifth of a second (`RadarRenderer.cxx:136`). bzo keeps the tape and
  adds two marks over the same things, plus every hunted tank: a **ring** on the
  radar, pinned to the border of the panel when the thing is past range, and a
  **sky beacon** standing in the world over it -- a half-transparent cone
  hanging from the cloud layer down to a point just above the target.

  Upstream marks the same two things twice, not once. Two lines below the
  `addMarker` that feeds the tape, `prepareTheHUD` also calls
  `hud->AddEnhancedMarker` (`playing.cxx:6842` for a team flag, `:6855` for the
  antidote), and `HUDRenderer::drawWaypointMarker` projects that world position
  with `gluProject` and draws a triangle in **screen space**: apex on the
  target, base above it, `hudWayPMarkerSize` (15) a side at alpha 0.45, the
  team's colour for a team flag and yellow for the antidote. Off screen or
  behind, it clamps to the nearest screen edge and rotates to point inward,
  which is the pinning bzo's radar rings do. It is drawn at the tail of
  `renderBox`, after `renderStatus`, so it sits over the shot clocks and under
  the lock-on marker `drawLockonMarker` adds immediately after it. Upstream
  stands nothing in the world over a hunted tank, and marks no rabbit anywhere.

  So the beacon is not a bzo invention, but it is not upstream's marker either,
  and the difference is the point: a screen-space triangle has no depth test, so
  it is drawn in front of the building the flag is behind and never says the
  flag is behind one. The beacon stands *in* the world, is occluded like
  anything else there, and works in a headset, which a mark positioned in screen
  space cannot -- there is no screen. `hudWayPMarkerSize` being ReadWrite BZDB
  also makes upstream's one of the client display options bzo implements at its
  default and ships no setting for. What bzo does not have is any flat-client
  equivalent of that triangle; the tape and the radar ring are what a flat
  client gets.

  Both exist because a headset has no room for a tape: its centre means where
  the tank points and where the player is looking at once, which are the same
  ray on a monitor and different rays in a headset. Both are drawn on flat
  clients too rather than only in a session, because the tape is somewhere to
  look *other than* the world, and a ring still leaves the player to turn a
  top-down panel into a direction to drive.

  A ring rather than upstream's flash, for the client bzo has to draw for: half
  of a flash is invisible at a low frame rate. See "Three surfaces point at the
  same things" for what decides which things get marked.
- **The hunt cursor points at a player, not at a row.** Upstream keeps
  `huntPosition` as an index into the sorted roster and re-resolves it every
  time the board is drawn (`ScoreboardRenderer.cxx:494-520`), so a kill that
  reorders the board moves the cursor onto whoever took that line. bzo's
  `HuntState` keeps the id instead: the player is picking a player. The rest of
  the machine is upstream's, including the sounds -- `SFX_HUNT` for the first
  target, for the last one leaving and for hunting turned off, `SFX_HUNT_SELECT`
  for every step in between, and nothing at all for a cursor move.

  Three smaller departures, all for the same reason -- a cursor whose state is
  invisible is a cursor nobody can use:

  - **The cursor is drawn in add mode too.** Upstream's condition is
    `huntCursor && !huntAddMode` (`:853`), which leaves `7` selecting a row
    nothing points at -- and in add mode the row under the cursor is also the
    one fire would *un*mark, which is the case that most needs saying.
  - **The cursor and the mark are one ring in two states**, `○` and `◎`, where
    upstream writes `->` and `Hunt->`. Committing fills the ring in, so the
    cursor shows the mark it is about to make rather than pointing at where it
    would go -- and the same pair serves the Settings row, which steps through
    players one at a time and is always its own cursor. `getScoreboardHuntLabel`
    in `hud.js` is the one answer every surface asks for it. The pair is U+25CB
    and U+25CE, and `.scoreboardHunt` names its own font stack: both have to be
    drawn by one face or they come out different sizes, and the dotted U+25CC is
    the glyph that breaks it, being the only one of the three Liberation Sans
    carries.
  - **The cursor steps past observers** as well as past your own row. An
    observer has no tank to ring, to stand a beacon over or to spot down the
    sights, so a stop there would mark nothing.
  - **There is no scoreboard to force open.** `huntKeyEvent` sets
    `displayScore` (`:310`) because upstream's board can be hidden; bzo's
    cannot.

  **A phone and a headset hunt from a Settings row, not the cursor.** Upstream's
  marking UI is a scoreboard cursor driven by the arrow keys and *fire*, which
  survives neither move: a headset has no arrow keys and no scoreboard to
  arrow through, and burning fire to pick a target is worse there than here.
  So `Settings -> Hunt` is a second way in -- `kind: 'pick'` in `settings.js`,
  which the XR menu inherits for free, since `adjustXRSettingsMenuItem` falls
  through to `adjustSettingsMenuRow` and `getXRSettingsMenuItems` builds its
  list from the same rows.

  `pick` is the only row kind whose two axes mean different things. Everywhere
  else in that menu, sideways and select do the same job -- a `choice` steps
  forward on select, a `toggle` toggles -- so this one wears its chevrons
  around the *value* rather than at the row's edges, to say outright that it is
  not one of those. `getMenuClickZone` in `menus.js` gives it three hit zones
  where `getMenuClickDirection` gives a choice row two, and it answers 0 for a
  click with no coordinates, which is how Enter and a headset's `A` both reach
  the row's own verb through `button.click()`.

  Three rules the row follows, each load-bearing:

  - **It steps alphabetically, where the cursor steps in board order.** A list
    you step through has to be stable, and score order re-sorts on every kill.
    The cursor tolerates that only because it is drawn *on* the board and has to
    follow what is drawn; the row is not, so it sorts for stepping instead.
  - **It is an editor, not a display.** It shows one player, so it cannot show
    the set -- but the set is already on screen, since every marked row carries
    `◎` on the flat board and the headset panel both. Do not add a screen
    listing every player to "fix" this.
  - **Clear is an entry in the list, not a row of its own.** First in the list
    and always present, so it is one step from either end through the wrap and
    the list never changes length underneath a press. It says how much it would
    clear before it is pressed.

  The row toggles through `HuntState.toggle` directly and never opens
  `HUNT_SELECTING`, which is a scoreboard-cursor concept. `toggle` is also what
  `select` marks through, so one place decides what a mark costs in sound.

  `_forbidHunting` has no equivalent here. It is Locked BZDB a plugin sets
  (`global.cxx:65`), and bzo has no BZDB over the wire for a server to set it
  with.

- **A sighting is decided on the client, where a lock is decided on the
  server.** `setHuntTarget` and `setTarget` are the same scan upstream, run on
  the same client. bzo moved `setTarget` to the server because it can take a
  guided-missile lock, which steers a real shot (see "Damage rules are decided
  on the server"), and left the sighting here: it is an alert and a sound for
  the player who marked the target, so a modified client faking one would be
  lying to itself, and asking the server once a frame per player would be a real
  cost for it. It also means the two cones are asked separately rather than in
  one loop, which is the same split `setPlayerTarget` already makes -- upstream
  lets a lock target further away shut out a nearer tank inside the wider cone,
  purely because of the order the roster happens to be in.

- **A spawn drop clears five centimetres above the surface, where upstream
  clears at it.** `DropGeometry::dropIt` sets `pos[2] = zTop` and asks
  `isValidClearance` there, which works because a `MeshFace` is infinitely thin.
  bzo reads a tank resting exactly on a surface as inside it -- see "resting
  exactly on a surface" -- so probing at `zTop` rejects every real landing and
  drops the tank through to the ground, which on a mesh-terrain map is under the
  world. `SPAWN_DROP_FUDGE` is therefore 0.05 rather than a float epsilon, and
  it is the height the clearance is probed at as well as the height returned.
  The moment the resting bug is fixed, this can go back to upstream's epsilon.

- **A hidden superflag goes over the wire as `type: null`, not upstream's
  `"PZ"`.** bzfs hides the identity of any superflag nobody is carrying
  (`bzfs.cxx:361`) and packs a fake `PZ` abbreviation in its place, so an old
  client still renders something. bzo has no wire compatibility to keep, and a
  packet that names the wrong flag is something a reader has to disprove. The
  drawn result is identical either way: every superflag is white.

- **The flag grab radius is BZFlag's, not bzo's.** `FLAG_GRAB_RADIUS` in the
  `flags` module is `4.32 + 2.5`, built from BZFlag's tank radius rather than
  bzo's 2, for the same reason the sound reference distance keeps `86.4`: the
  figure scales with the world, not the vehicle. A bzo tank would otherwise have
  to be almost centred on a flag to take it.

- **Flags carry no wind.** Upstream's `FlagSceneNode::setWind` only turns the
  cloth when `realFlag` is on, which needs quality 3; at the default quality the
  cloth is billboarded and the wind angle is never read. Implementing the
  default variant therefore means no wind, and it saves per-flag work per frame.

- **The antidote's spot is picked by the server**, where upstream's client
  picks it. A client-placed antidote would mean accepting every sticky drop on
  a server with `-sa` on, which would undo the shake timeout's validation.

- **`A` Agility triggers on a change of stick, not on upstream's clamped
  previous speed.** Upstream compares against the previous `desiredSpeed`
  fraction clamped to [-0.5, 1], which invents a change that never happened: a
  held partial stick around 0.4 to 0.7 re-triggers the boost forever, so an
  Agility tank holding half forward outruns anybody at full throttle without
  moving the stick. That is invisible on a keyboard, where the stick is only ever
  0 or +/-1, and bzo has analog input everywhere. Treated as an upstream bug. See
  `docs/flags.md`.

- **Damage rules are decided on the server, where upstream decides them on each
  client.** `SR` Steamroller's proximity sweep and `G` Genocide's team wipe both
  run once, in the game loop and in the kill path, rather than once per client
  reporting its own death. Same outcome, one copy, and a client cannot decide it
  was not run over. Friendly fire is asked in the same place: upstream refuses a
  teammate's shot in `LocalPlayer::checkHit`, so bzo's `-noTeamKills` covers
  shots, shock waves and being run over together. See `docs/flags.md`.

- **A game style may be switched while the server runs.** Upstream settles
  `gameOptions` from the command line at startup and never revisits it. bzo's
  Operator panel carries the ricochet switch, so anything derived from a game
  style is asked for rather than settled: the superflag pool is filtered per
  draw, and a flag the new style forbids is zapped where it stands. Shots
  already in flight keep the behaviour they were fired with, which is what every
  client was told when they began.

- **The one-tap VR button on the HUD is hidden on phones.** Chrome on Android
  reports `immersive-vr` support on any phone, through Cardboard, so support
  alone does not mean a headset is present. The Settings menu still offers VR
  Mode there.

- **Fewer options than BZFlag: implement upstream's best-looking variant and
  ship no setting for it.** Where upstream offers quality levels or a switch
  between two looks -- a modelled guided missile behind `useQuality() >= 3`, a
  real flag cloth behind `realFlag`, `SHELL_INSIDE_NODES` for the eighth
  dimension -- bzo builds the one a player who turns everything up would see,
  not the one upstream ships cold, and leaves the other out. The guided missile
  follows this: its model (`public/obj/missile.obj`) and its quality-3 smoke.
  The flag cloth and the eighth dimension are upstream's default variants and
  are worth revisiting under this rule -- see "bzo does not mirror BZFlag's
  client display options" above. A setting is only added where a measurement
  says the frame rate needs it, which is the same rule the render level
  follows, and the fallback then is what the render level chooses
  automatically, not a manual toggle. Every option is a second code path to
  keep correct and a second thing to test on four surfaces.

- **A surface above stops a rise; upstream leaves it in place.**
  `doUpdateMotion` only ever cancels *downward* motion against a surface -- its
  test is `newVelocity[2] < 0` (`LocalPlayer.cxx:634`) -- so a tank that jumps
  into an overhang keeps its upward velocity and stays pinned under it until
  gravity turns the velocity around: up to `jumpVelocity / gravity`, near two
  seconds at bzo's defaults. bzo zeroes the rise instead, so the tank falls from
  where it hit.

  Only the vertical. Against a flat ceiling upstream's `mag` is zero, so it
  leaves the horizontal velocity alone and so does bzo -- jump into a ceiling
  while driving and you keep your speed and simply start to fall. Against a
  sloped underside the component heading into the slope is still the only one
  cancelled, which is upstream's own slide.

  This is the one place bzo's motion loop diverges from `doUpdateMotion`.
  `npm run test:motion` holds the rule.

- **`WA` Wide Angle's effect is not implemented and will not be**, and neither
  is upstream's binoculars key: both move the field of view, which the headset
  runtime owns. The flag itself is carried -- it spawns, sticks and shakes off
  like any bad flag, and its help says it does nothing here. `docs/flags.md`
  says why.

- **A face buried inside other obstacles is never built.** Upstream leaves out
  the two cases every map hits and no more: a box's bottom polygon when it sits
  on the ground (`BoxSceneNodeGenerator.cxx:66`) and a pyramid's base unless it
  is raised or stood on its point (`PyramidSceneNodeGenerator.cxx:109`). Both are
  the same question with the answer worked out by hand. bzo asks it of the whole
  world in `public/js/face-trim.mjs`: a triangle every point of which lies inside
  the solid part of other obstacles cannot be seen from any position outside
  them, so `_addObstacleFragment` never copies it into the world mesh.

  What makes it worth the load-time cost is the way maps fake a curve. With no
  curved obstacle to draw, a map crosses several boxes at one spot -- `hix.bzw`
  builds four octagons, its top of the world and its roof out of four planks
  each, and `bzo.bzw` carries one in its north-east corner for testing -- and
  every long face of every plank is buried in its neighbours. `hix.bzw`
  loses 112 of its 992 obstacle triangles that way. Those are also the faces a
  phased tank sees as slabs across its view, because from inside one plank the
  others are still solid, so this is as much about what the eighth dimension
  looks like inside a fake curve as about what the frame costs.

  Three rules keep it safe, and each is load-bearing:

  - **Whole triangles only.** A triangle is kept or dropped, never clipped, and
    no vertex is invented, so the buffers only ever shrink. A face half buried
    keeps both halves.
  - **Two faces in the same plane are left alone.** They hide each other equally
    and something has to be drawn there; a rule that let each subtract the other
    would leave a hole. An octagon's four plank tops are exactly this case.
  - **The tolerance is a millimetre, not a float epsilon.** The coordinates
    tested are float32 out of a BufferGeometry and a map is 800 units across,
    where float32 steps about 6e-5, so a plank's corner lands either side of the
    neighbour it should touch. A tighter tolerance leaves a hairline crack down a
    buried face, for one rosette and not the next.

  The half-spaces the module builds have to describe the same solid the colliders
  do -- `getColliderLocalPoint`'s handedness, which is also what a Three rotation
  about +Y gives the mesh. A rosette is its own mirror, so getting that wrong is
  invisible on the octagon and wrong at every other angle. `npm run
  test:face-trim` holds all of it, including a cross-check against the collider
  and a float32 case.

The first two exist so a test session can be driven from the server alone. Re-testing
otherwise means walking to every browser, phone, and headset and clicking. They
may change once that stops being the dominant cost.

- **A map's `-srvmsg` is not server-pushed chat.** Upstream sends it as ordinary
  chat after the join completes (bzfs.cxx:2507), and for a long time bzo did too.
  It is map data (parsed once, from that file's `options` block) rather than
  server runtime state, and bzo's Map Viewer can put a player on any registered
  map file, not only the live match's -- so `parseBZWMap`'s `messages` (`-srvmsg`
  lines, plus a tally of any top-level keyword it does not read: `mesh`, `arc`,
  `group`, `material`, and the rest of `UNSUPPORTED_TOP_LEVEL_KEYWORDS`) rides in
  that file's own `MAP_REGISTRY` entry instead, and the client says it locally
  (`announceWorldMessages`) the moment a join for that file is confirmed
  (`playerJoined`), not while the entry dialog's Map Viewer preview is merely
  cycling through choices nobody has committed to. A message the server pushed
  could only ever reach the live match; one carried in the map's own data
  reaches whichever map a player actually lands on.

- **A mapper-named texture URL is attempted from any host.** Upstream trusts
  one host by default (`DownloadAccess.txt`'s shipped
  `allow *images.bzflag.org` / `deny *`, `Downloads.cxx:37-59`) and leaves
  widening that allowlist to the *player's* own local config file -- a real
  per-viewer decision upstream's own client supports. bzo has no equivalent:
  a browser has no such file, and there is no server-side stand-in for one
  either, so whoever picked the host -- an operator running the source
  server a map was imported from, or a mapper hand-writing a `.bzw` -- has
  no channel to tell bzo "trust this one too." A fixed allowlist here would
  only ever be bzo guessing on their behalf, so `isExternalTextureUrlLoadable`
  in `public/js/texture.js` checks the URL is well-formed `http`/`https` and
  nothing else. Anyone who wants a picture blocked can already do that on
  their own end -- an ad blocker, a browser's own site permissions -- the
  same as any other third-party image on the web. See "Materials" in
  `docs/bzw.md`.

- **The water plane can be seen through, from above or below.** `render.js`'s
  `buildWater` draws it `DoubleSide` with `depthWrite: false`; upstream's own
  fixed-function `MeshPolySceneNode` is a plain single-sided, depth-writing
  quad. A deliberate choice, not an unnoticed side effect. See "Water" in
  `docs/bzw.md`.

## Memory Policy

- When the user asks to remember something, record it in this file so other
  sessions, other agents, and other contributors remember it too.
- Keep the corrected facts here accurate. A stale instruction is worse than a
  missing one, because agents act on it without checking.

## Replies

- **Link file references.** Write a doc or source file mentioned in a reply as
  a markdown link to its repo-relative path, e.g.
  `[docs/server-check.md](docs/server-check.md)` or
  `[server.js:5040](server.js:5040)`. CloudCLI opens such links in its editor;
  a backticked path is not clickable. Keep backticks for code identifiers.

## Coding Conventions

- **Always prefer code reuse over duplication.** When implementing new features
  or refactoring, extract and reuse shared logic instead of copying code.
- **Always remove trailing whitespace from edits.** No line ends with a space or
  tab.
- **Module file names are short.** Drop any qualifier the directory or the
  module's own role already supplies: `public/js/collision.mjs`, not
  `collision-geometry.mjs`; `public/js/motion.mjs`, not `tank-motion.mjs`. Keep a
  qualifier only where the bare noun would be ambiguous in its directory, as
  `input-context.mjs` is. Names are kebab-case, matching the rest of `public/`.
- **Do not put style information in `public/index.html`.** Presentation rules
  belong in `public/styles.css`. No inline `style` attributes, no `<style>`
  blocks. To show/hide an element, toggle a class rather than writing
  `element.style.display` from JavaScript.
- **Client/server protocol is lockstep in this repo.** Do not add defensive
  fallbacks or default values for packet fields that the shipped `client.js` +
  `server.js` protocol guarantees. Prefer explicit failure or direct field use
  over silent fallback behavior.
- **Version control is for history; source comments and documentation are not.**
  Describe what the code does now, never what it used to do. Do not write "this
  used to be X", "renamed from Y", "previously Z", or contrast the current
  behavior with an older version -- `git log` and `CHANGELOG.md` already hold
  that, and a note about code that no longer exists is noise a reader has to
  disprove. The same applies to commented-out code: delete it.
- **A plan holds only what is not built.** `docs/<topic>-plan.md` lists the
  work still to do. What is built is documented in `docs/<topic>.md` --
  behavior, API, configuration -- and the plan links to it. When a step
  lands, move its description out of the plan into the topic doc, and point
  code comments at the topic doc, not the plan.
- **Preserve the AGPL license header** that already appears at the top of major
  source files when creating or modifying files.

## Repo Snapshot

Real-time BZFlag-inspired tank arena: a Node/Express/`ws` server in `server.js`,
and a browser Three.js client under `public/`.

All front-end modules are plain ES modules loaded directly by the browser. There
is **no bundler**. When adding an external module, update the
`<script type="importmap">` block in `public/index.html`.

**Serve every dependency from this origin.** Nothing in `public/` may reference a
third-party host: an installed PWA on a headset, or a phone on a LAN game server
with no internet route, must still load. Three.js is mounted from the installed
`node_modules/three` at `/vendor/three/`, so `package.json` is the only place its
version appears.

`docs/tutorial-plan.md` is the plan for what an installed client does when the
server is unreachable, and for tutorial levels built on top of that.

`docs/practice.md` is what practice against bots does today: the link and its
parameters, the bots, and which game a map gets. `docs/practice-plan.md` is
the plan for the rest: the game's rules out of `server.js` into one module
the server and a browser Worker both run.

`docs/bzflag-2.6-plan.md` is the plan for serving BZFlag 2.6 native clients
alongside 2.4, and what to suggest upstream so one port and one list entry
can carry both.

`docs/video-plan.md` is the plan for camera video beside voice (issue #188).

`docs/radar-plan.md` holds radar work not built yet, starting with an
optional per-height-span cache of the obstacle image.

`docs/i18n-plan.md` is the plan for the interface and help in the player's
language (issue #44), and `docs/chat-translation-plan.md` for translating
player chat. `docs/chat-filter.md` documents the bad-word filter on chat
and callsigns, and `docs/chat-filter-plan.md` what is left of it.

`docs/plugins.md` documents server plugins in JavaScript (issue #195), and
`docs/plugins-plan.md` what is left of them.

`docs/bots-plan.md` is the plan for the autopilot and for bots (issue #151).
`public/js/autopilot.mjs` reads the world only through a view, so the client's
autopilot and the server's own bots (`server/bots.cjs`) drive the same
decisions -- keep it that way. The routers and the view's probes are
`public/js/autopilot-world.mjs`, which a route worker loads without either
pilot; `docs/refactor-plan.md` is how the rest is being split:

- **Roger (`public/js/roger.mjs`) is upstream's `AutoPilot.cxx`**, decision
  for decision, quirks included; he is the reference. **Ace** extends him
  and is where improvements go, each overriding one Roger decision; he is
  built in layers -- driving (`ace-driver.mjs`), fighting
  (`ace-fighter.mjs`), and what he chooses to do (`autopilot.mjs`). Where
  bzo forces Roger off upstream: he presses Identify before a GM shot,
  since bzo's server allows a lock only on a tank in your sights; the server
  refuses autopilot with upstream's words under `DISABLE_BOTS` rather than
  kicking.
- **`think(view)` returns `{ rotation, speed, jump, fire, dropFlag, targetId,
  shotTargetId }`** and the client feeds it where a stick would go, so the
  server's movement checks see an ordinary tank. The view (`now`, `self`,
  `players`, `shots`, `flags`, `world`, `isFoe`, `myBase`, and four shot
  probes over `findShotSegmentImpact`) is the contract `buildBotView` in
  `server.js` fills for a server bot, with only what a client would see -- a
  superflag on the ground keeps its type hidden.
- **A shot always rides with a move**, for every tank, as upstream sends a
  player update before every shot (`LocalPlayer.cxx:1268`); otherwise a tank
  that turned since its last move fires from where the server does not put it.
- **A connection's messages are handled by `type`**: `acceptConnection` looks
  each up in `MESSAGE_HANDLERS`, from `server/messages-voice.cjs`,
  `messages-chat.cjs`, `messages-play.cjs` and `messages-operator.cjs`. A
  handler takes the player, their socket and the message; what it needs of
  `server.js` it is handed by `useServer`.
- **`RenderManager` is spread over `public/js/render-*.js`**: sky and
  weather, lighting, world, tanks, effects and flags each keep their methods
  in a class whose methods `render.js` installs on `RenderManager.prototype`.
  `this` is the RenderManager in all of them; a new method goes in the file
  of its subsystem.
- **A server message is handled by `type`** in `client.js`:
  `handleServerMessage` looks each up in `SERVER_MESSAGE_HANDLERS`, one
  `receive` function per type. The radar is `public/js/radar.js`, handed what
  it needs of the client by `useRadarClient`.
- **A server bot is a client whose socket never leaves the process.**
  `acceptConnection` takes it like a browser's and it sends a browser's
  messages, so validation, anti-cheat, scoring and the list treat it as any
  player. `BotDriver` (`public/js/bot-driver.mjs`) steps it with the `drive`
  module, and `public/js/bot-host.mjs` holds every bot and the world it
  drives in, for the server's bot thread (`server/bot-worker.cjs`) and
  offline play's Worker alike; `planBotFill` is the fill rule
  (`docs/installation.md`).
- **A bot is a player that joined as one** (`joinGame`'s `bot`, which `?bot`
  sets), upstream's `ComputerPlayer` -- not one on autopilot. The list's
  `players` leaves bots out; team counts keep them, as upstream's ping does.
  Through a proxy, `?bot` joins as a `ComputerPlayer` on the target -- except
  an observer, which bzfs refuses as a robot, so a watching bot enters as a
  person -- and MsgAutoPilot is forwarded both ways.

**One tank, one motion.** What a tank's controls do -- the flags' clamps and
factors, Agility, Burrow, Wings, Bouncy, momentum, coasting, jumping, the
collision pass, landing and falling, the measured speeds a move reports -- is
the `drive` module (`public/js/drive.mjs`), and
every tank drives by it: the browser's (`handleInputEvents`/`handleMotion` in
`client.js`), a server bot's (`BotDriver`), and a practice Worker's. So are the
move packet's motion fields (`movePacketFields`), the velocity a shot inherits
from them (`packetVelocity`, which the server's shot check reads too) and the
shot itself (`shotFromTank`). The step returns what happened -- landed, jumped,
fell, teleported, zoned, burrowed -- and a host decides what to play, draw or
send; nothing in it touches the page. A rule about how a tank moves goes there,
never into one host.

**One BZDB.** A world's variables are upstream's: names to raw strings, a
map's `-set` lines, the server's `/set`s, or a bzfs target's whole table. The
`bzdb` module (`evalBzdb`, `bzdbIsTrue`, `parseColorString`, `BZDB_CONFIG_VARS`,
`worldConfig`) turns them into config, and the server and every browser run it
over the same strings -- `init.bzdb` and `setVar` carry them raw, as upstream
carries them in `MsgSetVar`. A new world variable bzo reads is a row in
`BZDB_CONFIG_VARS`, never a second reader on one side, and a row in
`docs/bzdb.md`, the one place a variable's meaning and default are written.

**One world's tank and flags.** The tank's size is `TANK` in the `collision`
pair, and a flag's numbers are the `flags` module's own (`getShotEffects`,
`getMotionEffects`, `getFlagTuning`), all set from a world's config by
`configureTankDimensions` and `configureFlagEffects` -- the server on its live
map, a browser on whatever world it shows. A module reads them there, never
from a constant of its own, so a map's `-set _tankLength` or `_mGunAdVel`
reaches collision, hits, bots, the autopilot and the drawing at once.

### Layout

| Path | Role |
|---|---|
| `server.js` | Express + WebSocket server, game loop, collision/shot validation, BZW parsing |
| `server/*.cjs` | Server-side copies of logic shared with the client |
| `public/js/client.js` | Scene setup, WebSocket handling, HUD orchestration, local prediction, XR menu screens |
| `public/js/render.js` | `RenderManager` class: Three.js scene, tanks, obstacles, teleporters, explosions, camera |
| `public/js/input.js` | All input ownership and routing; `setupInputHandlers`, `virtualInput`, `keys` |
| `public/js/hud.js` | HUD drawing helpers (scoreboard, altimeter, degree bar, shot status, debug) |
| `public/js/menus.js` | Shared dialog lifecycle, focus, and keyboard/controller navigation |
| `public/js/settings.js` | Declarative Settings rows + DOM renderer |
| `public/js/xr-menu.js` | `XRMenuRenderer`: CanvasTexture menu panel for immersive XR |
| `public/js/webxr.js` | XR session lifecycle and controller input |
| `public/js/capabilities.mjs` | What the WebGL context supports; gates features and their UI |
| `public/js/voice.js` | WebRTC nearby-voice manager |
| `public/js/udp-channel.mjs` | The UDP channel's browser end: WebTransport, else WebRTC |
| `public/js/audio.js` | Gameplay sound manifest, attenuation, and buffer loading |
| `public/js/volume.mjs` | The 0..10 audio level model shared by the Audio dialog, XR, renderer, and voice |
| `public/js/voice-channels.mjs` | Which players hear each other: All, Nearby, Team |
| `public/js/compose.mjs` | The chat entry's line recall and word completion |
| `public/package.json` | `{"type":"module"}` only, so Node can import `public/*.js` in tests |
| `public/js/install.js` | Offers installing the game as an app, from the Settings menu |
| `public/sw.js` | Service worker: install support and asset caching |
| `public/icons/` | Installed-app icons; see `docs/icons.md` |
| `public/*.mjs` | Client-side copies of logic shared with the server |
| `scripts/*.mjs` | Release tooling, doc checks, tests, OBJ generators |
| `maps/*.bzw` | Map files |
| `docs/` | Design plans, manual validation checklists, and asset notes |
| `cache/br/` | Brotli sidecars, derived from `public/` and Three's build; not in git |

### The wire

One WebSocket per client, JSON objects discriminated by a `type` field and no
binary frames, plus the UDP channel for what bzfs sends over UDP -- moves and
shots, the same JSON -- over WebTransport or else WebRTC, on the BZFlag port
(`public/js/udp-channel.mjs`, `server/webtransport.cjs`,
`server/udp-channel.cjs`). `docs/network.md` documents it: every
message in both directions, where the motion packet's fields come from, and
the mapping to the 56 binary codes bzfs speaks (`include/Protocol.h:187-317`,
which is upstream's only protocol document).

The one difference worth carrying in your head: bzo is server-authoritative --
the server simulates shots and decides who died -- while bzfs lets the victim's
own client declare its death, its shot ends, its flag grabs and its teleports.
The same nouns appear on both wires with the arrow reversed.

**A player id is a slot number, and it is upstream's.** 0 through 243, with
the non-player destinations at the top of the byte -- 251 down to 244 the
teams, 252 admin, 253 the server, 254 everybody (`Address.h:73-78`). The
`player-ids` pair is where both ends read them from, `teamChannel` and
`channelTeam` included. A slot number is what the scoreboard shows and what an id-taking
command names, so it means the same thing in bzo as in BZFlag -- and a proxied
player's id *is* the target's own, which only works if the two agree.

bzo also speaks the bzfs wire as a client, in two places.
`server/remote-world-import.cjs` fetches a world and hangs up;
`server/bzfs-session.cjs` joins a server and stays, which is what a browser
watching a real BZFlag match through bzo (`?proxy=<host_port>`) is connected
to, through `server/bzfs-proxy.cjs`. That connection is never a player in this
server's own game -- it is not in `players` at all -- and its `init` is
synthesized from what its target says to a joining player. `docs/proxy.md` is
what it supports and `docs/proxy-plan.md` what it does not; issue #82.
`docs/replay.md` is how bzo reads a bzfs recording and plays it to
`?replay=<name>` through the same path, and `docs/replay-plan.md` what is left;
issue #172.

**`node --check` parses; it does not boot.** A module-level `const` that reads
something initialized further down the file passes every static check and
throws `ReferenceError: Cannot access 'x' before initialization` on the first
real start -- which on a dev machine is nodemon's, the instant the file is
saved, and which drops every connected client without the auto-reconnect a
clean restart gives them. `npm run check:boot` starts the server on port 0
with a throwaway config and log (`SERVER_LOG_PATH`) and waits for it to come
up, so that mistake is caught by `npm run check` rather than by the people
playing -- and so a check never truncates the running server's own log, which
`server.js` clears on every start. Config-derived constants
belong after `serverConfig` is read, beside `ADMIN_GROUPS` and the rest.

### Where the server answers

`listen` in `server.json` carries a host and a port together, the way a proxy's
own config writes it: `[::]:5154`, `127.0.0.1:5154`, `[::1]:5154`, `:5154`, or a
bare host with no port. `port` still works and fills in whenever `listen` names
no port. Both are read from the environment first -- `LISTEN` and `PORT` -- and
`server.json` second, so a container is configured by its orchestration and a
server by its file. The `Dockerfile` deliberately sets neither, because setting
one there would make the matching key in the operator's mounted
`/data/server.json` permanently inert.

The default is `[::]:5154`: every interface in both families, which is the only
answer that is right without being told, since a container has to be reachable
on the network Docker gave it and a LAN game has to be reachable from the LAN. A
dual-stack socket takes an IPv4 peer as an IPv4-mapped address, which is why a
proxy on the same host appears in the log as `::ffff:127.0.0.1`.

Naming a loopback is how an operator behind a reverse proxy stops anyone
stepping around it to the port -- where they would reach the uncompressed,
uncertificated path, and where a browser offers neither brotli nor a service
worker, both of which need a secure context. Bind one family and point the proxy
at the same one: `127.0.0.1` with Caddy's `reverse_proxy 127.0.0.1:5154`, or
`::1` with `[::1]:5154`. `localhost` is resolved to `127.0.0.1` and says so,
because a socket binds one family and the name promises two. A loopback bind
also takes the BZFlag port's UDP off the network -- BZFlag, WebTransport and
WebRTC all reach it directly, never through the proxy -- so a public server
binds every interface.

### Several games in one process

One process can host several games (`server.json`'s `games`,
[installation.md](docs/installation.md#several-games),
[multi-map-plan.md](docs/multi-map-plan.md)). Code is written once and runs
for whichever game the work belongs to:

- **`game`** (`server/game-context.cjs`) is a proxy for the current game, and
  every piece of per-game state lives on it under its old global's name
  (`game.players`, `game.OBSTACLES`, `game.GAME_CONFIG`). **`serverConfig`** is
  the same for settings: a game's own over server.json's. New per-game state
  goes on `game`, never in a module-level `let`.
- **Startup that builds a game goes in `gameSetup(() => ...)`**, in file
  order: it runs for the main game as the file loads and again for each entry
  in `games` (`createGame`). A top-level statement outside it runs once, for
  the main game only -- the bug to look for when a game lacks something the
  main one has.
- **Work enters its game through `withGame`.** A timer is `gameInterval`; a
  socket's listener is `onInGame`; a module's callbacks are
  `inGameCallbacks(owner, ...)`; a WebSocket and an HTTP request take the game
  of the port they arrived on (`gameOfSocket`). A callback from an emitter
  runs outside any game otherwise, and `currentGame()` falls back to the main
  one -- silently.
- **Process-wide** stays process-wide: sessions, bans, the list server, the
  map registry, caches. A cache or file several games share is pruned or
  written for every game (`allGames`), not just the current one.
- **Shared modules that keep one configured copy** (`configureFlagEffects`,
  `TANK`) need a per-game answer on the server: flag effects are keyed by
  config (`useFlagEffectsSource`), `TANK` is laid in as a game's work starts
  (`setGameEnterHook`).

### Assets are compressed once, not per request

Everything under `public/` and Three's build directory is served uncompressed by
express, and a reverse proxy in front of it compresses by mime type -- which
misses the models entirely, because express announces `.obj` as
`application/x-tgif`. `server/precompress.cjs` closes that: it builds a brotli
sidecar for each text asset and serves it to a client that asks for `br`. A cold
join measured at the wire goes from 9,958KB to 5,575KB, the models from 1,911KB
to 228KB.

Quality 11, so it is done once and kept -- three seconds for a megabyte is out
of the question per request when the game loop shares the process. The walk that
computes the client build id plans it, since that walk is already holding every
file's bytes, and a sidecar is named for the digest of those bytes:
`cache/br/obj/bzflag.obj.<digest>.br`. So a sidecar that exists is by
construction the current file's, an older one is a name nothing looks up, and
the sweep in the same pass deletes it. Never trust an mtime here: serving a stale
body is the desync the whole cache policy exists to prevent.

A missing sidecar is never an error -- the request falls through to the identity
file. That is what makes a read-only container, an unwritable `cache/`, and the
seconds before the queue drains all correct rather than broken. `npm run
precompress` does the same pass without a server, which is what the image build
runs.

### Shared client/server modules

Logic needed on both sides is one **shared module**, `public/js/<name>.mjs`,
which the browser imports and the CommonJS server loads with `require()` (Node
22.12 or later): `collision`, `motion`, `drive`, `teleport`, `trace`, `flags`,
`bzdb`, `mesh-arrays` and the rest. A shared module must import only other
shared modules and must not use top-level `await`, which `require()` refuses.

Three are still **hand-written pairs**, `public/js/<name>.mjs` and
`server/<name>.cjs`, because each side carries helpers only it needs: `shots`,
`teams` and `player-ids`. `npm run check:shared-pairs` holds any name a pair
exports on both sides to the same type and arity. A pair that drifts does not
throw -- the client and server just quietly disagree, which surfaces as
position corrections.

**Any such pair must have a parity test** in `scripts/` that loads both copies
and asserts they agree across a shared input table. See
`scripts/test-shots.mjs` and `scripts/test-teams.mjs`. Without one,
the copies drift silently — `teams` did exactly that, with the client
skipping the `trim()` the server performed.

### Collision geometry follows BZFlag

Obstacle geometry lives in the `collision` module and mirrors upstream
BZFlag (`src/obstacle/`, `src/game/Intersect.cxx`). The client resolves moves and
the server rejects them -- different jobs -- but both must agree about which
volume is solid, because every disagreement is either an honest player wrongly
rejected or a cheater wrongly allowed. Both sides agree by agreeing with the
same reference implementation.

`scripts/test-collision.mjs` fuzzes the two copies against each other.

**The server must be strictly more permissive than the client.** Move packets
quantize position with `toFixed(2)`, so a transmitted position can sit ~0.007
further into an obstacle than where the client actually stood -- far more than
the ~0.001 margin the client keeps while sliding along a surface. The server
therefore tests a slightly smaller radius (`antiCheat.collisionSlack`, default
`0.05`). Without it the server rejects most frames of a slide and the player
rubber-bands down every slope. Slack may only ever remove collisions, never add
them; do not apply it to heights or to the teleporter portal interior.

bzo is BZFlag's world relabeled for Three.js: `bzo(x, y, z) = bzf(x, z, -y)`.
That is a proper rotation, not a mirror. Because the ordered pair `(x, z)` seen
from `+Y` has the opposite orientation to `(x, y)` seen from `+Z`, a Three.js
rotation about `+Y` is a negative 2D rotation in `(x, z)`; that is why
`getColliderLocalPoint` uses `+rotation` where upstream uses `-angle`. It matches
how `render.js` draws obstacles (`mesh.rotation.y = obs.rotation`).

#### One pass, as upstream has

`doUpdateMotion` (`LocalPlayer.cxx:498`) builds a velocity and hands the whole
step to a single search that resolves position, height and heading together.
`resolveTankMotion` in the `motion` module is that loop; `resolveTankStep` in
`client.js` is only the world it looks at, and `getTankHitNormal` in the
`collision` module is upstream's `Obstacle::getHitNormal`. The sign of that
normal's `y` is the whole of what decides a landing -- upstream's
`newPos[2] > 0 && normal[2] > 0.001` -- so there is no support surface, no snap
window, no on-top tolerance and no fall sentinel anywhere in the path.

**Do not add a second pass back.** Resolving the vertical separately -- a
support model of its own, alongside the horizontal-only loop -- turns every one
of upstream's own hit-normal questions into two answers instead of one: the
loop's, and a fudge beside it, free to disagree. Prefer deleting the second
number to tuning it.

Two shapes of upstream's loop are easy to get wrong and both were:

- **On meeting a surface it zeroes the vertical velocity and keeps going** with
  the time the step has left, so the next pass carries the tank along the
  surface. Ending the step at the hit makes driving on a roof feel stuck: a tank
  on a surface always carries a little downward velocity, so every frame hits,
  and the step only ever travels the fraction before the tank sank a millimetre.
- **`inBox` has no vertical slack.** A tank resting exactly on a surface is clear
  of it because the resolver stopped it exactly there. A band instead lets a tank
  sink through the top of what it is standing on, and under an inverted pyramid
  that means arriving inside a wedge where every height is solid and the search
  has no clear point to stop at -- the tank hangs.

#### What a pyramid does to a tank

Every pyramid face holds a tank up, and no pyramid face may be driven up. Both
halves come from one line: `doUpdateMotion` treats a hit as a landing whenever
`newPos[2] > 0 && normal[2] > 0.001` (`LocalPlayer.cxx:617`), and
`PyramidBuilding::getHitNormal` always angles the face upward by
`width / hypot(height, width)` -- above that threshold for any pyramid a map can
state. So there is no slope steep enough to shed a tank and none shallow enough
to climb; the slope decides only *where* on the face the tank comes to rest.
`maps/bzo.bzw`'s `nest_base`/`nest_mid`/`nest_top`, three pyramids sharing one
footprint in its north-west corner, carry three different slopes -- 0.96,
0.58 and 0.16 by that same formula, shallow to steep -- to drive this rather
than argue about it.

The consequences, each of which was once a bug:

- **A tank comes to rest on its own nearest corner, not under its centre.** The
  solid is the base rectangle shrunk by `shrinkFactor` at the tank's *base*
  height, so the resting height is the lowest one at which the tank box clears
  that rectangle -- which is up the slope from the centre by however far the box
  reaches toward the axis. `getPyramidTankSupportY` bisects for it, monotone in
  height because the cross-section only narrows. A box covering the axis clears
  nothing below the apex, which is what lets a tank balance on the point.
- **The whole base footprint is solid at ground level**, because `shrinkFactor`
  is 1 there. A tank driving at a pyramid stops at the base edge whatever the
  slope looks like. Upstream bumps a tank up a ledge only where the obstacle
  `isFlatTop()`, which for a pyramid is `flipz`, so only the flat-topped kind is
  ever driven onto -- and it is the only kind whose widest cross-section is its
  top.
- **A slope is the surface *and* the wall.** The shortcut that lets a tank
  standing on a roof ignore that building's walls must not fire for an upright
  pyramid: there the face reported is the one holding the tank up, and dropping
  the hit walks the tank into the pyramid a step at a time.
- **A blocked downward step stops at the surface it met.** Resolving x and z
  while gravity keeps lowering y sinks a tank through the face a frame at a
  time.
- **Leaving a slope is a fall, every frame.** A slope drops away faster than the
  support snap can follow, so driving downhill leaves the surface on the first
  frame. The speed a fall freezes must therefore be the speed the tank is being
  driven at this frame, not the one measured from last frame's displacement:
  measured is zero for a tank that has only just been asked to move, and zero
  sustains itself.
- **One question, one threshold.** `validateMove` declares a fall as soon as the
  tank is more than `ONTOP_TOLERANCE` above the surface under it.
  `findSupportSurface`'s own snap-back distance is wider, `SUPPORT_SNAP_DOWN` --
  right for a tank still driving along a surface and following it over a step,
  but applied to a falling tank too it disagrees with `validateMove`'s tighter
  threshold: the gap between them is a band the tank falls out of and is
  grabbed back into on the same frame -- a landing sound and a ground ring per
  frame. It shows up on a slope and only at some frame rates, because what
  lands in the band is how far the surface drops in one frame: `speed x dt x
  slope`. A falling tank is therefore held only within `ONTOP_TOLERANCE`; the
  wider snap is for a tank still driving along a surface and following it over
  a step.

- **A turn is refused, not absorbed.** Upstream searches the timestep over the
  azimuth as well as the position and leaves `newAngVel = 0` when the step hit
  something (`LocalPlayer.cxx:565`), so a tank cannot turn into a wall. bzo
  settles the heading outside the resolver, so `resolveTankRotation` makes the
  same refusal after the fact. Without it a tank beside a pyramid turns its own
  corner into the slope, and then whatever pushes it back out rides it up the
  face -- so this is what lets the support rules stay free of any "lift a tank
  that got inside" case.

  **Every bug in this path has been one question with two answers.** A slope
  supported a tank only above a normal threshold bzo invented, while the solid it
  collided with had none. `validateMove` called a tank fallen past
  `ONTOP_TOLERANCE` while `findSupportSurface` grabbed it back within
  `SUPPORT_SNAP_DOWN`. `onGround` was true under 0.1 while the floor snap fired
  only at 0. In each case one number came from upstream and the other was a fudge
  either side of it, and the gap between them is where the tank flickered --
  once per frame, which is a sound and an effect per frame. Upstream has no such
  pairs, because `doUpdateMotion` decides position, landing and heading in one
  loop. Prefer deleting the second number to tuning it.

  Frame rate is a variable in every one of these. A descent is `speed x dt x
  slope` per frame against fixed thresholds, so the same drive glues at 144fps,
  falls cleanly at 60, and clears the whole pyramid at 8. Reach for
  `--window 320,240` on the headless probe before concluding anything about
  motion: at its default size it runs at ~8fps and steps over the whole band.

### Known duplication (none; do not add any)

`server.js` and `public/js/client.js` carry no copy of each other's world
logic. A helper both ends need goes into a shared pair, and what is left on
each side is only which world to look at, and the host's own logging, caching
and tolerances: `getCollisionColliders` is `buildCollisionColliders` in the
`collision` module over this host's obstacles, map size and walls, and
`normalizeAngle` is the `motion` module's.

Teleporter geometry and shot flight live in the `teleport` and
`trace` modules: a shell's step through teleporters and a beam's whole path are
one trace, which the server flies every shot by and a client predicts its own
shells and draws an unhanded beam by. The server's part is only the tank test
(`findHit`) and the `[SHOT_TP]` log (`onTeleport`).

**`checkCollision` is the pattern to follow.**
`findTankObstacle` in the `collision` module is `World::hitBuilding`, and both ends
call it: what is left on each side is only which world to look at, what the
occupant is, and -- on the server -- the logging and the tolerances. The two
copies had already drifted exactly as this section warns, twice over: the server
tested every inverted pyramid as though it were upright, and its vertical gate
carried a slack the client's did not.

The server's tolerances are *parameters* of the shared loop, not a second copy of
it. `slack` shrinks the occupant, `verticalEpsilon` widens the height gate, and
both may only ever *remove* a collision -- the server has to stay strictly more
permissive than the client, because a move packet quantizes position with
`toFixed(2)`. Anything that would make the server stricter belongs nowhere.

**What is not duplication: the server extrapolating.** It decides kills, so it
has to know where every tank is between packets, and it dead-reckons from the
velocities a client reported -- which is bzfs's own arrangement
(`getPredictedState`), not a second copy of the client's resolver. Those are
different jobs reading the same geometry. It runs on the client's own clock, as
upstream's does: a move carries `ct` (seconds since the client's
`clientClockOrigin`), and `validateMovement` extrapolates over the difference
from the last *accepted* move's `ct` (`lastClientTimestamp`), clamped by
`clampToArrivalGap` to the server's own arrival gap plus
`SDT_JITTER_ALLOWANCE` -- so a client's clock sets the interval, shorter
than the arrival gap when the network held the move (or the bot worker
batched it), but never longer than what the server saw, and network jitter
stays out of the drift it judges. Each server handler reads `Date.now()` once
and passes `now` down,
so an extrapolation and the check it feeds agree about *now*; the client
samples once per frame (`sampleEpochClock`). `server/lag.cjs` measures lag,
jitter and loss for `/lagstats`, and `docs/lag-plan.md` is the plan for acting
on them.

`getShotTeleporterDims` is the cheap half of that lesson already learned. It used
to *compute* a teleporter's frame from the stated size and the border, and three
consumers open-coded the same growth rather than asking it -- two of them wrongly,
including the debug outline whose whole job is to show the surface a tank stands
on. The importer now resolves the frame into `size` before the world goes on
the wire, so a teleporter measures like a box and a consumer that reads the
obvious field is right by default. **The delivered world should be as simple as
possible for collision**: BZW is an import format and its conventions -- a stated
size that means the opening, a rotation in degrees -- belong in the importer and
nowhere else.

## Visual effects

Effects mirror BZFlag's, taking geometry and timing from upstream rather than
approximating the look. Read the relevant `draw()` before building one: several
of these are not what their names suggest. The muzzle flash is a flared cone out
of the barrel, not a billboard; the shot teleport effect is a spinning collar
that rides along with the shot for four seconds, not a flash at the portal.

| bzo | upstream | source |
|---|---|---|
| muzzle flash | `StdShotEffect` | `effectsRenderer.cxx:897` |
| shot teleport collar | `StdShotTeleportEffect` | `effectsRenderer.cxx:1665` |
| jump jets | `TankSceneNode::renderJumpJets` | `TankSceneNode.cxx:1438` |
| spawn grow-in | `Player::spawnEffect` | `Player.cxx:1056` |
| landing squish | `Player::setLandingSpeed` | `Player.cxx:1015` |
| flag cloth and pole | `FlagSceneNode` | `FlagSceneNode.cxx:113` |
| flag arrival/departure warp | `FlagWarpSceneNode` | `FlagWarpSceneNode.cxx:28` |
| tank track marks | `TrackMarks` | `TrackMarks.cxx:320` |

Textures come from `$HOME/bzflag/data/` into `public/textures/`, and belong in
the map-entry preload list in `public/js/client.js`. Effect timings are hardcoded
constants upstream, so keep them as constants here, each annotated with the
upstream line it came from.

### Tank tracks

Upstream keeps three kinds of track mark and bzo draws one of them. `PuddleTrack`
needs `_mirror` set to something other than "none" (`addMark`,
`TrackMarks.cxx:322`) and bzo leaves it out; `SmokeTrack` has no producer
anywhere in the upstream tree, its texture a FIXME and nothing ever asking for
one. What is left is the treads, which is the effect the issue is about.

The split follows upstream's. `Player::updateTrackMarks` decides where a tank's
next mark goes and whether there is one to lay, and that is `public/js/tracks.mjs`
called from `client.js`, which is the side that knows a tank's flag, its ground
state and the obstacle list. `TrackMarks.cxx` ages the marks and draws them, and
that is `render.js`.

**The whole world's marks are one mesh and one draw.** Upstream gives each mark a
scene node of its own and walks a linked list every frame; bzo writes a mark's
two quads into a fixed slot in one buffer when it is laid and never moves them
again, so the per-frame cost is the fade and nothing else. Every mark lasts the
same `_trackFade` and they are laid in time order, so the live marks are always
one run of slots and the oldest is always the next to go -- which is what lets
the ring be walked from its tail rather than swept, bounds the colour upload to
the marks that are alive, and lets the draw range cover them rather than the
pool. A frame therefore costs one draw call, four triangles per live mark, and
one alpha per vertex of them.

The pool is a ring of 512 marks -- eight tanks driving without pause, 124KB of
vertex data whether it is used or not -- and a full pool drops its oldest mark,
so a crowded map shortens every trail rather than costing the client anything.

Two upstream knobs are absent, per the rule of shipping the default variant and
no setting: `userTrackFade` and `trackMarkCulling`. The second is not only a
setting -- its `PhyDrvAirCull` half re-tests every mark each frame in case a
physics driver has carried it off the surface it was left on; bzo leaves that
half out, so where a mark is laid is where it stays. The `InitAirCull`
half is kept, and is what stops a tank leaving marks in the air off the edge of a
roof.

### Teleporter flash

Upstream blends the whole frame toward yellow as a tank nears a portal
(`SceneRenderer.cxx:1145`, density `t / 0.75` off `Teleporter::getProximity`),
which hides the view discontinuity and is what makes a teleport read as one.
`getWorldTeleporterProximity` (`client.js`) ports the proximity and
`RenderManager.setTeleporterProximity` (`render.js`) draws the wash. It is not
Blindness, whatever upstream's `blindnessColor` name suggests: Blindness is
`setBlank`, a separate switch bzo already matches.

The wash is a plane parented to the camera rather than a 2D screen quad,
because a headset has no window to pin one to; three.js draws it once per eye,
so it is stereo-correct. It gets no XR-specific cap: Blindness's full blackout
runs in XR unmitigated as upstream's own effect, and a ~130 ms yellow ramp is a
smaller dose.

## Radar colours

BZFlag keeps a second colour table for the radar (`Team::radarColor`,
`Team.cxx:30`), lifted from the tank colours so a team reads against a dark
panel. bzo uses it for **flags** -- `getFlagRadarColor` -- and not for tank
blips, which keep the colour the server assigned the player: bzo gives every
player a colour of their own, which upstream has no equivalent of and no radar
entry for. Do not "fix" that -- telling two team mates apart on the radar is
the same job as telling them apart at a distance in the world, and the blip is
the easier of the two to read a colour off.

An obstacle a map painted is drawn in the colour the map gave it, shaded
towards the panel's neutral grey: a surface on the panel has to keep reading as
ground rather than as a tank. `getObstacleRadarFillStyle` is the one place that
decides, and `getRadarShadedFill` the one place that shades.

A base is not a surface there at all. Upstream draws it after every obstacle as
an outline in the team's radar colour (`RadarRenderer::renderBasesAndTeles`, a
`GL_LINE_LOOP`), and so does bzo, unshaded -- on the panel (`getRadarBases`)
and in the overview pictures (`baseOutlines` in `server/map-overview.cjs`). A
filled base hid the players and the flag standing on it.

Outside team mode that colour comes from the whole wheel. Inside it, team mates
are shaded apart within a band around the team colour (`TEAM_SHADE_HUE_SPREAD`
and friends in `public/js/player-colors.mjs`, which the server and practice
share), so a red tank is still unmistakably red. Nothing is rebalanced when a
player leaves: the gap they free is the one the next joiner is most likely to
take, and a tank that changed colour mid-match would undo the only thing the
shade is for. A restart starts over, which is a fresh set of players to learn
in any case.

Depth dimming mirrors upstream's two functions, which differ only in their floor:
`colorScale` fades objects to 0.35 and `transScale` fades the obstacles they
stand on to 0.5, both over 40 units. `getRadarDepthScale` is the shared form. Both
measure the gap to the object's *nearest* surface, so an obstacle whose top is a
few units below the player is barely dimmed at all -- that is upstream's rule,
not an oversight.

**`updateRadar` draws in layers, and the order is load-bearing.** The dark panel
goes down first, then the world border and compass, then obstacles, then shots,
tanks and flags -- gameplay last, as `RadarRenderer` orders it. Anything drawn
before the panel is washed out by it, and anything drawn before the obstacles is
buried under them.

Obstacles are painted lowest surface first, which upstream does not do: it draws
boxes then pyramids in map order and lets a pyramid cover the base beside it. A
top-down panel reads better as a height map, so `getRadarObstacles` sorts by top
altitude once per map.

**The panel is the client's own biggest phase on a large map, so it drops what it
can and batches the rest.** `public/js/radar-geometry.mjs` holds both parts.
Rejection is a circle around an obstacle's whole footprint, tested against the
panel's square before anything is projected -- **never the obstacle's centre
alone**: hix's walkways are long enough that their centres sit well off the
panel while a span of them is still on it, and `scripts/test-radar-geometry.mjs`
is what holds that invariant down. A spinning mesh's faces take their circle
around `spinPivot`, which a spin leaves every vertex the same distance from, so
one radius covers every angle. The clip itself runs over flat `x, y` buffers
rather than arrays of points, and the heading's sine and cosine are taken once a
frame rather than once a vertex.

**A map is drawn at the detail the panel can show, which is bzo's own stand-in
for `radarLods`.** Upstream picks a coarser mesh for the minimap out of the LOD
chain a `drawInfo` block carries; a map without one gives it nothing to pick,
and most do not. So bzo derives the same idea from the geometry it has, in two
steps: a mesh whose whole footprint is under `RADAR_MESH_FOOTPRINT_PIXELS`
across draws that footprint in place of its faces, and inside a mesh too big to
collapse, a face under `RADAR_FACE_MIN_PIXELS` across is left out. A polygon
narrower than a pixel cannot draw one. Both thresholds are in panel pixels, so
they do nothing at a close range and everything at a wide one -- which is where
a map built out of a few `define` blocks placed hundreds of times puts tens of
thousands of faces on the panel.

Fills are then coalesced into **runs** of neighbours that share a colour and a
quantised opacity -- runs, not a grouping by colour, because the altitude sort
above is load-bearing and gathering the list by colour would reorder it. Where
two obstacles inside one run overlap, the union fills once rather than twice, so
a partly transparent overlap does not darken at the seam.

**Still obstacles are one cached image** (`getRadarObstacleCache`, #133).
They are baked once into a world-space canvas at the player's height and drawn
turned with the heading each frame, so most frames are one `drawImage`. Height
is the only thing that changes the picture (depth opacity), so a player
climbing or falling draws live, and the image is rebaked once a height has held
for 250 ms (`RADAR_CACHE_SETTLE_MS`). A zoom, panel-size or map change rebakes;
a bake over 2048 px a side (`RADAR_CACHE_MAX_PIXELS`, zoomed far in) stays live,
where nearly everything is off the panel anyway. Spinning meshes are left out
of the bake and drawn live on top.

## Flags

`docs/flags.md` is the flag system: where each part lives, how the server and
client split the work, and every place bzo deliberately differs from BZFlag.
Read it before changing flags. Per-flag mechanics are not there either -- they
are in comments beside the code, each citing the upstream file and line.

Two rules that decide new work rather than describe old:

**A flag needs an answer in XR.** One client serves desktop, mobile and the
headset, so a desktop-camera or 2D-HUD trick is not enough: a flag that
quietly does nothing in VR looks like it works and the player cannot tell.
The headset runtime owns the projection, so anything that moves the field of
view is out on those grounds -- `WA` Wide Angle's effect, and upstream's
binoculars key with it.

**Where a flag's rule is enforced follows one test:** server-side wherever a
modified client could gain by lying, client-side wherever it only changes what
its own player sees.

### The roster

**A connection is not a player until it joins.** bzfs's `sendPlayerUpdate`
returns early unless the player `isPlaying()` (`bzfs.cxx:518`), so a socket
sitting in limbo before `MsgEnter` is in nobody's roster. bzo names its limbo
player `Player n`, exactly the placeholder shown on everyone else's
scoreboard, so it follows the same rule: `getRosterFor` gives a
client the joined players plus itself, nothing is broadcast on connect, and a
connection that never joined is not announced when it leaves either.

**The `init` roster is a snapshot applied late, so it must not overwrite what
arrived since.** `prepareInitialRender` waits for the models, textures and audio
the roster names before it can build anyone's tank -- seconds on a cold start --
and clients reconnecting alongside this one are joining through that window.
`handleServerMessage` holds every roster message that lands in it and
`applyRosterSnapshot` replays them over the snapshot in order, so the last word
about a player is whichever message actually came last. Without that the
snapshot put back the name each player had when it was taken, and nothing
corrected it: movement packets carry no name.

**`queryPlayers` is the backstop.** Upstream answers `MsgQueryPlayers`
(`bzfs.cxx:3145`) with the team table and one `MsgAddPlayer` per player -- the
whole roster on demand -- though its game client never asks, because its world
arrives before it enters and nothing can land in between. A bzo client builds
its world while already receiving, so it asks once, on entering a map, and
reconciles in both directions: anyone the answer does not name is gone.

A BZW `options` block is read twice: `parseBZWTeamMode` in the `teams` pair takes
the switches both sides need, and `parseBZWServerOptions` in `server.js` takes
the ones only the server acts on. Add a new switch to whichever of those matches
who needs to know.

`docs/bzw.md` is the list of every `.bzw` keyword bzo reads and every one it
ignores, including the coordinate conversion. Update it in the same commit as
`parseBZWMap`: a map that uses something bzo skips still loads, so the doc is
the only place a mapper can find out what will and will not survive the import.
`maps/bzo.bzw` carries a labelled example of each obstacle keyword. `docs/bzw-plan.md`
is the staging plan for the ignored keywords bzo means to add -- mesh geometry,
groups and transforms, materials, physics drivers, water, and the rest -- and
shrinks a section at a time as each moves into `docs/bzw.md` proper.

**A guided missile is the one shot whose path both ends integrate.** Every other
shot is a direction and a speed decided at the muzzle; `GM`'s heading is turned
toward its locked target every simulation step, so `steerGuidedShot` lives in the
flags module and the server and each client run it against the same target. The
lock itself is the *server's* -- upstream picks it on the shooter's client, but a
lock steers a real weapon -- and it is broadcast as `lockTarget` because every
client steers every missile. Whether a lock is still live (`canLockOn`,
`canLockOnto`) is asked wherever it is read rather than only where it is set, so
both ends drop a dead or unlockable target on the same step with no packet. See
the plan's phase 12 for the whole of it, including why the lock-on bracket stands
in the world rather than on the screen.

Shots against solid geometry live in the `collision` module, not in either
`server.js` or `client.js`: `traceShotStep` advances a shot over one fixed step,
finds what it met, and reflects it about the surface normal when the shot
ricochets. Both sides call it, because a bounce the client draws one way and the
server hits with the other way is worse than no bounce at all. Only a bouncing
shot is traced on the client; an ordinary one still flies straight until the
server says where it ended.

Which team's base a point stands on is `getBaseTeamAtPoint` in the `collision`
pair, because it is obstacle geometry both sides need: the client detects a
capture with it, and the server validates one. Team identity itself -- the
mapping between bzo's team names and BZFlag's colour indices, and the capture
score rule -- lives in the `teams` pair. A team flag's `team` field is a BZFlag
colour index, never a bzo team name.

The heading tape carries a marker per flag of the player's own team, unless the
player is the one carrying it -- `HUDRenderer::addMarker` and
`prepareTheHUD()`. It takes the team's *tank* colour, because the tape is not the
radar. `updateDegreeBar` takes the markers as an argument, so the flag list stays
in `client.js`.

### Three surfaces point at the same things

Upstream has one bearing surface, the heading tape. bzo has three, and the two
it added exist because a headset has no room for a tape and a flat client has to
look away from the world to read one:

- **The heading tape**, upstream's, marking the player's own team flags, the
  antidote, and -- bzo's own -- the tank the player has locked on to.
- **A radar ring** around the same flags and around every hunted tank -- which
  in Rabbit Chase is the rabbit, marked automatically -- pinned to the border of
  the panel when the thing is past radar range. The XR radar panel is textured
  from that canvas, so the rings arrive in a headset for free.
- **A sky beacon**, a coloured wedge hanging out of the cloud layer down to a
  point just above the thing itself, over exactly what the radar rings. A ring
  says where something is on a top-down panel and leaves the player to turn that
  into a direction to drive; a mark standing in the world has already done it.
  `updateSkyBeacons` in `client.js` picks the targets and `showSkyBeacons` in
  `render.js` draws them. Upstream's own second mark is a screen-space triangle
  rather than anything standing in the world; the bearing-cue entry under
  "Intentional deviations from BZFlag" describes it and how it differs.

A head-locked bearing ribbon is rejected on cost: its centre is where the
player looks, so its canvas would re-upload on every frame the head moves,
and the beacon already answers "lead me there" for nothing per frame.

**A mark carries identity only where nothing else does.** That is what decides
each one's colour, and it is why the two marks over a hunted tank are *not* the
same colour:

- A **radar ring** and the **scoreboard bullseye** are laid on something already
  painted in the player's own colour -- a blip, a row -- so they wear hunt cyan
  instead. A tank's ring is radius 9 over a blip spanning six either side, so it
  sits right on the arrow: in the player's colour it would be a blob, not a ring.
  A flag's ring is the exception that proves it, taking the colour of the cross
  it rings, because there it is given `half + GAP` of clear space and the cross
  is a shape rather than a fill.
- A **beacon** stands alone against the sky with nothing inside it, so its
  colour is the only thing that can say *who*, which starts to matter the moment
  `7` has marked more than one tank. It takes the tank's own colour, through
  `getEffectiveTankColor` so a Masquerading tank's beacon agrees with the tank.

  The rabbit keeps the cyan, and is the only tank that does. Its own colour is
  the reserved rabbit grey, which reads badly against a bright sky, and it is
  the one target the *world* chose rather than this viewer -- everybody is
  hunting it, and everybody's beacon over it should say the same thing. It is
  the same line the scoreboard draws between `(rabbit)`, a fact about the world,
  and the bullseye, a mark this viewer put there.

The marks are drawn by three different pieces of code, so what they mark is
decided by one: `isSoughtTeamFlag` for a team flag and `isHuntMarked` for a
hunted tank. Add a target to a surface by teaching those, never by asking the
question again where it is drawn -- two copies drift, and the drift shows up as
a panel and a world that disagree about which tank is marked.

A beacon hangs from the lowest cloud, because the server puts the cloud layer a
jump above the tallest thing in the world. So a beacon over a tank in the air is
shorter than one over the ground, which is the altitude a top-down panel cannot
show, and one over a target already at cloud height keeps a length of its own
and climbs past the clouds. It fades out within about 45 units, where the thing
itself is in view and a wedge over every spawn would be clutter.

Both scoreboards name a carried flag after the callsign, as
`ScoreboardRenderer::drawPlayerScore` does: a superflag by its abbreviation, in
the flag's colour. A team flag is named by its colour alone -- `Red`, not
upstream's `Red Team` -- because the label already carries that team's colour, so
the word is redundant. `getPlayerFlagLabel` in `client.js` is the single source
for both panels. The DOM one repaints on events, so a change of ownership has to
call `callUpdateScoreboard`; the XR panel repaints every frame and does not.

Work tracked as GitHub issue #6; reference it from flag commits.

## Observer

An observer has no tank. It joins, chats, and flies a
roaming camera over the map. Work tracked as GitHub issue #33; reference it from
observer commits.

### Changing team without a rejoin

2.5's `changeTeam` (`bzfs.cxx`, master), from the entry dialog or XR Player
Options. Between playing teams the client sends `setTeam` and the tank keeps
its life and score; `respawn()` moves it (`changePlayerTeam`, which `/setteam`
calls at once). To or from observer is still a `joinGame`, since the camera
changes, but with the name unchanged it leaves nobody on the rejoin list, and a
live tank going to observer self-destructs first, as upstream kills it. An
unchanged team and name is no rejoin at all, so a tank change costs no life.

### What upstream does

**An observer always roams.** `Roaming::setMode` (`Roaming.cxx:54`) refuses
`roamViewDisabled` for `ObserverTeam`, so there is no way to leave roaming, and
refuses every other mode for a player. There are five views (`Roaming.h:36`):

| view | eye | look at |
|---|---|---|
| `free` | roaming camera | its own heading |
| `track` | roaming camera | target's muzzle |
| `follow` | 40 behind the target's forward, `6 * muzzleHeight` up | target's base |
| `fps` | target's muzzle | target's forward |
| `flag` | roaming camera | a **team** flag (`flagTeam != NoTeam`) |

**"Track the leader" is not a view, it is the null target of one.**
`targetManual == -1` means auto, and `buildRoamingLabel()` re-resolves it every
frame to the rabbit, else `ScoreboardRenderer::getLeader()`, which prefixes
`"Leader "` to the callsign. Cycling past either end returns to auto.

**A target who leaves is where bzo and upstream part, on purpose.** Upstream
pins a *slot*, and nothing re-checks it: when Alice disconnects,
`world->getPlayer(targetWinner)` returns NULL, so the label reverts to
"Roaming" and the eye falls back to the free-roam camera where it stood, while
the view is still nominally Follow or FP. The target is only reconsidered when
you next press the cycle key, and `changePlayer()` then finds no current
player and jumps to one end of the scoreboard rather than to Alice's
neighbour. Worse, the pin is an index: a player who later joins into Alice's
slot is silently the one being followed.

bzo resolves the target against the live roster every time it is asked, so a
target who leaves becomes the null target -- auto -- and the camera moves to
the leader still playing. That is upstream's own stated intent in
`changePlayer()` ("a target that leaves the game"), evaluated when it happens
rather than when a key is next pressed, and it is what closes the reused-slot
hole: bzo reuses slot numbers exactly as upstream does.

**Who can be roamed to is `ScoreboardRenderer::getPlayerList`: every player who
is not an observer, and nothing else.** Not alive -- a followed tank that dies
is still the one being followed, and the view picks them up when they spawn --
and not by flag, because a cloaked or stealthed tank is somebody an observer
may watch. `shouldTarget`'s blindness and Seer rules are about `ID` Identify,
which is one tank locking on to another, and they belong only there.

**The roam camera eats the tank's own two axes.** `setupRoamingCamera()`
(`playing.cxx:6666`) reads `myTank->getSpeed()` and `getRotation()` and remaps
which camera axis each feeds with Ctrl/Alt/Shift. Rates, with bzo's
`TANK_SPEED: 25`: translate `4 * tankSpeed` = 100 u/s, yaw `zoom * turn` deg/s
(60 at the default zoom, so it slows as you zoom in), vertical `4 * tankSpeed`.
`z` is floored at muzzle height; x and y are never clamped and there is no
collision, so the camera flies through buildings and past the world border.

**bzo moves the modifiers.** A browser cannot have Ctrl (Ctrl+W closes the tab
and cannot be refused; macOS takes Ctrl+arrows) or Alt (Alt+arrows is Back and
Forward), so Shift carries both: Shift+drive is upstream's Ctrl pitch and
Shift+turn its Alt strafe, while upstream's Shift vertical rides `Tab`/`Space`.
Pitch is upstream's: two thirds of zoom degrees a second, forward looks up,
travel stays level, clamped short of vertical. Strafe is four times tank speed,
left on a left turn (`public/js/roam.mjs`).

**Identify picks the tank centred in the sights.** `setTarget()`
(`playing.cxx:4390`), bound to `I` and Right Mouse -- see the Keyboard section.

**Defaults are narrower than the code looks.** `trackShots`, `displayLabels`
and `slowKeyboard` are all unset in `defaultBZDB.cxx`, so upstream's defaults are
no shot-riding camera, no tank labels, and no delta smoothing. Because the
smoothing branch is off, `roamSmoothFollow()` never runs and its `followDist` /
`followHeight` / `followSpeed*` knobs are dead: `follow` takes the hard rig in
the table above. Under the rule to implement upstream's default variant and ship
no setting, all of that is out of scope, as are `roamMouseWheelSwap` and
`/roampos`.

### How bzo does it

An observer joins with `health = 0`, which is the state the Join/Entry flow
already renders as a scoreboard entry with an invisible tank, and every path that
tests health then refuses on its own. It still gets a **spawn position**, because
that is where its camera starts -- an observer should arrive standing on the field
facing the way a tank would, not at the origin, which is where upstream's
`resetCamera()` puts it. Upstream gets away with the origin because its default
view is `fps` and never `free`.

The camera lives only on the client: `public/js/roam.mjs`, pure and covered by
`scripts/test-roam.mjs`. Each frame the tank mesh is moved to the eye point,
which is upstream's `myTank->move(virtPos, roamViewAngle)`, because the radar,
the heading tape and the position other clients place this observer at all read
that transform and so follow the camera without knowing roaming exists.
**Nothing draws that mesh** -- not the tank, not its server-position ghost, which
hangs off `worldFrame` rather than off the tank and so has to be hidden
separately.

**The eye is the running view's, not the roaming camera's.** `track`, `follow`,
`fps` and `flag` all frame themselves off something other than `roamCamera`,
which keeps sitting wherever free roam last parked it, so reading the mesh off
the camera pins the radar to a place the observer left. The heading that goes
with it is upstream's `roamViewAngle` -- `atan2` from the eye to the look point,
`getRoamViewAngle` in `roam.mjs` -- so a tracking view faces what it is watching.
The mesh stands an eye height *under* the eye rather than at it, which is bzo's
own: upstream flattens `virtPos` to `z = 0`, and standing under the eye is
instead the same relation a driver's tank has to their camera, so a client
adding an eye height to what it receives lands back on the camera.

**An observer sends a heartbeat and nothing else.** Upstream does the same:
`sendObserverHeartbeat` (`playing.cxx:7415`) gates a normal player update behind
`observerHeartbeat`, default 30 seconds. bzo sends one every
`MAX_UPDATE_INTERVAL`, the same 5 seconds a driving tank uses as its own
heartbeat, because the nearby voice roster reads the position and 30 seconds is
too coarse to place a voice.

**An observer is not tracked through its movements.** Roughly where is the only
question anything asks of the position, and 5 seconds answers it for a camera
that is parked or flown by hand. It does not answer it for a tracking view, which
rides a tank that drives while the observer touches nothing: 5 seconds of that
covers more than the whole nearby radius, so the observer is heard from a place
they have entirely left. One drift check handles that and nothing else -- if the
camera is more than a quarter of the nearby radius from the position last sent,
the update goes early, at most one a second. Everything else keeps the heartbeat.

The packet carries a position and a heading. **Every velocity is zero**, so
neither end dead reckons a camera -- there is no prediction to run and none to
correct. The server takes it as sent: `applyObserverHeartbeat` checks only that
the numbers are numbers, since a
NaN would poison the distance maths. That is parsing, not validation, and no
validation belongs there. An observer has no collision, no shots and no score,
so there is no state a lie could corrupt -- only being heard from somewhere you
are not, which is small beside what an observer may already watch.

**It goes out to every client as an ordinary `pm`.** The server's own roster is
not the only thing that needs it: voice is peer to peer, so each client decides
for itself how loud a peer is and where it stands, and it cannot do that for an
observer it cannot locate. Reusing `pm` means no client-side special case -- the
mesh it moves is the invisible one every observer already has at health 0, and
the zero velocities give the receiving end nothing to extrapolate.

**`?follow=leader` is the link to hand somebody who wants to watch.** It joins
as an observer in the `follow` view on whoever is leading, and does not stop to
ask for a name: a browser that already has one keeps it, and one that has never
been here joins under the name the server gave the connection. It is the entry
dialog's own staging underneath -- the team is selected and the join is sent, so
nothing about the join path is special-cased -- and nothing is saved, so a plain
reload of `/` is an ordinary player again. `C` leaves the view like any other.

The value names **who** to watch, because that is the axis that will want more:
a callsign is the obvious next value, and `leader` is simply the one target the
roaming views can already resolve without being told an id. Which rig to watch
from is the other axis and would be a parameter of its own -- one value cannot
carry both. A value bzo cannot resolve is **refused** rather than guessed at, so
a typo joins the game normally instead of silently watching the wrong tank, and
so does a server that does not offer the observer team. The view is re-applied on
every join rather than once, because a reconnect is how a client comes back from
a server restart and a link left running on a screen should come back watching.

**`?view=` is that other axis**, and it is the parameter the paragraph above
said it would want: any of the roam views by its own name, so
`?follow=leader&view=track` comes back *tracking* the leader rather than
following them. It is refused on a name the cycle does not offer, for the same
reason `?follow=` is, and it implies watching where it stands alone --
`?view=track` is a spectator link too. Neither parameter is saved.

**An observer uses voice on the same terms as everybody else.** It could
always text chat, so the microphone ban was the odd rule out, and it lived
hardcoded in three places at once. Whether an observer may chat at all belongs
in a server option covering text and voice together; that is not built yet.

`gatherDriveInput()` in `client.js` is the one place the drive axes are read, so
a tank and the camera see the same controls from every input surface. Each view
resolves to a concrete eye and look point in `getRoamFraming()`, so `render.js`
only applies one and the rigs stay with the game state.

`compareScoreboardPlayers` is exported from `hud.js` and drives both the
scoreboard order and the leader that roaming falls back to. Upstream reads the
leader off the scoreboard's own order, and two orderings would let the tracked
player and the top row disagree.

### One roster, however many surfaces draw it

Two surfaces draw the scoreboard -- the flat HUD's DOM list and the headset's
canvas panel -- and **neither gathers its own inputs.** `buildScoreboardRows()`
in `hud.js` builds the rows, `getScoreboardModel()` in `client.js` wraps them
with the team rows and the roaming target, and `refreshScoreboards()` is the
only entry point. It takes no arguments, so there is nothing for a caller to
leave out: a repaint that reached the board without the flag lookup dropped
every carried flag off it, and a team score change is a repaint, so a player
joining blanked the column for everyone.

The headset's panel is painted from the render loop, so it reads the model on
its next frame. The model carries a version and the panel remembers which one
is on its canvas: an unchanged roster costs a placement and nothing else, where
rebuilding and re-sorting the rows every frame is real work in the one frame
that can least afford it. Placement still runs every frame, because it is what
sets `mesh.visible` and hides the panel behind the XR menu.

| observer action | desktop | mobile | gamepad | XR |
|---|---|---|---|---|
| translate / yaw | WASD, arrows, mouse box | joystick | left stick | thumbstick |
| step the selection | Enter, C, left click | `●`, Camera row | A / RT | either trigger |
| up | Tab | `⤒` | B / LT | grip |
| down | Space | `⚑` | X | A |
| identify | I, right click | `◎` | shoulder | thumbstick press |

**The XR budget is full, and every action stays reachable from one controller.**
Either trigger fires, and grip, A, B -- the settings menu -- and the thumbstick
press are each OR'd across both hands by `getXRControllerInput()`
(`webxr.js:628`). That invariant is why those merged accessors exist: a new XR
action may only ever be added by taking a binding, never by splitting one across
hands.

**Identify is on the thumbstick press and the menu is on B, not the other way
round.** A stick is under a thumb that is already steering, so it is the control
that gets pressed by accident, and what sits behind it has to be the action that
costs nothing when it fires unasked. Identify picks a roaming target; the menu
takes over the view.

### Intentional deviations

- **A bad flag is named in the warning colour on both scoreboards.** Upstream
  leaves the carried flag in the player's own colour there and separates the bad
  ones onto a help page instead (`Help6Menu`, "Bad Flags"). The red is the one
  upstream already uses for the same fact -- `hud->setAlert(2, flagName, 3.0f,
  endurance == FlagSticky)` (`playing.cxx:1455`) -- so the colour a player sees
  when they pick a penalty up is the colour it keeps on the roster. The flag in
  the world and on the radar is untouched: `FlagType::getColor` is white for
  every superflag, and that is what bzo draws.

- **One flattened cycle, not two.** Upstream spends two bindings here: F8 cycles
  the view type and F6/F7 cycle the subject. bzo binds nothing to changing the
  subject on its own, so `C` and the Settings/XR Camera row walk the same
  list -- within a view that takes a subject, the leader first and then every
  player, then on to the next view. While roaming those replace the
  first/third/overview cycle, which does nothing for an observer; the player's
  own choice is left untouched underneath for when they join a team. Fire was
  tried as a fourth path into the same cycle and removed as redundant, freeing
  it for the driving phantom tank's own cosmetic shooting (see Map Viewer).
  The Settings/XR Camera row's own left/right walks the list in both
  directions -- `direction` threads through `cycleObserverView` /
  `cycleRoamView` / `advanceRoamSelection` / `nextRoamView`, and entering a
  view in reverse lands on its *last* subject rather than the leader,
  symmetric with a forward entry. `C` itself has no direction to give, so it
  only ever steps forward.
- **The camera is level, like a tank's.** There is no pitch axis: altitude is on
  a button and no axis is left, and the look point sits one unit ahead at the
  eye's own height, so it travels with the camera forward, sideways and
  vertically. Climbing raises what you are looking at rather than tilting the
  view down. Upstream has pitch on Ctrl+forward.
- **Vertical moves at tank speed, not upstream's `4 *`.** Upstream's vertical is
  a proportional axis under Shift; a button has no proportional control, and
  100 u/s off one overshoots badly.
- **`identify` acts only in the free view.** It means "whoever is centred in my
  sights", which is only a choice where the player aims the camera; every other
  view is already pointed at its target, so identifying from one would re-pick
  the tank already being watched. Upstream never meets this because it changes
  subject with F6/F7 rather than by looking. In a following view it says so, and
  the cycle or the scoreboard is how the subject changes there.
- **XR keeps a level frame and no zoom.** Tilting `worldGroup` tilts the horizon,
  which is the nausea case, and the head already looks around; the runtime owns
  the stereo projection, so zoom is not offered there at all.
- **Roam zoom ships unbound everywhere.** Every key that would carry it is spent,
  `=`/`-`/`\` on radar range in particular. `ROAM_ZOOM_DEFAULT` equals bzo's
  `BZFlag_DEFAULT_HORIZONTAL_FOV`, so a roaming view is exactly as wide as a
  playing one, and the yaw rate still scales with it.
- **A click over the click-through chat panel steps the selection**, because the
  left button fires and fire steps. Accepted rather than special-cased.

### What is not built

`docs/observer-plan.md`: switching teams on a live connection, the XR target
list, and the smaller gaps.

## Map Viewer

A client-only variant of Observer (issue #68): pick "Map Viewer" in the join
dialog, choose a map, and look around it while the live match keeps running
underneath. Upstream has nothing like it -- BZFlag joins the one world a
server runs.

Viewing runs offline, as practice does (`docs/practice.md`): a `?viewmap=`
link, and joining as Map Viewer from the dialog, which opens one
(`mapViewerNavigated`), play the map in the page's own Worker with no bots and
the viewer an observer (`isMapViewLink`). The viewer is not on the server, so
the live match's tanks, shots, sounds, chat and voice are not in it, and its
players do not see a viewer. The observer join with `viewMap` below is what
a link falls back to when its map cannot be loaded for practice, and what the
entry dialog's backdrop preview still is while a map is being chosen.

### Observer on the wire, not a team

`player.team` is always `observer` on the wire -- same team limit, same team
chat, same white scoreboard colour, every Observer gate unchanged --
distinguished only by `player.viewMap`, carried alongside an ordinary
observer join and validated against the server's map registry, rather than a
real, wire `mapviewer` team: upstream's `TeamColor`/`-mp` has no seventh slot
for a bzo-only concept, so one would be invisible to any map's `-mp` line and
would have to be hand-carried into the roam camera's target list, the radar's
flag draw, and the join dialog's own team enum -- three places that would each
need to remember it again the next time one of them changed.

`PLAYER_TEAM.MAP_VIEWER` (`'mapviewer'`) exists only in `public/js/teams.mjs`, a
client-only sentinel: it drives the entry dialog's own selection cycle and
map picker, round-trips through `normalizePlayerTeam` (`ALL_PLAYER_TEAMS`, not
`PLAYER_TEAMS`, so the server never offers or accepts it as an askable team),
and is translated to `team: 'observer', viewMap: <file>` by
`getJoinTeamFields()` at the moment a join is actually sent. Every sender of
`joinGame` -- the flat dialog's OK (`maybeSendPendingJoinRequest`) and the XR
menu's "Apply and Join" (`applyXRJoinSelection`) -- calls that one function
rather than each carrying its own copy of the translation; the one time they
did not, the XR path sent the raw sentinel, which the server does not
recognize and normalized away to Rogue.

Post-join, the client tells "is this session a Map Viewer" apart from "is
this a plain Observer" using its own `viewMap`/`previewedMapFile` state
(`isPreviewingAltWorld()`), not the team value, which never actually changes
from `observer`. The roam camera's Track/Follow/Flag exclusion and the
radar's flag draw both key off that instead, so the exclusion holds for the
whole session and not just the dialog's own preview.

### Hashed, cacheable world delivery

Every map bzo ships is parsed once and registered in `MAP_REGISTRY` as
`{ hash, obstacles, teleporterGraph, teamMode, clouds, mapSize }` -- the live
map immediately at boot, every other bundled file in a background
`setImmediate` trickle so an oversized or malformed one cannot block startup,
and an uploaded one the moment `uploadMap` sees it. The hash is a truncated
SHA-256 of the serialized entry, so a restart that reparses the same map
lands on the same hash and a client's cached copy stays valid. Each entry is
written once to `cache/maps/<hash>.json` and pushed through the existing
brotli sidecar (`server/precompress.cjs`) the same way any other static asset
is, then served at `/maps/<hash>.json` with `Cache-Control: public,
max-age=31536000, immutable` -- safe because the filename *is* the content
hash. This is upstream's own idea (`bzfs.cxx`'s world hash, so a client
already holding a match's compiled world skips the transfer) done with
ordinary HTTP caching instead of a bespoke client-side cache file.

**A mesh in that entry is flat typed arrays, never face objects.** The
parser still builds faces on the way in -- that is what a `.bzw` states --
but `finalizeMeshGeometry` converts each mesh as its faces settle, and
`attachMeshArrayPayloads` deletes `faces`, `vertices`, `normals`,
`texcoords` and the four `draw*` pools once the arrays are encoded. So the
JSON, the wire and `MAP_REGISTRY` all carry only `arrays` (plus
`drawArrays` for a `drawInfo` mesh). `public/js/mesh-arrays.mjs`, shared by
both sides, builds, encodes and decodes them, and a face is an index into them from
there on -- collision,
the renderer, the radar, the overview picture and the map summary all read
them that way, and nothing reads a face object. A parsed face cost about
2,134 bytes against the arrays' 93; the registry holds every map it has
parsed for the life of the process, which is what made the difference
worth having.

A mesh nothing will place again drops its face objects as soon as it is
finalized (`dropMeshFaceObjects`): a top-level mesh when it closes, and a
top-level `group` instance's copy or template when it is placed. Its vertex
pools stay packed at full precision (`packVertexPool`), because a repeated
mesh's template is built from them and its arrays
(`templateMeshFromArrays`). Only a `define`'s own meshes, and the copies
nested `group` placement makes of them on the way, keep face objects. The
source is read a line at a time out of the text (`textLines`), never split
into a string per line.

Two consequences worth knowing. An instance's `matref`/`tint`/`phydrv`
override must run **before** `finalizeMeshGeometry`, since it replaces face
objects and finalize is the last thing allowed to change them. And a
physics driver named by a face resolves on the mesh's own driver table,
not per face -- the table is a handful of entries where the faces are
hundreds, and it is the only form that still works with no faces to walk.

`init` carries `world: { hash, url }` for the live match and `viewableMaps: [{
file, hash, url }, ...]` for every map hashed so far -- reachable by any
connected client, unlike the operator-only `getMaps`/`sendMapList`, because
the join dialog's map chooser needs the list before the player has joined
anything. A client fetches and renders whichever world it needs (live or
previewed) through the same `loadWorldFile`/`applyWorldData` pair; there is no
separate `worldOverride` message.

**A preview drives by the previewed map's variables.** Its `-set` lines ride
the cached world file raw (`bzdb`), with its `-ms` (`gameplay`), and
`configForWorld` evaluates them over `init`'s base for as long as that map is
on screen -- the map as it would play on this server. `liveGameConfig` keeps
the live world's, so coming back drops the preview's rather than re-fetching.
Jumping and ricochet are not in it, since bzo forces both on. See "Map physics"
in `docs/bzw.md`.

**World size is the map's own data, not config.** `parseBZWMap` returns
`mapSize` from a map's `world size` line rather than writing it into
`GAME_CONFIG.MAP_SIZE` -- the live map's own load still does apply it there at
boot, but nothing else does. `init.config` carries no `MAP_SIZE` at all, since
a client that reads it from two places (its own live match and every
previewed map) could have them disagree; a per-map cached world file's own
`mapSize` is the only copy, read client-side as `currentWorldMapSize` with
`DEFAULT_MAP_SIZE` (800, upstream's own default) standing in only for the
brief window before any world has loaded.

### Dialog-time preview, not join-time

Selecting Map Viewer and cycling its map picker fetches and applies each
map's world live, behind the join dialog, the same way the live world already
renders behind it before a fresh connection has joined anything. Join just
means "stay in the world already on screen." The map-picker row is always
present and merely `disabled` outside Map Viewer (both the flat dialog and
the XR player screen), rather than hidden, so XR's fixed menu layout does not
need a conditional row.

Since the dialog already renders the live world/roster behind itself before a
player has joined, previewing an alternate map also suppresses every remote
tank/shot/flag -- both the 3D meshes and the radar's own flag draw, a separate
code path from the mesh code -- for as long as a preview is active, not only
once actually joined as Map Viewer. One guard, `isPreviewingAltWorld()`, keyed
on "which world is currently applied," covers both.

**XR staged a preview off the confirmed team, not the staged one.** The flat
dialog forces `cameraMode = 'overview'` for as long as it is open (for its own
tank-preview-thumbnail spin), which incidentally also hides the
fact that `isObserver()` reads the confirmed join rather than the in-progress
selection. XR's "player" screen had no equivalent, so staging Map Viewer
there showed whatever real camera mode the player last actually joined with
instead of a preview. `xrPlayerScreenReturnCameraMode` /
`syncXRPlayerScreenCameraOverride()` mirror
`entryDialogReturnCameraMode`/`openEntryDialog`/`closeEntryDialog` exactly,
wired into `setXRSettingsMenuScreen()` and `closeXRSettingsMenu()`.

### Nothing of the live match over another map

Over the entry dialog's preview of another map, nothing from the live
match is drawn or heard: its tanks, their debug ghosts, shots, flags,
explosions, jump jets, and world sounds (`hidesLiveMatch`). All of them stand
at the live match's coordinates, which describe nothing on the map in view.
A Map Viewer session is offline (above), so it has none of them to begin
with.

### A driveable phantom tank, for Observer and Map Viewer alike

`ROAM_VIEW.DRIVE_FP`/`DRIVE_TP` add first- and third-person driving to the
existing free-roam view, for a plain Observer as much as for Map Viewer --
`isPhantomDriving()` is `roamView === DRIVE_FP || DRIVE_TP`, independent of
team. Cycling into and out of it goes through the same three paths that
already cycle every other roam view: `C`, the Settings panel's Camera row,
and the XR menu's own Camera row.

**Full local simulation, reused as-is, not a second physics model.**
`handleMotion`/`handleInputEvents` run unmodified for a driving phantom tank
-- the same collision, jump, and shot prediction a real tank's client already
owns, since the server only anti-cheat-validates a real player's moves rather
than computing them. Three things are added on top rather than duplicated:

- **Unlimited Wings.** `effectiveMotionFlagType()` returns `'WG'` while
  driving at just the movement/jump read sites (`carriedFlagType`,
  `motionFlag`), not by overriding `getMyFlag()` itself, which stays `null` so
  Drop Flag keeps no-op'ing and nothing else that reads the real flag (HUD,
  scoreboard colour) gets confused. The grounded recharge goes to `Infinity`
  instead of `gameConfig.WINGS_JUMP_COUNT` while driving, so it never runs
  dry mid-flight.
- **Cosmetic shooting.** Firing runs the same local shot/ricochet/impact
  simulation a real tank's client already predicts ahead of the server, but
  nothing about it reaches the server -- no `shotBegin`, no hit report,
  nothing for any other client to see. Ricochet is forced on
  (`createLocalProjectile`) regardless of the live match's
  `ALL_SHOTS_RICOCHET`, since it is cosmetic. A phantom tank's shot never
  gets a `shotBegin` to flip `pendingServerAck` false, so the existing
  2-second stale-prediction purge in `updateProjectiles` ends it there rather
  than at its full ~3.5s range/speed lifetime -- accepted rather than
  building real local expiry, since a phantom tank's own shot has no gameplay
  consequence to get right.
- **Collision, including with the world border and buildings**, which is
  what makes it read as *driving* rather than a camera with a tank glued to
  it -- climbing over a building, rather than flying through it, alongside
  unlimited Wings.

**Nothing new over the wire.** The only network traffic a driving phantom
tank generates is what Observer already sends: the infrequent, unvalidated
position heartbeat, plus chat and voice. Movement, jumping, and shooting are
all local; other clients keep seeing only the last heartbeat position,
un-predicted, via the same ghost-mesh mechanism above.

**The free-roam camera reuses the phased-tank Oscillation Overthruster
rendering for the same reason a phased tank needs it.** Roam (both free and
driving) has no collision preventing the camera from ending up inside solid
geometry, which looks broken -- inside-out faces, no shading -- for exactly
the reason a tank without OO is never allowed to be there. bzo's existing OO
treatment (`render.js`'s inside-buildings handling, `client.js`'s
`amPhased()`/phased-wall bookkeeping) is reused rather than rebuilt, via a
point-scale `updateInsideBuildings()` test called from `handleRoamMotion`.

### Controls

| action | free roam | driving |
|---|---|---|
| jump (Tab/grip/etc.) | climb | jump |
| drop flag (Space/A/etc.) | descend | no-op |
| fire | (unbound; camera-cycling on Fire was tried and removed as redundant with `C`/Settings/XR Camera) | shoot (cosmetic) |

Free roam's up/down reads the same jump/drop-flag controls a real tank uses,
which only makes sense there -- driving reads jump as an actual jump (via
`canJump`/Wings above) and drop flag correctly no-ops, since a phantom tank
carries no flag to drop.

### Menu-driven pause

Opening a menu (flat or XR) pauses a real, alive tank exactly as it does
outside this feature -- `PauseState.syncMenu` and the server's own
`requestPause` both refuse a pause for `isObserverTeam`/`health <= 0`, so an
Observer or Map Viewer never gets one, matching upstream's "an observer has
no tank to pause." Two gaps surfaced testing this in a headset, both fixed
independent of team:

- **`document.hidden` is not "not being watched" in XR.** Entering an
  immersive session backgrounds the flat page on top of, not instead of,
  watching the game through the headset, and it stays "hidden" for the whole
  session -- so treating it as cause to pause left no "uncovered" transition
  to ever find its way back to unpaused. `shouldAutoPause()` ignores
  `document.hidden` while `isXREnabled()`.
- **A join never reset the client's own belief about being paused or a
  paused sphere.** The server clears its pause state on every `joinGame`,
  but only `pauseState.respawned()` did so client-side, wired to
  `alive` alone -- which an observer never receives. A pause or
  countdown (or a paused-sphere visual, which is event-driven off
  `playerPaused`/`playerUnpaused` alone) picked up moments earlier could
  survive a join that had nothing to do with it. The client's own
  `playerJoined` handling now clears both, for whichever player just joined.

## HUD alerts and the status line

`renderRoaming()` draws **both**, and so does every other mode: `renderStatus()`
puts a persistent line at the very top and `renderAlerts()` stacks up to three
timed slots just under it. They share the `#hudNotices` column in bzo, and one XR
panel draws the same column so an immersive session sees it too.

`HUDRenderer::setAlert` / `renderAlerts` (`HUDRenderer.cxx:398`, `:767`): three
slots, each with its own clock, large and centred with slot 0 highest, a warning
in the warning colour. `gotBlowedUp()` puts the death notice there for four
seconds as a warning (`playing.cxx:4028`), worded from `blowedUpMessage[]` --
"Got shot by <callsign>", "Tank Self Destructed". bzo keeps the slots, the
timing and the wording, and adds a kill notice upstream has no equivalent of:
upstream only ever warns you about your own death, but the two read as a pair.

Alerts deliberately sit over the scoreboard and radar. They last seconds, and
reading them matters more than what they briefly cover. An observer cannot die or
score, so the kill and death notices never fire for one, but server and game
alerts do.

The roaming label is the status line, not an alert -- it persists. It reads
`Leader <callsign>` for the automatic target, from
`ScoreboardRenderer::getLeader`'s own prefix, so watching whoever is winning is
distinguishable from having picked that same player by hand.

### A flag is named three ways, one per surface

| surface | form | function |
|---|---|---|
| HUD alert | `Identify` | `describeFlag` |
| chat notice | `ID/Identify` | `describeFlagForChat` |
| beside a callsign | `Orin/ID` | `getFlagLabelForAbbreviation`, `formatPlayerLabel` |

Upstream prints the name alone in chat (`playing.cxx:2734`) and bzo's kill
notices print the abbreviation alone, so nothing connected the `/ID` on the
scoreboard with the flag that does the identifying. The grab, drop and theft
lines pair both, because that is where a player learns the mapping: they fire
once per pickup rather than every frame, so three characters buy something
there. Alerts and the shake countdown keep the short name -- `ID/Identify 4.3`
is a countdown made worse.

Team flags are name-only in every form. Their abbreviations are `R*` through
`P*`, which nothing displays anywhere, so `R*/Red Team` would teach a string
that appears nowhere else.

The fourth surface is the debug label a flag standing in the world wears with
the labels on, which is the abbreviation alone -- and it is drawn in the colour
of the cloth beneath it, `getKnownFlagColor`: a team's colour for a team flag,
bzo's bad-flag orange for one this client has identified as bad, and white for
every other superflag, which is what upstream draws all of them and what an
unidentified one stays. One source for the colour, so a label can never disagree
with the flag it names.

### A phasing tank is clipped at the wall and sprays light out of the seam

Two effects, one plane. `getBoxCrossingPlane` (`collision.mjs`) is `isCrossing`
(`BoxBuilding.cxx:143`), whose three upstream bodies -- box, pyramid, base -- are
the same function, so bzo has one. It answers with the face the tank is
straddling, normal pointing **out** of the building, and null in two cases that
look alike from outside: clear of the obstacle, and swallowed whole. The second
is why the lights appear on the way in, vanish inside a thick building and
appear again on the way out.

- **The clip plane** cuts the buried half away, so the tank reads as sliced flat
  at the wall rather than as a tank with its nose in geometry.
- **The interdimensional lights** (`TankIDLSceneNode`, upstream's own `showIDL`)
  streak white out of the cut edge, opaque at the seam and transparent at the
  tips, re-rolled every frame so they flicker.

Not OO's alone: upstream's condition takes `crossingTeleporter` too, so PZ gets
it. bzo already had the *other* half of the OO visual -- the eighth dimension,
which is what the phasing tank sees of the building -- and these are what
everyone else sees of the tank.

**Three things about the implementation are deliberate.**

`isCrossing` guesses which wall -- the one nearest the tank's centre -- and
upstream calls it a guess: *"this is a guestimate, should really do a careful
test"*. Wrong only at a corner, where either wall is defensible, and the careful
test would be paid for by every phasing tank every frame to improve decoration.

**The silhouette is upstream's table, not bzo's tank mesh.** 40 vertices and 26
faces standing in for body, turret, barrel and treads, in world units, which bzo
shares. bzo has several tank models where upstream has one, so a table that
suits all of them roughly beats a silhouette exact to one -- and it caps the
per-frame cost at a known number where the real meshes vary.

**The clip plane is assigned once per tank and then mutated.** Assigning or
removing `material.clippingPlanes` changes the plane count and recompiles every
program the tank draws with. So the array goes on at the first wall and stays,
holding a plane that cuts nothing when the tank is clear -- toggling it would
recompile on the way out and again on the next wall, which is the pattern
`noteProgramCount` exists to catch. `localClippingEnabled` is set at
construction for the same reason, one size larger.

**No protocol change.** Upstream computes this on the tank's own client and
ships a `CrossingWall` status bit for the rest to redraw from. bzo's client
already knows every player's flag, because the server owns flags, and already
holds the obstacle list -- so every client answers for every tank and the wire
says nothing.

### A tank's siblings have to be let go by name

Several things are drawn *for* a tank but parented to `worldGroup` beside it
rather than under it, because a child would inherit the tank's landing squish,
spawn grow and dimension scaling:

| sibling | released by |
|---|---|
| the server-position ghost | `discardTank` |
| the projected shadows | `renderManager.dropProjectedShadows` |
| the crossing-wall clip plane and lights | `renderManager.dropTankCrossingEffect` |
| the jump-prediction debug geometry | `clearJumpPredictionDebug` |

**`discardTank` is the only place that releases them, and it has three callers**
-- a player quits, a new world arrives, and `addPlayer` throws a tank away to
rebuild it in another colour or model. Those were three copies of the same
teardown and they had already drifted, only the quit path dropping the shadows,
so the crossing lights were left behind by two of the three on the day they were
added. Anything new hanging off a tank goes in that function.

**Player state is not tank state.** The paused sphere and the missile lock belong
to `removePlayer`, not to `discardTank`: `addPlayer`'s rebuild discards a tank
mesh while the player is still sitting there, and a rebuild that cleared their
lock would be a bug of its own.

**Not being drawn is the other path, and it is not teardown.** A tank that dies
or cloaks to nothing keeps its object and stops being drawn, which is upstream's
two early returns in `Player::addToScene`. `tank.visible` is exactly that
condition in bzo, so a per-frame effect tests it -- a tank killed inside a wall
is the case that catches this, since it stops being drawn where it stood and it
still holds its flag on this client until the server's drop arrives.

## Anti-cheat modes

**The capture check only logs, as upstream's does.** Every `removePlayer` call
in bzfs's `captureFlag` is commented out, and bzo keeps that: a quantized
position and a legitimate capture are hard to tell apart, and refusing an
honest one is worse than trusting a modified client about a base it had to
drive to. The mismatch logs as `[ANTICHEAT:...] CAPTURE CLAIMED`.

`antiCheat.mode` in `server.json` is `strict`, `warning`, or `disabled`, and it
decides what happens to a packet the server believes an unmodified client could
not have sent:

- **strict** refuses the packet.
- **warning** honours the packet and writes the disagreement to the log.
- **disabled** does not look.

**`warning` must never change the game.** A refusal in warning mode defeats the
only thing the mode is for: you cannot work out why the server disbelieved a
packet if the server has already hidden the evidence behind a rubber-band, a
swallowed shot, or a jump that never happened -- and each of those goes on to
produce warnings of its own, because the client's state and the server's have
now diverged for a second reason. Every rejection therefore routes through
`reportCheat` in `server.js`, which counts the finding, logs it as
`[ANTICHEAT:<MODE>] Player "<name>" <what> | REFUSED|ALLOWED | Warnings: <n>`,
and returns whether the caller must refuse. Callers must obey the return value
rather than deciding for themselves. Silently substituting a server-computed
value for the client's counts as refusing it.

The findings are: linear drift, angular drift, collision, moving while paused, a
speed that changed faster than the configured acceleration, a rejected shot, a
rejected jump, and the flag grab, shake and capture checks.

A shot's speed is one of the shot checks. As upstream's, a shot leaves with
its tank's velocity plus the shot speed along the barrel, kept level unless
`SHOTS_KEEP_VERTICAL_VELOCITY` (`getMuzzleVelocity` in the shots pair). bzfs
only caps it at shot speed plus top tank speed, since it cannot know how fast
the tank was going. bzo knows that from the move a client sends just before
each shot, so it subtracts the tank's velocity and wants exactly the shot
speed back (`getShotVelocityRejection`).

**A malformed packet is not an anti-cheat finding.** A non-finite coordinate or
velocity, a shot velocity with no direction, or a shot from an observer cannot be
turned into game state in any mode, so those are refused in every mode and
logged as `[ANTICHEAT] Player "<name>" MALFORMED ...` without counting as a
warning. The distinction is whether the server is exercising judgement: a
tolerance it drew and the client did not is a finding, and a packet it cannot
act on is not.

### Inertia is BZFlag's, and both ends run the same model

There is one acceleration model, `doMomentum`, and it lives in the flags module so
the client that drives the tank and the server that checks it are running the
same code against the same numbers. The rule is upstream's: a limit in units per
second squared, applied to the *velocity*, with **zero meaning no limit at all**.

**No inertia is the default**, because it is upstream's. bzfs takes `-a <vel>
<rot>` and defaults it to `0 0`, and `doMomentum` only clamps `if (acc > 0.0f)`,
so a stock BZFlag tank reaches full speed in one frame. bzo now does the same,
and takes `-a` in `server.json` (`linearAcceleration`, `angularAcceleration`) and
in a map's `options` block, as upstream takes it on a command line and in the
same block.

**Do not add a second acceleration model.** Smoothing the *stick* locally --
or any other client-only inertia layered beside `doMomentum` -- gives every
tank acceleration BZFlag does not have, with no way for a server or a map to
say otherwise. The point of one model is that "feels like BZFlag" is a thing
that can be checked rather than tuned by ear.

`M` Momentum composes with the world's limit rather than replacing it -- see the
flags module -- so it is a handicap on every map instead of upstream's
do-nothing-here, upgrade-there.

### The acceleration check cannot see the stick

`fs` and `rs` in a move packet are not the client's input. `updateMovement` in
`client.js` derives them from the *resolved* displacement of the last single
frame, after collision, so they are a measurement of where the tank got to and
not a statement of where it was asked to go. Several things follow, and some have
already been got wrong once:

- **With no inertia there is nothing for this check to find**, which is correct
  rather than lax: a tank with no acceleration limit really can reach full speed
  in a frame. What bounds it then is the `fs`/`rs` clamp, which is the flag's own
  maximum. bzfs makes the mirror-image trade -- it skips its high-speed check
  when inertia *is* on (`bzfs.cxx:5395`).
- **A speed change caused by geometry is not bounded by the tank's limits.** A
  tank sliding along a wall reports whatever the collision resolver left it,
  which can swing across the whole range in one packet while the input holds
  steady. The acceleration model has no term for this.
- **Air control has no ramp to bound.** A `WG` Wings tank steers in mid air, and
  with `_wingsSlideTime` 0 -- upstream's default and bzo's -- its velocity
  follows the stick with no ramp at all, so a full reversal in one frame is
  correct rather than impossible. The check therefore does not apply while a tank
  with air control is off the ground. Refusing it in strict mode would rubber-band
  the one flag whose whole point is steering where nothing else can.
- **`A` Agility has no ramp either.** Its window opens and the tank is 2.25x
  faster in the same frame, which is the flag's whole point. The forward half of
  the check therefore does not apply to a tank carrying it; the turn half still
  does, because Agility does not touch turning.

### `fs` and `rs` are fractions of the *world's* speed, not of the tank's

A tank carrying `V`, `QT` or `A` reports more than 1, and both ends multiply by
the world's `TANK_SPEED` or `TANK_ROTATION_SPEED` to get the real thing. That is
what keeps `getExtrapolatedPosition`, the remote extrapolation on the client and
the tread animation all correct with no flag state of their own -- the number on
the wire already says how fast the tank is going.

The server holds the reading to the flag's *largest* factor rather than its
instantaneous one (`getMaxSpeedFactor` in the flags module). Agility's window is
the client's to run: a bound costs no state, and the alternative is the server
mirroring a one-second timer off packets that do not carry the stick. It is a
looser gate than upstream's -- a modified client could hold the boost -- and it
is the same trade as the shot position tolerance above it.

The window comes from `sdt`, the interval the client reports between its own
move packets, bounded by `getAccelerationWindow`. `dt` in the same packet is one
frame and is not the same thing. The server's gap between arrivals is the send
interval plus jitter, and jitter that shortens it makes an honest ramp look
impossible.

`sdt` is a client-asserted input to a cheat check, which is allowed here only
because it is bounded: it may widen the window and only by
`SDT_JITTER_ALLOWANCE`. Do not add an unbounded one -- in particular do not let
the client name the obstacle it hit, which would let any client turn the check
off by asserting a collision.

The capture check never refuses even in strict mode -- see the intentional
deviations above -- so it passes `enforceable = false` and always logs ALLOWED.

## Shot timing

BZFlag derives shot timing from `_reloadTime`, which itself defaults to
`_shotRange / _shotSpeed` (`global.cxx:127`). Three different numbers come off
it, and conflating any two of them is the mistake this section exists to
prevent:

- **The shot's life** -- `ShotPath.cxx:48`, `_reloadTime` scaled by the flag's
  `adLife`. How long the shell is in the air.
- **The slot's reload** -- `ShotPath::reloadTime`, `_reloadTime` scaled by the
  flag's `adRate` in each segmented strategy's constructor,
  `setReloadTime(reload / adRate)`. How long the weapon that fired is out of
  action. `SHOT_LIFETIME` carries a map's own `_reloadTime` and replaces the
  basis for both.
- **The sustained rate** -- `_reloadTime / maxShots`. What `maxShots` slots each
  held for one reload works out to, and what `SHOT_RELOAD_TIME` carries.

`SHOT_RELOAD_TIME` is derived by `worldConfig` from the world's whole BZDB and
its `-ms` together, in one pass, so changing `shotMaxActive`, `_shotSpeed` or
`_shotRange` keeps the relation intact. With the defaults and one slot that is
3500ms; `maps/hix.bzw` asks for five and gets 700ms.

### A shot slot is a clock on the weapon, not a live shell

`findFreeShotSlot` in `public/js/shots.mjs` is the rule, and both ends keep their
own copy of the same clock: `player.shotSlotFreeAt` on the server,
`myShotSlotFreeAt` on the client. A slot is taken when it is fired and comes
back when its own reload runs out.

**Nothing frees a slot early.** A shell that stops against a wall a metre away
costs exactly what one that flies its whole range costs. That is both ends of
upstream: `LocalPlayer` reaps a slot on `isReloaded()` and never on
`isExpired()` (`LocalPlayer.cxx:137`), and bzfs's `removeShot` clears a shot's
`running` flag while leaving its `expireTime` alone. bzo used to free a slot
when the projectile left the map, which turned a close-range wall hit into a
free reload.

**The reload bzo holds a slot for is the bzflag client's, not bzfs's.** The two
differ: `GameKeeper::addShot` (`GameKeeper.cxx:420`) tests
`now < shotsInfo[id].expireTime` and `expireTime` comes from `GetShotLifetime`,
so bzfs would accept a laser every 0.35s where an honest bzflag client fires one
every 7s. `L`, `SW` and `TH` are where the two diverge -- `L` has `_laserAdLife`
0.1 against `_laserAdRate` 0.5, `SW` has `_shockAdLife` 0.2 against no rate
scaling at all because `ShockWaveStrategy` never calls `setReloadTime`, and `TH`
has `_thiefAdLife` 0.05 against `_thiefAdRate` 12.

Holding bzo to the client's number is deliberate and matters most once players
are proxied into a real bzfs: a bzo player is then exactly as fast as a desktop
one rather than ahead of them on three flags, and every shot bzo sends is one
the target will accept. `shotFired` drops a shot it refuses without a word
(`bzfs.cxx:4142`), which on a phone would read as a trigger that sometimes does
nothing. **Do not "fix" this toward bzfs's looser check.**

### The server does not enforce a reload timer

Fire rate is limited by shot slots alone. `bzfs.cxx` `shotFired()` has no
elapsed-time check at all, and `GameKeeper.cxx` `addShot()` refuses a shot only
when that shot's own slot is still live.

**Do not add a global cooldown back.** A reload timer compares shots that are
one sustained interval apart, which is the interval network jitter actually
lands in: the client starts its window when it sends and the server started its
window when it received, so any dip in latency between two shots makes an honest
one look early. Slot expiry compares shots a full reload apart, where jitter is
noise. The sustained rate is identical either way.

### The trigger: tap and hold are told apart

**This is bzo's own rule and upstream has nothing to copy.** Its BZDB table
carries `_reloadTime` and the per-flag `AdRate`/`AdLife` pairs and no trigger
tuning of any kind, and its own held-trigger behaviour is accidental:
`SDL2Display.cxx:544` never checks `event.key.repeat`, so a held fire *key*
auto-repeats at the operating system's rate while a held mouse button fires
once. Upstream reads the trigger once per press (`cmdFire`,
`clientCommands.cxx:333`) on the one device it has.

bzo has a touch button, an XR trigger and a gamepad, where a trigger left held
would fire on every frame. So the rising edge and the hold are gated
separately, both still behind a free slot:

- A **press** may fire again `SHOT_TAP_SPACING_MS` (100ms) later. That sits at
  about the rate a practised player can click a mouse, so tapping is as fast as
  upstream and no faster, and one press cannot be read twice.
- A trigger **still held** repeats at the sustained rate instead, so a thumb
  resting on a virtual button never empties the slots.

Holding is the convenience; it is never the faster option. Neither gate is sent
to the server or enforced there -- a server-side gate that short would compare
shots well inside jitter range. The slots are what the wire enforces.

`MG` Machine Gun needs no special case: its held interval is divided by
`_mGunAdRate`. `TR` Trigger Happy skips both gates, as it pulls its own trigger
every frame (`playing.cxx:7345`), and is spaced by `forceReload` instead --
`LocalPlayer.cxx:1311`, "make sure all the shots don't go off at once", which is
the one place upstream itself puts a gap between two shots. That same
`forceReload` sets `shotJamUntil`, upstream's `jamTime`, which `_thiefDropTime`
also charges.

### Open question: shot position tolerance

bzo allows a shot origin `barrelLength + SHOT_POSITION_TOLERANCE` (~5 units)
from the extrapolated tank position. bzfs allows
`tankSpeed * _velocityAd + 2 * _muzzleFront` -- tens of units -- deliberately
absorbing a frame of tank motion and flag effects. bzo is much stricter than
upstream here. Rejections now log as `[ANTICHEAT:...] SHOT REJECTED`; if honest
shots are being refused on position during testing, widen the tolerance toward
upstream's rather than assuming a client bug.

`shotReloadTime` in `server.json` pins `SHOT_RELOAD_TIME` and disables the
derivation, which sets the held-trigger rate. Leave it unset unless an operator
deliberately wants a non-BZFlag fire rate -- in particular do not add it to
`example-server.json`, which is copied to `server.json` on first start.

## Keyboard

`GAMEPLAY_OWNED_KEYS` in `public/js/input.js` lists every key gameplay consumes,
and the keydown listener calls `preventDefault` on the whole set once the
guards have established that no dialog or text field wants the event. **Add a
key there in the same change that binds it.** Several defaults break play
outright: Tab walks focus onto the HUD buttons, where Space then presses one
instead of firing, and Firefox opens quick find on `/` and swallows the
keyboard. The rest have no default worth naming today, which is what quick find
looked like until someone played in Firefox.

Nothing carrying Ctrl, Meta, or Alt is ours, whatever key it is built on:
Ctrl+W, Cmd+Q and Alt+Left pass straight through. Escape is deliberately absent
from the set: a browser will not let go of it, and leaving fullscreen is the
first rung of the ladder below rather than something to fight.

### Escape backs out one rung at a time

Upstream's Escape opens the main menu (`MainMenu.cxx`), and Settings is the
nearest thing bzo has -- but the web spends Escape on its own state first, so
`handleGameKey` makes a ladder of it and each press undoes exactly one thing:

| state | Escape does |
|---|---|
| chat entry focused | leaves chat (handled earlier, in the chat input's own handler) |
| a dialog open | dismisses it (`handleDialogKeydown`, earlier still) |
| `document.fullscreenElement` set | nothing: the browser is already leaving fullscreen |
| mouse steering on | turns it off, through `toggleMouseMode` so the row, the button and the preference all follow |
| otherwise | `openSettingsDialog()` |

Settings is one press from a plain client and three from a fullscreen
mouse-steering one, in the order somebody would want them undone -- and the
press after the last one closes Settings again, so pressing Escape once too
often never leaves a player somewhere they did not ask to be. That recoverability
is what makes a multi-press ladder acceptable; without it, guessing wrong would
cost something.

### Sideways operates a row, up and down move between rows

`handleDialogKeydown` in `public/js/menus.js` is the one focus model every dialog
shares, and the split is the same one an XR thumbstick reads -- one habit works
on every surface:

| key | in a dialog |
|---|---|
| Up/Down | previous/next control, **from any row including a text field** |
| Left/Right | adjust the focused control -- `adjustFocusedControl`, the same `menuadjust` event XR sends |
| Tab/Shift+Tab, Home/End | previous/next, first/last |
| Escape | dismiss |

Up and down are handled *before* `canCycleWithArrowKeys`, which a text field
fails on purpose: left, right, Home and End stay native there because that is
what editing needs, but a single-line input has no use for up and down and the
browser would spend them jumping the caret to the ends of the text, stranding
the focus in the field.

A pointer reads the same split: clicking a choice row's label steps its list
back and clicking its value steps forward, with a chevron on each half. A
click with no coordinates behind it -- Enter, a gamepad face button, an XR
trigger -- steps forward.

A dialog tagged `data-dialog-kind="document"` -- the help panel -- is read rather
than operated, so its arrows scroll and only left/right move focus. Cycling
focus through its handful of links would leave most of the text unreachable, and
in XR there is no Page Up to reach the rest with.

Verified in a real browser rather than a stub: `scripts/headless-client.mjs
--eval` can force `operatorOverlay` visible, focus `motdInput` and dispatch the
keys. There is no jsdom here, and a DOM stub deep enough for `activeElement`,
focus and visibility would mostly test itself.

The fullscreen rung claims the press rather than letting it fall through.
Whether a browser also delivers the keydown that exits fullscreen is up to the
browser, and claiming it means the rung is spent either way instead of doubling
up with mouse steering on the browsers that do deliver it. A confined mouse
(pointer lock) is the rung above fullscreen, claimed the same way: browsers
differ on whether the press that releases the lock reaches the page, so a press
within 250 ms of a release counts as that press.

bzo matches upstream on every binding it has taken so far
(`ActionBinding.cxx:91-98`):

| upstream | key | in bzo |
|---|---|---|
| `fire` | Enter, Left Mouse | matches |
| `drop` (drop flag) | Space, Middle Mouse | matches |
| `identify` | I, Right Mouse | matches |

**Middle Mouse calls `requestFlagDrop()` once per press**, the same function
Space and the touch/XR/gamepad drop button already call -- a discrete action
on `mousedown`, not a held key, so there is no matching `mouseup` branch the
way Left Mouse (fire) and Right Mouse (identify) both need one. It sits behind
the same `mouseGameplayClickActive()`/`isGameplayInputActive()` guards those
two do, in the same handler.

**`I` and Right Mouse carry `identify`. Do not spend either on anything else.**
The debug HUD sits on the backtick instead, which is unbound in upstream BZFlag and
is the console key by convention everywhere else. It is matched on
`event.code === 'Backquote'` rather than `event.key`, because AZERTY and QWERTZ
do not produce a backtick from that physical key -- the rest of the dispatch in
`input.js` matches on `key`, and this is the one binding where the two diverge.

Upstream binds `I` and Right Mouse to **both** `identify` and `restart`, gated on
whether the tank is alive: `cmdIdentify` acts only when alive, `cmdRestart` only
when dead. bzo rejoins without waiting for a click, so the `restart` half has
nothing to do here and the binding is purely `identify`.

`identify` targets the tank centred in the sights -- nearest player within
`_targetingAngle` 0.3, about 17.5 degrees, anything behind ignored -- and sets
nemesis as a side effect (`setTarget`, `playing.cxx:4390`). It is one action with
two meanings, not two bindings: the roam target picker in observer mode, and the
guided-missile lock once those land. `pickTargetInSights` in `public/js/roam.mjs`
holds the cone, so the missile path reuses it rather than growing a second copy.
It also rides `virtualInput.identify`, which is where the touch button, the
gamepad shoulders, the XR B button and a right click arrive. The mouse is not
one of the three sources `syncVirtualInput()` chooses between -- it coexists
with them -- so `setPointerIdentify()` is OR'd in rather than replacing the
chosen one, which is what makes a right click work with a gamepad plugged in.
bzo also claims `contextmenu` so the browser's own menu cannot have the button,
but only while gameplay owns input and only outside the chrome: a right click in
the chat box or the name field is still a paste. See the Observer section.

## Mouse steering is the targeting box

The two boxes drawn at the centre of the screen are the mouse mapping, not
decoration, and bzo takes the mapping from `doMotion()`
(`playing.cxx:1088-1131`):

- Inside the inner box the tank does nothing.
- From there the input ramps linearly, reaching full deflection exactly at the
  outer box edge: `(|offset| - noMotionSize) / (maxMotionSize - noMotionSize)`.
- Each axis clamps on its own, so running the cursor past the box pins that axis
  at full and leaves the other free -- driving flat out while still steering.
- Reverse stops at half speed, which `REVERSE_SPEED_RATIO` already applies.

The box sizes are upstream's too: `MaxMotionSize` 37 and `NoMotionSize` 10
(`global.h:88-91`) scaled by `min(width / 256, height / 192)`, which is what
`HUDRenderer::resize` computes at the default `mouseboxsize` of 5, where its
`effScale` equals that scale. They live in `--motion-box` and
`--motion-dead-box` in `styles.css`, and `client.js` reads the geometry back off
the elements rather than keeping a second copy of the numbers. The heading bar,
altimeter, and voice readout hang off the same variable, as upstream hangs them
off `maxMotionSize`.

**Upstream also confines the cursor to the box** (`mouseClamp`, using
`confineToMotionbox`). A page cannot warp the cursor, so bzo takes pointer lock
on a battlefield click and steers from a cursor it draws (`#mouseCursor`),
moved by `movementX/Y` and clamped to the outer box plus upstream's 2px fudge.
It is released under mouseClamp's own conditions -- a dialog, a dead, paused or
observing tank -- checked once a frame. Ctrl does not release it as upstream's
does; Escape is the way out. Where the lock is unsupported or refused the real
cursor steers as before and the mapping saturates past the box. A refusal is
logged once as `pointerlock.error`. `headless-client.mjs --click` makes the
trusted click the lock needs.

### Keyboard and mouse drive together

Upstream's input method is exclusive -- Keyboard, Mouse or Joystick -- and under
`allowInputChange` (default on) it bumps between them on its own: a drive key
selects Keyboard (`playing.cxx:821`), moving the mouse selects Mouse
(`playing.cxx:1296`). bzo does not autoswitch at all. `M`, the Mouse Steering
row and Escape's mouse rung are the only things that change the setting, and `gatherDriveInput()`
mixes instead: **per axis, the first source with something to say wins --
keys, then a stick, then the mouse box.** Hold a drive key and it owns that axis
while the mouse keeps the other, so a player steers with the mouse while holding
`W`. Holding W and S together is a deliberate stop, so a held pair still owns its
axis at zero, as upstream's `keyboardSpeed` does.

The order matters: a released stick reads zero and falls through to the mouse,
while the mouse box legitimately holds an offset with the cursor parked away from
centre. Upstream mixes the same way where it mixes at all -- its joystick branch
takes rotation from the keyboard and speed from the stick (`playing.cxx:1048`).

**Do not add an autoswitch.** Upstream needs one because its input methods are
exclusive and something has to pick between them; here both drive at once, so
there is nothing left to pick. An autoswitch that also wrote its choice to
`localStorage` -- which upstream never does -- would throw away a preference the
player set by hand, on a keypress they meant as a turn.

### A mouse is a capability, not a platform

`isMobile` is a user-agent guess, and a phone with a mouse paired to it steers
exactly as a desktop does. So the question goes to the browser:
`isMouseSteeringAvailable()` asks `(any-pointer: fine)`, the same way
`capabilities.mjs` asks the GL context what it can do, and the query is live --
plugging a mouse into a phone lights the row up without a reload. **A real
mouse event outranks the query**, because the query does get it wrong: headless
Chrome has no input devices attached and answers `false` on a machine with a
mouse on the desk. A `pointermove` or `pointerdown` carrying
`pointerType === 'mouse'` latches the answer on and the listeners take
themselves off; `pointerType` is what separates a mouse from a finger, since a
touch produces mouse events too but never a mouse pointer. Two contexts
close the gate whatever the pointer says: **VR**, where there is no cursor to
read, and **the on-screen controls**, which steer instead while they are up.

The row goes dead rather than inert -- visible, reading `Unavailable`, skipped by
the focus -- which the settings menu already does for any `disabled` toggle. The
stored preference is untouched by an unavailable context and comes back when the
context does; only `mouseControlEnabled` is the player's answer, and
`mouseSteeringActive()` is whether the box is steering right now.

Keyboards need none of this. There is no media query for one and no gate worth
writing: the keys arrive from `keydown` on any device that sends them, so a
keyboard paired to a phone or a headset simply drives. The one thing that stood
in the way was a `!isMobile` on the fire key, which also meant a canvas tap could
never shoot.

A left click fires wherever the cursor is, with mouse steering on or off. It is
`mouseGameplayClickActive()` that decides whether a click is a shot at all, and
it says no in VR -- a paired mouse cannot aim there -- and no while the
on-screen controls are up, because those own the whole screen and a tap that
misses the fire button is a miss, not a shot.

## The Overview camera frames the world

`C` cycles a playing tank through first person, third person and Overview.
**All three are bzo's own.** `Roaming::setMode` (`Roaming.cxx:66`) refuses
roaming for anyone who is not an observer -- *"don't allow roaming for
non-observers"* -- so upstream's playing tank has first person and nothing
else. There is no upstream behaviour to mirror here, which makes this one of
the few places bzo is choosing rather than matching.

Overview used to be `camera.position.set(0, 15, 20)` looking at the origin:
fifteen units up and twenty back whatever the map, which is one building's
worth of a 280-unit world and a patch of grass on an 800-unit one (issue #107).
`_frameWorldCamera` replaces it, and the entry dialog's backdrop and the map
picker's preview read the same answer -- `updateCamera` is asked for Overview
whenever the dialog is open, whoever is behind it, so an observer's roaming
camera does not leave the picker previewing each map from wherever the last one
was being watched from.

**Tilted, not straight down.** The radar already draws this map from directly
above, with every tank on it and three zooms to choose from; a flat overview
would be a worse radar taking the whole screen. What the radar cannot show is
height, which is most of what a bzo map is.

**The distance is fitted, not calculated.** A tilted camera has no single
closed form: the near edge of the map is a fraction of the far edge's distance
away and subtends far more, so the formula that works looking straight down
overflows the bottom of the frame as soon as the camera leans -- which it
visibly did. The four ground corners are bisected into the frustum instead,
exact and cheap at once per map and aspect, and cached on both.

**Both axes, and they do not agree.** bzo fixes the *horizontal* field of view
at BZFlag's 60 degrees and derives the vertical from the aspect
(`_getVerticalFovForAspect`), so the vertical narrows as a screen widens and
depth is the axis a view from above spends most of. A 16:9 desktop is bound by
the vertical and a phone in portrait by the horizontal: the same 280-unit map
wants 356 units of altitude on one and 275 on the other.

The far plane is already enough. `_ensureMountainViewDistance` stretches it to
`3 x mapSize + 200` for the mountains, and the furthest corner of a framed
world is comfortably inside that at every size and aspect -- 1642 against 2600
on an 800-unit map.

**Clouds are hidden for this one view.** The server puts the lowest cloud a
jump above the tallest obstacle (`generateClouds`), which is tens of units
where this camera is hundreds, so the layer sits between the eye and the map it
is there to show. Every other camera looks at a cloud from underneath, where it
is scenery.

**XR is deliberately left alone.** Moving the camera does nothing in a session
-- bzo moves `worldGroup` and not the camera, because the pose owns the camera
-- so a headset keeps whatever view the session had. The right answer there is
not this view at altitude but the world on a tabletop in AR, which is its own
piece of work; this view at least does not move, so nothing is flown anywhere.

**The death camera is its own mode, and that is what makes Overview
reliable.** While the two shared the name, dying had to overwrite `cameraMode`
with `'overview'` and stash the old value -- and the restore on respawn could
not tell a player who had *chosen* Overview from one who had been put there by
dying, so it bailed to first person and a player in Overview never got their
view back.

Nothing overwrites `cameraMode` now. `deathCameraActive` is set on the local
player's own death and cleared by the respawn, `updateCamera` is asked for
`'death'` for exactly that long, and whatever the player chose is still there
underneath when the body is released. The flag is its own rather than
`deathFollowTarget` alone because an explosion does not always leave a body to
chase: a death with no debris still watches the spot it happened from
`deathFollowAnchor`, and gating on the debris would have dropped those deaths
back into first person mid-explosion. The entry dialog still outranks it -- a
player picking a team is choosing where to go next, not watching what just
happened.

## The ground follows the eye

The ground is not one enormous quad. It mirrors `drawGroundCentered()`
(`BackgroundRenderer.cxx:1132`), which is upstream's default at quality 2: a
patch of `centerSize` 128 that follows the eye, skirted by four quads reaching
`10 * worldSize`. Texture coordinates are the world position times
`groundHighResTexRepeat` (0.05, which bzo already used), so the texture is
pinned to the world rather than to the patch sliding under it.

**Do not replace it with a single large plane.** Everything near the camera then
falls on one triangle kilometres across, and the texture coordinates
interpolated across it drift as the view moves -- the ground visibly swims
against the obstacles standing on it, worst at low speed. The centre patch keeps
the near ground on a small triangle, where that error is nothing.
`updateGroundCenter()` re-centres it once per frame from the eye in
`worldGroup` space, so it works in XR, where the world moves instead of the
camera.

## Frame timing

`animate()` takes the timestamp the animation loop hands it -- rAF's, or the
frame's predicted display time inside an XR session -- and never samples
`performance.now()` for the step. Those timestamps land on the display's
cadence; a clock reading taken inside the callback also carries however long the
main thread took to get there. Measured on this client, frame timestamps sit
0.05ms off the vsync grid and a `performance.now()` reading sits 3.8ms off it.
Spent as movement, that noise makes each displayed frame advance slightly too
far or not far enough, which reads as the ground jittering -- worst at low
speed, where the eye tracks the motion and expects it to be even.

The step is also clamped to `MAX_FRAME_DELTA_SECONDS`, because a hidden tab
delivers no frames and the first one back would otherwise spend the whole gap at
once. The tank's drive alone covers up to `MAX_DRIVE_CATCHUP_SECONDS` of a long
frame, in steps of at most `MAX_DRIVE_STEP_SECONDS` (`stepDriveFor`), so a
client drawing one frame a second still drives in real time, as upstream's
does and as the server predicts it.

**The local position is never rounded.** `playerX/Y/Z` carry full precision;
`toFixed(2)` belongs to the move packet, the debug ghost mesh, and the teleport
packet. The only rounded values that come back into the local state are
server-authored ones -- `positionCorrection` and teleport echoes -- and those
are events, not something every frame pays.

### Reading a `renderer.stats` line

`public/js/perf.js` splits each frame into phases and averages them over a second.
The phases run in frame order -- `xr`, `hud`, `input`, `matrix`, `shadows`,
`sim`, `radar`, `worldfx`, `draw` -- and `outside` is everything between one
frame callback ending and the next starting: waiting for the GPU and the
display, the browser laying out and painting the HUD's DOM, socket handlers,
collection. The phases plus `outside` are the whole frame, so they sum to
1000/fps.

That split is the point. A client can be slow with every phase small, and then
nothing bzo controls is the work to cut -- measured on t5810, `outside` of 60ms
against a `draw` of 10ms, which turned out to be Chrome compositing its WebGL
canvas through a readback path. Only adapt the phases bzo owns, and only when
they are the majority of the frame.

**Frame rate on its own decides nothing.** It is quantised by the display: a
client pinned at exactly 30 or 60 is telling you its refresh interval, not its
headroom, and every saving below the threshold reads as "no difference". That is
what `fastest` is for -- the shortest frame in the window, which bounds the
refresh interval from below, because there is no web API for it. `fastest=33`
is a 30Hz panel; `fastest=16.7` is not. To A/B anything, take vsync out first
(`--disable-gpu-vsync --disable-frame-rate-limit` in Chrome).

The other fields: `drawbuf` is the drawing buffer, which moves with the window
and with `renderScale`; `programsWindow` is the low-high program count over the
window, and a count that moves during play is Three recompiling rather than a
bigger scene, since its program cache key includes the light count.
`radarCache=cached/live/bakes` counts radar frames since the last line drawn
from the cached obstacle image, drawn live, and baked (see "Radar colours");
a client that is mostly `live` while standing still is not getting the cache.

**Finding a leak: read `grew`, not the counters.** A leak is a trend, and no
single sample can show one -- which is why a client whose frame rate drifts down
over an idle hour had no evidence behind it. So every counter that could climb is
baselined at the page's first sample and reported as movement since then:
`grew=objects+240,heap+38.5`, and the field is absent entirely while nothing
moves. The baseline deliberately outlives a reconnect, because a leak the
reconnect *clears* is exactly the case worth catching -- resetting it there would
hide the finding.

- `objects` is every node in the scene graph, the one aggregate that catches
  "something is being added and not removed" whatever the something is.
  `textures` and `geometries` count what Three has uploaded and miss a node
  holding a shared one. It is a `deep` field: the debug HUD polls
  `getRenderStats` twice a second while it is open, and that is exactly when
  somebody is measuring, so the scene walk is asked for by the logged series and
  not by the HUD. An instrument that costs what it measures is worse than one
  field short.
- `objectKinds`, beside `objects` and as deep, names the commonest scene
  objects by type and draw group (`Mesh/effect:120`), so a climbing `objects`
  says what is climbing.
- `tanks`, `shots`, `worldFlags`, `spheres` and `labels` are bzo's own
  collections. Each is added to on one event and has to be removed from on
  another, so a count that climbs while a client sits idle names which one
  forgot.
- `heap` is `performance.memory.usedJSHeapSize` in MB, Chrome and Edge only. It
  is coarse and lags collection, so read the slope and not the value. Absent
  rather than zero where the browser does not expose it: a zero would read as
  "no memory used" beside another browser's figure.

**A slow series runs on every client**, five minutes apart, so a flat page left
open produces a trend. The XR series stays at twenty seconds and suppresses the
slow one, since a session is short and two interleaved series read as noise.

**`contextLost` appears only when it has happened.** A lost GL context is how a
client ends up drawing black: the browser takes the context away -- a driver
reset, a background tab reclaimed, too many live contexts across tabs -- and
every texture in it goes with it. The listeners log it with the resource
counts at that moment, and the count rides every later stats line.

**A restore reloads the page**, because logging alone left a player looking at
black tanks. Observed once and diagnosed from what survived: on a tank in third
person the barrel looked right and the body, turret and treads were all black --
and the barrel is the one part with **no texture**, a flat
`MeshLambertMaterial({ color: 0x333333 })`. So every textured surface was dead and
the only survivor was the one that never sampled anything. Wholesale, which is
the context-loss signature rather than one asset failing.

Three does clear its caches on restore and re-upload from `texture.image`, so why
these did not come back is **unresolved** -- and the reload makes it moot, which
is why the reload is the fix rather than a smaller repair nobody can verify. Once
per session and remembered across it: a driver that keeps taking the context away
would otherwise reload forever, which is worse than black tanks because it never
settles anywhere the log can be read.

### The HUD ignores the safe-area insets

Every panel positioned itself with `max(10px, env(safe-area-inset-*))`. They use
a plain `--hud-edge` now. On a phone in landscape -- 857x411 on the Pixel that
this was measured against -- honouring the cutout inset spends an edge of a
screen that has none to spare. A camera hole over a corner of the scoreboard is
the better trade: the panel keeps its size, and the covered part is still
touchable. `viewport-fit=cover` stays in the meta tag, because drawing under the
cutout is the point rather than an oversight.

One value for the same reason the sizes share one unit: the radar, the
scoreboard, the debug HUD and the chat cannot drift apart if they read the same
variable.

### Measurement knobs

URL parameters exist to tell costs apart on hardware nobody here owns, since a
player can be asked to load a link:

- `?renderScale=0.5` -- draw into a buffer that fraction of the window on each
  axis, presented across the whole window. Separates the pixels bzo draws from
  the surface the browser presents, which resizing the window cannot, because
  that moves both at once. It does nothing inside an XR session, where the
  framebuffer belongs to the headset rather than to the page.
- `?antialias=0` -- drop MSAA. Chrome carries a driver workaround saying MSAA is
  not acceptable on Intel GPUs, so its cost has to be measurable rather than
  assumed. An immersive session inherits the context's attribute for its own
  framebuffer, so this one reaches a headset.
- `?shadows=0` -- drop the projected shadow pass: the caster stencil draws, the
  darkening overlay and the per-frame projection.
- `?celestial=0` -- drop the sun and moon discs, which are three draws but large
  ones.
- `?radarZoom=1.4` -- the radar's range at startup, as a multiple of a shot's,
  clamped to the same 0.005 to 2 the wheel over the panel is. The panel
  repaints over every obstacle its range reaches, so the range is what decides
  the `radar` phase, and a client asked to measure a map has to be able to
  start wide rather than be wheeled there by hand. It rides every
  `renderer.stats` line as `radarZoom` rather than the init line, because the
  wheel moves it too.
- `?xrRate=90` -- the cadence asked of the XR runtime through
  `updateTargetFrameRate`. bzo asks for 72 by default, the Quest's own rate; the
  knob is here because which rate is best is a measurement. A runtime asked for
  nothing picks one and reports `frameRate=0`, and whatever it picked is the
  rate its compositor runs at.
- `?xrScale=0.7` -- a fraction of the resolution the XR runtime recommends,
  through `setFramebufferScaleFactor`. It is a separate knob from `renderScale`
  because that one works through `setPixelRatio`, and the framebuffer a session
  draws into belongs to the headset: a sample taken in a session reports the
  headset's own resolution whatever the page asked for. Set before a session
  starts, since it is read when the session builds its framebuffer.
- `?voice=false` -- never create a voice peer connection, so the client has no
  WebRTC traffic at all. For a network that drops when voice connects: it
  tells that apart from one that drops on the game.
- `?voicemode=silent` -- connect voice as usual but never play what arrives,
  so the browser never starts voice playout. Splits a device upset by
  playout (Android's switch into call audio) from one upset by the traffic.
- `?voicemode=relay` -- `iceTransportPolicy: 'relay'`: this client offers
  only TURN relay candidates, so every voice packet to or from it goes through
  the relay and nothing arrives from another player's address directly.
- `?voicemode=direct` -- no STUN or TURN servers for this client: it offers
  only its own addresses and never contacts either server.
- `?voicemode=google` -- Google's public STUN server in place of the
  configured ones, so a network's reaction to the configured server can be
  told apart from its reaction to STUN at all.
- `?voicemode=nohost` -- never send peers this client's own interface
  addresses, only what STUN and TURN found. A phone lists every network it
  has, a carrier's private IMS one included, and a peer checks each address.
- `?voicemode=ipv4` / `?voicemode=dual` -- voice on IPv4 alone, as phones
  have it by default, or on both families, as desktops do. `ipv6` above is
  the third choice.
- `?voicepeers=1` -- open at most that many voice peer connections. Each one
  gathers on every interface at once, so this separates a network upset by
  the number of simultaneous connections from one upset by any at all.

One URL parameter is not a measurement knob: `?follow=leader` is a feature, the
spectator link described in the Observer section. It is listed on the same page
because that page is what a URL can ask bzo for, and it follows the same rules
otherwise -- URL only, never persisted, never in the UI.

They are prototypes of settings bzo may one day pick from measurement, which is
the other reason to keep them. A knob added here follows the same rules: URL
only, never persisted, never in the UI, clamped on the way in, and **visible in
the log** -- `renderScale` and `xrScale` in `renderer.init.ok`, `antialias` in
`renderer.capabilities`. A knob a sample does not record is a knob that produces
data nobody can attribute later.

**Every knob goes on `public/test.html`**, which is the list of them as links,
one press each and Back to return. Typing a query string is not something a
player does on a headset, so a knob missing from that page is a knob that will
not be measured on the device that most needs measuring.

## Chat entry owns the keyboard, not the mouse

The chat panel sits along the bottom of the screen, which is exactly where
mouse control puts the cursor to drive backwards. So while chat is idle the
panel is click-through: only the tabs and the Send button take the pointer, and
a click anywhere else over it -- the input included -- fires the tank. **The
Send button is the only pointer that opens chat entry.** It is named Send
rather than Chat because the tab strip already spends that word on the Chat
tab. Clicking the input must not, because the input covers ground the player is
aiming over.

Chat entry -- focus in `#chatInput` -- ends on Enter, Escape, or the Send
button, and nothing else. A click on the battlefield while typing is swallowed
with `preventDefault`, which is what keeps focus, and so keeps the keyboard, in
the input. Focus is the single source of that state: `setChatEntryActive` runs
off the input's own focus and blur, so no code path may set `chatActive` by
hand.

## Admins and the admin channel

Upstream reads `PlayerAccessInfo` out of a file keyed to a registered,
password-checked callsign. bzo's equivalent is a bzflag.org global login, and
`isAdmin` in `server.js` is the whole rule. It answers yes for either of two
things:

- **An authenticated player in an admin group.** The session is looked up from a
  cookie the server issued and the groups are what bzflag.org answered, so
  neither half is client-supplied. `adminGroups` in `server.json` names the
  groups; the session is re-read on every question rather than trusted from
  connect, because an 8 hour session can expire mid-game.
- **A connection from this machine, if the operator asked for it.**
  `"localAdmin": true` in `server.json`, off by default. It exists so a test
  client -- a headless browser, a raw WebSocket probe -- can drive the Operator
  panel and the server commands without a bzflag.org account.

  **The rule is not "the peer is loopback", and it must not be.** bzo does not
  terminate TLS, so a public deployment sits behind a reverse proxy, and a proxy
  on the *same host* makes every request in the world arrive from `127.0.0.1`.
  So `isLocalAdminRequest` in the `sessions` module wants a loopback peer **and**
  no `X-Forwarded-*` header at all. That second half is the one a remote client
  cannot forge: it can add a header but not remove one, and a proxy following the
  deployment notes in `docs/installation.md` set `X-Forwarded-For` on every hop with
  `RequestHeader set`, so a client's own copy never survives. A proxy that omits
  it entirely is the case this cannot see, which is exactly why an operator has
  to ask for this rather than get it by default. Every grant is logged.

  **`adminWhitelist` widens it past loopback** -- addresses or IPv4/IPv6 CIDR
  blocks, parsed by `parseAdminWhitelist` -- but only for a forwarded address,
  and only once the startup probe has proved the proxy trustworthy: the server
  calls its own `publicUrl` plain and with a forged `X-Forwarded-For`
  (`ADMIN_PROBE_SENTINEL`), and `forwardedForPolicy` stays `'distrust'` unless
  the forged value was replaced or followed by the real peer. A whitelist
  naming non-loopback addresses while `localAdmin` is off logs a boot warning,
  since it then grants nothing. Operator setup is `docs/installation.md`.

Whichever way it is reached, it is checked on the server for everything it
guards: the admin channel, the Operator panel and the admin-tier
`/`-commands. `docs/commands-plan.md` is the plan for the rest of the
commands -- including why bzo should not port upstream's sixty permissions.

It is checked on the server for everything it guards:

- **The admin chat channel**, both ways. Upstream gates sending on
  `adminMessageSend` and receiving on `adminMessageReceive` (`bzfs.cxx:1546`,
  `:1745`), and answers a sender with no permission in its own words rather than
  dropping the message -- somebody typing into a channel nobody hears should be
  told. bzo says the same sentence.
- **The Operator panel's four messages** -- `getMaps`, `setMap`, `uploadMap`,
  `setOperatorConfig` -- each refused by `refuseNonOperator`. The client disables
  the Operator button for a non-admin, but that is presentation: a client can
  draw itself whatever it likes.

The client is *told* whether it is an admin, in `admin` on its own player state,
rather than deriving it. Authority questions are the server's alone in bzo, and a
greyed-out button is reading an answer rather than keeping a second copy of the
question.

**The Operator panel stages every row behind one button.** Each row edits
`operatorStaged` and nothing reaches the server until the button, which names
what it will do: *Apply* while every staged key is in `LIVE_CONFIG_KEYS`,
*Restart* the moment one is not. Cancel and the `X` drop everything. One
confirm is what keeps the XR operator menu one line per setting instead of a
setting plus an apply row, which a thumbstick-scrolled list cannot afford. The
Match Timer buttons and Upload Map are actions, not staged.

**Chat destinations are upstream's reserved PlayerIds:**

| destination | upstream | who sees it |
|---|---|---|
| ALL | `AllPlayers` 254 | everyone |
| SERVER | `ServerPlayer` 253 | the server log only |
| a team | `FirstTeam - team`, 251 Rogue to 244 Hunter | that team, sender included |
| ADMIN | `AdminPlayers` 252 | every admin, sender included |
| a player id | the player id | that player and the sender |

An admin message is marked `[ADMIN]` and goes to the Chat tab, as a team message
goes there: upstream has no admin tab and neither does bzo. The ADMIN option is
hidden in the destination dropdown for anybody the server would refuse.

**Three message sounds, each on its own two-second clock.** Upstream keeps a
separate `static lastMsg` in each of its three branches (`playing.cxx:3260`,
`:3277`, `:3299`), so a team message does not silence the private one that
arrived beside it. All three only fire when somebody else sent it. A message from
the *server* is silent, which is upstream's default -- its private sound is gated
on `beepOnServerMsg`, a setting bzo does not ship.

### The global login

Built -- see `docs/login.md` for what it supports and `docs/login-plan.md` for
the few pieces still missing (a login row that stashes its staged draft, an
`Origin` check on the WebSocket upgrade, the `__Host-` cookie prefix).
bzflag.org's global registration is **two different token flows**, and only
one of them suits a browser -- this section stays as the record of that
research, since it is what the design above rests on:

- **The one bzfs uses.** The client POSTs
  `action=GETTOKEN&callsign=&password=&nameport=` to `https://my.bzflag.org/db/`
  and gets back `TOKEN: <token>` or `NOTOK:`/`ERROR:`
  (`src/game/ServerAuth.cxx:37`), sends the token when it joins, and the server
  passes it to the list server as `checktokens=callsign@ip=token` riding on its
  `ADD` request, reading `TOKGOOD:`, `TOKBAD:`, `UNK:` and `BZID:` out of the
  reply (`ListServerConnection.cxx:118`). The client holds the player's global
  password to do this. **Not for bzo**: bzo's client is a web page, and a web
  page asking for someone's bzflag.org password is the thing the next flow
  exists to avoid.
- **The one for websites**, which is what bzo is. `misc/checkToken.php` in the
  upstream tree documents it: send the browser to
  `https://my.bzflag.org/weblogin.php?action=weblogin&url=<url-encoded callback
  containing %TOKEN% and %USERNAME%>`, let bzflag.org do the login, and verify
  what comes back server-side with
  `https://my.bzflag.org/db/?action=CHECKTOKENS&checktokens=<username>@<ip>%3D<token>&groups=<GROUP%0D%0AGROUP>`.
  The reply carries `TOKGOOD: <callsign>:<GROUP>:<GROUP>` and
  `BZID: <numeric id> <callsign>`. HTTPS both ways, a redirect the browser
  already knows how to do, and bzo never sees a password.

**The redirect half is confirmed working against bz.rikers.org**, 2026-09-08.
Sending a browser to

```
https://my.bzflag.org/weblogin.php?action=weblogin&url=https://bz.rikers.org?t=%TOKEN%:%USERNAME%
```

logs in at bzflag.org and lands back on
`https://bz.rikers.org/?t=700838849:Tim+Riker`. Three things that test settled:

- **Pack the values into one query parameter.** `%TOKEN%` and `%USERNAME%` may
  be placed anywhere in `url=`, but an unencoded `&` between two parameters
  belongs to `weblogin.php`'s own query string, not to the callback's -- so
  `...&url=https://bz.rikers.org?username=%USERNAME%&token=%TOKEN%` loses the
  token. Either url-encode the whole `url=` value, as `checkToken.php` says to,
  or carry both in one parameter with a separator, which is what the confirmed
  URL above does.
- **The callsign is form-encoded, so a space arrives as `+`.** Read the
  parameter with `URLSearchParams`, which turns `+` back into a space;
  `decodeURIComponent` does not, and would leave a player called `Tim+Riker`.
  A callsign may contain a space, so this is not a corner case.
- **The token is a ten-digit number** in practice, which matches upstream's own
  note on `TokenLen` -- "opaque string (now int(10))". Treat it as opaque
  anyway; the field is sized for 21 characters.

**The verify half is a live probe**, `/login` in
`server.js`, reachable from the "Global login probe" section of
`public/test.html`. It grants nothing and stores nothing: it redirects, reads
the token back, asks `CHECKTOKENS` about it, and prints the raw reply as plain
text and as `[LOGIN]` lines in the server log. One route serves both halves,
because the query string already says which is wanted: no `t` parameter is
someone who has not been to bzflag.org yet and gets the redirect, and a `t` is
bzflag.org sending them back. A `t` that is present but unusable is an error
rather than a fresh start -- redirecting on it would come back with the same
empty parameter, forever. What the probe has settled so far:

- **A real token verifies with no IP supplied**, which is the question the probe
  was built to answer. `CHECKTOKENS` echoes the request back as
  `MSG: checktoken callsign=… , ip=, token=…` -- the empty `ip=` is what
  omitting the `@<ip>` looks like from the far side -- and answers `TOKGOOD:`
  anyway. bzo can keep its AAAA record.
- **A bad token answers `TOKBAD: <callsign>`** and HTTP 200, so the status code
  says nothing -- the reply body is the whole answer.
- **Groups are answered only if asked about.** `&groups=` carries the names
  joined by an already-encoded CRLF, `%0D%0A`, as both `checkToken.php` and
  bzfs's own ADD write it, and membership comes back on the `TOKGOOD:` line
  after the callsign, colon separated:
  `TOKGOOD: Tim Riker:BBMODERATORS:BRYJEN.OPER:…`. Asking about 15 groups
  returned the 14 the player belongs to and dropped the one that does not
  exist, silently. So a group left out of the question, a group the player is
  not in, and a group nobody has ever created are one answer, and **the
  asked-for list is the whole permission model** -- there is no "tell me
  everything they are in".
- **The reply is colon delimited and the callsign sits inside it**, so a
  callsign containing a colon would be ambiguous. Upstream splits the same way,
  so bzo is no worse off than bzfs, but a callsign is not a safe field to parse
  around.
- **Key on the BZID, not the callsign.** The reply's last line is
  `BZID: 1037 Tim Riker` -- a small stable integer, and the callsign after it is
  a display name a player can change on the forum. Storing the name as the
  identity would silently transfer a permission on a rename.
- **A callback with a path works.** Confirmed with a 15-group list, a callback
  around 230 characters -- weblogin.php substituted the placeholders and
  returned to the path unchanged. That matters beyond the probe: the callback
  may carry only one *query* parameter, since a second would need an `&` that
  belongs to weblogin.php, so a real login's return-to and nonce have to travel
  in the path as the group list does.
- **The token lands in the browser's address bar and history.** The probe's
  reply is `text/plain` with no subresources, so nothing leaks it through a
  `Referer` header, but a real login should consume the token and redirect to a
  clean URL rather than leave it sitting in history.
- **Express decodes the callsign's `+` to a space** for `req.query`, so
  `t=1234567890:Tim+Riker` arrives as the callsign `Tim Riker`.
- **`res.redirect` cannot be used for the outbound leg.** It runs the URL
  through `encodeurl`, and a lone `%` is not a valid escape, so `%TOKEN%`
  becomes `%25TOKEN%25` and weblogin.php has nothing it recognises to
  substitute. The route sets the `Location` header itself.

**Where the session lives.** The browser gets **one opaque value and nothing
else**: 32 random bytes in an `HttpOnly; Secure; SameSite=Lax` cookie. Every
attribute -- the BZID, the callsign, the group memberships, whether any of them
grants admin -- stays in a server-side record that the cookie is a key to.

The reason is that a player can write their own cookies and their own
`localStorage`, so anything stored there is attacker-chosen. That is harmless
only as long as the server never *parses* trust out of it but *looks it up*: an
invented id matches no record and is anonymous. A signed client-side claim -- a
JWT carrying the groups -- would break exactly this, and could not be revoked
either. `isAdmin` is a lookup against `adminGroups` at the moment an action is
checked, and the client is still only *told* the answer, for the reason given
above: a greyed-out button reads an answer rather than keeping a second copy of
the question.

A cookie is auto-sent and a WebSocket handshake is not subject to CORS, so an
attacker's page can open a socket to bzo and the browser attaches the victim's
cookie -- the value is never seen, and its randomness never comes into it. What
stops that is `SameSite=Lax`, which rides only top-level navigations and so
keeps the cookie off a cross-site upgrade. An `Origin` check is a second layer
rather than the only one, and it earns its five lines in two cases: a browser
old enough to predate Lax-by-default, and the day bzo is wanted inside another
origin's iframe, which forces `SameSite=None` and removes the first layer
entirely.

Every handshake is logged as a `[WS]` line -- `origin`, `host`, cookie *names*
only, scheme and user agent -- so the rule is written against what devices
actually send. So far: desktop Chrome and Firefox both send
`origin="https://bz.rikers.org"` matching the host, and a plain `ws` client
sends `origin=absent`. That is the rule to use -- **reject only when `Origin`
is present and does not match** -- since a non-browser client has no victim
cookie to borrow. Phone and headset browsers still need sampling.

Note the same lines show `secure=http`: the reverse proxy forwards
`x-forwarded-for` but not `x-forwarded-proto`, so `req.secure` is false and
nothing server-side should key on it. The browser leg is HTTPS regardless --
`Origin` says so -- and a `Secure` cookie is honoured by the browser without
the server needing to know.

`/login` is rate limited (`docs/login.md`) rather than left open the way the
early probe was, for the same reason: an unauthenticated route that makes bzo
send a request to my.bzflag.org is worth bounding on a public server.

What was built from here is the callback and session below -- the login form
was never the part that needed designing.

What it bought: a **BZID**, a stable numeric identity bzo keys permissions to,
and **group membership**, which is what upstream's `PlayerAccessInfo` keys to
-- so the admin gate is a real question with a real answer.

What it cost, and why it was not a small change:

- The script's own rule is that the site **must** redirect the user to
  bzflag.org's form; login info arriving from any other form is rejected. So
  this is a page navigation, not a dialog, and bzo needs a callback route and a
  session of its own to survive the round trip.
- Identity has to be bound to the WebSocket, which is opened after the redirect
  is over. The verified BZID lives in bzo's session and the join has to present
  it.
- Tokens are single use and short-lived -- 22 bytes including the NUL
  (`TokenLen`, `global.h:33`), erased by bzfs the moment it has used one
  (`playing.cxx:5649`). Verify at the callback, then trust bzo's own session.
- **Do not send the IP in `CHECKTOKENS`.** The address is supplied by the site,
  not observed by bzflag.org: `checkToken.php` writes it into the query as
  `checktokens=<callsign>@<ip>%3D<token>`, and bzflag.org compares it with the
  address the token was issued to. Those two cannot match for bzo.
  `my.bzflag.org` is a CNAME to `my.bzflag.bzexcess.com`, which publishes **A
  records only**, so a browser reaches the login over IPv4 and the token is
  bound to its v4 address. `bz.rikers.org` publishes both, and a browser that
  can use IPv6 does -- `server.log` shows connects like `from 2607:fa18:…
  (via ::ffff:166.70.97.196) (x-forwarded-for)`. The token's address and the
  player's address are then different families, and no amount of
  forwarded-for parsing reconciles them.

  Upstream never meets this because released bzfs has no IPv6 either, so both
  legs are v4 by construction. bzo has a choice bzfs does not:

  - **Omit the `@<ip>`** -- `checkIP` false, in `checkToken.php`'s terms -- and
    keep IPv6. What still binds the token is that it is single use, short
    lived, and only ever handed to the browser that just authenticated, over
    TLS. This is the cheaper side of the trade.
  - **Drop bzo's AAAA record**, which makes both legs v4 and the check work as
    upstream intends. It costs IPv6 reachability, and it does not make the
    check reliable: a player behind CGNAT, a carrier proxy or a VPN can still
    change address between fetching the token and joining, which shows up as
    logins that fail for no visible reason.

  This is only about the token check. A list-server row cannot hold an IPv6
  address, but it does not need to: `bz.rikers.org` publishes both families, so
  a row would simply carry the v4 one. Keeping AAAA costs nothing there.
- Groups only come back if you ask for them by name, so bzo would have to name
  the group it treats as admin -- and getting a bzo group created is somebody
  else's permission. A BZID allowlist in `server.json` needs nobody's.

**A token verifies for whoever hands it over, as long as bzfs sees a private
address.** Confirmed 2026-09-26: `/login/bz.rikers.org_5154` takes the token
my.bzflag.org issued to a browser and writes it into an `MsgEnter` of bzo's
own, sent to `127.0.0.1:5154`, and bzfs answers "Global login approved!" and
accepts the join. The connection being loopback is the whole reason -- bzfs
then omits the `@<ip>` half of its list-server question
(`ListServerConnection.cxx:413`), which is the same `checkIP` false path bzo
asks `CHECKTOKENS` on, and from a public address it would fail instead. That
is what makes a bzfs proxy possible and confines one to its target's own
network: `docs/proxy.md`.

The wiki page for this (`https://wiki.bzflag.org/Global_Registration`) has been
read-only for years and carries none of the details above; the source and
`misc/checkToken.php` are the reference.

## Game types

Upstream names one of four game types per server (`include/global.h:94`) and
several rules read that name rather than re-deriving it. bzo has a switch only
for Rabbit Chase, and otherwise derives the type from the two questions it
already asks about a world -- so `getGameType` in the `teams` pair is
`RABBIT_SELECTION`, then colour teams, then bases, and `GAME_TYPE` in
`server.js` is what everything downstream reads.

`CTF_ENABLED` and `TEAM_MODE` stay the ones to ask about bases and about colour
teams, which is what most of their callers want. `GAME_TYPE` is for the rules
upstream writes in terms of the type as a whole: kill scoring, the forbidden
flag set, anointing, and `allowTeams`.

**`allowTeams` is not `TEAM_MODE.enabled`.** `bzfs.cxx:3334` is
`gameType != OpenFFA`: every type but OpenFFA has sides. Rabbit Chase has sides
-- the rabbit against the hunters -- while having no colour teams at all, so the
two questions come apart there and only there. `TEAMS_ALLOWED` is what every
`areFoes` call passes, and passing `TEAM_MODE.enabled` instead would make Rabbit
Chase a free-for-all in which nothing was ever a team kill.

The `Handicap` game style is still missing; see `docs/game-modes-plan.md`.

## Rabbit Chase

`"rabbit": "score" | "killer" | "random"` in `server.json`, `-rabbit
[score|killer|random]` in a map's `options` block. One rabbit against every
hunter, upstream's `RabbitChase`.

- **Turning it on turns the colour teams off**, whatever the config or a map's
  `-c` asked for, which is `CmdLineOptions.cxx:1586` and is what makes Rabbit
  Chase and CTF mutually exclusive without a check for it. `resolveTeamMode` is
  where that happens, so there is one answer to "what teams does this world
  have"; the rabbit's limit is 1 and the hunters inherit the rogue limit, as
  upstream sets them. `colorTeamsRefused` is what the startup log reads.
- **Nobody picks a team.** `selectPlayerTeam` returns observer for an observer
  and hunter for everyone else (`bzfs.cxx:1923`), and a request for a colour
  team is read as "play" rather than refused -- which is why the join path skips
  its availability check here. Rabbit and hunter are in `ALL_PLAYER_TEAMS` and
  not in `PLAYER_TEAMS`, so the entry dialog cannot offer either.
- **Anointing** is `anointNewRabbit` in `server.js` over `pickNewRabbit`,
  `anointRabbit`, `canBeRabbit` and `getPlayerRanking` in the `teams` pair, all
  pure and all held against upstream's numbers in `scripts/test-teams.mjs`. It
  runs when the rabbit dies, self-destructs, pauses, leaves, goes to observer or
  rejoins, and whenever a player spawns while there is no rabbit. bzo's
  self-destruct is its own path rather than a call into `killPlayer`, so it says
  so separately -- upstream's suicide runs through `playerKilled` like every
  other death.
- **`-rabbit random` is not a fourth code path.** `Score::setRandomRanking`
  replaces the ranking with a random number and the selection runs unchanged, so
  the caller owns that choice and `anointRabbit` stays deterministic and
  testable.
- **Hunters are team mates.** Hunter-on-hunter fire *is* team killing, except on
  the rabbit and except for a deposed rabbit until its next spawn --
  `isARabbitKill`, over the `wasRabbit` flag set by `wasARabbit()` and cleared on
  the next spawn. That window is the whole exception. Team scores never move
  (`teamScoreMovesOnKill`); player scores work as usual.
- **`newRabbit`** carries the rabbit's player id or `null`, broadcast on every
  anointing and riding in `init` -- who the rabbit is is world state, not an
  event, so a client arriving mid-game has to be told. The client paints that
  player the rabbit and every other non-observer a hunter, as
  `playing.cxx:2851` does. bzo needs no client-to-server `MsgNewRabbit`: upstream
  sends one so a paused rabbit can refuse the post, and bzo's server already
  knows who is paused.

### Intentional deviations

- **Only the rabbit gets a reserved colour.** Upstream paints the rabbit light
  grey and every hunter orange; bzo keeps the per-player colours for hunters,
  because one colour for the crowd is exactly what hunter orange was for and
  bzo already has a better answer to it. The rabbit is the one thing in the
  world that has to be identifiable at a glance, so it is the one thing with a
  colour taken out of the pool -- and it is the one tank in bzo that wears a
  team's colour rather than its own, on your own tank as well, because being the
  rabbit is not a disguise.
- **The radar rings the rabbit rather than flashing it.** The ring is the
  hunt's, not Rabbit Chase's: the rabbit is marked hunted the moment it is
  anointed, as `playing.cxx:2887` marks it, so the mark over it is whatever the
  hunt puts over anything it marks. Upstream flashes the hunted blip cyan every
  fifth of a second (`RadarRenderer.cxx:136`); bzo draws a steady ring in
  upstream's own hunt cyan, because a flash is half invisible on a client
  running at a low frame rate, which is the client bzo has to draw for. The blip
  inside it takes upstream's rabbit *radar* colour, white, which is the one place
  that table entry is used. Both go under Colourblindness, for upstream's reason:
  there every tank reads as rogue and the rabbit is not meant to be findable.
- **The ring is never on your own blip**, which is always dead centre and always
  you. Upstream marks only its remote players and clears the hunt outright when
  the rabbit is you (`playing.cxx:2880`), which bzo does too.
- **The scoreboard marks the rabbit's row**, including your own, beside the
  hunt's own bullseye. The two say different things and bzo draws both:
  upstream's hunt marker says "I have chosen to hunt this player", a viewer-side
  selection, while `(rabbit)` is a fact about the world. `(rabbit)` replaces
  upstream's ten-second alert as the standing answer to "am I the rabbit".
- **The board is sorted by rank, not by score.** `newSortedList`'s default case
  (`ScoreboardRenderer.cxx:1003`) reads `getRabbitScore()` rather than
  `getScore()` on a Rabbit Chase world, so the order says who is next in line for
  the rabbit, and a `%` column in front of the score says it out loud
  (`:675`). The two rules agree often enough to hide the difference and then
  disagree: a player with no record ranks 0.5, above anyone whose *rate* is worse
  than even however far ahead they are on kills. `rank` is set on a row only on
  such a world, so its presence is the `allowRabbit()` upstream asks -- and
  `compareScoreboardPlayers` reads it rather than taking a mode, so the roaming
  leader cannot disagree with the top row.
- **XR reads both through the panels it already draws.** The XR radar panel is
  textured from the same canvas, so the ring arrives there on the same frame, and
  the XR scoreboard reads the same rows. The same ring marks the player's own
  team flags and the antidote, which is what an immersive session has instead of
  the heading tape; the sky beacon adds a world-space bearing on top of it (see
  "Three surfaces point at the same things").

## A thing that happened is said once

Every event the server broadcasts is written by one `noticeAbout` line, for
everyone it reaches and in the colours the roster gives -- including the player
it happened to. `showMessage` -- the grey `local:` line `routeLocalHudMessage`
writes -- is for what only this client knows: a refused command, a renderer
that would not start, a flag alert about somebody else's grab.

It is not for a second copy of a broadcast event addressed to the player it
happened to. A drop that read `local: Dropped Green Team flag` above
`Tim Riker dropped Green Team` said the same thing twice, in two voices, and
spent two lines of a phone's three doing it. The same went for a grab, a theft
told to its victim, and a pause -- where the local line was not even a
duplicate but the other half of the same inconsistency: everybody else's pause
was a notice and mine was a `local:` line.

What survives is the part no broadcast line carries. A bad flag still says how
this world lets you put it down, because that is a sentence about what happens
next rather than about what just happened -- and it is written *after* the
notice, since it is a remark about the flag the line above just named.

## One label for a player, however many surfaces write it

`formatPlayerLabel` in `hud.js` composes a callsign, the flag it carries and the
Rabbit Chase mark into one string plus `segments`. The scoreboard draws the three
as separate elements because it colours each; anything writing a line of plain
text -- an Identify alert today -- takes the composition from here, so two
surfaces cannot describe the same tank differently.

Upstream's Identify writes `<callsign> (<Team>) with <Flag name>`
(`playing.cxx:4488`). bzo names the team only where it says something: in Rabbit
Chase, where `(rabbit)` is exactly upstream's `(Rabbit)`. Every bzo player has a
colour of their own, so `(Rogue)` on every line of an OpenFFA server would be
noise, and the flag keeps the scoreboard's abbreviation rather than upstream's
full name because that is the form a player reads everywhere else in bzo.

**Alerts carry `segments` as chat lines do.** `setHudAlert` takes an optional
`[{ text, color }]`, a segment with no colour of its own inheriting the alert's,
and `text` stays the whole line so a renderer that ignores segments still draws
something correct. Both surfaces honour them: the DOM column builds one span per
run, and the XR panel draws run by run -- measuring the whole line first, because
that column is centred and there is no per-run alignment that adds up to a
centred line. Colourblindness still costs Identify its whole answer, not just the
name (`playing.cxx:4479`): naming the flag or marking the rabbit would hand back
what the colour no longer says.

## Server commands

A chat line beginning with `/` is a command. `handleServerCommand` in `server.js`
is asked **before any chat destination**, so such a line is either a command or
an "Unknown command" reply and is never said out loud, whichever channel it was
aimed at. The parsing and the formatting are in the `commands` module,
server-only; the table and what each command does are in `server.js`, beside the
roster and the clock they read.

Upstream makes each command a `ServerCommand` subclass carrying its name, one
line of help and a permission (`src/bzfs/commands.cxx`). bzo keeps the same three
per entry, with `help` in upstream's own wording where the command is upstream's,
and `tier` in place of the permission. `docs/commands-plan.md` is the plan for the
rest of the set, and says why bzo does not port upstream's sixty permissions:
they exist to be granted out of a users file bzo has no equivalent of, since its
groups come from bzflag.org and the server cannot edit them.

**Two tiers.** `COMMAND_TIER.OPEN` is anybody who has joined; `OPERATOR` is
`isAdmin`, which is the same gate as the admin channel and the Operator panel. A
refusal is upstream's own sentence, naming the command.

**Where a command and the Operator panel do the same thing, they call the same
function.** `/msg` and the chat entry both go through `deliverChatMessage`, so
the admin channel's permission check cannot live in only one of them. Which
surface a new action belongs on -- and why the panel is the primary one -- is
in `docs/commands-plan.md`.

**`/mv` is bzo's own**, and the only command here upstream has no version of --
not in bzfs, not in any plugin, and no API call to move a tank either. bzo is
developed by driving it, and `testSpawn` in `server.json` already does this on
join; `/mv` is the same thing without a restart, which is why it exists.

**Not `/tp`.** That spelling is reserved: bzo has teleporters as named obstacles
with linked faces, and a command that named one would want it. Moving a tank to a
coordinate is a different thing.

Its coordinates are upstream's, the ones a `.bzw` writes, `testSpawn` takes and
every log line prints: `+X` east, `+Y` north, `+Z` up. Two values are `x,y`;
three are `x,y,z`, so the first two never change axis between forms.

A facing is one of the eight compass points -- `n`, `ne`, `e` and so on -- or an
exact angle, either in a fourth slot after all three coordinates or as a word
after them.

**A number is an azimuth in degrees, not a compass bearing** (issue #109):
counter-clockwise from east, as a `.bzw`'s `rotation` is. That is the
convention a Share View Link writes: `?pos=x,y,z,deg` ends in the tank's
azimuth, so the tail of a link pastes into `/mv` unchanged --
`/mv -320.0,310.3,0.0,178.7`. A tilted observer's link adds a fifth value, the
pitch in degrees (up positive), which the viewer reads back into its roaming
camera and `/mv` takes and ignores. The two conventions run opposite ways and
start a quarter turn apart: an azimuth's `90` is north, where a bearing's is
east. That is why the compass points stay -- a letter cannot be misread -- and
why the reply names the facing the tank ended up with, so a number that meant
the other thing says so in the answer.

`parseFacing` resolves both spellings to radians, `bearingToAzimuth` being the
compass half of it, so the command handler never sees which one was typed.

### Client-local commands -- `/silence`, `/unsilence`, `/highlight`, `/savemsgs`, `/cmds`

`LOCAL_COMMANDS` (`public/js/client.js`) is the table upstream's own client claims
a composed line against before anything is ever sent (`ComposeDefaultKey.cxx:98`).
`tryLocalChatCommand` runs ahead of `sendChatInputText`'s own `sendToServer`, so
a match never reaches the server at all -- these are the commands where asking
the server would mean inventing state on it for something genuinely local to
one client. `docs/commands-plan.md` calls this out as the one place upstream's
own two-layer split (client commands, then server commands) is worth keeping,
and step 4 of that plan -- this whole table -- is now done.

#### `/silence`, `/unsilence` -- extended to voice

- **Case-insensitive callsigns, in a `Set`, persisted to `localStorage`** rather
  than per-session -- upstream persists its own list too, in its BZDB config.
- **Filters only chat and action messages** (`playing.cxx:3116-3150`'s own
  scope), checked in the `message` case before anything else runs: a silenced
  sender's line never reaches `addChatEntry` and plays no notification sound.
  Nothing else is filtered -- not a kill notice, not a flag event.
- **`-` is bzo's answer to upstream's own "silence every unregistered player",
  not a member of the callsign set.** Upstream's identity split is
  registered/unregistered; bzo's is `verified`, the same boolean already drawn
  as the `+`/`@` marks beside a callsign. `silenceUnverified` is a flag beside
  the set for exactly that reason -- an unauthenticated name can be anything and
  is free to change on every rejoin, which is what makes silencing one callsign
  alone worth so little against a determined pest.
- **Extended to voice, which upstream has none of to extend.** A silenced
  player's voice would otherwise keep coming through while their text stopped,
  which is not what anyone typing `/silence` would expect. `applySilenceToVoice`
  calls `voiceManager.setPeerMuted(id, muted)`, which forces one peer's
  `<audio>` element to `0` -- the same element `applyVoicePlaybackVolume`
  (`public/js/voice.js`) already sets the shared playback level on, so a muted
  peer just reads `0` there instead of the level everyone else does. Muting
  reaches a peer whether or not its connection exists yet: the mute is a `Set`
  the manager already consults at connection time and on every volume change,
  not a one-shot action, so `/silence`-ing a name before that player even joins
  still holds once they do.
- **Re-asked on every roster update, not just when the command runs.**
  `addPlayer` calls `applySilenceToVoice` for every player state it stores,
  which is what makes a reconnect (a new id under the same callsign, or a
  freshly-unauthenticated join under `-`) silenced without re-typing anything.

#### `/highlight <pattern>`

One JavaScript `RegExp`, case-insensitive, replacing whatever was there before
-- upstream's own `highlightPattern` is a POSIX extended regex compiled with
`REG_ICASE`, and a bare `/highlight` is upstream's own way to clear it too,
since there is no `/unhighlight`. An invalid pattern highlights nothing rather
than throwing on every chat line, matching a failed `regcomp` silently doing
the same. Persisted to `localStorage`, matching upstream's own persistent BZDB
var -- unlike the silence list, there is nothing per-session about wanting a
word to stand out.

`isHighlightMatch` is checked in `updateChatWindow`'s own render loop, once
per visible line, on every redraw -- not once when a line arrives. That is
upstream's own model (`ControlPanel::render` scans its whole buffer every
frame) and it is what makes changing the pattern relight every matching line
already on screen rather than only the next one. The CSS is upstream's own
three effects at once: pulsating, underlined, cyan (`.chat-highlight` in
`styles.css`), placed after every `chat-kind-*` rule so it wins their shared
colour at equal specificity.

#### `/savemsgs [-t] [-s]`

Upstream writes the All tab into `msglog-<when>.txt` in its config dir
(`CommandsImplementation.cxx:778`, `ControlPanel::saveMessages`), with the same
header and rule bzo writes. A browser has no config dir, so the file arrives as
a download under the same name, out of a `Blob` and an `<a download>`. `-t`
stamps each line as upstream's `formatTimestamp` mode 2 does. `-s` is accepted
so the habit still works and does nothing: bzo carries a line's colours in its
segments rather than in ANSI escapes inside the text, so what is written is
already stripped. The formatting is in `public/js/chat-cache.mjs` beside the cache,
since both turn the same entries into something outside the tab.

#### `/cmds`

Upstream's own `CommandList` prints its local table, then sends the server
its own `/?` so both halves of "what commands are there" answer one request.
bzo's does the same: the local names go straight to `addChatEntry`, and a
literal `/?` is sent to the server immediately after -- through the ordinary
chat path, so the server's existing "never broadcast a `/` line" rule and
`replyToPlayer`'s private reply are exactly what a player typing `/?` by hand
would get.

### Recall and completion in the chat entry -- `public/js/compose.mjs`

Upstream splits these two over `ComposeDefaultKey` (the history) and
`AutoCompleter` (the completion); bzo keeps both in one client-side module,
because neither needs the DOM and both are worth a test rather than a play
session (`npm run test:compose`). `client.js` owns the input element and builds
the vocabulary; `compose.mjs` owns what happens to a string.

**History is upstream's, plus the prefix.** Twenty lines, newest first, and a
line said twice moves to the front rather than being stored twice
(`ComposeDefaultKey.cxx:105`). Sending resets the recall, as upstream's
`messageHistoryIndex = 0` does. What bzo adds is issue #143's own ask: the
characters already typed when Up is first pressed are kept as a prefix and only
lines starting with them are offered, so `/m` then Up reaches the last `/msg`
rather than the last thing said. Down past the newest match puts those
characters back -- upstream clears the line there, having nothing to put back.
**The twenty lines survive the tab**, in `localStorage` under
`composeHistory`. Upstream's die with the process, but upstream's process is not
restarted for it by the server it is talking to -- bzo's tab is (see "The chat
transcript across a reload" below) -- and what was typed is the same kind of
thing as the callsign and the highlight pattern already stored beside it. They
go back in oldest first, so `remember`'s cap and its move-to-front apply again
rather than being trusted from storage.

**A word is completed from the shape of the line, not from a table of commands
and their arguments.** A first word beginning with `/` is a command; `@ti` is a
mention and `#3` a slot, both of them people; any later word on a `/` line is an
argument, and every bzo command that takes one takes a player or a flag; anything
else is ordinary chat, where only a callsign is worth offering. A table mapping
each command to its argument types would be a second copy of the server's own
table living in the client, and it would drift.

**The command names come from the server, in `init`.** Upstream hardcodes its
list in `DefaultCompleter` and it drifts from bzfs. bzo sends `commands` --
each name and whether it is `OPERATOR` -- and the client filters by tier at the
moment of completing, so logging in as an operator mid-game widens the list
without a second message. A proxied session sends an empty list: the commands
there are the target's, and this server has no list of them.

**Matching ignores case and the completed word keeps its registered spelling**,
which is what makes `@ti` reach `@Tim`. Upstream matches case exactly, because
its word list is sorted and walked with `lower_bound`.

**Ambiguity fills in as far as the matches agree and prints the candidates** to
the Misc tab, where upstream puts them (`ComposeDefaultKey.cxx:67`). A slot is
listed under the callsign standing in it and a flag under its full name, since
`#3` and `SW` say nothing on their own.

**Quoting is upstream's rule** (`noQuotes`, `AutoCompleter.cxx:135`): a completed
word with a space in it is quoted when it is a command's argument, because that
is the form `resolveCommandTarget` parses, and only once a single word matches --
a closing quote around a prefix would end a word still being typed. A mention is
never quoted; `@Some One` is prose.

**Only the line up to the caret is completed**, with the rest put back after it,
so fixing a word in the middle of a finished sentence does not eat the end of it.
Upstream completes the whole compose string, having no caret to speak of.

### The chat transcript across a reload -- `public/js/chat-cache.mjs`

Upstream persists no chat at all: `ControlPanel`'s messages live and die with
the process, and `/savemsgs` is the only way to keep a copy. That is enough
there because the process is long-lived -- an upstream client sits through a
server restart, a leave and a rejoin with its window intact. bzo's process is
the tab, and `checkClientBuild` reloads the tab whenever the server ships new
client code, which while something is being worked on is many times an hour. So
the transcript is written down to buy what upstream gets for free.

- **`sessionStorage`, not `localStorage`.** The transcript belongs to the tab,
  which is the thing that reloads. Two tabs on the same origin would otherwise
  write over each other's, and a private `/msg` has no business outliving the
  window it was said in.
- **One flat list, not five tabs.** A line is one object pushed into each tab it
  belongs to, so `packChatCache` finds its tabs by identity and writes it once;
  `all` would otherwise double everything stored. Order comes from `seq`, a
  counter stamped on each entry, because `ts` cannot separate the lines of a
  burst that landed on the same millisecond.
- **200 lines, against `CHAT_SCROLLBACK_LIMIT`'s 600.** This answers "what did I
  miss", not "what was ever said", and every line costs part of a
  `JSON.stringify` on a client that may be CPU bound.
- **The debug tab is not cached.** Those lines already reach the server and land
  in `server.log`, which outlives the tab by more than any cache does; keeping
  them here as well would spend the whole budget on the noisiest tab.
- **Written on a 2s debounce, flushed by anything that knows the page is
  going.** `pagehide`, `visibilitychange` to hidden, and `reloadWhenServerIsUp`
  immediately before `location.reload()` -- the reload this exists for.
- **Restored lines are not news.** They go straight into the tabs rather than
  through `addChatEntry`, so no tab is marked unread and nothing sounds for chat
  that was already read. A `--- reloaded ---` divider closes them off so the
  line above it is not read as something that just arrived. The highlight
  pattern needs nothing here: `updateChatWindow` tests it on every line on every
  repaint, as upstream does.
- **What comes back is untrusted**, having been written by whichever version of
  bzo the tab ran before. `CHAT_CACHE_VERSION` drops a cache of an older shape,
  and a line with no text or no surviving tab is dropped rather than allowed to
  reach the renderer.

`npm run test:chat-cache` covers the packing, the round trip and `/savemsgs`'
formatting; client.js owns the state, the storage and the file.

### The chat panel is a folder, and its tabs stick up out of it

`#chatWindow` positions the panel and carries the font its rows are sized in,
and nothing else: the dark fill, the padding and the rounded top corners belong
to `#chatBody`, which holds the transcript and the input row. So the tab strip
above it is transparent, each tab carries its own background, and the
battlefield shows through between them -- the tabs stand up out of the folder
instead of riding on a band that runs the full width of the screen. A tab is
square at the bottom and rounded at the top, has no bottom border, and the
strip has `margin-bottom: -1px` so an active tab's open edge meets the body's
own. The active tab takes `--chat-bg`, the body's fill, so the two read as one
surface; an idle tab stays darker and reads as being behind it.

**Three lines below 500px of viewport height, six above it.** A phone held in
landscape is around 430px tall and the HUD's font is at its clamp floor there,
so six lines plus the tabs and the input row stand a third of the way up the
screen -- into the targeting box, which is centred. The rule is stated as a
height rather than a device width because height is what the panel is spending,
and a short desktop window spends it the same way. Nothing is lost: the whole
scrollback is still there behind the scrollbar, and now under a finger.

### Chat and the radar scroll/zoom natively, like Debug and Help -- except by the pointer

`#chatMessages` renders the *whole* scrollback on every redraw (bounded by
`CHAT_SCROLLBACK_LIMIT`, 600), not a fixed slice tracked as an offset the way
it once was, and it is `overflow-y: auto` -- the same as `#debugHud` and every
dialog, so the themed `::-webkit-scrollbar`/`scrollbar-color` rule at the top
of `styles.css` draws its scrollbar the same way too. That much is exactly
"scrolls like Debug and Help".

**The pointer is the one thing that cannot be, because the chat window sits
where mouse control puts the cursor to drive backwards and to fire while
doing it.** `#chatMessages` keeps `pointer-events: none` while chat is idle
(`styles.css`, the block above `#sendBtn`'s own rule) so a click or a drag
there still reaches the game underneath, exactly as it always has -- only the
tabs, the Send button and the destination dropdown are small, deliberate
exceptions to that. `pointer-events` cannot separate a wheel from a click, so
giving the transcript the pointer to fix wheel-scrolling would have fixed it
by breaking the click/drag passthrough it exists to preserve.

The wheel gets its own answer instead: a `window`-level `wheel` listener
(`client.js`, beside the mousedown/mouseup pair below) reads the event's
`clientX`/`clientY`, compares them against `#chatMessages`'
`getBoundingClientRect()`, and -- only when the pointer is actually over
it -- adjusts `scrollTop` by `deltaY` itself and calls `preventDefault()`.
That is the same question native hit-testing would answer if the element
could afford `pointer-events: auto`, asked by coordinate instead. **A finger
gets the same answer**, from a `touchstart`/`touchmove` pair beside it: the
same coordinate check picks the transcript up, and `scrollTop` moves by the
drag's own delta -- the opposite sign from the wheel's `deltaY`, because a
finger moves the content rather than the viewport. It only runs while chat is
idle; once chat *is* active (or via PageUp/PageDown/End through
`scrollChatPage`/`scrollChatToNewest` below, which always work),
`#chatMessages` gets `pointer-events: auto` back and scrolls, drags and
selects the ordinary way, and a second hand on `scrollTop` would move it
twice. Native scrolling was never the problem; only reaching it while idle
without also capturing the click was.

The iOS-bounce guard in `init` is why the touch pair is needed at all rather
than just letting the browser scroll: it cancels every `touchmove` whose
target is not inside one of a list of allowed elements, and a touch over the
transcript has the canvas as its target while the transcript has no pointer.

**The same listener answers the wheel over `#radar`, for the identical
reason.** The radar sits at the top-right corner, exactly where looking
around puts the cursor, so it keeps `pointer-events: none` too and is asked
by the same coordinate check rather than being given the pointer. Up zooms
in: `adjustRadarZoom`, the same fine continuous step `+`/`-` already use, not
`cycleRadarZoomLevel` -- that one is the "Radar: Medium" button's own
three-preset cycle, which wraps past its ends and would make a wheel gesture
that feels continuous jump to the opposite extreme instead.

**Staying at the bottom, or not, is read off `scrollTop` rather than kept as
state.** `updateChatWindow` checks `isChatScrolledToBottom` *before* it clears
and rebuilds the message list, then restores either the bottom (a viewer
following live chat keeps following it) or the exact same `scrollTop` (a
viewer part-way through reading history is not yanked back down by a message
that arrived while they were scrolled up). A pin to the bottom is taken again
on the next frame, because a pin is only as good as the layout it was measured
against: on a reload the transcript is filled before the panel has settled --
a font still resolving, a phone still deciding how tall its viewport is -- so
`scrollHeight` grows after the pin and the newest line ends up below the fold,
which reads as chat opening at the top. The second pin is skipped if anything
moved `scrollTop` in that frame, so a finger already on the transcript keeps
what it took -- upstream has no analogue here
since its control panel is not windowed at all. `scrollChatPage` and
`scrollChatToNewest` (PageUp/PageDown/End) still work, now moving
`#chatMessages`' own `scrollTop` directly instead of an offset a redraw had to
interpret. Switching tabs always drops back to that tab's newest message,
matching what resetting its offset to zero meant before.

**`nodemon.json` does not watch `maps/`; `npm run dev` watches the one map
being played.** Editing the live map restarts the server that serves it --
the only map a restart can pick up -- while every other file in `maps/`
changes without one. That is what makes an import usable: `POST /list/import`
writes a new `.bzw` into `maps/` and registers it itself (`registerMapFile`),
so a restart there is not merely wasted, it kills the very request that is
still writing the file.

**A CLI `--watch` replaces `nodemon.json`'s whole `watch` list; it does not
add to it.** nodemon merges command-line settings over the config file and
command-line values win (`lib/config/load.js:49`), so a lone
`--watch maps/<map>` silently stops `server.js`, `server/`, `public/` and
`server.json` being watched at all -- the server then keeps running stale
code and nothing says so. `npm run dev:watch-args` therefore prints the
*whole* list, `nodemon.json`'s own `watch` entries plus the active map, and
`npm run dev` passes all of them. `nodemon.json` stays the one place the
standing paths are written. A `mapFile` change in `server.json` restarts the
server (that file is in the list) but does not move the map watch until the
dev loop itself is restarted.

**nodemon loses a watched file that is deleted and recreated.** It watches
`server.js` as a lone file (chokidar 3), and a git reset, stash or checkout
rewrites it by unlink and create: nodemon restarts once for that, then never
again for `server.js` alone, while `server/`, `public/` and `plugins/` still
work. So the server never closes its own listener on a restart request; it
waits `RESTART_FALLBACK_MS` for nodemon's SIGUSR2, then exits non-zero and the
`npm run dev` loop starts it, with a fresh nodemon.

**`nodemon.json` names `css` and `html` in its `ext` list.** `public/` being a
watched *path* does not cover every extension inside it -- nodemon's own
default (`js,mjs,cjs,json`) would otherwise leave a `.css` or `.html` edit
unwatched, and the `precompress` brotli sidecar for an unwatched file is never
rebuilt: a request with `Accept-Encoding: br` (every browser) keeps getting
the pre-edit cache while a plain `curl` (no such header) reads the live file
and looks correct, which is the trap worth knowing about before trusting
"`curl` says it's fine" for a CSS or HTML change.

Height is the interesting part, and it is `dropSpawnPosition` -- the same
resolver `testSpawn` uses:

- **Given and clear**, it is honoured: `/mv 0,30,0` puts you thirty units up to
  watch yourself fall.
- **Given and blocked**, it climbs to the lowest surface above, so a coordinate
  inside an elevated obstacle comes out on the roof rather than stuck in it.
- **Not given**, it starts from the ground: `/mv 0,0` lands on the grass on
  `hix` and on top of the centre block on `fountains`.

The move goes out as a `positionCorrection` to the tank that moved -- that packet
already clears the air velocity, the jump state and the teleporter blocks on that
client -- and a plain `pm` to everyone else, which snaps the remote copy without
the teleporter sound a `pt` would play. The tank arrives stopped, and
`lastUpdate` is reset so the drift check does not integrate the old velocities
across the jump.

**`/me` is not dispatched as a command.** It is reformatted in the message path,
before the dispatcher, and upstream says why in its own comment
(`bzfs.cxx:1490`): *"this is here instead of in commands.cxx to allow
player-player/player-channel targeted messages"*. A dispatcher has already thrown
the destination away, so `/me` handled there could only reach one channel --
here `/me waves` works to ALL, to a team, to the admin channel and to one player.

**The wire carries a type, not the words.** Upstream strips `/me ` and sets
`ActionMessage` (`global.h:88`); bzo already had `msgType: 'action'` and a client
that renders it as `<name> <text>`, so `/me` added the entry point and nothing
else. Sending the literal `/me` text and letting each client parse it would mean
trusting the text -- which is the spoof upstream explicitly guards against three
lines earlier, refusing an inbound message shaped like its own rendered
`*text\t*` form. A typed field has nothing to forge.

`/me` with no argument answers upstream's sentence, and `/mefoo` is not `/me` and
falls through to the dispatcher -- upstream's *"don't intercept other messages
beginning with /me..."*. It is listed in `/?` for discoverability, which upstream
does not do because it has no `ServerCommand` for it.

### Intentional deviations

- **`/help` lists commands, not help pages.** Upstream's pages come from the
  files `-helpmsg` names, which `docs/bzw.md` already lists as not read, so there
  are no pages to page. bzo answers with every command the asking player may run
  and upstream's one line of help each. `/<prefix>?` narrows it, which *is*
  upstream's `CmdHelp` (`commands.cxx:476`) and the only per-command help either
  of us has -- bzo takes the `?` half and not the `/co*` run-the-one-match half.
- **`/serverquery` says `bzo Version:`, not `BZFS Version:`**, and adds the build
  id. Two bzo servers on the same release differ by that and by nothing else a
  player can see.
- **`/date` and `/time` are open**, where upstream spends a `date` permission on
  them. The server's clock is not a secret, and a permission per command is the
  model the plan declines.
- **`/set` reaches three settings, not all of BZDB.** Upstream's `/set` walks the
  whole database; bzo's world values are compiled-in constants, and the honest
  set is narrower still than a map's `-set`: it is what the Operator panel
  *propagates* to clients (`motd`, `shotMaxActive`, `ricochet`), because a value
  changed only on the server leaves every client predicting against the old one.
  Both the panel and `/set` write through `applyServerConfigChanges`, which
  validates, persists to `server.json`, applies and broadcasts as one
  transaction. `/set` with no argument lists them and says outright that
  everything else is a constant, rather than accepting a name and doing nothing.
- **`/me` is open to everyone.** Upstream gates it on an `actionMessage`
  permission and answers "you are not presently authorized to perform /me
  actions"; bzo has two tiers and an action is talking, so the mute check is what
  stops it -- a muted player gets the same refusal for `/me` as for anything else
  they try to say, which is the same place upstream's `talk` check sits.
- **A mute lasts the session.** Upstream revokes the `talk` permission out of a
  users file; bzo keeps a flag, with upstream's own sentence for the refusal
  ("We're sorry, you are not allowed to talk!", `bzfs.cxx:1667`) and upstream's
  own exception -- somebody who may still send on the admin channel does, which
  is what leaves a muted player a way to ask about it.
- **No client-local command table yet.** Upstream's client claims `/silence` and
  friends before the server sees them; bzo's client sends every line. That is
  step 4 of the plan, and it changes nothing about the above -- bzo's chat entry
  does not echo locally, which is why step 1 needed no client work at all.

## Match end

`timeLimit`/`timeManualStart` and `maxPlayerScore`/`maxTeamScore` in
`server.json`, `-time`/`-timemanual`/`-mps`/`-mts` in a map's `options` block.
Upstream's clock (issue #66) and score limits (issue #67).

- **The pre-match count is upstream's.** `/countdown [<seconds>|pause|resume|
  cancel]`: a count in chat once a second ("Start your engines!......", then
  "N..."), clamped to 120, then the match starts; bare, ten seconds where there
  is a clock and at once where there is not. Unlike upstream it runs without
  `-timemanual` and clears every player's score and the held ones
  (`savedScores`), not only the teams', since a server without limits has no
  other way to start fresh.
- **The hold is server-side**, because bzo respawns without a click. `endMatch`
  kills every non-observer through the ordinary death path -- so the flag, the
  lock and the rabbit resolve exactly as any other death resolves -- and the
  respawn timeout in `applyDeath` checks `matchClock.gameOver` and does nothing
  while it is set. A join during game over reads the same flag and arrives at
  health 0, the way an observer always does, rather than on a fresh spawn.
  `endMatch(winner)` is not gated on a clock being active or even configured --
  a score limit, or a bare `/gameover`, ends the match on a clockless server
  exactly as time running out does on one with a clock, since match end is
  tied to neither. `startMatch` is the same symmetry in
  reverse: a clockless server still needs a working `/countdown` to start the
  *next* match once a score limit ends one, so only the clock-specific state
  (`matchClock.active`, the running `timeUpdate` broadcast, the "Match
  duration is..." announcement) is conditional on `GAME_CONFIG.TIME_LIMIT`;
  the score reset and the respawn sweep always run. On a clockless server it
  broadcasts `timeUpdate(null)` anyway, purely to clear a client's stale
  `GAME OVER` from the score limit that just ended -- nothing else would,
  since there is no zero-crossing to double as that signal.
- **Score limits ask the same question at the two places a score moves.**
  `checkPlayerScoreLimit` runs after `killer.wins++` in `killPlayer` (never
  for a team kill or a suicide, neither of which raises a score);
  `checkTeamScoreLimit` runs after every `broadcastTeamScores()`, so a capture
  and a kill that moves a team's score both ask it. Either calls
  `endMatch({ playerId })` or `endMatch({ team })`, which broadcasts
  `scoreOver` alongside the usual `timeUpdate(0)` -- sent only when
  `GAME_CONFIG.TIME_LIMIT` is set, since a score-limit ending on a clockless
  server has no clock to zero out. The client's notice ("*name* won the game" /
  "The *colour* team won the game") rides the same alert slot as the death
  notice; there is no persistent "who won" line, since the standing scores
  already say it.
- **Scores are not reset at game over**, only at the next `startMatch()` --
  upstream's own order, so the standing result stays on the board until a new
  match begins. `startMatch` also respawns whoever the previous game-over held
  dead, since nothing else was going to lift that hold.
- **The game-over kill has no killer.** It reuses `WORLD_WEAPON_PLAYER_ID` the
  way any world-weapon kill does, with `DEATH_REASON.GAME_OVER` distinguishing
  its wording ("Time Expired - GAME OVER") from an ordinary "Killed by the
  server", and bystanders get no per-tank chat line for it -- everyone alive
  died in the same tick, and each of them already got their own alert.
- **One model, two surfaces, again.** `timeUpdate` (seconds left, `-1` paused,
  `null` no clock) rides `init` for a client arriving mid-match and feeds
  `getScoreboardModel()`'s `timeLeft`, extrapolated locally the same way
  `HUDRenderer` does upstream rather than re-sent every frame. The flat
  scoreboard's `#matchClock` and the XR scoreboard panel's own clock text both
  read that one field, so there is nothing XR-specific to build for the
  numeral, and "Time Expired - GAME OVER" already reaches a headset as a toast
  because it rides the same alert slot every other notice does.
- **The Operator panel's Match Timer buttons are actions, not config.** Start,
  Pause, Resume and End Match send a `matchControl` message straight to the
  same four functions `/countdown`/`/gameover` call -- unstaged, like Upload
  Map, because there is nothing to Apply later.
- **The limits themselves are staged rows, and they are live.** `timeLimit`
  and `maxPlayerScore`/`maxTeamScore` (sliders, 0 is "no limit") and
  `timeManualStart` (a checkbox) are all in `LIVE_CONFIG_KEYS`, so Apply never
  restarts for them. Only `timeLimit` re-broadcasts anything on change -- a
  match already running re-sends `timeUpdate` at once rather than waiting for
  the 30-second cadence, the same reason upstream re-sends `MsgTimeUpdate` on
  any admin adjustment -- since the score limits have no persistent display to
  keep in sync, only the next kill or capture to be asked of. Unlike the four
  buttons above, all four of these are ordinary staged rows, flat and XR, the
  same shape as `shotMaxActive`.

## Scoreboard columns

One list in `public/js/hud.js` -- `SCOREBOARD_COLUMNS` -- decides what every
surface draws and what each column is called. The flat board lays it out as
flex tracks, the headset panel measures the same cells, and the header row is
built from the same list, so a column cannot appear in one place under a name
another place never uses. Every cell formats through `formatScoreboardCell`.

Upstream draws three columns -- `Score`, ` Kills` and `Player`
(`ScoreboardRenderer.cxx:36-41`) -- and packs the rank, the score, the record
and the team-kill bracket into the first as a single `printf`. bzo splits them
so each can carry its own label. Two columns differ from upstream on purpose:

- **`#`, the player number, is shown to everyone.** Upstream shows the slot
  number only to an admin or a player holding `playerList` (`:734`). A bzo
  player id is already in every roster message a browser's dev tools can read,
  so hiding it on screen buys nothing and costs the column that makes "kick 3"
  and "watch 3" mean the same thing to everybody.
- **`BZID` is bzo's own, and admin-only.** It has no upstream counterpart. A
  callsign changes between sessions and a BZID does not, so it is what an
  admin needs to act on an account rather than a name. The gate is the
  server's: `getState(forAdmin)` omits the field entirely for everyone else,
  and every roster broadcast goes through `broadcastPlayerRecord`, which sends
  two payloads rather than one. A client that lied about being an admin would
  draw an empty column.

**Width decides what is drawn, and the widths that matter are the panel's.**
`#mainhud` sizes to its content above 900px, so a column widens the panel and
costs the names nothing; below that it is clamped to `35vw` and cannot grow.
So the tiers in `SCOREBOARD_TIER` are 900px and 600px, not the 600px the rest
of the mobile layout uses: `wide` draws everything, `medium` drops the BZID and
the head-to-head tally, and `narrow` drops the record as well, because `Score`
is what the board is sorted by and says the same thing in a third of the width.
The headset panel is `medium`, being a few hundred fixed pixels. A column is
sized to its *label* on a wide board and to its value on a narrow one, which is
why `Kills-Deaths` can be spelled out on one and is `K-D` on the other.

The header shares the rows' font rather than the smaller one the other headings
use. The widths are in `ch`, which is font-relative, so a header set one size
down would reserve narrower tracks than the rows it labels and every number
would sit left of its own heading.

**The team board is still two items**, a name and a score, not a track list --
its name takes the free space and pushes the score to the right edge. Its rows
are drawn from the *radar's* colour table (`Team::radarColor`, `Team.cxx:30`)
for the radar's own reason: the colours are lifted so a team reads against a
dark panel, and this panel is darker still. A base's square on the radar comes
from the same table, so a team's row and its base say the same colour. Each row
names the colour alone -- `Red`, not `Red Team` -- because every row is a team
and the heading says so; upstream names them not at all.

## Team scores

In team mode the server keeps a score per colour team, exactly as bzfs does:

- `bzfs.cxx:3539` -- **only a free-for-all game scores team points for a kill.**
  In `ClassicCTF` a capture is the only thing that moves the team score, which
  is what makes a capture worth crossing the map for; upstream gates the whole
  per-kill block on `gameType == OpenFFA || TeamFFA`. `teamScoreMovesOnKill` in
  the `teams` pair is that gate, asked of `GAME_TYPE`.
- `bzfs.cxx:3540` -- when a kill does score, one win for the killer's team and
  one loss for the victim's; a kill inside a team only loses, two for a team
  mate and one for yourself. Rogues and observers score for nobody, either as
  killer or as victim.
- `bzfs.cxx:2377` -- a team's tally resets when its first player joins an empty
  team. Losing its last player does **not** reset it: `removePlayer` decrements
  the size and sends a team update, leaving wins and losses where they were, so
  a score outlives the team until someone joins it again. A map change restarts
  the process here, which is what resets the rest.
- `ScoreboardRenderer.cxx:341` -- the scoreboard shows `score (wins-losses)
  size` per team, sorted by score, skipping teams with nobody on them. bzo adds
  the team's name to that row; upstream relies on the row's colour alone.

The rule itself is `getTeamScoreDeltasForKill` in the `teams` pair, kept
pure so `scripts/test-teams.mjs` can hold it against upstream's without
a server around it. `MsgTeamUpdate` carries size, wins and losses per team
upstream; bzo sends the same fields as `teamUpdate`, and the same array rides
along in the `init` payload so a joining player starts with the current
standings.

## Audio

`docs/audio.md` is every sample, the name `playSound()` asks for it by, the
BZFlag `SFX_*` code it answers, the event it plays for, and the four upstream
ships that nothing triggers. The manifest in `public/js/audio.js` is the same
mapping in code, with each sound's distance and volume; `render.js` plays
everything through `playSound()` / `playLocalSound()` rather than bespoke
per-sound methods.

All samples are preloaded by `preloadGameplayAudio()` during map entry. **Both
halves of the game ship from this repo, so the files are always present. Do not
add fallbacks for missing audio** -- a failed load is a broken build and should
surface as an error, not a silent degradation.

When adding a feature that upstream has a sound for, take the sound at the same
time: the codes are in `src/bzflag/sound.h`, resolved through `soundFiles[]` in
`src/bzflag/sound.cxx`.

### Voice comes from where the speaker is standing

Upstream has no voice chat, so none of this mirrors anything -- but a voice
that arrives from nowhere is the one sound in the game that does not answer
"where is that", and in a headset it is the odd one out twice over.

A peer is heard through exactly one of two stages, never both:

- **The `<audio>` element**, which is what bzo always had. Every browser that
  can receive the track can play it, unplaced.
- **The graph** -- `source -> gain -> panner -> destination`, built in
  `attachPeerAudioGraph` off the same `AudioContext` the microphone gain and
  the speaking analyser already use.

**The graph only takes over once it is proven.** Routing a WebRTC track into
Web Audio is the part browsers have historically got wrong, and one that hands
back silence would take the whole call with it. `pollSpeaking` already reads
each peer's analyser every 200 ms; the first read above zero -- any energy at
all, not the speaking threshold -- flips `graphProven`, moves the level onto
the gain node and takes the element to zero for good. A browser that cannot
carry the track never proves it and keeps playing the peer on the element,
which is exactly today's behaviour rather than a regression into silence. The
cost is that the first syllable of a peer's first sentence is unplaced.

**The panner goes to `context.destination`, not through the renderer's
`AudioListener`.** That listener's master gain *is* the Game volume, and the
Game volume is the thing voice ducks -- running voice under it would have a
voice duck itself. What still applies is the listener's *pose*: three.js writes
the camera's world transform onto the shared `AudioContext.listener` during the
render, and a raw `PannerNode` is heard relative to that. `panningModel` is
`HRTF`, the same model three.js gives every `PositionalAudio`, because
`equalpower` is a left/right pan and nothing more -- a voice directly behind
would read as one directly ahead, which is the case worth getting right.

**Only Nearby is placed at the speaker's real distance.** `client.js`'s
`updateVoicePlacement` owns the geometry, because it is the half that knows
where the camera ended up this frame and where every tank is; `voice.js` only
ever writes the coordinates it is handed. All and Team reach across the whole
map, so a teammate calling for help from the far corner has to be as loud there
as alongside you: those are placed on the bearing to the speaker at exactly
`VOICE_REF_DISTANCE`, where the inverse model is still unity. One panner
configuration then covers all three channels, and the existing
`voiceChannelUsesDistance` is the switch. A peer with no tank yet is placed at
the listener -- unattenuated and unplaced, rather than silent.

It runs **after** `renderFrame()`, which is the one point in the frame where
three has updated the world matrices and written the listener's pose, so the
ears and every tank agree about where they are.

### Game sound ducks while somebody is talking

`VOICE_DUCK_GAIN` (-6 dB) is a factor on top of the player's Game volume, not a
second setting: `setVoiceDucking` flips it and `_applyGameVolume` multiplies.
Because voice is not under the `AudioListener`, ducking the master gain ducks
the game and nothing else, which is what makes it one call.

It engages at once and releases on a `VOICE_DUCK_HOLD_MS` hold. Speaking is
sampled every 200 ms, so an immediate release would let the game swell back up
in the gaps between words and duck again on the next one.

`client.js` holds the peers being heard as a **set, not a counter**, so a peer
who disconnects mid-sentence cannot leave the game ducked forever -- `voice.js`
reports them as stopped when it tears their graph down, and that removes them.
Ducking asks a narrower question than the speaking indicator does: not "is this
player talking" but "is their voice reaching my ears", so a `/silence`d player
still shows the indicator and ducks nothing, and silencing somebody mid-sentence
lifts the duck they were holding down.

**There is no setting for either.** Per the fewer-options rule, bzo ships the
variant nobody turns off.

## WebXR

- **An immersive session shows no DOM.** Anything the player must read or answer
  while in XR belongs on the `XRMenuRenderer` canvas panel, not in a dialog. The
  Player Options screen doubles as the entry dialog: before the player joins it
  is titled Join Game and carries name, team, and tank.
- **The launch grant has not been observed.** Meta documents an app-icon launch
  as counting for the user activation `requestSession` demands, but a Quest 2
  installed from the browser reports `navigator.userActivation` as
  `false/false` half a second into the launch and refuses the request.
  `public/js/xr-launch.js` runs ahead of `client.js`, on a module graph small
  enough to execute before three finishes loading, asks immediately, and then
  again on window load, focus, page show, visibility change, and the Launch
  Handler; `startXRSession` adopts whichever session results. Read
  `server.log` for the `Launch session:` line, which names the signal and the
  activation state at the time. Do not move that request into the client's own
  startup. When every signal is refused the player enters VR from the button,
  which is the whole fallback: **do not add one that reads a click on the page
  as a request for VR.** The flat window is a legitimate place to be -- chat,
  settings, a name typed on a real keyboard -- and the canvas covers most of it,
  so such a fallback fires on clicks meant for the game.
- **Leaving VR must not close the window.** An app launched from a headset icon
  has little use for the flat window behind the session, but a player asking to
  leave VR is asking for that window, not to quit. Nothing distinguishes the
  headset ending a session from the player ending one, so closing on either quit
  the app out from under Exit VR.
- **Text entry is the headset's system keyboard.** Focusing a DOM text field
  during a session raises it where the runtime offers one (`isSystemKeyboardSupported`,
  Quest Browser 26.1+). `#xrTextInput` exists to receive that focus, because a
  field inside a hidden dialog cannot take it and an off-screen field makes the
  page scroll. The keyboard sends no key events -- only the field's value is
  readable -- and each showing starts a new edit, so the first key replaces the
  whole value. Do not build an in-panel keyboard for a case the runtime covers.
- **Controller input is neutralized whenever `visibilityState` is not
  `visible`.** The system keyboard and the headset's own menus both report
  `visible-blurred`, and a stick left at full deflection behind either would
  drive the tank blind.

## Dev Workflow

- Install dependencies once with `npm install`.
- `npm run dev` starts `server.js` via nodemon, wrapped in a loop that brings it
  back if it exits; `npm start` runs it once, without auto-restart. Ctrl-C stops
  the loop.
- The server watches `public/` and `server.js`, forcing connected clients to
  reload on any `public/` change and restarting itself when `server.js` changes.
  In `maps/` only the map actually being played is watched -- see
  "`nodemon.json` does not watch `maps/`" above.
- Because `npm run dev` is used, edits to watched files usually restart or reload
  the running server automatically. **Do not start duplicate dev servers** unless
  explicitly asked.
- The development server is typically already running in tmux session `0`,
  window `0` (named `bzo`).
- Gameplay logs stream to `server.log`, which is cleared on each server boot.
- **A quoted name in a log line is a player; do not also write "Player".**
  `"Orin" grabbed Shock Wave flag 12`, not `Player "Orin" grabbed ...`. The quotes
  are what identify it, and the word only makes every line longer. `Player 3` with
  a bare number is different and stays -- that is an id or a connection that has
  not given a name yet, where the word is the only thing saying what the number
  counts. This holds wherever a line names two players -- `[Voice] "t5810" (1)`
  reads as a player because of the quotes, and unquoted it reads as a word.
- **A team is in brackets, for the same reason.** `[ROGUE]`, as the join line
  already writes it, so `[CHAT] "t5810"->[ROGUE]:` needs no word "team" in it --
  the bracket is what says which of the two a name is.

## Checks and Tests

Run before proposing a change as done:

```bash
npm run check
```

That runs, in order:

| Command | What it covers |
|---|---|
| `npm run check:server` | `node --check server.js` |
| `npm run lint` | ESLint across server, `public/`, and `scripts/` |
| `npm run check:shared-pairs` | Each `public/<name>.mjs` and `server/<name>.cjs` still agree |
| `npm run check:markdown` | markdownlint (`mdl`) over every `.md` but CHANGELOG.md, under `.mdl-style.rb`; skipped with a warning when `mdl` is not installed |
| `npm run test:volume` | Audio level clamping, curve, formatting, and persistence |
| `npm run test:voice-volume` | Remote playback gain and the microphone gain stage |
| `npm run test:voice-channels` | Which players each channel pairs, both directions |
| `npm run test:input-context` | `InputContextManager` ownership rules |
| `npm run test:teams` | Team normalization, plus client/server parity |
| `npm run test:team-mode` | Server team-mode config and BZW `options` parsing |
| `npm run test:server-name` | Host-derived server name and document title |
| `npm run test:motion` | Tank motion resolution, plus client/server parity |
| `npm run test:shots` | Shot slot limits, plus client/server parity |
| `npm run test:flags` | Flag types and flight math, plus client/server parity |
| `npm run test:collision` | Obstacle geometry, fuzzed for client/server parity |
| `npm run test:capabilities` | WebGL capability detection and feature gating |

CI runs the same checks on pushes and pull requests, in an `ubuntu:26.04`
container, and additionally runs `npm audit --omit=dev --audit-level=high`.

**Node is Ubuntu 26.04's own `nodejs` package**: 22.22.1 today, with npm 9.2.0.
The dev machine, the servers, CI and the Docker image all run it, and none of
them pins a version, so an Ubuntu update moves them together. Do not install
another Node, and do not write code that needs a newer one. Where a test has
to reach for a browser global, `Object.defineProperty` rather than assignment,
since Node already owns some of the names (`globalThis.navigator`).

**`overrides.qs` in `package.json` is deliberate.** express 4.22.2 is the last
4.x and pins `body-parser` to `qs ~6.15.1`, which two moderate advisories cover
and which no 4.x release fixes; express 5 is the only upstream path and is a
breaking change. The override lifts qs to 6.16.0 inside express's tree, which is
a semver-minor bump. Drop it when express 4 ships a body-parser that allows
6.16, and re-run `npm audit`.

**`npm audit`'s high `braces` findings are known and dev-only** (#175).
GHSA-vfj7-8cjw-p6xm (stack exhaustion on deeply nested brace patterns)
covers every `braces` release, 3.0.3 included, and reaches bzo only through
dev tools: `nodemon` -> `chokidar` 3 and `lint-staged` -> `micromatch`.
`npm audit --omit=dev`, which CI and the release run, finds nothing, and the
Docker image installs with `--omit=dev`. The patterns those tools expand are
our own config, not player input. Do not run `npm audit fix --force`: it
answers this by downgrading nodemon to 1.14.10. lint-staged 17 drops
`micromatch` but needs Node 22.22.1, outside the pins above; nodemon 3.1.14
is the latest and still on `chokidar` 3. Revisit when `braces` ships a fix
or nodemon moves to `chokidar` 4+, and re-run `npm audit`.

There is no automated browser or gameplay test. Manual play sessions remain the
regression check for rendering, prediction, and XR. Use
`docs/webxr-validation.md` for XR changes.

### Test against the running server

**A dev server is already running on port 5154. Use it.** Do not start a private
instance on another port to keep a test tidy. The point of the shared one is that
the user, a phone, and a headset are watching the same game: a scripted client
that joins it can be *seen*, which is most of the value of running it at all. A
private instance proves the code compiles and nothing more.

Test players appearing briefly on the scoreboard are expected and are not a
reason to move off it. Name them so they are obviously yours, and disconnect them
when the check is done. `scripts/headless-client.mjs` is the scripted client that
does this; see **Testing** below.

**To put a test player somewhere specific, use `/mv`, not `testSpawn`.** `/mv`
is typed on the chat line and moves the tank at once, with no restart -- see
**Server commands** for its coordinates and facings. It is OPERATOR, and a
loopback connection is an admin through `localAdmin` (on in the dev server's
`server.json`), so a scripted client on the dev machine can always use it.

**Do not edit `server.json` to add a `testSpawn` for a test.** nodemon watches
`server.json`, so writing it restarts the server: every client reloads and the
game in progress, `server.log` with it, is gone. `testSpawn` stays in
`server.js` for an operator who wants a fixed spawn, but it is not a test tool.

**The `z` you give is a hint, not the answer.** `/mv` resolves it with
`dropSpawnPosition`, upstream's `DropGeometry::dropPlayer`: a clear point is
honoured, a point *inside* a building climbs to the lowest flat top it fits on,
and a point given without a `z` starts from the ground. Watch for the roof you
land on being under something: on `fountains.bzw` the origin drops onto the box
whose shock wave is mounted on that very roof.

Do not
instead fake movement packets to walk a test player into place -- a live player's
moves are validated, so the server will reject the jump and correct it, and the
test then measures the anticheat rather than whatever it was written for. A test
that appears to pass because a random spawn happened to land nearby is worse than
one that fails.

An observer is the exception, and often the easier probe: its heartbeat is
unvalidated by design, so a scripted observer can be flown anywhere without a
`/mv` at all. Where a test needs a *tank* at a known spot relative to
something, it is usually simpler to read the tank's spawn out of the join
response and fly the observer to it.

`server.js` watches itself, `server/`, `public/`, `server.json` and the loaded
map, and restarts or reloads clients on a change -- so it is already serving the
working tree, and any of those edits interrupts whoever is playing.

### Record a replay before changing code

**When asked to review or investigate behaviour, save a recording first.** A
code change restarts the server, and a restart clears `server.log` and the
recording buffer, so whatever showed the behaviour is gone the moment the first
edit lands. Save it before touching anything:

```
/record save <topic>-<yyyymmdd> [seconds]
```

typed on the chat line by an admin -- a loopback probe is one -- writes the
buffer, or its last `seconds`, to `replays/<name>.rec`. Copy the `server.log`
lines that matter out with `grep` at the same time. A recording can then be
watched at `?replay=<name>` or read by `scripts/test-bzfs-replay.mjs` after any
number of restarts. See **Recording bzo's own games** in
[docs/replay.md](docs/replay.md).

## Committing

**Do not `git commit` or `git push` unless explicitly asked.** Make the changes,
run `npm run check`, and stop, leaving the working tree for the user to review
and play-test. Say plainly that the work is uncommitted.

The one standing exception is an explicit release request, below -- that is
itself an instruction to commit, tag, and push.

## Release Process

**The steps live in the README, under "Release process", and that is the only
copy.** Follow them there rather than repeating them here: this file and the
README both held the sequence once, they drifted, and the release that followed
the stale copy shipped a client reporting the previous version.

What is here is only what a maintainer reading the README does not need:

- **A release request is an instruction to commit, tag and push.** When the user
  says "release now" or "do/make a release", execute the README's steps end to
  end unless they explicitly ask for a dry run, prepare-only, or no-commit. This
  is the one standing exception to **Committing** above.
- **Do not wait for the release workflow to finish.** Pushing the tag completes
  the task; the result arrives by email. Stop at a concise confirmation of
  outcomes once the tag is pushed, and do not append optional follow-up
  suggestions.
- **The work itself gets its own commit before the release commit**, described
  the same way the README asks the release commit to be described.

## Debugging Tips

- **Client-side logging to server**: send debug messages from the client with
  `ws.send(JSON.stringify({ type: 'debug', message: 'your debug info' }))` and
  they appear in `server.log`. This is especially useful on headsets like Quest 2
  where browser console access is limited.
- **Check `server.log` with `grep` or `rg` for the lines you need**, not by
  opening it in a file-reading tool. Opening it makes some agent tools track
  the file and attach every later change to the conversation, which on a busy
  server floods the chat. Grep narrowly -- a player's name, a log tag like
  `[BZFLAG]` -- and pipe through `tail` to keep only recent hits; `wc -l`
  watches it grow.
- `server.log` is the primary runtime output surface during development. Check
  it whenever runtime diagnostics are needed. Do not ask the user to re-open
  it.

## Testing

Things to reach for, in the order they cost:

- **`npx eslint`** over what you changed, and `node --check server.js`. The
  pre-commit hook runs eslint with `--max-warnings=0` over staged JS, so a commit
  will refuse work that does not pass anyway.
- **`npm run check:boot`** after touching anything `server.js` runs at module
  level -- `--check` parses without running, and the first thing that actually
  runs the file is nodemon, on the live server.
- **`node scripts/headless-client.mjs`**, which joins the running server in a
  headless Chrome and reports every console error and uncaught exception. Chrome
  is installed and speaks CDP over a WebSocket, and `ws` is already a dependency,
  so there is no browser automation library to add and nothing to install. Give
  it `--shot /tmp/x.png` for a screenshot to look at, or `--eval '<expression>'`
  to read something out of the page:

  ```
  node scripts/headless-client.mjs --shot /tmp/bzo.png
  node scripts/headless-client.mjs --eval 'document.getElementById("playerName").textContent'
  node scripts/headless-client.mjs --team red
  ```

  `--team` joins as that team rather than taking whatever Automatic hands out,
  for a test that has to look like one.

  It renders through SwiftShader, so it answers **does this draw without
  throwing, and what does it look like** and never **how fast is this**: a
  software rasteriser reports single-digit fps on a frame a GPU spends two
  milliseconds on.

  It defaults to `http://localhost:5154`, which is the running dev server, and
  joins it as a real player named `headless` -- see **Test against the running
  server** above, which is the rule it follows: do not point it at a private
  instance started to keep a test tidy, and let it disconnect when it is done.
  Use `/mv` to put it somewhere specific.

  A probe has admin, so **give it the flag the test needs rather than driving
  to one**: `/flag give <probe name> <FlagAbbr>` typed into the chat line puts
  that flag in its hands at once and resets whatever it was holding. See
  **Testing a flag with `maps/bzo.bzw`** below for the whole set.

- **`node scripts/crowd-client.mjs`**, which fills the server with parked tanks
  to look at. It joins over the wire and runs no browser, so it answers **what
  does a change look like across every team at once** and **what does the server
  do with a roster this size** -- the two questions one headless Chrome cannot
  answer, because a second one costs another GL context and about 1.6GB, and a
  dozen will take the machine down before they tell you anything.

  ```
  node scripts/crowd-client.mjs --teams red,green,blue,purple,rogue --each 3
  node scripts/crowd-client.mjs --spin 1 --rate 3
  node scripts/crowd-client.mjs --url wss://bz.rikers.org/
  ```

  It parks one team per row with `/mv`, which is OPERATOR and which a loopback
  connection gets from `localAdmin`. It reconnects after a close, because the
  dev server reloads on every save and a fleet that had to be restarted by hand
  each time would not survive an afternoon. It follows the server on anything
  that moves a tank without asking -- a spawn, a respawn, an operator's `/mv` --
  since a tank that kept reporting where it used to be would drag itself back
  there and read as one that teleports.

  `--spin` is what makes it a load test rather than a row of ornaments. A tank
  holding still sends almost nothing: `client.js` puts a packet on the wire when
  a speed crosses `VELOCITY_THRESHOLD`, and otherwise once per
  `MAX_UPDATE_INTERVAL`, so a parked fleet is a fleet of idle sockets. Spinning
  changes a speed a few times a second, which is what a player working the keys
  does -- `--rate` sets how many, and the tanks turn on the spot rather than
  drive so that they never disagree with the server about where they are.

  What it does **not** exercise is a renderer, a collision or a shot. It is
  packet validation, the roster and the broadcast fan-out; reach for
  `headless-client.mjs` for anything a client has to draw.

  Point `--url` at `wss://bz.rikers.org/` to go through the reverse proxy
  rather than straight at the port, which is the route real players take --
  see **Behind a reverse proxy** in
  [docs/installation.md](docs/installation.md). The server costs the same
  either way; what the proxy adds is a TLS handshake on connect and its own
  CPU, neither of which shows up on a run against `localhost`.

### Testing a flag with `maps/bzo.bzw`

**`/flag give <player> <FlagAbbr>` is the first thing to reach for.** It hands
the flag over wherever the tank is, so a test that only needs a tank carrying
`OO` needs no zone, no drive and no wait. `/flag take <player>` puts it back,
and `/flag drop [player]` leaves it on the ground the tank is standing on.

**The map's zones are what the rest of this rests on.** It puts three of every
flag in its own one-unit zone at a known coordinate, so a flag can be picked up
on purpose rather than waited for -- and `/flag give` finds its slot by type,
so those zones are also what makes giving one work here at all. A `zoneflag`
slot is pinned to its type -- upstream's `setRequiredFlag`, and `addFlag` never
draws from the pool for one -- so it always comes back as the flag its zone
declared and repeated runs cannot exhaust it, whatever `_maxFlagGrabs` is set
to.

**`/mv` to the zone.** `/mv` moves a tank anywhere from the chat line, so a
probe can put itself on a zone, pick the flag up, and go somewhere else to use
it -- all inside one `--eval`, with no restart, nothing written to `server.json`
and nobody else's spawn touched. The zone coordinates are the `.bzw`'s own.
Do not use `testSpawn` for this: writing `server.json` restarts the server (see
**Test against the running server**).

**`/flag give` is the short way to a flag.** `/flag give <player> <FlagAbbr>`
hands one straight to a tank -- no zone, no drive, no waiting on the flight --
and it resets whatever that tank was already carrying, so it is also how you
swap. It finds a slot *holding* that type, which on this map is every zone
flag, and a slot that `/flag up` emptied still counts. `/flag take <player>`
is the other direction: the flag goes back to a spawn point.

**`/flag drop [player]` is the third one, and is not `take`.** `drop` throws
the flag on the ground where the tank is standing, which is what you want when
the tank is parked on the zone it should pick from: a tank already holding the
wrong flag will not take the one it is standing on. A sticky flag is zapped
rather than dropped, which is what dying with it does, so the command cannot be
used to plant a bad flag on somebody.

**A probe has admin, so all of this is available from the chat line.** This is
`localAdmin` in `server.json` (`isLocalAdminRequest` in `server/sessions.cjs`):
a connection from loopback with no `X-Forwarded-For` header -- or, through a
proxy the startup probe trusts, from an `adminWhitelist` address -- is trusted
as an operator without signing in, specifically so a headless probe or a raw
WebSocket script can drive admin-only commands and the Operator panel. It is
off by default and must stay off on a real deployment (see the comment beside
`LOCAL_ADMIN` in `server.js`) -- it is on for this dev server. Reach for the
second half whether or not you meant to pick anything up. `bzo.bzw`'s flags sit
on the four compass arms around the centre -- bad at radius 25, good at radius
50, each arm only as wide as its own group -- and a probe crossing an arm
collects one by accident. That is not a cosmetic problem: `O` Obesity and `T`
Tiny resize the tank box, so every collision height a run measures comes out
wrong, and `BY` Bouncy jumps the tank on its own, which reads exactly like a
motion bug you did not write. Two runs in this repo's history were thrown away
to each of those. Drop first, then measure -- and `x = 45` (any `y`) is the
lane that misses every arm and every corner test alike, since it is neither of
the two `x` values (`25`, `50`) an east/west arm sits at nor within reach of a
north/south arm's own `x` extent (`+/-20` bad, `+/-30` good).

```
say('/mv 40,-25,0');   // x,y,z -- and `/mv 40,-25` is x,y on the ground
say('/mv 61,-80,12,e');  // x,y,z,facing
```

Three things about it that cost a probe time to rediscover:

- **The coordinates are the `.bzw`'s.** A zone at `position 40 -25 0` in the
  map is `/mv 40,-25,0`. Two arguments are `x,y`; three are `x,y,z`; four add
  the facing.
- **It will not put a tank inside an obstacle.** The landing resolution lifts it
  to the surface above, which is the whole point of the command -- so to get a
  phasing tank *inside* a wall, move it onto the roof and let it sink through.
- **The flag on a zone is not guaranteed to be there yet.** Read the flag back
  (`#playerName` ends in `/OO`) and poll rather than trusting the pickup. Real
  players take flags, and `/flag reset` leaves a gap: it does put a required
  flag back in its own zone -- `resetFlag` picks the position from
  `findFlagSpawnPosition` and re-adds it, because "required flags mustn't just
  disappear" -- but `addFlag` gives it a *flight*, so for a second or two it is
  in the air above the zone and a tank standing there has nothing to grab.
  `/flag up` never fills it back in at all: a required flag stays gone until a
  reset, which is the point of the command. So sit on the zone and poll the
  label instead of moving away and back -- or skip the zone entirely and
  `/flag give` the probe what it needs. `/flag show` reports every flag's real
  position and type, but its output overflows the chat history on a map
  carrying this many flags.

**Drive by the input module, not by events.** Synthetic `KeyboardEvent`s
dispatched from `--eval` do **not** reach the game -- dispatch the fire key and
no shot is fired. Import the live module instead:

```
node scripts/headless-client.mjs --name probe --seconds 4 --eval '(async () => {
  const input = await import("/js/input.js");
  input.setGameplayKeyState("KeyW", true);
  await new Promise(r => setTimeout(r, 4000));
  input.setGameplayKeyState("KeyW", false);
})()'
```

ES modules are cached, so that is the same instance `client.js` is reading, and
everything downstream of the key is the real code path.

**Chat needs a focus event raised by hand.** `/mv` and `/flag` are typed, so a
probe has to send chat, and two things stop the obvious code working. A headless
window is never focused, so `chatInput.focus()` raises no `focus` event and the
client never enters chat entry; and the Send button sends on `mousedown`, so
`click()` alone only toggles focus. Both together:

```
const say = (text) => {
  const input = document.getElementById('chatInput');
  input.dispatchEvent(new FocusEvent('focus'));
  input.value = text;
  document.getElementById('sendBtn')
    .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
};
```

The HUD keys are a plain `keydown` listener rather than gameplay input, so those
*do* answer a synthetic event on `document` -- `Minus` and `Equal` step the radar
range, which is how a probe puts something outside the panel to see it pinned to
the border.

**Measure from the server, not from the page.** Join a second raw `ws` client as
an observer and read the `pm` broadcasts: they carry `x`, `z`, `fs` and `rs` for
every other player, which is what the server actually believes about the probe.
Nothing inside the probe's own page has to be reachable, and the number under
test is the one the server acted on. Joining is one message --
`{ type: 'joinGame', name, team: 'observer', tankModel: 'bzflag' }` -- and
`queryPlayers` gets the id-to-name map.

**Three things that will waste a run:**

- **Do not spawn inside geometry.** A wedged tank sends no move packets at all
  and the run looks like the client is broken. On this map the south-west
  platform box covers bzo `x` -105..-85, `z` 85..105.
- **A probe with no flag grabs the first zone it drives through**, which is how a
  baseline run ends up carrying Super Bullet. A probe that already has one never
  grabs another (`if (getMyFlag()) return;`), so only the baseline needs a route
  that misses everything -- `x = 45` again, from the flag section above.
- **Chrome takes the better part of a minute** to launch, load and join before
  `--eval` runs at all, so an observer window measured in seconds will close
  before the probe exists.

**For anything about frame cost, read `renderer.stats` in `server.log`** rather
than measuring here. Every client logs one ten seconds into a map, with the
`draws` breakdown, the frame phases and what the machine is. That is a real GPU
on a real client, which is the only place the question can be answered -- and it
is how a change like "the bases are one mesh now" is confirmed, by watching
`base:24` become `base:2` on somebody else's machine.

## Server Architecture (`server.js`)

- A single Express app serves static assets and hosts a `ws` WebSocket server
  that drives gameplay.
- The game loop (`setInterval(gameLoop, 16)`) updates projectile travel and
  collision checks. The server only *verifies* player `move` messages and never
  originates `playerMoved` messages itself; movement updates are broadcast only
  in response to client `move` messages.
- Player lifecycle: connection emits `init`, `newPlayer`, and `playerJoined`;
  `joinGame`, `move`, `shoot`, `pause`, and `chat` are validated server-side
  before broadcasting.
- Movement and shot validation rely on `GAME_CONFIG` thresholds and obstacle
  collision helpers. Keep new mechanics in sync with these checks.
- Map loading reads `server.json` to choose between procedural obstacles and
  `.bzw` files parsed by `parseBZWMap`. Add maps to `maps/` and update the config
  or use the operator panel to switch. `docs/bzw.md` documents what the import
  reads and what it drops.
- Admin/operator overlay messages share the WebSocket channel; reuse that pattern
  for additional operator tools.
- `forceClientReload()` broadcasts a `reload` message and closes sockets. It is
  exposed globally and triggered on `SIGUSR1` or watched file changes.

## Client Architecture (`public/`)

- `client.js` owns scene setup, Three.js assets, WebSocket handling, HUD
  orchestration, and per-frame prediction. Any protocol change must be reflected
  in its `handleServerMessage` switch.
- Input is centralized in `input.js`, which exports `setupInputHandlers`,
  `virtualInput`, and `keys` for desktop, mobile, gamepad, and XR controls.
- HUD helpers live in `hud.js`; extend those utilities rather than duplicating UI
  logic in `client.js`.
- Audio buffers are generated procedurally in `audio.js` for shooting,
  explosions, jumping, and landing.
- `styles.css` and `index.html` define HUD layout, mobile overlays, and the
  import map.
- The client connects back to the host that served it (`ws://<host>`, or
  `wss://` when the page is HTTPS). Never hardcode URLs, so the same build runs
  locally and in production.

## Configuration & Data

- Runtime settings (name, MOTD, default map, team mode, voice ICE servers) live
  in `server.json`; `example-server.json` documents the expected shape.

### The world carries the gameplay

`server.json` is gitignored; `example-server.json` is the tracked template copied
to it on first start. The two answer different questions, and the dev server's
`server.json` answers its one by holding **bzfs's own defaults** for every
gameplay switch a map can set: no jumping, no ricochet, one shot slot, no
superflags, and a bad flag shed only by dying. Those are `CmdLineOptions`'s
constructor values -- `maxShots(1)`, `numExtraFlags(0)`, `shakeWins(0)`,
`shakeTimeout(0)`, `gameOptions(0)` -- so reading that config tells you nothing
about how a given world plays, which is the point: it cannot, because the world
decides.

What makes the dev server worth playing lives in the world instead, where a bzfs
mapper would put it. `maps/hix.bzw` carries `-j`, `+r`, `-ms 5`, `-s 200`,
`-st 50`, `-sw 2` and `-sa`, each with a comment saying what it does, and that is
the file to edit to change how the dev server plays. Switching maps switches the
rules with them.

`example-server.json` is deliberately *not* aligned that way. A first start has
whatever map it names and nothing else, so it keeps bzo's two documented
deviations -- jumping on, 16 superflag slots -- and a fresh install is playable
without editing a map first.

Raising `WG`'s flap count to test it is `/set _wingsJumpCount <n>`, or a
`-set` line in the map or server.json's `bzdb` block.

- `SERVER_CONFIG_PATH` overrides the config path; `MAPS_PATH` overrides the
  writable runtime maps directory, and `REPLAYS_PATH` the replays one.
- Obstacles are generated and resolved server-side and sent in the `init`
  payload. The client recreates meshes from that data, so keep the schema stable
  when extending obstacle properties.
- **Map scale**: `maps/*.bzw` use standard BZFlag coordinates at 1:1 scale. Box
  `x`/`y` in BZW are half-extents, which the parser multiplies by 2 to get full
  width and depth. 1 bzo unit = 1 BZFlag unit. `docs/bzw.md` has the whole
  conversion table and the keyword list.
- **Obstacle passability**: `drivethrough`, `shootthrough`, `passable` and
  `ricochet` are read per obstacle as upstream's `WorldFileObstacle::read` takes
  them, and honoured in `checkCollision`, `findShotObstacle`,
  `findShotSegmentImpact` and `traceShotStep`. The world border is built out of
  the first two rather than out of a special case: see `getWorldBorderColliders`.

## Conventions & Testing

- When adding network messages, document them in both the server switch
  statements and the client handlers, and update debug HUD counters if needed.
- The controls are written in two places: `docs/help/controls.md`, which is
  also `/help` and the in-game help panel, and `XR_HELP_ITEMS` in
  `public/js/client.js`, the headset's cheat sheet. When changing a control,
  update both. The help pages are `docs/help/*.md`, served by
  `server/help-docs.cjs`; docs/i18n-plan.md is how they are translated.

## Persistent Project Decisions

- Operator controls are part of the single-page app and stay in-game. Do not
  reintroduce a separate `/admin` page for operator tools, because navigating
  away from the SPA drops active game state and the WebSocket connection.
- **Operator controls are gated on being an admin, and an admin is a player who
  typed a name.** See "Admins and the admin channel" below. It is a courtesy
  gate and not a security one; what makes it safe enough is that every
  privileged message is refused on the server, so a modified client that draws
  itself the Operator panel still cannot change the map. A real login may come
  later; `isAdmin` in `server.js` is the one function it would replace.
- The client should ALWAYS send valid data.
- The server checks are ONLY in place to detect modified clients.
- With unmodified client code, the server should never have to correct client
  actions.
- Project distribution is public by default: source code (AGPL), Docker images,
  release downloads/artifacts, and install endpoints stay publicly accessible
  unless the user explicitly requests a temporary exception.
- Deferred XR hand-control options are tracked in `docs/webxr-validation.md`
  under `Deferred TODO: Hand Controls`. Do not change current physical controller
  mappings unless cross-device compatibility requires it.

---

# Player Join / Entry / Scoreboard Flow

1. **Player connects to server**
   - Server adds them to the player list, but they have not yet joined (not
     spawned).
   - Server includes them in the `init` message to all clients with `health = 0`
     and a placeholder position (`x: 0, y: 0, z: 0`).
   - Server broadcasts `playerJoined` with `health = 0` and position (0,0,0).

2. **Client receives `init` or `playerJoined` with `health = 0`**
   - Adds the player to the scoreboard.
   - Creates their tank in the world, but sets `tank.visible = false`.
   - Shows their name and stats in the scoreboard, but no tank in the 3D world.

3. **Player sends `joinGame` (with their name)**
   - Server updates their player object with name, position, and `health > 0`.
   - Server broadcasts a new `playerJoined` for that player with `health > 0` and
     their spawn position.

4. **Client receives `playerJoined` with `health > 0`**
   - Updates the tank: `tank.visible = true`, updates position, name, and stats.
   - Scoreboard is already correct, but update if needed.

5. **Player leaves before joining**
   - Server sends `playerLeft` to all clients.
   - Client removes them from the scoreboard and world.

| Event | Scoreboard | Tank in World | Tank Visible | Notes |
|---|---|---|---|---|
| Connect (not joined) | Yes | Yes | No | `health = 0` |
| JoinGame | Yes | Yes | Yes | `health > 0`, set position |
| Leave (not joined) | No | No | N/A | Remove from all |

Notes:

- All connected players are always visible in the scoreboard, even if not joined.
- Tanks for unjoined players exist in the scene but are invisible.
- No need to remove and re-add tanks or scoreboard entries — just update
  visibility and state.

**This flow is project memory and should be followed for all future
join/entry/scoreboard logic.**

---

# World Coordinate System

Upstream's, as `.bzw` and bzfs are, everywhere: the data, the wire, the
simulation and the renderer.

- **+X = East**, **+Y = North**, **+Z = Up**
- A heading is an **azimuth**, radians counter-clockwise from +X: 0 east,
  pi/2 north, pi west. Forward is `(cos a, sin a)`, and a positive turn is
  left.
- An obstacle is placed by `pos` `[x, y, z]`, `size` `[halfWidth,
  halfBreadth, height]` and `angle`, as upstream's `Obstacle`.

three.js's own world is +Y up, as WebXR defines it, so the renderer draws
everything in `worldFrame`, a child of `worldGroup` turned a quarter about X;
XR moves and turns `worldGroup`. The camera is the one thing placed in
three.js's world (`_toThree`). A tank model is turned as it loads to face +X
on +Z, so a tank's `rotation.z` is its azimuth, and a shape three.js builds
along +Y is stood on z as it is built (`standUpGeometry`).

---

# Movement Direction Vector (`sd`)

**Status: IMPLEMENTED.**

## Problem

When sliding along obstacles or boundaries, the player's actual movement
direction differs from their heading, but no packet is sent because `fs` and
`rs` do not change. That gives the server a stale position (incorrect hit
detection) and makes other clients extrapolate in the wrong direction (ghosting
through obstacles). It is most noticeable when sliding along walls or jumping
diagonally into obstacles.

## Solution

An optional `sd` (slide azimuth) field on a move, sent when the actual movement
direction differs from the expected one: the heading `a` on the ground, or the
azimuth a jump left with in the air.

```javascript
// Normal movement (no slide):
{ type: 'm', x, y, z, a, fs, rs, vv }

// Sliding movement:
{ type: 'm', x, y, z, a, fs, rs, vv, sd: actualAzimuth }
```

The server uses `sd` for extrapolation instead of `a`, stores it as
`player.slideAzimuth`, and relays it in `pm`. Both predict along it
(`deadReckon`, below).

---

# Dead reckoning and the physics driver (`pd`)

**Status: IMPLEMENTED.**

`public/js/dead-reckoning.mjs`'s `deadReckon` is upstream's
`Player::getDeadReckoning`: where a tank is some time after the move it last
sent. It is the one prediction there is -- the server's drift check
(`getExtrapolatedPosition`) and a client drawing another tank both call it --
so the two cannot disagree.

On a physics driver, a move states the tank's **own** motion: `fs`, `rs` and
`sd` with the driver's push and spin taken out (`stepDrive`, as upstream's
`calcRelativeMotion`), and `pd`, the driver's upstream index, naming the
driver to add back. A move goes out the frame the tank steps onto another
driver, as upstream's `isDeadReckoningWrong` sends one, and whenever the
tank strays `_positionTolerance` from where its last move predicts
(`sentMoveStrayed`), clients and bots alike. A client looks the
driver up in the world's `physicsDrivers`. The server takes the named driver
only where one of the surfaces under the tank's footprint has it -- at a seam
two drivers' surfaces overlap -- and its own finding otherwise, since a driver
it took on the client's word alone would explain away any drift. A move that
names none is predicted on none: where a driver's face overlaps a plain one
the tank may rest on the plain one, and a carried tank that names none only
drifts. A client
predicts a tank a driver carries for as long as it would a moving one, even
when its own speeds are zero.

Upstream's update carries the whole velocity and turn, the driver's in them,
with `OnDriver` and the driver's index. Wherever bzo meets one -- a BZFlag
client's (`moveFromBzfs`, `NativeTranslator.playerUpdate`) or a proxied
bzfs's (`proxyMove`, `proxyOutboundMotion`) -- `relativeMotion` takes the
driver out on the way in and `absoluteMotion` puts it back on the way out.

A mesh's driver is the one any face under the tank's footprint names
(`resolvePhysicsDriverAt`), as upstream takes the driver of the face the tank
rests on (`LocalPlayer.cxx:777`): a tank whose centre is past a belt's edge
still rides it.

**Two upstream bugs on a turntable, not compensated for here.** A BZFlag
client watching any tank on an `angular` driver shows its treads running, and
its own tank's treads creep:

- `LocalPlayer::doUpdateMotion` adds the turntable's carry for the position
  the frame started at (`oldPosition`) but reports the position it ended at,
  so taking the carry out again (`calcRelativeMotion`) leaves about a unit a
  second the tank never drove. bzo passes that on as it is.
- `Player::getDeadReckoning` adds the carry for the position before it turns
  the tank round the centre, then `setRelativeMotion` measures at the
  position after, so a remote tank's own speed grows until its next update.

Both are one line each upstream: add and take out the carry at the same
position. A bzo tank on a turntable reports none of its own motion.

---

# WebXR

See `docs/webxr-validation.md` for the manual validation checklist and
`docs/settings-dialog-plan.md` for the dialog/menu architecture and what is
left of it.

## Modules

`webxr.js` owns XR session and controller management:

- `initXR()` — detects support via `navigator.xr.isSessionSupported('immersive-vr')`
- `toggleXRSession(renderer, animationCallback)` — creates/ends the session
- `updateXRControllerInput()` — reads gamepad data from input sources each frame
- `getXRControllerInput()` — returns thumbstick/trigger/button state
- `xrState` — enabled flag, head pose, controller map

Integration points:

- **`render.js`** — renderer created with `xrCompatible: true` and
  `renderer.xr.enabled = true`; `getRenderer()` exposes it; `updateCamera()`
  handles XR first-person positioning.
- **`input.js`** — `updateVirtualInputFromXR()` maps controller input into
  `virtualInput`, gated by the active input context.
- **`client.js`** — calls `initXR()` on `DOMContentLoaded`,
  `updateXRControllerInput()` each frame before input handling, and drives the XR
  settings menu screens.

## Controller mapping

`docs/help/controls.md` is the one description of the XR controllers'
mapping, as of every other input. Tank rotation is independent of head
direction; Three.js positions the camera for stereo rendering and head tracking
automatically.

## Future work

Phases 1 and 2 (head tracking, joystick input, trigger firing) are implemented.
Remaining, none of which are current priorities:

- Hand tracking. Tracked in detail under `Deferred TODO: Hand Controls` in
  `docs/webxr-validation.md`.
- Controller haptic feedback.
- Voice commands in XR.

## XR coordinate system mapping

**Problem:** in XR mode Three.js ignores manual camera positioning and uses the
XR reference frame, whose origin is the tracked head position. Game objects
positioned relative to the tank become unreachable.

**Solution:** a `worldGroup` (Three.js `Group`) contains all game content.

1. `renderManager.worldGroup` is a group in the scene holding all game objects.
2. Add tanks to `renderManager.getWorldGroup()` rather than to the scene.
3. `updateCamera()` checks `xrState.enabled`. In XR it translates `worldGroup` to
   `(-tankX, -tankY + eyeHeight, -tankZ)`, effectively placing the tank at the XR
   origin. Otherwise `worldGroup` stays at (0,0,0) and the camera moves normally.
4. Result: the same world appears the same from the player's perspective in both
   VR and desktop.
