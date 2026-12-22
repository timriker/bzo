# BZW map import

What bzo reads out of a BZFlag `.bzw` file, and what it ignores. The importer is
`parseBZWMap` in `server/bzw-parse.cjs`, with the `options` block split between
`parseBZWServerOptions` there and `parseBZWTeamMode` in the `teams` pair.

Maps live in `maps/`; `mapFile` in `server.json` picks one, and `"random"`
generates a world instead (see **Generated worlds**). The live map is parsed
once, on startup, and every client loads the same world file, so the client
and the server collide against the same geometry by construction. Maps are
parsed in a child process (`server/map-build-child.cjs`), which gives back
the memory a big map takes to read: the live map on startup, kept in the
cache directory until the file, the config or the parser changes, and any
other map when someone views it, and while new or edited, for its picture
and stats.

Every keyword is matched case-insensitively against the line's first
whitespace-delimited token, as upstream matches with `strcasecmp` -- so
`Position` is a position and `basey` is not a `base`.

`maps/bzo.bzw`, the default map, carries a labelled example of each
passability keyword in its south-east corner: a row of boxes named for the
mode each one demonstrates, which bzo draws as their debug labels.

Two references, and they answer different questions. `$HOME/bzflag/src/bzfs/`
is the authority on what a keyword *does* -- `WorldFileLocation::read`,
`WorldFileObstacle::read`, `CustomPyramid`. The BZW format documentation at
<https://projects.porteighty.org/bzw_docs/documentation/world-design/bzw/> is
the authority on what a mapper is allowed to write.

## Generated worlds

`"mapFile": "random"` builds the world bzfs builds when it is given no map --
its own generators, `defineRandomWorld` and `defineTeamWorld`
(`src/bzfs/WorldGenerators.cxx`), ported to `server/world-generator.cjs`. The
result is the `.bzw` it amounts to, read by `parseBZWMap` like any map and
compiled from the same text for a BZFlag client, so the two cannot disagree.
It is a new world every boot.

- **The random city**: `(0.5 to 1.2) * density²` boxes and as many pyramids,
  anywhere and at any heading, at upstream's `_boxBase`/`_boxHeight` and
  `_pyrBase`/`_pyrHeight`; and 8 to 16 teleporters kept clear of the
  buildings and linked in random pairs.
- **The team world**, which bzfs builds for capture-the-flag (`-c`,
  `bzfs.cxx:1166`): with team mode on, each colour that has player slots gets
  its base in the middle of its own side, four pyramids round it and two flag
  safety points beside it, and the city between is upstream's fixed avenue
  grid with eight teleporters -- or, with `randomCtf`, a random city mirrored so
  every team faces the same one, its teleporters mirrored too. Bases make it
  capture-the-flag, as a map's bases do.

The world is `_worldSize` across (800 by default, `-set`able in the
`bzdb` block as bzfs's `-worldsize` is), and server.json's `randomWorld` block
holds bzfs's generator switches:

| key | default | bzfs | effect |
|---|---|---|---|
| `density` | 5 | `-density` | the city's size, scaled to the world |
| `teleporters` | true | `-t` | teleporters at all |
| `randomHeights` | true | `-h` | buildings 0.5 to 2.5 times the default height |
| `randomCtf` | false | `-cr` | the team world's city random and mirrored, not the fixed grid |
| `randomBoxes` | false | `-b` | the fixed grid's boxes turned up to 45° either way |
| `randomSizes` | true | bzo's | each box and pyramid in the random city 0.5 to 1.5 times as wide and as deep, apart, rather than all the same |
| `floating` | 0.2 | bzo's | the share of the random city's boxes and pyramids raised 3 to 6 units, room to drive under |
| `upsideDown` | 0.1 | bzo's | the share of the random city's pyramids upside down |

One departure: in the mirrored team world upstream builds the blue and purple
pair of each teleporter set `2 * _teleportWidth` tall, a typo for the height
of the rest (`WorldGenerators.cxx:422`); bzo builds them all the same height.

## Coordinates

bzo's world is upstream's: right-handed, +Y north and +Z up, a heading an
azimuth counter-clockwise from +X (#182). A box, pyramid, base or teleporter
keeps its placement as upstream's `Obstacle` holds it -- `pos`, `size` (half
width, half breadth, full height; a teleporter's grown by its border, as
`Teleporter::finalize` grows it) and `angle` -- and a mesh's vertices,
normals, planes and bounds are in the same frame:

| BZW | bzo | note |
|---|---|---|
| `position x y z`, or `pos` | `pos = [x, y, z]` | z is the base |
| `size x y z` | `size = [x, y, z]` | BZW's x/y are half extents, z is a full height |
| `rotation deg`, or `rot` | `angle = deg * pi/180` | counter-clockwise about +Z |
| `world` / `size r` | `MAP_SIZE = 2r` | BZW states the half width; `CustomWorld.cxx:38` doubles it too |

`pos` and `rot` are upstream's own aliases (`WorldFileLocation::read`), so a map
that uses the short spellings is not a map that arrives at the origin.

A `pyramid` is flat-topped -- the kind you can drive on -- if it says `flipz`
or gives a negative `size` height. Both are upstream's ZFlip, either may come
first, and bzo stores the answer as a positive `size` height with `inverted` set.

## Obstacles

`box`, `pyramid`, `base` and `teleporter` are read. Each takes `name`,
`position`, `size` and `rotation`; `box` and `pyramid` also take `color`,
`base` also takes `color` with a different meaning, `pyramid` also takes
`flipz`, and `teleporter` also takes `border`.

On a `base`, `color` is a BZFlag team index, clamped to 1-4 (red, green, blue,
purple), and it is what makes a base a capture target for that team. A `base`
with no `color` is red. A base is tinted by the team holding it, so it takes no
colour of its own.

**Every obstacle carries an `angle`, whether or not the block gave one.** The
importer states upstream's 0 for a block that says nothing, and a group
member's is its group's angle plus its own, as
`MeshTransform::Tool::modifyOldStyle` composes them. Everything downstream
turns the field into a cosine: the collision module, the renderer, the radar and
the logs all read it directly, with no default of their own to fall back on.

**A zero height is a real height.** `size w d 0` is upstream's own default for a
`base` -- `CustomBase` leaves the third extent at 0 -- and it means a pad painted
on the ground rather than a block: a tank drives onto it instead of having to
jump, and a shot flies across it. Any obstacle may say it; only a `base` has much
reason to. An obstacle that gives no `size` at all is a different thing, and
still falls back to bzo's 4.

An obstacle with no `name` is given one -- `B0`, `P3`, `t2` -- because the name
is what the collision log, the debug labels and the teleporter links refer to.

A bare `box`, `pyramid` and `base`, each at upstream's own default `size` for
one that gives none (`_boxBase`/`6 * _muzzleHeight`, `30.0`/`9.42`; `_pyrBase`/
`5 * _tankHeight`, `8.20`/`10.25`; a `base`'s own zero-height default, see
above):

```text
box
  position     x     y     0.0
  rotation     deg
  size         30.0  30.0  9.42
end

pyramid
  position     x     y     0.0
  rotation     deg
  size         8.20  8.20  10.25
end

base
  position     x     y     0.0
  rotation     deg
  size         30.0  30.0  0.0
  color        1
end
```

A `base` is a `box` under a different `kind`, so `rotation` and a real,
non-zero `size` height both work exactly as they do on one.

### Colour

On a `box` or a `pyramid`, `color` is the colour the obstacle is painted, and
`diffuse` is the same property under the name bzflag itself writes
(`ParseMaterial.cxx:90`). Three or four numbers between 0 and 1, upstream's own
numeric colour form:

```text
box
  name BU_Burrow
  position -25 40 0
  size 1 1 0
  color 1.0 0.62745 0.12549
end
```

The colour multiplies the texture the obstacle already wears rather than
replacing it, which is what `diffuse` does in the pipeline upstream draws with.
`bzo.bzw` paints the pad under every bad flag's zone, so a pad reads as
the kind of flag standing on it -- and the figure is written into the map rather
than looked up from bzo's own bad-flag colour, because what a map is painted is
the map's decision.

A face selector in front of the keyword narrows which faces take it, and
upstream's names are `x+`, `x-`, `y+`, `y-`, `z+` and `z-` with `top`,
`bottom`, `sides` and `outside` as extras (`CustomBox.cxx:34`). bzo draws a box
as two groups -- its four walls and its two caps -- so a selector lands on one of
those two: the upright faces are walls, the flat ones are caps, and naming one
wall paints all four. Upstream's `z` is up where bzo's `y` is, so `z+` and `z-`
are the caps.

The fourth number is alpha. It is read, so a map stating it is not turned away,
and then dropped: an obstacle bzo draws is opaque. Upstream also accepts an X11
colour name here; bzo does not, and an obstacle naming one keeps its plain
texture.

Everything that draws the obstacle follows the colour. Its debug label wears it,
as a base's label wears its team's, and the radar shades its footprint with it --
towards the panel's neutral grey, the same way and by the same fraction a base's
team colour is shaded, so a painted surface still reads as ground rather than as
a tank.

Painting an obstacle costs one extra draw call for all the tinted boxes on the
map and one for all the tinted pyramids, because the colour rides on the vertices
and lets obstacles painted differently still merge into one mesh -- the way every
base already shares one material whatever team holds it. A map that paints
nothing pays nothing.

Upstream reads this on a plain `box`, but not for free: any material property
makes `CustomBox` emit a `MeshObstacle` instead of a `BoxBuilding`
(`CustomBox.cxx:302`). The shape is the same box either way, so bzo reads the
colour and keeps its own box.

### Passability

Upstream's `WorldFileObstacle::read` takes four bare keywords, no arguments,
matched without regard to case. Every obstacle type inherits them, and bzo reads
all four on all four types:

| keyword | effect |
|---|---|
| `drivethrough` | tanks pass through it |
| `shootthrough` | shots pass through it |
| `passable` | both of the above |
| `ricochet` | shots bounce off it, even shots that would otherwise stop |

`drivethrough` is honoured by both copies of `checkCollision`, `shootthrough` by
`findShotObstacle` and `findShotSegmentImpact` -- upstream tests
`isShootThrough()` in `getFirstBuilding` before it looks at any geometry, and
these are the same question in the same place. `ricochet` is upstream's third
source of a bounce after the world's `+r` and the Ricochet flag: `makeSegments`
stops an ordinary shot only when `!building->canRicochet()`, and otherwise gives
it the same reflection an `R` carrier gets. A laser goes the same way.

`ricochet` can also name faces: `x+ ricochet` or `sides ricochet` on a box (the
six faces, `top`, `bottom`, `sides`, `outside`), on a pyramid (its four walls,
`bottom`, `sides`, `edge`; pyramids from 2.4.32), and on a mesh `face`. Only
those faces bounce. A pyramid's y+ wall takes its ricochet from x-, as upstream
builds it.

The world border is built from the same two flags rather than from a special
case. Upstream's border is one `WallObstacle` a side doing two jobs at once --
`inCylinder` ignores height, so it stops a tank at any altitude, while
`makeSegments` ignores a bouncing shot's hit above `getHeight()` and lets the
shot fly over rather than back into the arena. bzo says that with two colliders a
side: a barrier a thousand units high marked `shootthrough`, which stops tanks
and nothing else, and in front of it the visible wall, `_wallHeight` tall and
marked `drivethrough`, which stops shots and nothing else. See
`getWorldBorderColliders`.

## Materials

`material` / `end` (`src/bzfs/CustomMaterial.cxx`, `src/bzfs/ParseMaterial.cxx`)
is a named bundle of a texture and a tint, registered once and then pulled
into a `box` or a `pyramid` by name -- `matref <name>` -- instead of
restating `addtexture`/`diffuse` on every obstacle that wants the same look.
`maps/bzo.bzw` carries a labelled example next to the passability row: a
`caution-amber` material and a box that `matref`s it.

```text
material
  name caution-amber
  addtexture caution
  diffuse 1.0 0.62745 0.12549
end

box
  name matref
  ...
  matref caution-amber
end
```

A material's own fields:

| keyword | effect |
|---|---|
| `name <string>` | what a `matref` line looks it up by, case-insensitively |
| `addtexture <name>`, `texture <name>` | the texture -- see below |
| `notextures` | clears a texture set earlier in the same block |
| `color <r g b [a]>`, `diffuse <r g b [a]>` | the tint, read exactly as a plain obstacle's own (see **Colour**, above) |
| `noradar` | the obstacle is left off the radar entirely |
| `nolighting` | the face is drawn unlit -- its texture and tint at full brightness, untouched by the renderer's own lighting |
| `noshadow` | the face casts no projected shadow |
| `spheremap` | the texture's coordinates come from the view rather than the face, a reflection, as GL's sphere-map texture generation makes them; on a mesh face, or a box's or pyramid's walls or caps, inline or through a `matref` |
| `matref <name>` | copies another already-defined material wholesale, which a line stated after it then overrides |
| `dyncol <name>` | replaces the material's own tint outright with a named `dynamicColor`'s live RGBA -- see **Animated materials**, below |
| `texmat <name>` | a named `textureMatrix`'s live UV transform, layered on top of whatever UVs the texture already carries -- see **Animated materials**, below |
| `specular <r g b [a]>`, `shininess <n>`, `emission <r g b [a]>` | a highlight on the face, and a self-lit tint -- see **Lighting**, below |
| `alphathresh <n>` | the alpha test a partly transparent texture is cut at -- see **Alpha threshold**, below |
| `noculling` | draws both sides of a face built from a `drawInfo` block, and nothing anywhere else -- see **Transparency flags**, below |
| `nosorting` | a translucent face blends in the ordinary pass, still writing depth, instead of joining the back-to-front one -- see **Transparency flags**, below |
| `notexalpha` | the texture's own alpha channel is ignored, so a picture carrying one still draws opaque |
| `notexcolor` | a textured face stops being modulated by the material's own tint -- the picture is drawn as it is |
| `ambient <r g b [a]>`, `groupAlpha` | read and dropped -- see **Lighting** and **Transparency flags**, below, for why |

**A `material` block may be written inside a `define`**, and the definition
does not scope it: it is registered globally, visible to every `matref` in
the file, exactly as if it had been written at the top level. That is
upstream's own behaviour and not an accident of it -- `parseNormalObject`
(`BZWReader.cxx:139-184`) builds the object before the reader's
`define`/`enddef` branches ever run and without consulting the group
definition, and on `end` a material takes the `usesManager()` path
(`:250-253`) into one global registry rather than the `usesGroupDef()` path
an obstacle takes. The same holds for `physics`, `dynamicColor`,
`textureMatrix` and `transform`. Real maps rely on it: `tricolor.bzw` states
seven of its materials inside definitions.

**`matref -1` is not an unresolved reference.** `-1` is upstream's own
spelling of "no material", and every caller suppresses its own warning for
exactly that string (`CustomGroup.cxx:87`, and the `phydrv`/`texmat` readers
beside it). bzo leaves it unreported the same way, on `matref`, `dyncol`,
`texmat` and `phydrv` alike -- `ahs3_paradise_valley.bzw` writes one.

**A `matref` may also name a material by number instead of by name**, upstream's
own alternative for a `material` block that gave no `name` line at all --
`BzMaterial::findMaterial` (`src/game/BzMaterial.cxx:75-86`) checks whether the
target's first character is a digit *before* it ever tries a name match, and if
so reads it as a plain index into the file's materials, in the order they were
defined -- `matref 0` is the first `material` block in the file, named or not.
bzo reads it the same way, against every material in file order regardless of
whether it gave a `name`: real maps lean on this, most heavily
`import-bz.rikers.org_5154.bzw`, whose 18 materials are all but one unnamed
and referenced purely as `matref 0` through `matref 17`. This does not
replicate upstream's own dedup on add (`BzMaterialManager::addMaterial` reuses
an existing entry, rather than appending a new one, for a block that matches
one already registered on every field upstream tracks) -- doing that against
only the fields bzo itself keeps would collapse two materials upstream still
tells apart by a field bzo drops (a multi-layer `addtexture`, most notably; see
below), which shifts every later index enough to break that same map's own
highest `matref`s -- checked directly against `import-bz.rikers.org_5154.bzw`'s
own materials, so bzo indexes in plain file order instead.

