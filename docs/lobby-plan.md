# Lobby plan

A direction, not a decision, for #171: somewhere in 3D to choose a game and
come back to after one, so a headset never needs a web page to move between
servers. Builds on [roles-plan.md](roles-plan.md).

## What it is

A bzo game whose world is made from the list feed
(`/api/list-server/list`) rather than read from a map: billboards, each
showing a server's overview picture, its name, map and players. Driving
into one, or shooting it, opens that game; leaving a game returns to the
lobby.

- No flags; shots, if any, hurt nobody.
- Voice as in any game.
- Areas for bzo servers and their proxies, and for BZFlag servers.
- The 240 or so BZFlag servers paged: a corridor of a dozen billboards,
  busiest first, with arrows for the next and the last.
- Several billboards for a server or a page, so players roaming apart do not
  fight over one set of controls.

## bzo clients only

A BZFlag client cannot be sent to another server: the protocol has no
redirect (the only one in upstream's tree is bzfs's HTTP plugin API), and
the client reads a world only when it joins, so one cannot be swapped under
it. The lobby has no BZFlag port and is not on the BZFlag list. Native
players already have their client's server list, which carries every bzo
game listed there.

A bzo client moves between games by navigation, which works the same in a
browser, on a phone and in a headset.

## What stays a web page

Keys, bans, imports, admin and the detail panes stay on `/list`. The lobby
is for choosing and joining, not for running servers.

## Open

- Which instance hosts it: the list server's, or any instance that wants
  one, each from the same feed.
- How the world is laid out as the list grows and shrinks: rebuilt on a
  timer, or billboards that change in place without a new world.
- How a client goes back: a lobby URL the client remembers, or a "Lobby"
  action in the menu and on the radial.
