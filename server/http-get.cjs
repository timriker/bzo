/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// http-get.cjs - one plain-HTTP GET to a bzfs's game port, read to the end.
//
// Not `fetch`: bzfs's web server (bzfsHTTPAPI.cxx:1372) ends its status and
// header lines with a bare `\n`, which a strict HTTP parser refuses, and
// follows the body with a stray `\n\n`; so the reply is split here on either
// line ending, and the body cut at its Content-Length. Asked as HTTP/1.0 with
// `Connection: close`, so the body is everything after the headers. IPv4
// unless given an IPv6 address, as bzfs listens on IPv4 alone.

'use strict';

const net = require('net');

// Resolves to `{ status, headers, body }` -- the header block as text, the
// body as bytes -- or null for no reply in `timeout`, a reply over
// `maxBytes`, or one with no HTTP status line: a bzfs with no web plugin holds
// the connection for its 2.5 s non-player timeout and then sends `BZFS0221`.
function httpGet(host, port, path, { userAgent = 'bzo', timeout = 5000, maxBytes = 1024 * 1024 } = {}) {
  return new Promise((resolve) => {
    const v6 = net.isIPv6(host);
    const socket = net.createConnection({ host, port, ...(v6 ? {} : { family: 4 }) });
    const chunks = [];
    let length = 0;
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(value);
    };
    const timer = setTimeout(() => done(null), timeout);
    socket.on('error', () => done(null));
    socket.on('connect', () => {
      socket.write(`GET ${path} HTTP/1.0\r\nHost: ${v6 ? `[${host}]` : host}:${port}\r\n`
        + `User-Agent: ${userAgent}\r\nConnection: close\r\n\r\n`);
    });
    socket.on('data', (chunk) => {
      length += chunk.length;
      if (length > maxBytes) {
        done(null);
        return;
      }
      chunks.push(chunk);
    });
    socket.on('end', () => {
      const reply = Buffer.concat(chunks);
      const crlf = reply.indexOf('\r\n\r\n');
      const lf = reply.indexOf('\n\n');
      const split = crlf >= 0 && (lf < 0 || crlf < lf) ? { at: crlf, size: 4 } : lf >= 0 ? { at: lf, size: 2 } : null;
      if (!split) {
        done(null);
        return;
      }
      const headers = reply.subarray(0, split.at).toString('latin1');
      const status = /^HTTP\/1\.[01] (\d{3})/.exec(headers);
      let body = reply.subarray(split.at + split.size);
      // bzfs also follows its body with a stray `\n\n`, so its own length is
      // what the body is, where it says one.
      const declared = /^content-length:\s*(\d+)\s*$/im.exec(headers);
      if (declared && body.length > Number(declared[1])) body = body.subarray(0, Number(declared[1]));
      done(status ? { status: Number(status[1]), headers, body } : null);
    });
  });
}

module.exports = { httpGet };
