# Tank Model Format

`bzo` tank models are OBJ files whose object names define gameplay/render roles.
The renderer should work across simple, detailed, and custom tracked vehicles by
discovering these named parts instead of hardcoding a single model layout.

A model is authored as an OBJ conventionally is: standing on +Y, facing -Z,
with its starboard on +X. The renderer turns it once as it loads to stand as
upstream's tank does, on +Z facing +X.

That orientation is deliberate, though upstream's own `misc/tank.obj` stands
on +Z facing +X. It is what Blender's OBJ importer and exporter assume by
default (Up Y, Forward -Z), so a model opens upright and facing Blender's
Front view, and saves back unchanged, with no axis settings to remember --
and it is how most other tools and shared models write an OBJ. The scripts
that extract upstream's tank (`scripts/split-bzflag-tank.mjs`,
`scripts/extract-bzflag-lod-tanks.mjs`) turn it into this orientation. Do not
store a model in upstream's axes.

## Goals

- Preserve original BZFlag tank naming where it exists
- Support richer `bzo` tank models with split tread and wheel parts
- Keep tread texture animation generic across multiple vehicle styles
- Make model differences live mostly in OBJ files, not renderer forks

## Core Object Names

These names are the primary contract for all tank models:

- `body`
- `turret`
- `barrel`

These match upstream BZFlag naming and should be preferred whenever possible.

Flat-screen first-person views hide `turret` and `barrel`, both for the player
and for observers riding a player or driving their own phantom tank. Keep
details that should disappear with the gun in those objects. The body and
running gear stay visible; the camera sits at the barrel's height or 0.2 units
above the body's highest point, whichever is higher. This changes only the
view: shots always use the stock gameplay muzzle. XR keeps the turret and
barrel visible as a reference for the tank's heading.

The turret and barrel bob together in the preview and in play. Home uses only
the smooth idle motion, independent of automatic rotation or dragging. In play,
the motion grows with driving and turning, up to 0.03 units from their authored
positions. Their navigation lights follow the turret. Hidden cockpit parts
return to rest, and neither the hull nor the camera bobs. This animates mesh
positions without changing geometry, materials or gameplay.

## Flag Mount

Every tank must include two single-vertex OBJ point objects, in the same model
coordinates as its meshes:

```text
o flagMount
v 0.000000 2.050000 0.000000
p -1

o flagDirection
v 0.000000 3.050000 0.000000
p -1
```

`flagMount` is the pole's attachment on the turret. The vector from that point
to `flagDirection` defines its upward axis; its length does not change the
standard pole or cloth size. Both points must be finite, distinct, and the
direction must rise along +Y. These are metadata, never rendered geometry or
explosion pieces. Missing or invalid markers keep a model out of the picker;
server-supplied models follow the same requirement as bundled models.

The stock BZFlag mount is upright at top center. Other bundled tanks mount
their pole on a rear turret shoulder and lean it aft and slightly outward.
The visual mount follows the turret's animation and the tank's transform,
independently of cockpit part visibility. The cloth turns toward the viewer
around that pole axis. Gameplay flag coordinates, flight, pickup and dropping
do not read the mount.

Home shows a flag in the selected team's color on this same mount. In-game
the mount displays only the flag actually being carried. The preview shares
the game's animated cloth; carried flags retain the existing batched rendering.

## Tread Object Names

### Upstream BZFlag-compatible names

- `ltread`
- `rtread`

These are accepted as the simple fallback for left and right treads.

Within each object, put the outer and inner running surfaces in material slot
0, then the side faces in slot 1. The renderer scrolls slot 0 and gives slot 1
the stationary tread-side texture. Wind the side faces outward so they remain
visible with back-face culling. For the running surfaces, `u` goes across the
belt and `v` along it; the renderer rotates the image a quarter turn. Increasing
`v` must travel toward the rear along the bottom run. A scale of 0.5 UV units
per world unit matches the current animation speed. Measure distance around
the belt rather than assigning equal UV spans to unequal segments.

### Expanded `bzo` names

- `leftTreadMiddle`
- `leftTreadFrontCap`
- `leftTreadRearCap`
- `rightTreadMiddle`
- `rightTreadFrontCap`
- `rightTreadRearCap`

These allow the renderer to apply different materials to belt runs versus end caps.

### Additional accepted aliases

- `leftTrack`
- `rightTrack`
- `tread_belt_left`
- `tread_belt_right`
- `tread_cap_left_front`
- `tread_cap_left_rear`
- `tread_cap_right_front`
- `tread_cap_right_rear`

## Wheel Object Names

Preferred wheel names are per-side and numerically indexed:

- `leftWheel1`
- `leftWheel2`
- `leftWheel3`
- `leftWheel4`
- `rightWheel1`
- `rightWheel2`
- `rightWheel3`
- `rightWheel4`