A `matref` on an obstacle takes the same face selector a plain `color`/
`diffuse` line does -- bare, or `top`/`bottom`/`sides`/`outside`/an axis
name, resolved down to bzo's own walls/caps split (see **Colour**). Whatever
the referenced material set -- texture, tint, `noradar`, `nolighting` -- lands
on the face group named, and a property line stated *after* the `matref` on
the same obstacle overrides it, the same sequential read as everything else
here. `addtexture`/`texture` and `noradar`/`nolighting` are also read
directly on an obstacle with no material block at all, the same as `color`/
`diffuse` already are.

**`addtexture` and `texture` are not the same keyword upstream, even though
bzo draws the same slot either one does.** Upstream's own `BzMaterial::
addTexture` (`BzMaterial.cxx:812`) always grows the material's own texture
list by one slot; `setTexture` (`:833`) replaces the *last* slot instead, or
creates the first one if the list is still empty. Every stock obstacle
already starts with one texture from its own constructor (a plain `mesh`'s
own `"mesh"`, a `box`'s own `"boxwall"`/`"roof"`, and so on), so the two
keywords produce a genuinely different material there: `addtexture` leaves
two texture layers, `texture` one. That would be academic if anything drew
the second layer, but nothing does -- every renderer that reads a material
(`OpenGLUtils.cxx`, `MeshSceneNode.cxx`, `MeshSceneNodeGenerator.cxx`,
`BackgroundRenderer.cxx`) asks for slot 0 alone, with no exception anywhere
in the tree, so a stacked second or third `addtexture` is inert in real
play: only the first texture a material ever names is the one a client
draws. bzo has no multi-texture model, but keeps to that same slot -- an
`addtexture` once a texture is already set is the no-op it is upstream too,
`notextures` clears the slot so the next `addtexture` counts as the first
again, and a `texture` line always takes effect, matching `setTexture`
always replacing whatever the single slot bzo tracks already holds. This is
why `maps/bzo.bzw`'s own mesh fixtures write `texture` rather than
`addtexture`: on a plain `mesh` block, `addtexture` leaves the stock
`"mesh"` texture as the visible first slot, so the shape would keep showing
that wireframe default against a real bzfs/bzflag -- and now against bzo
too -- instead of the fixture's own texture. A *fresh* `material` block has
no constructor default to begin with, so `addtexture` there is already the
first (and only) texture either way.

**A second layer was clearly meant to be a decal, not a repeating tile.**
`BzMaterial.h`'s own `CombineModes` enum (`replace`, `modulate`, `decal`,
`blend`, `add`, `combine`) names the classic OpenGL `glTexEnv` modes for
stacking texture units, and `addTexture` (`BzMaterial.cxx:825`) sets every
layer it creates to `decal` by default -- paint the new texture over the
base wherever it is opaque, let the base show through wherever it is
transparent, which is exactly a non-repeating graffiti sticker on a plain
wall rather than a second tiling pattern. No `.bzw` keyword ever lets a
mapper choose a different mode, and no code past `addTexture` itself reads
`combineMode` at all -- confirmed by grepping the whole upstream tree for a
second bound texture unit (`glActiveTexture`, `GL_TEXTURE1`): nothing binds
one anywhere. The field is stored, and even round-trips over the network
and through "Save World," but the classic renderer never draws it. This
reads as a shelved feature rather than a working one -- worth bzo
implementing for real once the format's still-missing pieces above and in
`docs/bzw-plan.md` are caught up, since doing the actual decal blend would
put bzo ahead of what a live upstream client shows today, not behind it.

**A texture name is one of bzo's own local assets, or an absolute URL.**
Upstream names a texture either by its own stock name (`boxwall`, `wall`,
`roof`, `pyrwall`, `telelink`, `caution`) or by a mapper-hosted file, and bzo
reads both:

- A stock name bzo also ships a picture for (six of upstream's) resolves to
  that local asset -- see `resolveBzwStockTexture` in `server.js`, and
  `STOCK_MATERIAL_TEXTURE_FILES` in `public/js/texture.js`, which must name the
  same set. A stock name outside that set (`mesh`, upstream's own
  wireframe/grid texture, most notably: a mapper who means "textureless
  grid" is naming a completely different thing than bzo's own mesh
  *geometry*) is logged on load and the obstacle's own type keeps its plain
  default texture instead.
- An absolute `http`/`https` URL -- the only kind of external texture any
  real map sampled actually used (docs/bzw-plan.md's "Evidence from real
  maps") -- is recognized by the server (`parseBzwTextureUrl`) and forwarded
  to every client, **never fetched by the server itself.** `http://` is the
  one to actually write: confirmed directly against a real client that
  upstream's own texture downloader (`Downloads.cxx`) reliably follows
  `http://` but not `https://` -- the same URL, scheme swapped, failed to
  load and silently kept the obstacle's own plain default texture instead
  (no error either side; it just never arrives). `maps/bzo.bzw`'s own
  `thin_wall` names its external texture this way now, on
  `images.bzflag.org`.

  A browser is the opposite: an `https://` page (bz.rikers.org, most
  notably) refuses to load a plain `http://` resource at all (mixed-content
  blocking), which is exactly what forwarding a mapper's `http://` line
  as-is to bzo's own clients would trip. So the server does not forward it
  as-is -- `parseBzwTextureUrl` strips the scheme down to a protocol-relative
  `//host/path` before it ever reaches a client, and each one resolves that
  against its own `window.location.href`, the way a protocol-relative
  `<img src>` already would in any browser. A mapper never has to choose
  between the two: write `http://` for upstream, and bzo silently makes it
  work for its own browsers too.

  A protocol-relative URL (`//host/path`, no scheme at all) written
  *directly* in the file is also recognized, and skips the stripping step
  since there is nothing left to strip -- but it has no equivalent for real
  upstream at all: `bzflag`'s own `BzfNetwork::parseURL` scans for a
  leading `:` before it does anything else, so a string with no scheme
  fails to parse before curl is ever involved, unlike a scheme it can at
  least attempt and fail quietly the way `https://` does. Reserve this
  spelling for a map that only bzo will ever load; a mapper-facing `.bzw`
  should write `http://` and let the server do the rest.

  **Every host is attempted, deliberately unlike upstream.** Upstream trusts
  one host by default (`DownloadAccess.txt`'s shipped
  `allow *images.bzflag.org` / `deny *`, `Downloads.cxx:37-59`) and leaves
  widening that allowlist to the *player's* own local config file -- a real
  per-viewer decision upstream's own client supports. bzo has no equivalent
  of that file (a browser has none, and there is no server-side stand-in for
  one either), and whoever picked the host -- an operator running the
  source server a map was imported from, or a mapper hand-writing a `.bzw`
  -- has no channel to tell bzo "trust this one too": a fixed allowlist here
  would just be bzo guessing on their behalf, backwards from what an
  allowlist is for. `isExternalTextureUrlLoadable` in `public/js/texture.js`
  therefore only checks that the URL parses and names `http`/`https`; see
  "Intentional deviations from BZFlag" in `AGENTS.md`. Anyone who wants a
  picture blocked can already do that on their own end -- an ad blocker, a
  browser's own site permissions -- the same as with any other third-party
  image on the web.

  Attempted is not the same as loaded: a texture load is tagged
  `crossOrigin` (required for any WebGL texture, not only a cross-origin
  one), which means the request carries a real `Origin` header and the
  *response* must carry a matching `Access-Control-Allow-Origin` or the
  browser refuses the load outright, the same as any other CORS-gated
  resource -- there is no plain-image fallback the way an ordinary `<img>`
  tag gets. Checked directly (several paths, across several mappers'
  subdirectories): `images.bzflag.org` sends `Access-Control-Allow-Origin: *`
  on every response, so a texture named from there loads for real rather
  than falling back; a host that never expected a cross-origin `<canvas>`
  to read its pixels back may well refuse. Either way -- a malformed
  URL/scheme, or a well-formed one whose own response still refuses the
  load -- the obstacle falls back to its type's plain default texture,
  logged once to the console for the second case
  (`loadExternalTexture`/`STOCK_MATERIAL_TEXTURE_FILES` in
  `public/js/texture.js`) rather than left blank; the first is silent, since a
  malformed line is a mapper's own typo rather than a remote host's
  behavior worth a runtime warning.

