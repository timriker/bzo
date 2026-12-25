# Home

Home is the whole screen a player starts on and comes back to: Escape in a
room and the player's name on the HUD open it. The plan for the
rest is [ui-plan.md](ui-plan.md).

## What is on it

- **Top bar:** on the left the player's callsign, marked as the scoreboard
  marks it (@ admin, + signed in, - registered at bzflag.org and not signed
  in), with the motto under it and ✎. It opens the **Player** panel: name,
  motto, where the player stands with bzflag.org, and Sign in or out. On the
  right: sound (a tap mutes, a half-second hold opens the audio settings),
  full screen, ? Help, ⚙ Settings, and close. The Help link at the foot
  opens the same panel, and /help only in a new tab.
- **The world:** a round plaza under a sky, paved and walled with the
  stone hix uses (images.bzflag.org), with lamp posts, crates
  and trees, drawn behind the whole screen; the sun casts the tank's shadow.
  Across the back stands a stone wall with bzo's title banner on it, the
  same one the race maps hang over their start. The banner spans the stage:
  the whole width of a phone or tablet held upright, just under the top bar,
  and the stage's column on a wide screen.
- **The camera** frames the platform in the stage's place in the layout and
  stands back only as far as the stage needs, so the tank fills it; the
  barrel may reach past the edges, and a drag turns it back. Upright, the
  top of the stage is the banner's and the tank stands under it.
- **The stage:** the tank turns once every 24 seconds on a stationary platform
  with a rim in the team's colour. Its treads move in opposite directions to
  match the turn. Drag it to turn it; the arrows below change the model. A
  waving flag in the selected team's colour hangs from the model's flag mount.
- **The card** floating over the world:
  - **The team**, one row stepped with its arrows, in the team's colour
    (Automatic a wheel of them); the tank and its platform take the colour.
  - **The skin**, stepped the same way; greyed for a tank that wears its own
    paint (its OBJ names a texture), which no skin reaches.
  - **The room** Play goes to, with its map's overview picture. It opens the
    Rooms panel: every room open here and every server this one proxies, as
    tiles of their pictures, each under its name with its address (a proxied
    server, its listed title), mode and players out of the most it takes.
    **Create a room** lists every map, searchable; more load as the list
    scrolls. Choosing one shows its options: mode,
    teams, superflags, jumping, ricochet, team kills, shots, time limit,
    score to win and bots, each a stepper that starts at the map's own
    setting, with the room's name ([rooms.md](rooms.md#ids)) shown as it
    changes. Create stages the room, which Play opens or joins. Teams and
    team kills leave the list for free for all and rabbit chase; bots go
    up to `rooms.maxBots`. **Practice** lists every map here, to play
    offline against bots; with no server it is the whole panel, on the
    maps kept ([practice.md](practice.md#offline)). **Other servers** lists
    the other bzo servers the list server knows, less this one's own rooms;
    choosing one opens it, carrying the name, motto, tank, skin and team in
    the address's hash, which the page there takes and drops.
- **Play**, the one orange button, joins the room selected: the one the
  player is in, so Escape then Enter goes straight back.

The tank pauses behind Home as it does behind any menu: the five-second
countdown, then paused in its room.

## Layout

- **Wide:** the stage fills the left, the form and Play down the right.
- **Wide and short** (a phone on its side): the same, with the form
  scrolling in its own column and compact rows.
- **Narrow or upright** (a phone, a tablet in portrait): the stage on top,
  the form under it at a phone's width, and Play held at the foot of the
  screen while the form scrolls. On a short phone the stage is smaller and
  the banner gives up some of it, so the room card clears Play.

## The other dialogs

Settings (⚙) lists its rows under headings -- Controls, View, Play,
Graphics, Server and Debug, with Install and VR Mode above them -- and leaves
out Player Options, Help, Audio and Fullscreen, which are Home's own
buttons. A heading whose rows are all hidden goes with them. The XR menu
and a gamepad keep the whole list, in its own order
(`public/js/settings.js`).

Settings, Help, Audio, Operator and the server list (View) wear the same
palette as Home's own panels: a cream card over the dimmed world, white
rounded rows and fields, round × buttons, pill buttons and ink text. Help's
page tabs are pills, the open one green; its keys are drawn as keycaps.

The XR menu panel draws the same look on its canvas
(`public/js/xr-menu.js`): cream, white pill rows, the selected one green
with white text, On and Off in green and red, Exit VR in orange, in
Nunito. Its cream is a shade darker than the screen's, as a light panel is
bright in a headset against a night map.

The colours, radius and font are the `--ui-*` variables in
`public/styles.css`. The font is Nunito (OFL), bundled from
`@fontsource-variable/nunito` and served at `/vendor/nunito/`: one file per
script, fetched only when a page shows that script, and the Latin ones
precached for the installed app. Japanese, Chinese, Korean and Thai use the
device's own font. The title banner is lettered in it too
(`scripts/gen-title.sh`), and the address and version the page stamps on
the banner are drawn in it.