Additional accepted aliases:

- `wheel_left1`
- `wheel_left2`
- `wheel_left3`
- `wheel_left4`
- `wheel_right1`
- `wheel_right2`
- `wheel_right3`
- `wheel_right4`

The renderer animates however many indexed wheels it finds on each side, in
numeric order. This supports 3-wheel, 4-wheel, and other tracked layouts
without model-specific code.

Each wheel's texture turns according to its own visual radius, so small
return rollers and large road wheels can share one model. These measurements
affect animation only.

Material slot 0 is the rolling rim; slots 1 and 2 are the rotating wheel
faces (both faces may share slot 1). Keep cylindrical UVs on the rim. Center
face UVs at `(0.5, 0.5)` on the axle, with the same scale across concentric
hub pieces. Mirror the left and right face mappings to match their opposite
texture rotations. Do not apply the hull's planar camouflage projection to
wheels or tread belts; `scripts/gen-abrams-obj.mjs` provides an example.

## Casing Object Names

Optional: the housing behind the road wheels inside each belt, upstream's
`LeftCasing` and `RightCasing`.

- `lcasing` or `leftCasing`
- `rcasing` or `rightCasing`

Each is drawn in the body's material and thrown as its own piece when the
tank explodes, so it should be a closed solid rather than bare plates.

## Navigation Light Object Names

Upstream BZFlag draws three navigation lights above the turret, read the way an
aircraft's are: white astern, red to port, green to starboard, so which way a
tank is pointing resolves before its silhouette does. A model places its own:

- `lightRear` -- white
- `lightPort` -- red, on the tank's left
- `lightStarboard` -- green, on the tank's right

Each is a single-vertex point object, not geometry:

```text
o lightRear
v 0.000000 2.100000 1.530000
p -1
```

The renderer reads the vertex for its position and nothing else. The colours
are fixed, because the three colours are the convention the lights are read by
and not a model's choice; an object built out of faces instead of a `p` works
too, and is read at its own centre.

Rest each one on the surface directly beneath it, a couple of centimetres
clear -- not on the top of the whole tank. A light beside a tall turret belongs
on the deck it is over: sunk into the hull it is depth-tested away and never
appears, and held up at the turret's height it visibly floats in mid-air.
`scripts/test-tank-models.mjs` measures the surface in each light's own column
and holds every model to that band.

Upstream can hard-code one height for all three because it has one tank. That
height can sit inside a custom model's turret. A
model that names none of the three falls back to upstream's coordinates for the
stock tank, which is right for a tank shaped like the stock one and wrong for
anything else.

These objects carry a `p` command, so `readObjObjectNames` leaves them out of
the names it reports and the renderer's part lookup -- which wants meshes --
never sees them. Adding them cannot affect whether a model builds.

## Material Role Intent

Object names are the hard contract. With no material library, the renderer
picks materials by object name. A material library can instead provide an
own texture or explicitly combine selected skins with fixed colours below.