- **The server's own textures.** PNGs in `img/` beside the config
  (`data/img/` in a checkout, `/data/img/` in Docker) are served at `/img/`
  and survive an update. A map names one as `/img/wall.png`, or by a bare
  name that is not stock -- `wall`, `mymap/wall.png` -- the way a map made
  for players who installed its textures names them; the file is tried as
  written, then with `.png`, as `MediaFile::readImage` does. A name no file
  answers keeps the obstacle's plain default. Only a PNG of at most 4 MB and
  2048 pixels a side is served (`server/local-images.cjs`); a refused one is
  logged as `[IMG]`.

  A browser is sent the path, so it loads from its own origin with no CORS;
  a texture URL naming one of the server's own hosts (any `publicUrl`, or the
  BZFlag `publicAddr`) reaches it as the path alone too.
  A native client is sent a `/img/` name as `http://<publicAddr>/img/...`,
  which it fetches only once its `DownloadAccess.txt` allows that host; with
  no `publicAddr` or `publicUrl` it stays bare. A bare name is sent as
  written, for its own data directory, as upstream.
  Hosting such a map: [installation.md](installation.md#map-textures).

  **A texture that actually has transparency gets it, real maps do use
  this.** A survey of every texture referenced by the public server list's
  own live maps found 39 distinct pictures with genuine, non-uniform alpha
  in active use -- trees, shrubs, chainlink and barbwire fences, cutout
  signage -- none of bzo's own stock assets among them (all six are opaque
  by construction), and 42 more with an alpha channel present but every
  pixel opaque, an export artifact rather than real transparency. Once a
  texture's image decodes, `detectImageAlpha` in `public/js/texture.js` scans
  it for any pixel that is not fully opaque -- the same test upstream's own
  `OpenGLTexture::getBestFormat` runs (`OpenGLTexture.cxx:336-351`) to set
  `imageInfo.alpha`, which `MeshSceneNode::updateMaterial`
  (`MeshSceneNode.cxx:401-406`) reads to decide whether a face needs
  blending at all -- and only then does the material carrying it turn on
  ordinary alpha blending (Three's `transparent`), the modern equivalent of
  upstream's own always-available `BZDBCache::blend` path (there is no
  hardware left that needs its stipple fallback). A texture proven opaque
  costs nothing extra; `maps/bzo.bzw`'s own `mesh_billboard` names a real
  map's shrub texture for exactly this reason, so the path has a fixture to
  check itself against beyond a server survey.

  **A nearly opaque texture draws in the opaque pass.** Where a texture's
  most transparent pixel is still at least 0.85 and the face's own colour
  cannot fade it, bzo blends it as above but writes depth, as `nosorting`
  does (below). Upstream sorts each face of its blended pass by distance;
  three.js sorts whole objects, and an instanced mesh sorts as one, so
  ratsnest's barriers, opaque but for a one-pixel border, drew far walls over
  near ones (issue #186).

### Animated materials: `dynamicColor` and `textureMatrix`

Two named, time-varying blocks a `material`'s own `dyncol <name>`/
`texmat <name>` line pulls in -- `src/bzfs/CustomDynamicColor.cxx`,
`src/game/DynamicColor.cxx` and `src/bzfs/CustomTextureMatrix.cxx`,
`src/game/TextureMatrix.cxx`. Both resolve by name the same digit-first-then-
name way `matref` does (`DynamicColor.cxx:80-101`,
`TextureMatrix.cxx:73-94`), collected into their own registry the same way a
`material` or a `physics` block is. Real usage is well evidenced --
`ahs3_ironside_battlefield.bzw`, `dw_missilewar3.bzw`, and
`import-Planet-MoFo.com_4202.bzw` (community maps, kept locally, not
shipped) use both, for a
teleporter's glow, scrolling stripe and pillar textures, and a cycling
multi-frame billboard sign.

`dynamicColor` / `end` -- one block per named colour, up to four channel
lines (`red`/`green`/`blue`/`alpha`), each of which can carry any number of:

| line | effect |
|---|---|
| `limits <min> <max>` | this channel's own low/high value (defaults 0/1) |
| `sinusoid <period> <offset> <weight>` | a cosine wave blending toward `limits`' high end |
| `clampup <period> <offset> <width>` | forces the channel to its high end for `width` seconds out of every `period` |
| `clampdown <period> <offset> <width>` | the same, forced to the low end instead |
| `sequence <period> <offset> <ints...>` | a round-robin list, each slot `0` (low), `1` (leave to any sinusoid), or `2` (high) -- overrides every clamp/sinusoid above it for as long as it is active |

Every frame, a channel's value is `low*(1-factor) + high*factor`: `factor` is
`0`/`1`/`0.5` while a clamp (or a sequence slot) forces it, otherwise the sum
of every `sinusoid`'s own `weight * cos(phase * 2π)`, centred and clamped
into `[0, 1]` (`DynamicColor::update`, `DynamicColor.cxx:371-463`) -- ported
in `public/js/render-world.js`'s `evaluateDynamicColor`. `dyncol` on a material
**replaces its whole diffuse tint outright**, every frame
(`MeshSceneNode.cxx:487-491`), not a multiply against a static `color`/
`diffuse` line stated alongside it -- and every material naming the same
`dynamicColor` animates in exact lockstep, upstream's own shared-pointer
semantics, not a separate instance per material.

An alpha of exactly `0` hides the face and its shadow, opaque or not
(`MeshSceneNode.cxx:249,266`). A `sequence` of only `0` and `2` under
`limits 0 1` therefore switches an opaque face on and off without ever
blending it: frames that each show for their own slot of one shared loop.

`textureMatrix` / `end` -- one block per named UV transform, `fixedshift
<u> <v>`/`fixedscale <u> <v>`/`fixedspin <degrees>`/`fixedcenter <u> <v>`
baked once (a `0` on `fixedscale` leaves the axis at its prior value, never
zeroing it), and `shift <uFreq> <vFreq>`/`spin <freq>`/
`scale <uFreq> <vFreq> <uScale> <vScale>`/`center <u> <v>` re-evaluated every
frame (a `scale` below `1.0` is ignored the same way). `texmat` on a material
layers this on top of whatever UVs the geometry already carries -- a real
texture-matrix transform (`OpenGLGState.cxx:536-544`,
`TextureMatrix::update`, `TextureMatrix.cxx:405-444`), not a change to the
texture's own tiling -- ported as `applyTextureMatrix` in `public/js/render-world.js`.

**A box/pyramid's own wall or cap animates too, one assumption narrower than
a mesh face.** `_getSharedObstacleMaterials` in `public/js/render-world.js` reads
`wallDynamicColor`/`capDynamicColor`/`wallTextureMatrix`/`capTextureMatrix`
the same way `_buildMeshObject` reads a mesh face's own -- `maps/bzo.bzw`'s
own `PD_Conveyor`/`PD_Death` pads are the real fixture for this side of it,
a scrolling stripe and a colour-cycling beacon on two plain boxes, the same
mechanism the three maps above validate on a mesh face. The one thing this
path does not yet handle is a slot carrying **both** a static `wallColor`/
`capColor` *and* a `dyncol` at once -- `dyncol` is assumed to be the only
tint that slot's shared material ever needs, since every obstacle sampled so
far states one or the other, never both. A future map that does state both
needs `_getSharedObstacleMaterials`/`_addObstacleFragment` taught to skip
baking a vertex tint for a dyncol'd slot specifically, rather than the
whole-box `vertexColors` flag it is today.

### Lighting: `specular`, `shininess`, `emission`, and `ambient`

`BzMaterial`'s own four Blinn-Phong coefficients (`BzMaterial::reset`
defaults: ambient `0.2 0.2 0.2 1`, specular/emission `0 0 0 1`, shininess
`0`). Three of them reach real GL state upstream: `MeshSceneNode.cxx:463-465`
feeds a face's `specular`/`emission`/`shininess` straight into an
`OpenGLMaterial`, which sets `GL_SPECULAR`/`GL_EMISSION`/`GL_SHININESS`
(`OpenGLMaterial.cxx:115-117`) -- and switches on an accurate, view-dependent
specular term (`GL_LIGHT_MODEL_LOCAL_VIEWER`) whenever a material's specular
is non-black (`:118-131`). bzo mirrors this: a face with real specular
(any of its red/green/blue above zero) becomes a `THREE.MeshPhongMaterial`
with that `specular`/`shininess`, and `emission` becomes `emissive` on
whichever material class the face ends up with (`MeshLambertMaterial` has an
`emissive` slot too, so a merely-emissive, non-specular face costs nothing
extra). A face with no real specular stays `MeshLambertMaterial`, visually
identical to a `MeshPhongMaterial` whose own specular is black but cheaper to
draw -- `hasRealSpecular`/`pickLitMaterialClass` in `public/js/render-world.js`.

**`ambient` is read and dropped, deliberately.** It is the fourth of
`BzMaterial`'s own coefficients, but it never reaches a `glMaterial` call
anywhere in the whole upstream tree -- confirmed by grep -- so a mapper's own
`ambient` line does nothing in a real bzflag client either.
`BzMaterial.cxx:652`'s own comment on the field says as much ("not really
used"), and its `printMTL` export even writes it out as an OBJ *comment*
(`#Ka`) rather than a real `Ka` line. bzo matches that by not applying it,
the same as any other property this section reads but does not act on --
not a parity gap to report.

`texsize <u> <v>` and `texoffset <u> <v>` on a box or pyramid -- bare for
every face, or after a face selector (`top`, `sides`, `x+`, ...) -- set how
that face's picture tiles, as upstream's do (`CustomBox.cxx:187-218`,
`:361-372`): a non-negative size is the tile count across the face, a negative
one the face's length per tile, and the offset shifts it by that fraction of a
tile. A face that states neither keeps its shape's own tiling, which is
upstream's default (`-8`, and `-2` on a box's caps). A pyramid's four sides
take one value between them.

Not yet read:

- **`resetmat`.** Read and dropped -- not yet implemented rather than
  deliberately declined. Counted as it is dropped and named in the server
  log and in the map's own `-srvmsg` lines, so a map says it asked for it.
- **`occluder`.** Read and dropped, deliberately and silently. Upstream's
  client uses an occluder face only to skip drawing what is fully hidden
  behind it, which never changes the picture for an opaque face; bzo draws
  everything and lets the depth buffer hide it. BZFlag clients on a bzo
  server still get it in the world they are sent. A map that marks a
  see-through face as an occluder, and looks wrong on bzo because of it, is
  worth an issue.
- **`shader`/`addshader`/`noshaders`.** Read and dropped, deliberately.
  `BzMaterial` parses and stores a material's shader list and nothing
  anywhere upstream ever reads it back -- `getShader`/`getShaderCount` have
  no caller outside `BzMaterial` itself -- so these are as dead in a real
  bzflag client as they are here.
- **`noshadow`.** A mesh face whose material says it casts no projected
  shadow (`MeshSceneNode.cxx:530`); the rest of that mesh still casts. A
  plain `box` or `pyramid` stating it inline still casts (see below).

### Transparency flags: `nosorting`, `notexalpha`, `notexcolor`

Three flags that sit beside `alphathresh` on the same material and decide,
between them, how a face blends. All three are read on a `material` block, on
a mesh or a mesh face's own inline properties, and on a
`cone`/`meshpyr`/`arc`/`meshbox`/`sphere`/`tetra` material slot.

Stated **inline on a plain `box` or `pyramid`** they are still unread, along
with `alphathresh` and `noshadow`: those obstacles keep a texture, a tint and
`noradar`/`nolighting` per wall/cap slot and have nowhere to put the rest, so
a map stating one is named on load rather than quietly ignored. The three
read-and-dropped keywords below are the exception -- a box gets the same
nothing from them that upstream gives it, so they are not reported.

- **`nosorting`** draws a translucent face in the ordinary pass instead of
  the back-to-front one, still blending but still writing depth. Upstream
  clears the face's `needsSorting` (`MeshSceneNode.cxx:520`,
  `WallSceneNode.cxx:373-374`), which sends it to a gstate bucket rather than
  `orderedList` (`SceneRenderer.h:367-377`); `SceneRenderer::doRender`
  (`SceneRenderer.cxx:1061-1074`) draws the buckets first and wraps only
  `orderedList` in `glDepthMask(GL_FALSE)`. The face therefore shares a pass
  with the tanks and can depth-reject them, which is the visible point of the
  flag: a tank behind a `nosorting` pane is hidden, not blended through.
  bzo reproduces both halves -- it keeps the face out of three.js's
  transparent queue (which always draws after the entire opaque list) and
  blends it with `CustomBlending` in the opaque pass instead. Bucket order is
  arbitrary upstream and front-to-back in three.js, so bzo hides the tank
  whenever the pane is nearer rather than whenever the pointers happen to
  sort that way.
- **`notexalpha`** keeps the texture's alpha channel out of the *blend*, so
  a picture that happens to carry one still draws opaque. Upstream reads the
  channel only while this is unset (`MeshSceneNode.cxx:429-433`,
  `MeshSceneNodeGenerator.cxx:471-477`, both feeding `setBlending` alone). It
  says nothing about the alpha *test*: `alphathresh` reaches `GL_GEQUAL`
  whatever this flag said (`WallSceneNode.cxx:369-370`), so a material
  stating both still cuts its fully transparent pixels away -- it just stops
  blending the partial ones. bzo does the same, and drops only its own
  default threshold (see **Alpha threshold** below), which is the point: the
  map is saying the channel is not meant as transparency.
