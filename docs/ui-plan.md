# UI plan

A lighter, friendlier look for the client on desktop and phone: bright and
playful rather than a console. How the dialogs work and take input stays as
[settings-dialog-plan.md](settings-dialog-plan.md) describes; this plan is
about how they look.

## Direction

- Light: a bright green backdrop, after the app icon, and cream cards in
  place of green on black.
- One obvious action per screen, larger than everything else.
- The tank as the hero of the entry screen, standing on a turntable.
- Rounded shapes and chunky buttons that look pressable.
- The same layout on every screen size: the tank above the form on a phone
  held upright, beside it on a wide screen.
- Our own look: our name, colours and shapes. Nothing copied from another
  game.

## Style variables

`--ui-*` in `:root` (`public/styles.css`): background, card, ink, muted text,
primary and secondary accents, radius, shadow and the rounded font stack.
New and restyled UI reads these rather than hard-coding colours, so the
rest of the HUD can move over a piece at a time.

## Flow

Three screens, in place of one dialog over a running game:

- **Home**, full screen, outside any room: the tank on its turntable, skin
  and model, the room it would join, and three ways in -- **Play** (the
  room selected, which starts as the one the player was last in), **Rooms**
  and **Create**. Everything the Settings menu offers today moves here as
  menus of its own.
- **Rooms**: the open rooms on this server, the BZFlag servers it proxies
  and the other bzo servers, each with its map picture, mode and players.
  bzo rooms join without reconnecting, a proxied server through the proxy,
  and another bzo server by moving the page there. The rest of the BZFlag
  list is not offered: a browser reaches only the servers its bzo proxies,
  and a copy of a listed server's map would only draw players from it.
- **Create**: a map from the index, a mode (capture the flag, free for all,
  rabbit, hunt), and the options a host sets most (flags, jumping,
  ricochet, shots, bots, time limit), opened as a room on the server that
  anyone can join. With no server, Home offers practice on the maps the page
  has kept instead ([practice-plan.md](practice-plan.md), step 6).

Escape in a room goes back to Home with that room selected, so Enter or
Play goes straight back in. A page with no room to go back to waits on Home
in the `empty` room, a world with no bots, until the player picks one.

How rooms are hosted, listed and closed is
[rooms-plan.md](rooms-plan.md).

## Home's top bar

Always on screen, on both sides of the tank:

- **Left:** the player's icon, which opens the sign-in status (forum login,
  log in or out); then their team colour and callsign, with an edit button
  for the name and motto.
- **Right:** sound on or off, where a long press opens the audio options;
  full screen; and a settings button for everything else (controls,
  graphics, help, operator).

Small round icon buttons, the same size on every screen, inside the
screen's safe area.

## Steps

1. Style variables, and the entry dialog restyled with them: green backdrop,
   cream cards, the choice rows as steppers, Play as the primary button.
2. Entry layout: the tank stage beside the form on a wide screen, above it on
   a narrow one; the form scrolls, Play stays in reach.
3. Turntable: the preview tank on a platform with a team-coloured rim that
   turns with it; drag to spin it. Steps 1-3 built: [home.md](home.md).
4. A bundled rounded font (OFL), credited in the source, in place of the
   system stack. Built: Nunito ([home.md](home.md)), on Home, the dialogs
   and the title banner.
5. Settings, Help, Audio, Operator and the server list (View) on the same
   variables, looking like Home's own panels: a cream card over the dimmed
   world, white rounded rows and fields, round icon close buttons, pill
   buttons, ink text, and the green and orange accents. Each opens over Home
   and comes back to it. Built ([home.md](home.md)).
6. HUD: scoreboard, chat, radar frame and buttons on the same variables,
   keeping them readable over a bright sky.
7. XR: the menus there draw from the same rows (`menus.js`); bring their
   panel colours onto the palette. Built: the XR menu panel
   (`public/js/xr-menu.js`) is cream with white pill rows, the selected one
   green, in Nunito ([home.md](home.md)).
8. Home as a full-screen view rather than a dialog over the game, with the
   current dialog's rows on it. Built: [home.md](home.md).
9. Rooms: the room browser, from what the server and the list server
   already report. Built ([home.md](home.md)).
10. Create: map, mode and options, opened as a server room. Built
    ([home.md](home.md)).
11. Joining rooms without a reconnect. Built
    ([rooms.md](rooms.md)).
12. XR: a Room row in the Settings menu until Home, Rooms and Create have
    an XR form ([rooms-plan.md](rooms-plan.md#xr-for-now)).
13. Escape in a room returns to Home with the room selected, and Settings
    opened from Home is grouped under headings, less what Home has buttons
    for. Built ([home.md](home.md)).
14. Home's top bar: the callsign with its status mark, opening the Player
    panel with sign-in,
    sound with a long press for audio, full screen and settings. Built
    ([home.md](home.md)).
15. Home tested at phone, tablet and desktop sizes, upright and on its side,
    with the browser's own bars shown and hidden, and in full screen.
    Checked headless at 360x640, 390x844, 844x390, 768x1024, 1024x768 and
    1920x1080, in English and German, for Home and each of its panels and
    dialogs. Left for a real phone: the browser's bars coming and going,
    and the notch and rounded corners (safe areas).

## Open

- A dark variant for night maps, or one palette everywhere.
