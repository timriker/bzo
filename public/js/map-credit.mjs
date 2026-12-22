/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// A map's credit from its `metadata` block, told to a player on joining a
// game, hosted or offline: title, author, year and licence, each held to a
// line, so a long title or a licence's URL does not flood chat. Each line is
// a msgid and its params, for `localized`.

import { N_ } from './i18n.mjs';

const CREDIT_FIELD_MAX = 80;

export function mapCreditLines(meta) {
  if (!meta) return [];
  const first = (key) => String(meta[key]?.[0] ?? '').trim();
  const clip = (text) => (text.length > CREDIT_FIELD_MAX ? `${text.slice(0, CREDIT_FIELD_MAX - 1)}…` : text);
  const title = clip(first('title'));
  if (!title) return [];
  const authors = (meta.author || []).map((name) => String(name).trim()).filter(Boolean);
  // A title that already names its author ("Rats Nest by Winny") is left
  // to say so once.
  const author = authors.length > 0 && !authors.some((name) => title.toLowerCase().includes(name.toLowerCase()))
    ? clip(authors.join(', ')) : '';
  const year = (first('created').match(/\d{4}/) || [''])[0];
  // A licence's name, not its URL.
  const license = clip(first('license').split(/,?\s+https?:\/\//)[0].trim());
  const lines = [];
  if (author && year) lines.push([N_('Map: {title} by {author}, {year}'), { title, author, year }]);
  else if (author) lines.push([N_('Map: {title} by {author}'), { title, author }]);
  else if (year) lines.push([N_('Map: {title}, {year}'), { title, year }]);
  else lines.push([N_('Map: {title}'), { title }]);
  if (license) lines.push([N_('License: {license}'), { license }]);
  return lines;
}