- **`notexcolor`** stops a textured face from being modulated by the
  material's own tint -- upstream substitutes plain white, alpha included
  (`MeshSceneNode.cxx:428`, `:470-481`), so neither the colour nor its
  translucency reaches the face. On an untextured face it means nothing
  upstream and nothing here: there is no picture for a colour to be used
  *on*.

**`noculling` is read and dropped, deliberately.** It reads like "draw this
face from both sides", and it cannot do that in a real bzflag client either.
A plain `mesh` block draws through `MeshPolySceneNode`, and both it
(`MeshPolySceneNode.cxx:255-261`) and its base `WallSceneNode::cull`
(`:87-95`) open with *"cull if eye is behind (or on) plane"* and return true
-- the node never reaches a render list, so the `disableCulling()` the flag
sets (`WallSceneNode.cxx:371-372`) never runs. A box's or a pyramid's own
quad faces go the same way. See **Two-sided surfaces** below for what a map
writes instead.

Upstream honours it on one path: a mesh drawn from its own `drawInfo` block,
through `MeshSceneNode`, whose `cull` (`:287-300`) is bounding-box alone with
no plane test in front of it. bzo reads `drawInfo` geometry (see **Draw
info** below) and carries the flag onto exactly those faces, so the two agree
there too -- and a plain face still never gets it, because upstream's own
renderer could not act on it if it did.

**`groupAlpha` is read and dropped, deliberately**, the same as `ambient`.
Its only reader anywhere upstream (`MeshSceneNodeGenerator.cxx:213-215`)
decides whether a translucent face gets a scene node of its own, sorted
against the world individually, or is collated into one node with the faces
sharing its material -- and `MeshSceneNode.cxx:517-519` says outright that it
does not use the flag, because everything there is grouped already. bzo
builds one merged geometry group per material and draws a whole mesh as a
single object, which *is* the collated case, so a map stating this asks for
what bzo does anyway.

### Two-sided surfaces

A surface meant to be seen from both sides is written as **two faces over the
same vertices with reversed winding**, not as a `noculling` material. That is
what real maps do, and it is what `maps/bzo.bzw` does in all four places it
needs one -- the billboard bush's quad, its mirrored twin, and the two
animated sign quads -- each a `face`/`endface` pair whose second face lists
the same corners in the opposite order:

```text
face
  vertices 0 1 2 3
  texcoords 0 1 2 3
endface
face #backside
  vertices 1 0 3 2
  texcoords 1 0 3 2
endface
```

The plane cull above is per face, so the back face is a face of its own with
its own outward plane and survives from behind on its own terms. It costs one
more polygon and nothing else.

### Alpha threshold

Upstream runs an alpha test only where a material states `alphathresh`:
`BzMaterial::reset` defaults it to 0 and `MeshSceneNode.cxx:525` reads 0 as
"no alpha test at all" rather than as a threshold of zero. A map that states
one gets exactly that value here.

**Where a map states none, bzo does not match upstream, on purpose.** A
texture with real transparency gets an alpha test of 0.05 anyway -- unless
the material also states `notexalpha`, which says the channel is not
transparency at all. A threshold the map states itself is applied either
way, `notexalpha` or not, the same as upstream. Without it a
foliage cutout's fully transparent pixels still write depth and block whatever
is behind them -- which is a visible fault, not a stylistic difference, and
was blocking teleporter effects through the gaps in a shrub before this
existed. 0.05 is low enough to catch only the pixels upstream's own default
would have drawn as fully invisible regardless. It is scaled by the
material's own colour alpha, since the test sees the two multiplied: under
`diffuse … 0.5` it is 0.025, so a soft fade on a half-see-through colour
still runs out to clear rather than stopping short at a visible edge.

That difference is a map's to close, not bzo's: a material carrying a
transparent texture and no `alphathresh` renders one way here and another way
upstream, and only the map can say which it meant. So bzo says so, once per
texture, as a `[DBG]` line to the server -- naming the texture and the default
it fell back to. `maps/bzo.bzw`'s own billboard bush is in exactly this state
and reports itself.

Two real textures explain why the fallback is 0.05 and not something higher:
a telelink overlay at a uniform 80% alpha and a glass texture at a uniform
20%, both from live maps, both of which have to keep blending and keep
occluding normally. A 0.5 threshold would send a uniform-alpha texture
entirely one way or the other -- vanished or solid.

## Teleporters and links

A `teleporter` is a box with a `border`, and its two faces are named
`<name>:f` and `<name>:b`. A teleporter that gives neither takes upstream's
defaults from the `CustomGate` constructor -- half width `0.5 * _teleportWidth`,
half breadth `_teleportBreadth`, height `2 * _teleportHeight`, and a border of
twice the half width, so `0.56 / 4.48 / 20.16 / 1.12` -- which is what
`maps/bzo.bzw` relies on and every other map in `maps/` spells out:

```text
teleporter
  position     x     y     0.0
  rotation     deg
  size         0.56  4.48  20.16
  border       1.12
end
```

**The importer resolves the border into the solid, and the world goes out
collision-ready.** `Teleporter::finalize` grows the stated size by the border --
`size[1] = origSize[1] + border * 2`, `size[2] = origSize[2] + border` -- and
those grown values *are* the obstacle's extents upstream, so they are what
collides, what holds a tank up and what is drawn. bzo therefore applies that
growth once, at parse time, and a teleporter's `size` on the wire means
exactly what it means on a box: the solid.

BZW's convention is the opposite -- its stated size is the *opening*, and the
frame is that plus the border -- which is a trap for every reader downstream.
Three of them open-coded the growth and two got it wrong: the obstacle top, the
support footprint, and the debug outline that is supposed to *show* the support
footprint. `getShotTeleporterDims` is now a reader rather than a calculator;
the only thing it still derives is the portal opening inside the frame, which
is upstream's own `getBreadth() - border` subtraction. Anything that wants the
solid can just read `size` and be right by default. A `link` block takes
`from` and `to`, either of which may be:

- a face name, `ne_tele_low:f`;
- a glob over face names, `ne_*:f` or `?w_tele_high:b`, matched case-insensitively;
- a numeric face id, `0` for the first teleporter's front face, `1` for its back.

```text
link
  from ne_tele_low:f
  to ne_tele_high:b
end
```

A trailing `F` or `B` is accepted for `f` and `b`, and a leading `:` is dropped.
As upstream does, **a source face with no link of its own passes through to the
opposite face of the same teleporter**, so an unlinked teleporter is a doorway
rather than a dead end. A link naming a face that does not exist is logged and
dropped.

## The `options` block

Read as a bzfs command line, one option a line. Every bzfs option, read or
not and why, is in [bzfs-options.md](bzfs-options.md). Everything bzo
understands:

| option | effect |
|---|---|
| `-c` | team play on |
| `-offa` | team play off, free-for-all |
| `-rabbit [mode]` | Rabbit Chase: one rabbit against every hunter, no colour teams; `mode` is `score`, `killer` or `random` |
| `-autoTeam` | assign teams rather than letting players pick |
| `-a <vel> <rot>` | the world's acceleration limit, upstream's inertia switch; `0 0` is none |
| `-noTeamKills` | players on the same team are immune to each other; rogue is excepted |
| `-tk` | a team killer does *not* die for it -- upstream kills them by default, and this is the opt-out |
| `-mp <count>` | how many tanks may play, observers aside; replaces `server.json`'s `maxPlayers` |
| `-mp a,b,c,d,e,f` | per-team player limits, in BZFlag's team order; a team limited to 0 is not offered, and none exceeds the playing total |
| `-j` | tanks may jump |
| `+r` | every shot ricochets |
| `-fb` | superflags may spawn on and come to rest on buildings |
| `-sb` | tanks may spawn on buildings; without it they spawn on the ground, as upstream's do. A water level turns it on. bzo's bots spawn as players do, where upstream keeps its robots on the ground |
| `-st <seconds>` | how long a bad flag sticks before it shakes off |
| `-sw <kills>` | how many kills shake a bad flag off |
| `-sa` | put an antidote flag in the world for whoever carries a bad one |
| `-time <seconds>` | the match clock; not upstream's `h:mm:ss` clock-time form |
| `-timemanual` | the clock above waits for `/countdown` instead of starting on its own |
| `-mps <score>` | ends the match when any player's wins minus losses reaches it |
| `-mts <score>` | ends the match when any colour team's wins minus losses reaches it |
| `-ms <count>` | how many shots a tank may have in the air at once |
| `-sl <flag> <count>` | a flag of that type is used up after `count` shots; one line per flag |
| `-s <count>`, `+s <count>` | how many superflag slots the world holds |
| `-f <flag>` | take a flag type out of the pool; `flag` is its abbreviation, or `good` or `bad` for a whole quality |
| `+f <flag>[{count}]` | `flag` as for `-f`: flags of a type always in the world, one or `count` of them, with no zone of their own (see **Flag spawn zones**); `team` is not read |
| `-set <name> <value>` | a world variable -- see [bzdb.md](bzdb.md) for every one bzo reads |
| `-noradar` | no radar for anyone; it sets `_radarLimit` to 0 |
| `-srvmsg <text>` | a line the world says to each player as they join |
| `-admsg <text>` | a line said to everyone already playing, repeated every 15 minutes |
| `-gndtex <name>` | the ground's texture -- a stock name or an external URL, same as any other `texture` line; a map can equally get the same effect with an explicit `material name GroundMaterial ... end` block |

## Metadata

