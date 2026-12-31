# Import archive

The worlds BZFlag servers ran, kept after the import they came from is
swept. They are for reference and for testing bots and path finding on the
maps servers actually run ([`scripts/arena.mjs`](../scripts/arena.mjs)).
Not the [map archive](map-archive.md), which holds released maps.

## What is kept

An import (`data/maps/import-<host>_<port>.bzw`) is written when someone
opens a server's map or practices on it, when the world tracker draws its
picture, and when a proxy target's world changes. Each one written is
copied to `data/maps/archive/<yyyymmdd>-<host>_<port>.bzw`, the fetch day in
UTC, unless the server's newest copy already holds the same world hash.

- A second world on the same day replaces the first.
- The newest three per server are kept. A server that never changes has
  one; one whose world changes daily has the last three days.
- Copies of servers that have left the list are kept.
- A recording's world is not archived.

The world tracker fetches a server's world once more when it has a picture
of it but no archived copy.

## Reuse

The import itself is still swept two hours after its last use. When a
server is opened again and its world hash matches one of its archived
copies, that copy is put back as the import instead of downloading the
world again.

## Header

Each import starts with comments saying where it came from: server and
title, fetch time, owner, IP, protocol, server version, players at the
time, world hash and import format. When a local map has the same bzfs
world hash, the header names it (`# same world as maps/<file>`) and the
import carries that map's [`metadata`](bzw.md#metadata) block.

## Arena

```sh
node scripts/arena.mjs --map archive/20261231-bz.rikers.org_4154.bzw
node scripts/arena.mjs --archive all --minutes 5
```

`--archive all` runs each server's newest copy in turn, passing on the rest
of the command line. The server converts archived worlds through
`/api/practice/archive/<name>` for loopback requests only.
