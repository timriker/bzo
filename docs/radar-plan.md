# Radar

Plan for radar work that is not built. What the radar does today, including
the cached obstacle image, is in `AGENTS.md` under "Radar colours".

## Optional: one cached image per height span

Not scheduled. Worth doing only if live radar frames while climbing or falling
show up as a cost on a map people play.

### What it fixes

The cached image is baked at one player height. Depth opacity depends on that
height, so while a tank climbs or falls the radar draws every obstacle live,
and it bakes again once a height has held for 250 ms.

Measured on `forum-map-5` (19203 boxes, one level), from `renderer.stats` on a
desktop client: the `radar` phase is 0.17 ms per frame standing still, and
8.23 ms per frame averaged over a second of jumping, when the frame rate fell
to 50.

### The shape of it

Issue #133 proposed this and the single image shipped instead.

- Group still obstacles by their vertical span, `(base, top)` rounded to a few
  units. That pair is all `getRadarDepthScale` reads, so every obstacle in a
  group has the same opacity at any player height.
- Bake each group once into its own world-space canvas at full opacity.
- Each frame, draw the groups lowest top first, each with `globalAlpha` set to
  that group's depth opacity for the current height. That is the order the
  live path paints in, so a higher surface still covers a lower one.
- A change of height then changes alphas only, and never causes a bake. A
  zoom, panel-size or map change rebakes, as today.

A map on one level, such as `forum-map-5`, is one group, and a jump costs one
`drawImage` a frame.

### The cost: memory

Each group is a canvas the size of today's single image, up to 2048 px a side
(`RADAR_CACHE_MAX_PIXELS`), so up to 16 MB each. Memory grows with the map's
size, up to that cap, and with the number of distinct heights it builds at.
A terrain mesh has a span per face and would give hundreds of groups.

So the design needs a cap:

- Above a group count (say 16), or a total pixel budget, keep today's single
  image.
- Optionally merge groups whose opacities stay within one fill step of each
  other across the heights a tank can reach.
- Bake a group only the first time its opacity differs from what the current
  image already shows, so a player who never leaves the ground pays for one
  image, as today.

### Open questions

- Two obstacles with the same top and different bases can end up in an order
  that differs from the live path where they overlap. Check whether any
  bundled map shows it.
- The phone and headset budgets matter more than the desktop one: measure the
  memory on the Quest before choosing the cap.