See [Own Texture](#own-texture) and [Skin and Fixed Colours](#skin-and-fixed-colours).

Recommended material role names:

- `body_skin`
- `tread_belt`
- `tread_cap`
- `wheel_side`
- `wheel_face`
- `barrel_dark`

Legacy/material names already seen in existing assets and accepted by the current
pipeline include:

- `tread_side`
- `tread_cap`
- `bm0`
- `bm1`
- `bm2`
- `bm3`
- `bm4`
- `bm5`

## Renderer Behavior

- `body` and `turret` use the team's BZFlag body texture in the player's
  shade: the standard camo or one of 2.5's skins (`public/js/tank-skins.mjs`), so
  a model's UVs should suit a repeating pattern
- `barrel` is flat dark, and carries no texture at all
- tread belt surfaces use the animated tread texture
- tread caps use darker mechanical tread-cap materials
- wheel meshes are animated by side based on discovered wheel object names
- if only `ltread` and `rtread` exist, the renderer still works in fallback mode
- navigation lights draw as screen-space points on the turret: they follow it,
  cast no shadow, and are absent from the explosion debris. Their size is a
  share of the drawing buffer's height rather than a count of pixels -- of
  whichever buffer is being drawn into, so the tank preview's small canvas
  gets small lights -- and follows the distance by its square root, so it
  grows slower than the tank does

A part gets the material of the object it is named into, so geometry belongs in
the object whose *role* it wants rather than the one it sits next to. A gun's
bore in `barrel` and its casing in `body` draws a camouflaged tube around a
black hole: both are doing exactly what their object asked for. Split by what a
piece should look like, and the renderer does the rest.

## Own Texture

A model may carry its own texture, so it looks as its designer drew it. Its
OBJ names a material library with `mtllib`, beside it, and the first `map_Kd`
in that library is the texture, beside it too. Such a model wears that
texture on its body, turret, barrel and casings, with its main colour (the
hue most of its coloured texels share) painted in the player's. Dark texels,
pale ones and colours well off that hue keep their own, so outlines, a black
bandana, the whites of an eye, teeth or a red tongue stay as drawn.

Where that guess is wrong, the model says so with materials: assign the faces
that take the player's colour to a material named `team` (or `team_...`), in
Blender or any editor, and every face in any other material keeps exactly
what is painted on it. Within `team`, dark, pale and off-hue texels still
keep theirs. Every material names the same texture.

Its treads and wheels are drawn and animated as any model's are, and the skin
a player picks does not apply to it. A model with no `mtllib` wears the team
skin as above.

## Skin and Fixed Colours

An MTL declaring `newmtl skin` opts into a palette of skin-covered armour and
fixed-colour details. Faces assigned `skin` wear the player's selected team
skin; every other material uses its MTL `Kd` diffuse colour, in sRGB. This
mode uses colours rather than `map_Kd` textures. Changing the skin or team
repaints only the skin faces, leaving rubber, steel, glass and stowage alone.

```text
newmtl skin
Kd 0.34 0.43 0.29

newmtl rubber
Kd 0.10 0.12 0.12

newmtl steel
Kd 0.29 0.33 0.34
```

The skin's `Kd` gives an ordinary OBJ viewer a base colour; bzo replaces it
with the selected skin. Assign these materials within `body`, `turret`,
`barrel` and optional casings, using `usemtl` rather than opening a `g` for
each material. The normal part names still define animation and explosion
pieces. Treads and wheels retain their common animated materials.

Group faces by material inside each object to keep material runs short.
Author UVs for the skin faces at a consistent scale across the tank; the
generator can use `tileTankUVsByPosition` to do so before exporting.

`abrams.obj` and `abrams.mtl` use this mode. `scripts/gen-abrams-obj.mjs`
authors their geometry, fitting an Abrams-inspired silhouette to the stock
2.8-wide, 2.05-high envelope. Its original mesh has 7,320 triangles, seven
road wheels per side, sloped armour, skirts, hatches, optics, an engine grille
and rear stowage. Regenerate it with `node scripts/gen-abrams-obj.mjs`, or
pass an output directory to inspect a draft without reloading clients.

`t34.obj` and `t34.mtl` offer a T-34/85-inspired silhouette in the same
envelope: 7,788 triangles, five large road wheels per side, a rounded turret,
sloped hull, hatches, fuel drums and a rear stowage log. Regenerate it with
`node scripts/gen-t34-obj.mjs`, with the same optional output directory.

`amx10rc.obj` and `amx10rc.mtl` are the wheeled option: an AMX-10 RC-inspired
model with 7,788 triangles, three tires per side, open wheel arches,
suspension, optics, stowage and an open muzzle brake. Its beveled tires have
dark sidewalls and raised hubs, with the usual wheel animation and no treads.
Regenerate it with `node scripts/gen-amx10rc-obj.mjs`, again accepting an
optional output directory.

`grin.obj` and `grin.mtl` are an original character tank: 7,196 triangles,
five round road wheels per side, a smiling face and a tied red bandana.
Small eyes sit behind cut-through openings in the bandana, which wraps around
the turret. Eyes, teeth and cloth use fixed `ivory`, `ink`, `iris` and `bandana`
materials; armour and gun use `skin`. The face is geometry, with no separate
image texture. Face and bandana belong to `turret`, so they follow its bounce
and hide with it in first person. Regenerate with
`node scripts/gen-grin-obj.mjs`, with the same optional output directory.
Angry remains available for comparison.

These generators share `scripts/tank-model-builder.mjs` for material grouping,
skin UVs, animated running-gear UVs and OBJ export. These are authoring tools;
the game loads only the resulting model files. `createTankModel(extraPalette)`
can add model-specific fixed colours to the shared palette.

`bzfourtank.obj` also uses this palette mode through `bzfourtank.mtl`:
armor takes the skin, while steel fittings, optics, a lamp lens and stowage
have fixed colors. Its existing four belts share the two tread objects,
with separate running-surface and side materials. Its 14 wheels and rollers
per side are separate wheel objects, including their caps and sprocket details.
Its upper armored shell, turret ring and fittings are `turret`,
its gun is `barrel`, and chassis fittings stay with `body`. The geometry has
13,824 triangles.

## Server Models

A server offers its own models beside the bundled ones: an OBJ in
`obj/` beside its config (`data/obj`, or `/data/obj` in Docker),
with the MTL and texture it names. They are served at `/data/obj/`, may be OBJ,
MTL, PNG or JPG, and must not be in subdirectories. A model's id is its file
name, lower case letters, digits, `-` and `_`; one with a bundled model's name
replaces it. The same part contract applies, and a server's own model needs
no licence entry in the README, since it does not ship with bzo.

Every client that meets a model parses it on its main thread, so a server's
own model is held to limits (`server/local-models.cjs`):

- at most 20,000 triangles and 8 MB of OBJ, or it is not offered
- an MTL of at most 64 KB
- a texture held to the map textures' limits -- 4 MB, 2048 pixels a side --
  as PNG or JPEG; one over them is not served, and the model is drawn in the
  team skin

`server.log` names a model that is not offered, and one left in the team skin
because its MTL or texture is missing or refused, once each time its files
change.

`scripts/import-angry-tank.mjs` builds the bundled `angry` tank from its
single-object Tripo AI export, `src/angry-src.zip`: it sorts the pieces
into parts, turns it to face -Z, stretches its hull to the stock tank's width,
height and length while its turret keeps its own round shape, runs its barrel
out to the stock gun's reach, and places its nav lights. Its painted-on tracks
and road wheels are replaced by the stock tank's treads and wheels, fitted to
the space they filled, so they animate.

## Texture Coordinates

**Author them.** A model is expected to arrive unwrapped, and an unwrapped model
always looks better than anything the renderer can work out for itself.

A model that has no `vt` lines at all is rescued rather than left broken, since
one without texture coordinates draws every fragment from a single texel and
comes out flat team colour with no skin on it -- a plastic toy rather than a
tank. The renderer projects coordinates for it once, when the model loads:

- treads are wrapped around their own belt loop, so the scrolling tread texture
  runs along the track. The narrowest axis of the mesh is taken as the width of
  the track, and the number of times the tread image repeats comes from the
  belt's own size, so links come out the size the stock tank's are
- every other surface is wrapped on a sphere struck from the middle of the
  assembled tank, so one skin runs across hull, turret and barrel continuously

This is a rescue and not a substitute for unwrapping. A sphere stretches
wherever a surface does not face outward from the centre, and no projection
knows what the model meant. A model that ships its own coordinates keeps them
untouched.

## Loading

Models are loaded as they are needed, not all at once: the one a player has
selected, and the one either side of it in the carousel, because those are the
only ones the carousel can reach next. Anything else arrives when somebody
looks at it or when another player turns up wearing it.

This matters for what a model costs everyone else. A model is parsed on the
main thread of every client that loads it, and a large one is expensive enough
to be felt on a slow machine -- a 160,000-triangle model takes most of a second
there. Keeping a model small is a courtesy to every player who scrolls past it,
and the catalogue can grow without taxing people who never wear any of it.

## Licensing

A model is a separate work from the code that draws it, and the two do not
share a licence by sitting in the same repository. See **Bundled assets and
licensing** in [the README](../README.md) for what is expected of a model
before it ships.

A model says whose it is and on what terms in its own header comment, the
only place an OBJ has for it:

```text
# Author: Tim Riker
# License: GNU Affero General Public License v3.0 (AGPLv3)
```

followed by where it came from. The file a model is built from, when it is
not the OBJ itself, goes in `src/`, which the Docker image leaves out.

## Unbuildable Models

A tank is the OBJ file it came from and nothing else. There is no generic tank
to stand in for a model the renderer cannot build, because a substitute reports
a broken model as working and leaves the fault to be found in play.

A model that does not name `body`, `turret` and `barrel`, or that names no
running gear on both sides, is therefore **not offered**: the server checks each
file in `public/obj/` as it lists the models and logs the roles the file is
missing instead of listing it. `public/js/tank-parts.mjs` holds the
check both ends read, and
`npm run test:tank-models` holds every shipped model to it.

Reaching the renderer with an unbuildable model is an error there too:
`createTank` returns nothing, names the missing roles on the console, and the
player is left without a tank rather than wearing one that is not theirs.

## Minimal Supported Model

A simple model only needs:

- `body`
- `turret`
- `barrel`
- `ltread`
- `rtread`

## Detailed Supported Model

A more detailed tracked vehicle may provide:

- `body`
- `turret`
- `barrel`
- `leftTreadMiddle`
- `leftTreadFrontCap`
- `leftTreadRearCap`
- `rightTreadMiddle`
- `rightTreadFrontCap`
- `rightTreadRearCap`
- `leftWheel1`
- `leftWheel2`
- `leftWheel3`
- `rightWheel1`
- `rightWheel2`
- `rightWheel3`
- `lightRear`
- `lightPort`
- `lightStarboard`

## Notes

- Prefer upstream BZFlag names when they already exist
- Use `bzo` extension names to expose more structure for animation and materials
- The renderer should prefer specific split-part names first, then fall back to
  simpler names