A map's title, authors, version, licence and description, in a `metadata`
block -- upstream's proposal,
[BZFlag-Dev/bzflag#361](https://github.com/BZFlag-Dev/bzflag/issues/361),
which no bzfs reads yet:

```text
metadata
  title HiX
  version 3
  author Tim Riker <timriker@gmail.com>
  created 2025-06-01
  sourceurl https://github.com/timriker/bzo/blob/main/maps/hix.bzw
  license AGPL-3.0-only
  description A team play world on stilts.
  description A second line of the same description.
endmetadata
```

One field a line: the first word is its key, the rest of the line its value.
Every field is a list, and saying a key again adds to it -- two `author`
lines are two authors, two `description` lines two lines of one description.
Any key is kept, so a map may carry a field of its own. `license` is an
[SPDX expression](https://spdx.org/licenses/) where one fits. `created`,
`archived`, `posted`, `note`, `sourceurl` and `downloadurl` are bzo's, not
the proposal's: the date the map was made, `YYYY-MM-DD` or as much of it as
is known (`YYYY-MM`, `YYYY`); the date an archive held it, which says only
that it existed by then; when the file was posted to its forum thread, UTC,
which decides whether the forums' map terms cover it; what was changed from
the file as found, such as rotations converted from radians; where it was
published, such as its forum thread; and the file itself where that page is
about it, `#name` for one taken out of an archive.

bzo shows the title in the map list's pane on the `/list` page, linked to
`downloadurl`, or `sourceurl` where there is none, with the authors, dates,
version, licence, description and note beside it, and lets the filter box
find a map by title, author, version or description. The map list and the
in-client View dialog have sortable Date and Author columns: Date is the year
`created` gives, or `≤` the year `archived` gives. An archived map's authors
are not linked to forum profiles, since an old name may belong to somebody
else today. A client gets the block in the world it downloads, as `metadata`; a BZFlag
client gets nothing of it in its world, which has no room for it, in 2.4 or 2.6.

Every player joining a game is told the map's credit in chat, from the block:
`Map: <title> by <authors>, <year>` and `License: <licence>`, each field held
to 80 characters and a licence to its name without its URL. A title that
already names its author says so once. A map with no `title` says nothing.

Write a description as repeated `description` lines rather than the
proposal's `metablock description` ... `endmetablock`. bzo reads both, but a
stock bzfs reads every line of a `metadata` block as an object of its own: one
starting with a key is skipped with a warning, while a line of prose starting
with `box` or `world` opens that object. Repeated keys keep a map loading the
same in a bzfs that does not know the block.

## Ground texture

Two ways to the same effect: `-gndtex <name>` in the options table above, or
an explicit top-level `material name GroundMaterial ... end` block. Both
register a material named `GroundMaterial`, and upstream's
`BackgroundRenderer::setupGroundMaterials` (`BackgroundRenderer.cxx:265-303`)
looks it up by that exact name to texture the ground plane and tint it from
the material's own `diffuse`/`color` -- the same lookup bzo's own
`parseBZWMap` performs (against `materialsByName`, case-insensitively) to
build the `groundMaterial` that `render-world.js`'s `buildGround` textures the
plane from. A map that gives neither keeps the `std_ground` checkerboard
every other map already gets.

## A pad flush with the ground

An obstacle with **no height, sitting on the ground** -- `size w d 0` at
`position x y 0`, which is exactly how BZW writes a flat base -- is a pad rather
than a block, and bzo makes it passable to tanks and to shots whether or not the
map says `drivethrough`. Upstream's own words, on the base
(`BaseBuilding.cxx:77`): *"if a base is just the ground (z == 0 && height == 0)
no collision -- ground is already handled".*

A pad that also carries a material or a `phydrv` is a different story on
upstream, which builds it as a mesh and then discards the side faces it cannot
plane -- see **Zero-area mesh faces**.

Upstream writes that guard on the base alone, because a zero-height box is
vanishingly rare there. Its box arithmetic has none, and the case that shows the
difference is a **burrowed** tank: `BU` drives below zero, so its own span reaches
up through a pad's `[0, 0]` and it stops dead on one.

**A zero-height *box* still needs a real bzfs to agree it is one shape, not
six degenerate ones.** `CustomBox::read` (`isOldBox`) takes bzo's own fast,
always-valid path only while a box states nothing beyond
`position`/`size`/`rotation`/passability -- a face selector, `phydrv`, or any
material property at all (a bare `color` included) switches it to the general
path every other transformed obstacle takes, which builds the box as eight
explicit corners. At `size w d 0` the four "top" corners land exactly on the
four "bottom" ones, so all four side faces collapse to zero area -- real bzfs
drops each one with an "invalid mesh face" warning and keeps going (harmless:
the top/bottom faces are still four *distinct* corners each, so the pad still
draws flat and still collides the way this section describes; only its
invisible vertical edge is what is missing). `maps/bzo.bzw`'s four
team-coloured spawn pads hit exactly this -- `color` plus `size ... 0` -- and
carry `size ... 0.01` instead for that reason: visually flush, but a real
plane for upstream to build a side face from, so the map loads silently on a
real `bzfs` as well as on bzo's own.

A pad is still drawn, and still labelled by the debug labels: the passability
flags are read only by the collision code, never by the renderer. That is what
makes a pad useful for marking ground -- `maps/bzo.bzw` puts a named one under
every flag zone, so `L_Laser` and friends label the whole ring.

A map option only ever turns a switch **on**, which is how a bzfs switch behaves:
nothing in a map turns off something the server config enabled.

The options that carry a *value* rather than flip a switch are the exception,
and they differ from each other. `-st`, `-sw`, `-time`, `-mps` and `-mts` take
the larger of the map's number and the config's, because every one of them is
a switch that happens to be spelled with a number. `-ms` **replaces** the
config's `shotMaxActive` outright: upstream reads
a map's `options` block where `-world` sits on its command line, so the map's
number is simply the later assignment. Changing it re-derives the sustained
fire rate from `shotRange / shotSpeed / shotMaxActive`, since `maxShots` slots
each held for one reload works out to one shot per `_reloadTime / maxShots`; a
`shotReloadTime` pinned in `server.json` still wins, and a map stating
`_reloadTime` replaces the basis -- see **Shots** in [bzdb.md](bzdb.md).
`-sl` replaces the config's `shotLimits` for the flag it names and leaves the
others as the config set them. `-mp <count>` replaces `maxPlayers` the same
way, and both forms may be given: `-mp 20` with `-mp 10,10,10,10,10,10` is
20 tanks, at most 10 a team.
`-ms 0` means "tanks cannot shoot", and bzo reads it that way too
(`CmdLineOptions.cxx:897-909`, which warns and then honours it). Only a
*negative* or unparseable count becomes one shot, upstream's own split. A
world with no slots refuses every shot at both ends -- the client's fire gate
has nothing to fire into, and the server refuses fatally rather than as a slot
overrun, so warning mode does not let one through either. The shot bar and its
XR panel are hidden rather than drawn empty, and the load says
`Shots: no shot slots -- tanks cannot shoot on this world`. `server.json`'s
own `shotMaxActive` takes zero the same way, since that is where bzo keeps
what upstream keeps on its command line. `maps/noshots.bzw` is the map that
demonstrates it -- an `options` block holds one shot count, so this is a
map-wide setting that cannot share a map with anything else, the same as
`nowalls.bzw` and `water.bzw`.

`-s` replaces `superFlags.count` the same way and for the same reason. Its count
is optional, and upstream turns anything unparseable *or zero* into 16 -- `atoi`
gives 0 for a missing count and 0 is then overwritten -- so `-s`, `-s 0` and
`-s 16` are all sixteen flags and none of them are none. `+s` differs from `-s`
only in marking every slot `required`, which keeps all of them in the world at
once where `-s` lets a slot sit empty between insertions; bzo has only the
insertion schedule, so it reads both spellings the same way.

**A map that names any flags decides its flags alone.** `+f`, `-s` or `+s` in
its `options` block replaces the server's flag settings rather than adding to
them: a map with only `+f SW{2}` gets its zone flags and two Shock Waves, and
no random slots whatever server.json's `superFlags.count` says. A map that
names none -- a generated world included -- takes server.json's `superFlags`
and `requiredFlags` (each a `+f` value, so `["good", "bad"]` is bzfs's
`+f good +f bad`). Upstream adds a map's `+f` to the command line's; bzo lets
a map say "only these", since `-s 0` cannot.

`-set _maxFlagGrabs` is a plain BZDB assignment, so the map's number replaces the
config's `maxFlagGrabs` as `-ms` and `-s` do. Only the server acts on it -- it is
read on grab and spent on drop -- but it rides into the `init` payload anyway,
which is bzo's equivalent of upstream shipping every BZDB var to clients whether
the client reads it or not.

`-set _wingsJumpCount` and `-set _maxBumpHeight` are the same assignment again,
each replacing its own `server.json` key (`wingsJumpCount`, `maxBumpHeight`).
`_maxBumpHeight` is purely a client value -- bzo's bump-climb is resolved on the
client alone, `server.js` never runs a tank's motion itself -- so unlike the
others it does nothing the server acts on directly; it rides `GAME_CONFIG` to
the client the same way regardless, which is what `resolveTankStep` reads
instead of the module's own default.

`-srvmsg` accumulates: every occurrence is another line, in map order, and a
single occurrence may carry more than one by writing a literal `\n` inside it.
Upstream joins them with that same marker and splits them again on the way out
(`bzfs.cxx:2507`), so both spellings mean the same thing. The text is taken off
the raw line rather than from the split tokens, because its own spacing is part
of it -- upstream reads a quoted argument as one token and never touches the
inside.

The lines go out as ordinary **server chat to the player who just joined**, which
is how upstream sends them, and is why they are not `motd`. A BZFlag client is
sent them by the server on joining; a bzo client reads them from the world it
loads.

| bzo | upstream | what it is |
|---|---|---|
| a map's `-srvmsg` | `-srvmsg` | said to each player on join, after the join completes |
| `motd` in `server.json` | *nothing* | the label the entry dialog shows before anyone joins |
| `description` in `server.json` | `-publictitle` | the blurb a public server list shows |

Upstream has **no server MOTD at all.** Its `MessageOfTheDay` (`src/bzflag/motd.cxx`)
is a *client* feature: the client fetches `BZDB.get("motdServer")` over HTTP and
shows a BZFlag project announcement, which no game server has any say in. bzo's
`motd` is its own thing and keeps its own name; the one upstream option it
resembles is `-srvmsg`, and the two are kept apart because they speak at
different moments -- one before you join, one after.

`-admsg` accumulates and splits the same way `-srvmsg` does, but is said to
everyone already on the server on a repeating 15-minute timer
(`bzfs.cxx:7555-7591`) rather than once to a player as they join. Upstream also
takes a file-backed multi-line form (`textChunker`, the same mechanism
`-helpmsg` uses); bzo has only the inline-text form.

**Not read: `-helpmsg`.** Upstream itself refuses this one from a world file --
`checkFromWorldFile` (`CmdLineOptions.cxx:337-344`) rejects `-helpmsg` (and a
handful of others) the moment it sees one written in a map rather than typed on
the server's own command line, because its argument is a **path on the
server's filesystem** that the option then reads and serves back over `/help
<name>`. A map is not command-line-typed trust upstream is willing to extend a
file read to, and bzo's map is even less trusted than upstream's: every option
here arrives through a map's `options` block, and a map is not only something
an operator hand-wrote -- `server/remote-world-import.cjs` reconstructs one
from whatever a live BZFlag server on the internet answered, minutes before
bzo ever reads its `options` block. Reading a mapper-named path off local disk
on the strength of that would be worse than upstream, not merely behind it, so
this stays unread on purpose rather than pending.

`-f` is a switch that happens to name its target: disallows accumulate, nothing
puts one back, and `good` or `bad` takes a whole quality out at once. It filters
the pool a slot draws from, next to the two types the game style already forbids
(`JP` or `NJ` by the jumping switch, `R` on a `+r` world). A `+f` or a
`zoneflag` of a type `-f` names is still laid, as upstream's is, so `-f good
-f bad` with zone flags gives a world of those alone. A `+f` or a
`zoneflag` of a type `-f` names is still laid, as upstream's is: `-f good -f
bad` with zone flags gives a world of those alone.

`+f <abbrev>[{count}]` pins that many of one type in the world, one by default;
`+f good` or `+f bad` pins one of every type of that quality. They are placed
after the team flags and before the zone flags, spawn anywhere a `flag` zone
does not claim them, and a forbidden type is skipped (`addRequiredFlags` in
`server/bzw-parse.cjs`). A map that names any `+f`, `-s` or `+s` decides its
flags alone; one that names none takes `server.json`'s `requiredFlags` and
`superFlags`.

`-mp` with no explicit `-c` or `-offa` implies team play when it enables any
team other than rogue and observer.

`-rabbit` is the one option here that turns something *off*: Rabbit Chase has no
colour teams, so it zeroes every colour team's limit whatever the config or an
earlier `-c` asked for, and says so on load. That is upstream's own behaviour
(`CmdLineOptions.cxx:1586`) and it is what makes Rabbit Chase and CTF mutually
exclusive -- upstream complains about the pair and lets Rabbit Chase win
whichever order they arrive in. A map with bases still loads; they simply stand
there with no team to own them.

The style argument is optional and names one of upstream's three: `score` picks
the rabbit by ranking, `killer` gives it to whoever shot the last one, `random`
replaces the ranking with a random number. A bare `-rabbit` is `score`, and so
is a style bzfs would not recognise -- it leaves the argument unconsumed rather
than rejecting the switch.

A map with no `world` block gets upstream's own default: `_worldSize` 800, which
is the full width, so the world spans +/-400.

```
world
  size        400.0
  flagHeight  10.0
end
```

(`size` is the half width -- see **Coordinates**, above -- and `flagHeight` is
one of the three more fields below; a bare `name` line is neither upstream's
nor bzo's, and is read and dropped like any other unhandled token.)

## Map physics

`-set <name> <value>` sets a world variable; [bzdb.md](bzdb.md) lists every
one bzo reads, with its default. Upstream locks these
(`StateDatabase::Locked` in `globalDBItems`, `src/common/global.cxx`): the
server owns the value and every client is told it. A map's value replaces the
server's, the same plain assignment `-ms` gets.

A `-set` value may be a formula, as upstream's BZDB evaluates one -- `-set
_boxHeight 12*_muzzleHeight` -- over the block's other `-set` lines and
upstream's defaults. The whole block is read before any of it is used, as
upstream reads the options block before the world, so its `_boxBase` sizes the
boxes below it. And where upstream's own default is a formula over a variable
the block changes, the default follows: `_tankLength 5` makes `_tankRadius`
`0.72 * 5`, and with it `_muzzleFront`, `_shockInRadius`, `_wallHeight`,
`_boxHeight`, `_pyrBase` and `_pyrHeight`. A value with spaces in it, such as
a colour, is quoted.

**A world's variables travel as upstream's do: raw.** The server sends its
BZDB in `init` as names and strings (`bzdb`), and each `/set` or `/reset`
after it as a `setVar`, as upstream sends `MsgSetVar`. The browser evaluates
them itself with the same `bzdb` module the server uses (`worldConfig`), over
the server's settings that are not BZDB. A proxied connection gets a bzfs
target's own table the same way, every variable it sent.

**A Map Viewer preview uses the previewed map's variables.** Its world file
carries its `-set` lines raw (`bzdb` in the cached `/maps/<hash>.json`) and its
`-ms` (`gameplay`), and the browser evaluates them over this server's own
settings for as long as that map is on screen -- the map as it would play here.
Jumping and ricochet are not part of it, since bzo forces both on.

## World fields

Three more `world`-block fields, next to `size` -- `CustomWorld.cxx:41-49`:

| BZW | effect |
|---|---|
| `flagHeight <n>` | the ceiling `hasFlagClearance` searches under for a flag to spawn |
| `noWalls` | the world border is not built at all |
| `freeCtfSpawns` | a colour team spawns in any of its `team` zones every life, not only the first and the ones after a capture |

`flagHeight` replaces upstream's `_flagHeight` (default 10), which is not the
altitude a flag spawns *at* -- that is still a random point up to the tallest
obstacle's top, `getMaxObstacleTopY` -- but the clearance above wherever it
lands that has to be clear of any obstacle before the spot is accepted.
`size w d 0`'s own rule applies: 0 is a real value here too, and turns the
clearance search off rather than being read as "unset".

`noWalls` removes the border everywhere it is built -- the server's and the
client's own collision copy, and the visible boundary walls -- so a tank or a
shot can cross the edge of the map in either direction, in every direction at
once. Nothing else about the map changes: the mountains ringing the horizon are
a distant backdrop keyed to `size` alone, on both sides of this project, and
draw exactly as they would with a border in place. `maps/nowalls.bzw` is the
small preview map for this, one marker box on each side where the wall would
otherwise have stood.

`freeCtfSpawns` only changes anything for a colour team that also has a
`base`: `getSpawnPosition`'s base-priority branch (`restartOnBase`, set on join
and after a capture -- see **Team zones** below) is skipped entirely while this
is set, so every death asks a `team` zone or the map-wide random search
instead, the same path rogue and a base-less colour team always take. Upstream
never clears `restartOnBase` while the switch is on either, since the branch
that would clear it is the one being skipped.

## Water

`waterLevel` / `end` (`src/bzfs/CustomWaterLevel.cxx`) -- one flat plane, the
whole width of the world, at a fixed height. A `world`-block-adjacent, map-wide
singleton like `noWalls` above rather than an obstacle: it takes no `name`,
`position`, or `size` of its own, since a map has at most one.

| keyword | effect |
|---|---|
| `height <n>` | the plane's altitude -- bzo's own vertical axis directly, no sign flip |
| `matref <name>`, `color`/`diffuse`, `addtexture`/`texture`, `noradar`, `nolighting`, `dyncol`, `texmat` | the surface's own material, read exactly as a plain obstacle's (see **Materials**) |

Upstream's own words for the gameplay half of it (the porteighty BZW docs
page): "Any tanks that move below this height will be destroyed." bzo reads
this the same way `WorldInfo::getWaterLevel()`'s two upstream callers do --
`playing.cxx:4196`/`:4851`'s `(waterLevel > 0.0f) && (position[2] <= waterLevel)`
kills the tank (`WaterDeath`, "fell in the water" to everyone else, "Tank
Rusted" to the tank itself -- `blowedUpMessage[WaterDeath]`, upstream's own
joke about why it blew up) -- and `validateMovement` checks it on every move,
regardless of anti-cheat mode, the same "map's own gameplay rule, not a cheat
detection" treatment a `death` physics driver already gets. `height > 0` is
upstream's own guard too: a `waterLevel 0` plane sits exactly on the ground
every tank already stands on, so without it the plane would kill on arrival.

**A material with no lines of its own still isn't bare.**
`WorldInfo::makeWaterMaterial` seeds a default -- the `water` stock texture,
tinted, and left off the radar -- if the map's `waterLevel` block names no
material at all, and bzo seeds the same default up front rather than lazily.
bzo has no alpha channel on a plain `color`/`diffuse` line to carry upstream's
own 0.9 default alpha (see **Colour**), so translucency is water's own fixed
property in `render.js` instead of something a tint line can override.

**The surface scrolls, by default.** `WorldInfo::makeWaterMaterial` also seeds
a texture matrix (`texmat->setDynamicShift(0.05f, 0.0f)`) alongside the tint,
a steady drift along U with no motion on V -- the same continuous
`fmod(t * shiftU, 1.0)` cycle `applyTextureMatrix` in `render-world.js` already
drives for a mapper's own `texmat`. bzo seeds this default the same way it
seeds the texture and the tint, so a bare `waterLevel` block scrolls without a
mapper asking; a `texmat <name>` line on the block replaces it with a
different animation, the same override any other default material property
here takes.

**Nothing about collision changes.** A tank or a shot passes through the
plane exactly as it passes through air -- the kill above is a position check
on every move, not a surface anything bounces off or stops at.

**The plane can be seen through, from above or below**, unlike upstream's own
single-sided, depth-writing quad -- a deliberate keep rather than an unnoticed
side effect of `DoubleSide`/`depthWrite: false` in `render-world.js`'s `buildWater`.
See "Intentional deviations from BZFlag" in `AGENTS.md`.

## Weather

`-set _rainType <preset>` (`src/bzflag/WeatherRenderer.cxx`) turns weather
on; the other `_rain*` variables tune it (see **Weather** in
[bzdb.md](bzdb.md)). Nothing shows unless a map names one of upstream's six
presets: `rain`, `snow`, `fatrain`, `frog`, `particle`, `bubble`.
`maps/weather.bzw` names `rain` and puts a small roofed shelter over the
origin to preview the roof culling below; view it through Map Viewer
(`?viewmap=weather.bzw`) -- purely a client render, so no live match is
needed. A server's `/set` of any of them changes the rain as it falls,
upstream's own callbacks (`public/js/weather-vars.mjs` reads them for the
map file and for the live match alike).

Every drop falls (or, for `bubble`, rises) from high above the map, resets
when it reaches the ground or a roof, and -- for the presets that carry
puddles -- leaves a splash there that grows and fades over
`_rainMaxPuddleTime`.

**Drops are textured**: a camera-facing billboard (`frog`, `particle`,
`bubble`), or a non-billboard "cross" of three quads 120 degrees apart that
need not face the camera (`rain`, `snow`, `fatrain`). Upstream's plain `rain`
defaults to a `GL_LINES` streak instead; bzo draws that streak only when a map
sets `_useLineRain`, tinted from `_rainBaseColor` at the drop to
`_rainTopColor` at its tail. `render.js`'s
`WEATHER_PRESETS` is the table of which preset gets which texture, speed,
size, and puddle colour, each a comment's citation away from the
`WeatherRenderer::set()` branch it came from.

**Roof culling is a downward raycast against the same obstacles a shot
collides with**, not upstream's own octree (`RoofTops::getTopHeight`) --
`findShotSegmentImpact` from the `collision` module, re-used rather than ported,
skipping teleporters exactly as upstream's own comment says to ("the physics
for teles is whacked"). Asked once per drop, when it starts a new fall, not
every frame.

**A map with water needs real ground above the waterline for every team that
plays it.** Upstream forces `-fb` on unasked the moment a map's `waterLevel`
is above zero (`bzfs.cxx:1217-1223`, "WARNING: enabling flag and tank spawns on
buildings due to waterLevel"), and clamps the floor of its own random spawn
and flag searches to the waterline (`RandomSpawnPolicy.cxx:93-96`,
`SpawnPolicy.cxx:116-119`) rather than climbing to a real surface -- bzo does
both, in `FLAGS_ON_BUILDINGS` and in `dropSpawnPosition`/
`findValidSpawnPosition`/`findFlagLandingY`. That clamp is a floor, not a
guarantee: a team with no `zone` or `base` above the waterline still lands the
plain random search exactly on the water's own surface, which is the death
line itself (`<=`, both here and upstream), and dies on arrival. `maps/water.bzw`
is the preview map for this, and its own `spawn_zone` names every team
(`team 0 1 2 3 4`) for exactly this reason.

**A flag dropped over open water never rests in it either.**
`findFlagLandingY` returns `null` rather than the waterline itself when
nothing above the waterline qualifies as a landing -- upstream's own
`DropGeometry::dropIt` (`bzfs.cxx`) returns `false` from the same case, the
signal both a team flag's and a superflag's drop act on. A superflag
(`dropFlag` in `server.js`) vanishes instead of landing, the same as when its
last grab is spent. A team flag never vanishes, so it works down upstream's
own chain instead (`WorldInfo::getFlagDropPoint`, `bzfs.cxx:3792-3814`): the
nearest zone naming this team's `safety` (see **Flag safety zones**, below),
else the map centre -- re-dropped against the real geometry there rather than
assumed to be bare ground, since a water map's centre may itself be a
platform -- else the team's own base outright, which needs no test at all: a
base is always a real, already-placed landing. A `safety` zone is a
convenience this chain takes first, not a requirement the map has to supply;
without one, a drop over open water still resolves through the centre or the
base.

## Team zones

A `zone` block's `team <n> [n ...]` marks it a spawn area for BZFlag team
index `n` -- 0 rogue, 1-4 red/green/blue/purple -- and bzo reads it. A zone
may list more than one team, on one line or split across repeats; both
accumulate onto the same zone, the way upstream's own qualifier list does
(`CustomZone.cxx:188-215`).

A team zone is a fallback, and `restartOnBase` decides how often it is asked
for rather than a base's mere existence deciding it. `getSpawnPosition` only
takes the base branch when `restartOnBase` is set, which upstream does on a
join and after a capture (`bzfs.cxx:4006`) and nowhere else -- an ordinary
death, whoever or whatever caused it, leaves it `false` (`bzfs.cxx:3370`, the
unset default `respawnOnBase` every plain kill passes). So a colour team's
first life, and its first life after each capture, spawns on its `base`; every
death in between -- self-destruct, an enemy's shot, even a teammate's -- asks
the zone instead, exactly as it always has for rogue, which can never own a
base at all. Where more than one zone names the same team, one is picked
uniformly at random, the same simplification `getRandomTeamBase` already
makes among a team's bases rather than upstream's area-weighted pick
(`EntryZones::getZonePoint`). The point inside it is dropped onto whatever the
zone actually sits on (`dropSpawnPosition`), the same way a `testSpawn` is,
retrying inside the same zone a couple of dozen times before giving up to the
map-wide random search -- `findFlagSpawnPosition`'s own re-roll, for the same
reason: one crowded or awkward point is not a reason to leave the zone.

`bzo.bzw`'s centre zone carries `team 0`, so rogue spawns there rather than
the plain random search its absent base would otherwise fall to. Each of the
four colour bases also has a small `team`-zoned pad a few units beyond it,
tinted that team's colour the way a flag's pad is tinted the flag's -- so a
red tank's first life, and its first life after a capture, spawns on
`n_red_base`, and every other death spawns on `n_red_spawn` instead, and the
same for the other three.

### Flag safety zones

A zone's `safety <n> [n ...]` accumulates onto the same zone exactly as `team`
does -- upstream reads both in one shared branch of `CustomZone::read`
(`CustomZone.cxx:184-206`) -- but it answers a different question: not where a
team spawns, but where a **team flag lands when it is dropped somewhere
unsafe**. A team flag may never come to rest on an opposing team's base
(anyone grabbing it there would carry it straight into enemy territory and
blow up their own team on the spot), and upstream works down a chain when that
happens: the closest `safety` zone for the flag's team, then the world centre,
then the team's own base as a last resort. bzo's `dropFlag` follows the same
chain, and `getSafetyZonePosition` is the same proximity pick as upstream's
`EntryZones::getClosePoint` -- the nearest matching zone to where the flag
actually came down, not a random one among every match the way a spawn zone
is. `bzo.bzw`'s four team-spawn pads each carry their own team's `safety` too,
so a flag dropped on an enemy base returns to its own team's pad rather than
the map centre.

### Flag spawn zones

`flag <abbrev|good|bad> [...]` (`CustomZone.cxx:80-140`) names flag types that
spawn, and come back after a reset, somewhere in the zone. It puts no flags
into the world -- `zoneflag <type> [count]` does that, and pins the flags it
adds to its own zone -- so it steers the flags that have none: `+f` flags,
and a random `-s` slot by the type it held before its reset, which is when
upstream asks (`WorldInfo::getFlagSpawnPoint`). Several zones naming a type
share it in proportion to their area; a type no zone names spawns anywhere.
A team flag type is refused, as upstream refuses it. `bzo.bzw`'s grey pad
east of the good ring is a `flag SW` zone for its two `+f SW` flags.

### Zone variables

bzo's own. A zone's `set <variable> <value>` lines are world variables a
viewer inside the zone sees in place of the map's: fog for a tunnel or a
cave.

```
zone
  position -440 0 0
  size 34 250 10
  set _fogMode linear
  set _fogStart 10
  set _fogEnd 70
  set _fogColor black
end
```

A zone here is a box: `position` its centre and floor, `size` its half width,
half depth and full height, turned by `rotation`. Upstream reads the height
and uses none of it; a zone stating none reaches all the way up.

A zone may set only what changes how things look, never how anything moves
or is judged: `_fogMode`, `_fogDensity`, `_fogStart`, `_fogEnd`,
`_fogColor`, `_fogNoSky` and `_syncTime` (`zone-vars.mjs`). Anything else is
named in a warning and dropped. A bzo client tests its own view every frame,
a roaming observer's included. A BZFlag client is sent the zone's values as
its tank drives in and the map's back as it leaves, each its own and nobody
else's, so fog in a zone hides the world from those inside it only. Where
zones overlap, the first in the file wins.

A BZFlag server loads the map and skips each `set` line with a warning.

### Plugin lines

A zone line bzo does not read is kept whole for a plugin
(`bz_getMapZones`, [plugins.md](plugins.md)), and a BZFlag server skips it
with a warning. The lap timer's lines are zones of this kind: a zone with
`finishline`, or `checkpoint <order>`, is a line racers cross the way its
`rotation` points.

## World weapons

A `weapon` block is a gun the world owns: it fires on a timer with nobody
driving it, and its shots kill whoever they reach.

| BZW | bzo | notes |
|---|---|---|
| `position x y z` | the muzzle | as for an obstacle |
| `rotation deg` | the aim, around up | `bz_vectorFromRotations` |
| `tilt deg` | the aim, up or down | 0 is level |
| `type <abbrev>` | the firing flag | anything in the flag table; unknown fires a plain shell, as `Flags::Null` does |
| `initdelay s` | the first shot | default 10, measured from when the world was built |
| `delay s [s ...]` | the interval after that | default 10. A **list** is a rhythm upstream cycles a shot at a time |

**A world weapon has no visible component**, upstream or here. It is not an
obstacle: nothing is drawn at its position and it occupies no space, so a map
that wants one to be seen puts a box under it -- which is what every weapon in
`fountains.bzw` has. The `size` a weapon inherits from `WorldFileLocation` is
never read.

**And no name.** `CustomWeapon::read` reads no `name`, and a weapon is not in the
obstacle table to be named in. What upstream gives them instead is one collective
identity: a single `WorldPlayer` pseudo-player for every world weapon on the map,
`Player(ServerPlayer, RogueTeam, "world weapon", "", ComputerPlayer)`, whose
shots are drawn and put on the radar as that player's. It is not on the
scoreboard, because it is not in `remotePlayers`, and bzo keeps it out of the
roster for the same reason.

So a shot from one carries upstream's `ServerPlayer` id and the rogue team, which
is what bzo's `WORLD_WEAPON_PLAYER_ID` and `WORLD_WEAPON_TEAM` are, and it takes
no shot slot and waits on no reload -- there is no tank to answer for it. Being
rogue makes it everybody's enemy, which is what a world weapon should be.

A world weapon's `GM` never runs out of life. Upstream times a missile out
only on the client that fired it, which then ends it everywhere
(`GuidedMissleStrategy.cxx:128`, `:464`). A world weapon has no such client,
so its missile flies until it hits the ground, a building or the world's
edge. bzo drops one that has flown long enough to cross the world twice,
so a missile aimed at the sky still ends.

A tank killed by one gets a death, nobody gets a kill, and the victim's team
loses a point. The notice is upstream's own whole phrase rather than a name:
`gotBlowedUp` throws the "Got shot by " prefix away when the killer has no roster
entry and says **"Killed by the server"**, which every world weapon kill does,
because `lookupPlayer` finds the pseudo-player by name and never by id.

`trigger oncap` and `eventteam <team>` make an event-fired weapon instead of
a timed one: it fires one shot each time that team's flag is captured
(`WorldWeapons.cxx:302`). Upstream also reads `onspawn` and `ondie` and never
fires them, and neither does bzo. A `base`'s own `oncap <flag>`
(`CustomBase.cxx:45`) is the same weapon at the base: it fires that flag's shot
from the base's position along its rotation, level, when the base's team's
flag is captured -- `oncap SW` sets off a shock wave on the losing team's base.
A base a group places fires from where the group put it.

## Groups

`define <name>` / `enddef` collects a template of `box`/`pyramid`/`base`
blocks under a name instead of placing them; `group <name>` places a
transformed copy of that template. `CustomGroup.cxx`, `GroupDefinition`
(`ObstacleMgr.cxx`).

A `group` instance is parsed like any other obstacle -- `name`, `position`,
`rotation` and the four passability keywords all mean what they do on a box --
except `size`, which is a scale factor (`1 1 1` leaves every member at its own
size) rather than a half-extent. Placing an instance composes scale, then
rotation, then position, the same order upstream's `MeshTransform` does, and
applies that to a clone of every obstacle the named `define` holds.

`shift`/`scale`/`spin` are `WorldFileLocation`'s own, more general names for
that same triple -- `position`/`size`/`rotation` are `CustomGroup`'s shorthand
for composing exactly one of each, in that order, and a real map may spell an
instance's placement either way (`ahs3_ironside_battlefield.bzw`'s `table`/
`table-complete`/`fence` groups all use `shift`/`spin` rather than `position`/
`rotation`). bzo reads `shift` as `position`'s exact equivalent on **any**
obstacle, group or not -- a pure translation never distorts a shape, so the
two spellings are the same operation, not an approximation of each other.
`scale` is read the same as `size` inside a `group`.

`spin <deg> <ax> <ay> <az>` is read as `rotation <deg>`'s equivalent, again on
any obstacle, when its axis is the map's own vertical (`0 0 1` or `0 0 -1`,
the latter negating the angle). A box or pyramid whose own lines tip it -- a
`spin` about any other axis, a `shear`, or a `scale` -- is built as upstream
builds it (`CustomBox.cxx:314-320`): a mesh at its `position`, `size` and
`rotation`, then its `shift`, `scale`, `shear` and `spin` lines applied in the
order written, its walls and caps keeping their look. A base or teleporter
with a tilted `spin` is counted for the load to name.
On a `group` it is read in full, with the group's `shear` and the rest of
its transform, as upstream's ordered `MeshTransform` (`CustomGroup.cxx:
129-139`), and applied to every mesh the group places. A box or pyramid
upstream builds as a mesh -- one with a material, a face selector, `texsize`,
`texoffset` or `phydrv` -- becomes one and tips with the group, its walls and
caps keeping their look. A plain one, a base or a teleporter stays upright,
as upstream keeps it (`MeshTransform::Tool::modifyOldStyle`): its position
takes the whole transform, each size the length its own axis comes out at,
and its heading wherever its x axis now points; a group that turns it upside
down flips a pyramid over.
`bmbz.ducatileague.org:5172`'s helicopter tail rotors are a `group` spun
90° about `0 1 0` around a spinning `blades` mesh.

A group's `shift`, `scale` and vertical `spin` act in the order written, as
upstream's do: `shift 0 600 0` then `spin 120 0 0 1` carries the shift round
the map's centre, where `spin` then `shift` turns the group in place. A
`scale` unequal across x and y after a spin leans the axes, and is placed
as a tipped group is. A group's `team` sets the team of every base it
places, an outer group's over an inner one's.

**All of that is about a `box`, a `pyramid` or a `group` line.** On anything
that builds a mesh, the same four keywords are read as upstream's own
`MeshTransform` instead, with none of those limits -- see **Mesh transforms**
below.

A `define` may itself hold `group` instances of other definitions, and bzo
recurses into them the way `GroupDefinition::makeGroups` does -- a definition
that names itself again while still being placed, directly or through others,
is the one case that stops rather than recursing forever, logged once as
"avoided recursion" the way upstream's own `active` guard does. Ordinary
nesting, and the same definition placed from two unrelated places, are both
just more obstacles.

A member with no `name` of its own is given one for its position in the
`define`, the same way an unnamed top-level obstacle is named for its position
in the file. Either way, the finished name is prefixed with the instance it
came from -- the `group` line's own `name` if it gave one, otherwise
`<definition>#<n>` counting earlier instances of the same definition *within
that one enclosing definition*, so a nested definition placed from two
different parents starts back at `#0` under each. Nesting composes the prefix
the same way: an unnamed box two levels deep in `bzo.bzw`'s example reads
`table-complete#0:table#0:B0`. `maps/bzo.bzw` carries a two-instance example
of its own.

`drivethrough`/`shootthrough`/`ricochet` on the `group` line add permission to
whatever a member already has rather than replacing it, and apply to a member
of any type. `matref`/`addtexture`, `tint` and `phydrv` are read too, but none
follows that same only-if-unset shape, and none touches a plain box or
pyramid member at all -- all three are mesh-only upstream
(`ObstacleModifier::execute`, `ObstacleModifier.cxx:179-223`), and opposite
rules from each other on a mesh's own faces: a `matref`/`addtexture` line
*replaces* every face's material outright, unconditionally, while `phydrv`
only ever touches a face that *already* names some driver -- a face with none
stays driver-less under a moving group. See **Physics drivers** and
**Materials** above for what a mapper can rely on from each.

`matswap <from> <to>` trades one material for another on this placement's
mesh faces (`CustomGroup.cxx:98-118`): every face wearing `from` wears `to`
instead, by the material itself, so a face that changed its material with an
inline line after its `matref` is a different material and is left alone. A
pair of lines naming each other trades both, which is how one `define` is
placed once in a team's colours and once, spun round, in the other's. A
placement's own `matref`/`addtexture` wins over its swaps, and an outer
placement's swap applies to what an inner one has already swapped
(`ObstacleModifier.cxx:104-142`).

`tint <r g b [a]>` multiplies each mesh face's diffuse component-wise rather
than replacing it (`getTintedMaterial`, `ObstacleModifier.cxx:158-176` --
ambient, specular and emission are left alone there on purpose), which is how
one `define` gets placed in several colours without a material per copy. It
is applied *after* whatever `matref`/`addtexture` the same instance states,
so an instance can replace a material and tint the replacement in one block.
A face with no diffuse of its own starts from `BzMaterial`'s opaque white, so
the tint simply becomes the colour. Nested instances multiply: a `tint 0.5
0.5 0.5` inside a `define` placed by a `tint 0.5 1 1` instance lands at
`0.25 0.5 0.5`, the same product upstream composes in
`ObstacleModifier`'s own constructor.

A `teleporter` in a `define` is placed the same way any other member is --
named `t<n>` for its place in the definition if it gave no name of its own,
the same default a plain top-level teleporter gets, then instance-prefixed
like everything else. It only becomes a real, linkable face once an instance
actually places it, which is also where upstream draws the line: a `link`
block is never itself scoped inside a `define` (`CustomLink::usesGroupDef` is
`false`), so it cannot know which instance it means. A `link` naming an
endpoint by its bare, unprefixed name only ever matches a plain top-level
teleporter -- to reach one or more instances of a defined one, write the
`link` at the map's own top level with a glob pattern (`*` and `?`) against
the instance-prefixed name each one actually gets, the same wildcard matching
upstream's own `LinkManager::findTelesByName` does, and the same mechanism
bzo already had for any other teleporter link. A real map may already rely on
this: `ahs3_ironside_battlefield.bzw`'s own links use patterns like `topf:*`.

`transform` names a list of `shift`/`scale`/`shear`/`spin` lines once, and
`xform <name>` splices them in wherever it stands -- on a box, a pyramid, a
mesh or one of its primitives, a `group`, or another `transform`
(`CustomMeshTransform.cxx`, `WorldFileLocation.cxx:99`). As upstream's
`findTransform` does, the name is looked up when the `xform` is read -- so the
`transform` comes first -- by number for its place in the file, else by its
exact name; one not found is named on load. A box or pyramid with an `xform`
is built as a mesh, the same as any box with a transform of its own.

## Mesh and its primitives

`mesh` is parsed, textured, placed through `group` instances, debug-labelled,
radar-drawn, and collided with (a tank and a shot both stop at a mesh face,
per face-level `drivethrough`/`shootthrough`, a tank slides off one the same
way it slides off a box corner, and the oriented tank box is its own precise
case rather than a circle standing in for it) -- see **Groups** above.

### Zero-area mesh faces

A face needs three vertices that are not collinear to have a plane at all.
Upstream looks for them the thorough way -- `MeshFace::finalize`
(`MeshFace.cxx:80-129`) tries every vertex triple and keeps the largest cross
product -- and when the best one is still below `1.0e-20` it logs
`invalid mesh face`, sets the face's `vertexCount` to 0, and loads the world
anyway. bzo runs the same test at the same threshold, drops the same faces, and
names the obstacles it dropped them from in one line in the server log.

The case that reaches this in practice is a **flush obstacle upstream builds as
a mesh**. A box or pyramid stating a face list, a `phydrv`, a material,
`texsize` or `texoffset` clears `isOldBox`/`isOldPyramid` and becomes a mesh
rather than a `BoxBuilding`/`PyramidBuilding` (`CustomBox.cxx:304`), and with
one dimension at zero its four side faces each collapse to a line -- four
warnings, one per side, on every world load. Only the *sides* go: the top and
bottom keep their real area and their driver.

bzo keeps such an obstacle a box, so those faces never exist here and the test
above cannot see them. It reports the shape instead, naming any zero-size box
or pyramid that carries a material or a `phydrv`, and warns rather than
repairs: upstream plays on without the faces, and whether the pad wanted a
height is the map's decision.

A flush obstacle that states none of those keywords is not involved. It stays a
`BoxBuilding` upstream too, with no faces to be degenerate -- see **A pad flush
with the ground**.

### Mesh transforms

`shift`, `scale`, `shear` and `spin` on a block that builds a mesh -- `mesh`
itself, and the `tetra`, `cone`/`meshpyr`, `arc`/`meshbox` and `sphere`
primitives -- are upstream's `MeshTransform` (`src/game/MeshTransform.cxx`),
ported rather than approximated. They are **one ordered list, not four
settings**: each line appends, the list folds into a single 4x4 in the order
written, and every point of the finished mesh goes through it. So two `spin`s
about different axes, or a `scale` on either side of a `shift`, all mean what
reading them top to bottom says they mean, and a block may state the same
keyword more than once.

None of the limits that apply to a box hold here. A mesh is a bag of
arbitrary points, so `shear` and a `spin` about any axis at all have exact
answers on it -- `tricolor.bzw` leans on this, with fifteen off-list `spin`s
on plain meshes and 225 more on its `arc`s.

`position`/`size`/`rotation` on the same block are the older spelling of one
scale, one spin about the vertical and one shift. Upstream builds those three
first and then appends whatever list the block stated
(`CustomMesh::writeToGroupDef`, and its siblings on each primitive), so a
block may use both and the trio happens first. bzo composes them the same
way, and a `group` instance's own transform applies after all of it, matching
the point where upstream's obstacle modifier runs.

Normals go through the matrix's cofactor rather than the matrix, so a
non-uniform `scale` leaves them perpendicular to the surface they belong to,
and a transform whose determinant is negative -- a mirroring one -- flips
every normal, upstream's own `Tool::modifyNormal`.

A named `transform` block's lines join a mesh's own through `xform <name>`;
see **Groups** above.

### Repeated meshes are drawn once

Nothing a mapper writes changes for this; it is how bzo keeps a big map
cheap to draw. A `define` placed by passable `group` instances (nothing
collides with any of its faces) is held once as a template in its own frame
and drawn from it at each placement (#153); an instance naming its own
material, tint or `phydrv` gets a template of its own. A compiled world writes
every placement out in full, so at load the server also matches meshes that
differ only by position and a turn about the vertical, vertex for vertex,
and draws each shape once per handedness (`instanceRepeatedMeshes` in
`server.js`). Spinning meshes, see-through materials and tipped placements
are left expanded. Every copy stays in the world for collision and the radar,
and the counts (`instanced ... groups, ... templates`) go to the server log
and to each player on entry with the map's other messages.

A face with no `texcoords` takes them from where its vertices land, as
upstream's `MeshSceneNodeGenerator::makeTexcoords` does, so its tiling follows
a placement's `scale`. Such a `define` gets a template per scale, and a scale
used by one placement alone is drawn from that placement's own copy.

### Banners wave

A thin upright box in a mesh, up to 4 a side, whose two broad faces wear the
`flag` texture and whose one upright edge stands against the rest of the mesh,
is drawn as cloth rippling on the game flags' waves (`map-banners.mjs`). It
hangs from that edge, faces the way the box did, and keeps the face's colour,
texcoords and `texmat`. Upstream has no such animation, so a BZFlag client
draws the box.

### Draw info

`drawInfo { ... }` is upstream's render-optimized copy of a mesh's surface --
a flat corner table and a set of OpenGL draw commands over it -- and where a
mesh states one it is what upstream *draws*. `MeshSceneNode` is built from
it, and the mesh's own `face` list is left to collision alone;
`MeshSceneNodeGenerator`, the per-face path everything else in this document
describes, is what a mesh *without* one takes. bzo splits the same way:
these faces reach the screen, the `face` list reaches the collision module.

**A mesh may state nothing else.** Every tank model in `RatsNest.bzw` is
written that way -- vertices, normals, texcoords and a `drawInfo`, with no
`face` at all -- which makes it decoration a tank drives straight through,
and which is why such a mesh used to draw as nothing here.

**`decorative`**, stated on a mesh that has a `drawInfo`, makes the mesh and
every face of it passable to tanks and shots, a thing only to look at
(`CustomMesh.cxx:204`); a map that had not said so is told on load. On a mesh
without a `drawInfo` it does nothing, as upstream.

What is read:

- `corner <vertex> <normal> <texcoord>` -- one entry in the corner table,
  indexing the mesh's own pools.
- `vertex`/`normal`/`texcoord` inside the block -- pools of its own, which
  *replace* the mesh's for drawing (`MeshDrawInfo::clientSetup`, `:464-478`).
- `lod` / `matref <name>` / the draw commands inside -- `tris`, `tristrip`,
  `trifan`, `quads`, `quadstrip` and `polygon` are each expanded into the
  faces they stand for, with GL's own windings. `lines`/`lineloop`/
  `linestrip`/`points` are drawn as one-pixel lines and points, as upstream
  draws them, a line taking its material's texture along its own texcoords.
  Nothing collides with them. `bzo.bzw`'s spinning dodecahedron is one.
- `angvel <degrees/sec>` -- see below.

Only the **first** `lod` is used. Upstream picks one per frame by
`lengthPerPixel` against the screen size (`MeshSceneNode::notifyStyleChange`);
bzo has no LOD machinery and takes the one a map lists first, which is the
highest detail. `radarlod` is walked and dropped -- bzo's radar draws an
obstacle's footprint rather than mesh geometry. `extents`, `center`, `sphere`
and `option` are bounds and hints bzo derives for itself, and `dlist` asks
for a display list, which WebGL has no equivalent of.

A `drawInfo` block owns every line until its own `end`, the way
`MeshDrawInfo::parse` consumes the stream. That matters: half its vocabulary
is shared with the top level, and a `sphere` bounding hint inside a draw set
would otherwise open a sphere obstacle in the middle of a mesh.

- `angvel <degrees/sec>` -- a continuous spin, upstream's own `MeshDrawInfo`
  animation, read from inside the `drawInfo` block where upstream reads it
  (`MeshDrawInfo.cxx:910-926`) and also accepted as a plain mesh-level
  property, which is how a remote import spells it after the wire protocol
  has dropped the block around it. Since upstream gives a hand-authored spin
  no pivot of its own (it turns about world origin unless placed through a
  `group`, in which case it turns about wherever that instance's own local
  origin landed), bzo pivots the same way: about the mesh's own local
  (0,0,0), placed by however many `group` instances (if any) it took to reach
  the world. The spin is about the mesh's own local up, carried through those
  same groups, so a group spun off vertical tips the spin axis with it
  (`MeshDrawMgr::executeSet`'s `glRotatef` about Z inside the transform).
  Purely visual -- a spinning mesh's faces collide and block shots
  exactly as if they never moved.

All six primitives that expand to a mesh upstream are read too:

- **`tetra`** parses its four vertices and per-face materials, corrects the
  vertex winding the same way upstream's own `TetraBuilding::checkVertexOrder`
  does, and builds a real four-face mesh.
- **`cone`/`meshpyr`** and **`arc`/`meshbox`** are each upstream's own same
  generator built two ways (`CustomCone.cxx`, `CustomArc.cxx` --
  `meshpyr`/`meshbox` just built with `pyramid=true`/`box=true`) -- position,
  size, a `divisions`-sided sweep (`angle`, defaulting to a full 360 degrees),
  per-face materials, `texsize`, `smoothbounce`/`flatshading`, and each one's
  own further difference: a `meshpyr`'s `flipz`; an `arc`'s own `ratio` (1,
  the default, collapses its inner radius to zero, an ordinary solid wedge or
  disc; anything less is a genuinely hollow tube, with its own `inside`
  wall).
- **`sphere`** (`CustomSphere.cxx`/`SphereObstacle.cxx`) -- `radius` (setting
  all three axes of `size` at once, for a true sphere rather than an
  ellipsoid), `divisions`, `hemisphere`/`hemi` (a dome, closed by a flat
  `bottom` disc rather than a matching lower half), and the same
  `texsize`/`smoothbounce`/`flatshading`/materials (`edge`, `bottom`) as the
  others. Defaults to `position 0 0 10` rather than the origin, so a mapper
  who never states one still gets a radius-10 sphere resting on the ground.

All four build a real explicit-texcoord (and, unless `flatshading`/a
`meshpyr`'s own default says otherwise, smooth-normal) mesh, matching
upstream's own wrap-around texturing rather than falling back to bzo's
per-face auto-planar UV. See `docs/bzw-plan.md`'s "Mesh geometry" for what is
still left on the mesh side generally (mainly a perf pass merging
same-material triangles).

## Physics drivers

`physics` / `end` (`CustomPhysicsDriver.cxx`, `PhysicsDriver.cxx`) defines a
named driver, which `phydrv <name>` then references directly from a `box`,
a `pyramid`, or a `mesh` face (its own per-face property, the way a face's
own `matref` is). A `group` instance's own `phydrv` line reaches a mesh
member's faces too, but not as an override a member can leave unset: it
replaces the driver on whichever faces already name *some* driver, and
leaves a face with none alone -- see **Groups**, and it never touches a
plain box or pyramid member regardless of whether that member set its own.

- `name <string>` -- what `phydrv` looks it up by, or its file-order index
  the same digit-first way a numberless `material` resolves a numeric
  `matref` (see **Materials**).
- `linear <x> <y> <z>` -- a velocity added to a tank resting on a surface
  naming this driver: the vertical component always, the horizontal only
  while the tank is on the ground. A jump pad, a conveyor belt and an
  elevator are all this, in different directions. "Resting on" means
  actually solid -- upstream only ever assigns a driver from a surface a
  tank was expelled by (`LocalPlayer.cxx:617-624`, `:771-780`), so a
  `drivethrough` face never supplies one, mesh included.
- `death <message>` -- kills a tank outright instead of pushing it, showing
  the rest of the line verbatim as the reason, the same `killed` message
  a self-destruct or a run-over already sends. Unlike `linear`, this one
  reaches a `drivethrough` face too: upstream checks it a different way
  (`LocalPlayer::getHitBuilding`/`collectInsideBuildings`,
  LocalPlayer.cxx:927-937, 986-992), against any face the tank's box
  currently overlaps, before ever asking whether that face blocks anything.
- `angular <rotations/s> <x> <y>` -- a turntable: a tank resting on it turns
  with it and is carried round the point `x y` at the speed a point that far
  out has (`LocalPlayer.cxx:416-425`). Like the horizontal `linear`, only
  while the tank is on the surface.
- `slide <seconds>` -- ice: a tank resting on it keeps the velocity it has,
  and the stick only adds to it, reaching full speed over this many seconds
  (`LocalPlayer::doSlideMotion`, the same motion `_wingsSlideTime` gives
  Wings in the air). Let go and it coasts on; turn and it keeps going the
  way it was going. 0 or less is no slide. A slide driver's own horizontal
  `linear` and its `angular` are never applied, only its vertical `linear`
  (`LocalPlayer.cxx:405-426`).

`radial` is parsed by upstream itself
and never applied by any of its own renderers either -- no client code anywhere reads
`PhysicsDriver::getRadialVel`/`getRadialPos` -- so bzo treats it the same
way, permanently rather than provisionally.

## What is ignored

Anything not listed above is skipped, which means a map using it loads and
plays with that part of it missing. None of it is declined on purpose: each is
something bzo does not do *yet*, and where upstream's behaviour is known, the
intent is to match it and to say here where bzo deliberately does not.

Not skipped silently, though. Every keyword and every server option a map
states that no part of bzo reads is counted as it is dropped, named in the
server log, and written into the map's own `-srvmsg` lines so a player sees
what the map asked for and did not get. `scripts/survey-live-maps.mjs` imports
live maps through a running bzo and reports what that bzo said, rather than
holding an opinion of its own about what is supported.

The notable absences:

- **`texsize`/`texoffset` on a `material` block or a `matref`** -- upstream's
  materials have neither; they belong to the obstacle or its face. See
  **Materials** above for what a material *does* read now (`addtexture`/
  `texture` against bzo's own stock assets, `color`/`diffuse`, `noradar`,
  `nolighting`, `dyncol`/`texmat`, `alphathresh`, and -- see **Transparency
  flags** and **Lighting** there -- `nosorting`/`notexalpha`/`notexcolor` and
  `specular`/`shininess`/`emission`, and `noculling` on a `drawInfo` face;
  `ambient` and `groupAlpha` are read but never applied, each matching what
  upstream does with its own).
- **A `-set` variable not in [bzdb.md](bzdb.md)** -- kept and passed to
  clients, changing nothing. A map that sets one is named on load.

A map that needs any of these is not rejected -- it is worth knowing that it
loaded rather than that it loaded *correctly*.
