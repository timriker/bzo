/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// A page's uncaught errors, sent to the server's log (`/api/client-error`):
// a device whose console nobody can open -- a phone, a headset -- still says
// what broke. A classic script ahead of the modules, so a module that fails
// to load or to run is reported too. A few per page, and each only once.
(() => {
  const seen = new Set();
  const report = (kind, message, where, stack) => {
    const text = `${kind}: ${message}${where ? ` at ${where}` : ''}`;
    if (seen.has(text) || seen.size >= 10) return;
    seen.add(text);
    const body = JSON.stringify({ text, stack: String(stack || '').slice(0, 1500), page: window.location.pathname + window.location.search });
    try {
      if (!navigator.sendBeacon('/api/client-error', new Blob([body], { type: 'application/json' }))) throw new Error();
    } catch {
      fetch('/api/client-error', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true })
        .catch(() => {});
    }
  };
  window.addEventListener('error', (event) => {
    const target = event.target;
    // A script or module that did not load: an error on the element, not the
    // window.
    if (target && target !== window && (target.src || target.href)) {
      report('load', target.tagName.toLowerCase(), target.src || target.href);
      return;
    }
    const where = event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : '';
    report('error', event.message, where, event.error?.stack);
  }, true);
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    report('rejection', reason?.message || String(reason), '', reason?.stack);
  });
})();
