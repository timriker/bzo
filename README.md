# Battlezone Online

A free 3D multiplayer tank game in the browser -- on a desktop, a phone or a
VR headset -- that plays with [BZFlag](https://www.bzflag.org/) clients and
servers. Nothing to install.

**Play now: <https://bz.rikers.org>** ·
[Servers](https://bz.rikers.org/list) ·
[Help: controls and flags](https://bz.rikers.org/help) ·
[Matrix](https://matrix.to/#/#bzo:matrix.org) ·
[BZFlag Discord](https://discord.gg/6DHkggcXM9)

![A match on hix, from the north base: the radar, the targeting box and a red
tank's wreck](docs/screenshot.jpg)

## Try it

<https://bz.rikers.org/list> lists the public bzo servers, and the BZFlag
servers any of them proxies. Select a row, then Enter game, or Watch or Play
for a proxied BZFlag server.

The server is Node.js; the client is Three.js, over WebSockets, WebTransport
and WebRTC.

## Chat on Matrix

bzo's Matrix space is
[#bzo:matrix.org](https://matrix.to/#/#bzo:matrix.org), which opens in
Element in a browser or in your own Matrix client. Its
[#bz-rikers-org](https://app.element.io/#/room/#bz-rikers-org:matrix.org) room is
bz.rikers.org's game chat, bridged both ways, so you can talk to players
without joining a game. [docs/matrix.md](docs/matrix.md) sets up the same
bridge on your own server.

## Release contents

Each tagged release publishes:

- a GitHub release with notes generated from [CHANGELOG.md](CHANGELOG.md)
- a source tarball
- a versioned Ubuntu 26.04 image at `ghcr.io/timriker/bzo:<version>-ubuntu26.04`
- a moving `ubuntu26.04` tag
- `ghcr.io/timriker/bzo:<version>` and `ghcr.io/timriker/bzo:latest`, both
  using Ubuntu 26.04

Every published image contains `linux/amd64` and `linux/arm64` variants. Release
tags use stable `vX.Y.Z` SemVer only; prerelease and build-metadata tags are not
published.

Docker images are built on Ubuntu 26.04 with Ubuntu's own `nodejs` package
(Node.js 22), and CI runs on the same Node in an Ubuntu 26.04 container.

## Install and run a server

A Docker image from GitHub Container Registry, or a source tarball or git
checkout. Docker is the better install and update path for most people.

[docs/installation.md](docs/installation.md) covers both, plus configuration,
running behind a reverse proxy, listing your server, proxying BZFlag servers,
and updating.

A site that polls servers -- stats, a server browser -- finds what it can ask
in [docs/api.md](docs/api.md).

`/list`'s **Launch** links open a BZFlag server in an installed BZFlag client;
[docs/bzflag-links.md](docs/bzflag-links.md) sets up `bzflag://` on Linux,
Windows and macOS.

## Flags

bzo carries every flag BZFlag has. `WA` Wide Angle spawns, sticks and shakes off
like any bad flag, but does nothing: it widens the field of view, and in VR the
headset owns the projection.

[docs/flags.md](docs/flags.md) has the rest, including why.

## Changelog and release notes

- Human-readable history is kept in [CHANGELOG.md](CHANGELOG.md)
- Tagged GitHub releases use the matching changelog section as release notes

## Controls

[docs/help/controls.md](docs/help/controls.md) has every control: the
keyboard and mouse, the on-screen touch controls, gamepads, and the XR
controllers. It is also `/help` on any server, and the in-game help (`/` or
`?`).

## WebXR

The VR mode uses native WebXR and requires a browser and headset that support
`immersive-vr`. For local validation, open the game at `http://localhost:5154`.
For remote access, serve the game over `https://` -- with the server's own
`https` certificate, or at a reverse proxy; the client automatically uses
`wss://` for its WebSocket connection when the page is served over HTTPS.

A headset browser launching the installed app tries to enter VR with no 2D
landing page. `xr-launch.js` asks for the session before the rest of the client
loads, and keeps asking on each signal that could carry the user activation an
immersive session needs -- window load, focus, page show, visibility change, and
the Launch Handler -- with the renderer picking up whichever session results.
Where none of them lands, and everywhere else, VR Mode starts from the button.

A saved name joins immediately, and without one the XR menu opens on a Join
screen carrying the same name, team, and tank choices as the 2D entry dialog, so
nothing waits on a screen the player cannot see.

Typing in XR uses the headset's own system keyboard, raised when the Name or
MOTD row takes focus. Quest Browser 26.1 and later provide one; a headset that
does not marks those rows Desktop only, and the player can still join under the
name the server assigns. Each time the keyboard opens it starts a fresh edit, so
the first key replaces the whole field rather than appending to it.

The one-tap VR button beside the microphone is shown only on a device with a
headset, because Chrome on Android reports `immersive-vr` support on any phone
through Cardboard; VR Mode stays in the Settings menu there.

If the deployment sets a restrictive `Permissions-Policy` header, allow
`xr-spatial-tracking=(self)`. TLS is either the server's own (`https`, see
[docs/installation.md](docs/installation.md#https)) or a reverse proxy's
([docs/installation.md](docs/installation.md#behind-a-reverse-proxy)).

Use the [WebXR validation checklist](docs/webxr-validation.md) when checking a
new browser, headset, or deployment. WebGPU rendering is outside the scope of
this checklist.

## Development checks

```bash
npm run check
```

This runs the syntax and lint checks, a server boot check, and the test
suites.

CI also runs these checks on pushes and pull requests.

## Release process

Commit everything first, and leave nothing behind: a tag names a tree, so an
edit still sitting in the working directory when the tag goes out is not in the
release -- the version says one thing and the box says another, and nobody can
reproduce it from the tag. That includes work somebody else left uncommitted:
review it, say what it is, and commit it, rather than tagging around it. `git
status` is clean before preparing a release and clean again once the tag is
pushed; anything still pending at the end means the release went out without it.

Release tags are stable `vX.Y.Z` SemVer only -- prereleases and build metadata
are not published.

Prepare a release locally:

```bash
npm run release:prepare -- 1.0.1
```

That updates:

- `package.json`
- `package-lock.json`
- `public/js/version.mjs`
- `CHANGELOG.md`

All four go in the release commit. `public/js/version.mjs` is the one easy to
leave behind, and a tag without it ships a client reporting the version before
it.

Then edit the new changelog section so it contains the real user-visible changes.

Validate locally:

```bash
npm run check
npm run release:check -- v1.0.1
npm run release:check:increment -- v1.0.1
```

Then commit, tag, and push:

```bash
git add package.json package-lock.json public/js/version.mjs CHANGELOG.md
git commit -m "Release v1.0.1 - short description. Closes #1"
git tag v1.0.1
git push
git push origin v1.0.1
```

The subject describes the release rather than labelling it: the version is
already in the tag, `package.json` and `CHANGELOG.md`, and `git log --oneline`
is the one view where the subject is all there is. Name the change in a few
words and reference the issue with a real closing keyword where the release
finishes it, since a bare `(#NN)` only links.

The release workflow will:

1. verify that the stable tag is newer than the previous release and points to `main`
2. install dependencies and run lint, validation, audit, and CodeQL checks
3. fail if `package.json` does not match the pushed tag
4. fail if [CHANGELOG.md](CHANGELOG.md) does not contain a matching
   non-placeholder section
5. build and smoke-test Ubuntu 26.04 images with Ubuntu's Node.js 22 for
   `linux/amd64` and `linux/arm64`
6. promote the verified versioned and moving Docker tags to GHCR
7. publish a GitHub release and attach a source tarball

**A release that fails its workflow is left alone.** bzo is in development and
not every tag produces artifacts. Fix the cause and move to the next version --
do not delete or move a published tag, and do not backfill a GitHub release for
one that never built. [CHANGELOG.md](CHANGELOG.md) is the record either way, and
it already carries the section for the version that failed.

`public/js/version.mjs` is written by `scripts/prepare-release.mjs` and verified
against the tag by `scripts/check-release.mjs`. Do not edit it by hand, and do
not reintroduce a hardcoded client version string elsewhere.

## Bundled assets and licensing

The code is AGPLv3. The assets are not all the same story.

bzo ships models, textures, sounds and maps from several places: some are the
BZFlag project's, used under its licence; some were made for bzo; some arrived
with a contribution. A file does not inherit the repository's licence by
sitting in it, and an asset whose origin nobody recorded is a question left for
whoever asks next.

What is expected of anything added here:

- say where it came from, and under what terms, in the pull request
- prefer terms compatible with AGPLv3 distribution
- a header saying a file was exported by some tool is not a grant of anything,
  and neither is a note that the author did not look into it

Not every asset already in the tree meets that bar. Some predate the
expectation and some arrived with a contribution that was worth taking on its
own merits, and the intent is to reach clear, recorded licensing for every one
of them rather than to pretend it is already done. If you know the provenance
of something here, or you are the author of it, please say so in an issue --
that is the cheapest way this gets finished.

The Abrams-inspired tank (`public/obj/abrams.obj` and `abrams.mtl`) is original
bzo geometry, authored by `scripts/gen-abrams-obj.mjs` under AGPLv3. Its
silhouette references [public-domain Army photography](https://commons.wikimedia.org/wiki/File:Left_front_view_M1A1_Abrams_Main_Battle_Tank_at_U.S._Army_Armor_Center,_USAARMC_DA-SC-94-01698.jpg);
no third-party mesh is included. Its skin and fixed-colour materials are
documented in [the tank model format](docs/tank-model-format.md).

The T-34/85-inspired tank (`public/obj/t34.obj` and `t34.mtl`) is also original
bzo geometry under AGPLv3, authored by `scripts/gen-t34-obj.mjs`. Its shape
references [The Tank Museum's T-34/85](https://tankmuseum.org/tank-nuts/tank-collection/t-34-85).
No third-party mesh or photographic texture is included.

The AMX-10 RC-inspired wheeled model (`public/obj/amx10rc.obj` and
`amx10rc.mtl`) is original bzo geometry under AGPLv3, authored by
`scripts/gen-amx10rc-obj.mjs`. Its silhouette references
[public-domain military photography](https://commons.wikimedia.org/wiki/File:French_AMX-10RC_in_the_desert.JPEG);
no third-party mesh or photographic texture is included.

The Grin character tank (`public/obj/grin.obj` and `grin.mtl`) is original
bzo geometry under AGPLv3, authored by `scripts/gen-grin-obj.mjs`. Its face
and bandana are coloured geometry; the armour uses the shared tank skins.
No third-party character, mesh or image texture is included.

Maps are the same question in a different shape: a map downloaded from a
server, or saved out by a client, carries no grant with it. See
[docs/bzw.md](docs/bzw.md) for the map format itself.

## AGPL source availability

This project is licensed under the GNU Affero General Public License v3.0.

Network users can access the source code from the running app via `/source`, or
directly at:

- <https://github.com/timriker/bzo>
