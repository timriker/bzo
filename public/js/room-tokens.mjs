/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// A room named by what it plays (docs/rooms-plan.md, "Naming rooms"): the map,
// then short tokens for the options. The same text is the room's id, its title
// on the lists, what `/room` takes and what a search matches, so this one
// module reads and writes it for the server and the page alike.
//
//   mini-hix 4t -j      the map mini-hix, four teams, no jumping
//   hix_ad ctf +f s3    capture the flag, superflags, three shots
//
// `+` is always on and `-` off. bzfs's own switches use the letters with other
// signs (its `-j` turns jumping on), so only the letters are borrowed.

export const ROOM_GAME_TYPES = Object.freeze(['ctf', 'ffa', 'open', 'rabbit']);

// Switches, in the order an id writes them, by letter.
const SWITCHES = Object.freeze([
  ['f', 'superflags'],
  ['j', 'jumping'],
  ['r', 'ricochet'],
  ['tk', 'teamKills'],
]);

// Numbers, in the order an id writes them, by prefix, with the range each
// takes.
const NUMBERS = Object.freeze([
  ['s', 'shots', 1, 9],
  ['t', 'minutes', 1, 120],
  ['g', 'goal', 1, 99],
  ['b', 'bots', 0, 32],
]);

const MAP_PATTERN = /^[a-z0-9][a-z0-9_.-]{0,63}$/i;

// The map and options a room's text names, or null when it names none. Words
// it does not know are returned in `unknown` rather than dropped, so a caller
// can say which one was wrong. A later token of the same kind wins.
export function parseRoomSpec(text) {
  const words = String(text ?? '').trim().split(/[\s/]+/).filter(Boolean);
  if (words.length === 0) return null;
  const map = words[0].replace(/\.bzw$/i, '');
  if (!MAP_PATTERN.test(map)) return null;
  const options = {};
  const unknown = [];
  for (const raw of words.slice(1)) {
    const word = raw.toLowerCase();
    if (ROOM_GAME_TYPES.includes(word)) {
      options.type = word;
      continue;
    }
    const teams = /^([2-4])t$/.exec(word);
    if (teams) {
      options.teams = Number(teams[1]);
      continue;
    }
    const toggle = /^([+-])([a-z]+)$/.exec(word);
    const switchEntry = toggle && SWITCHES.find(([letter]) => letter === toggle[2]);
    if (switchEntry) {
      options[switchEntry[1]] = toggle[1] === '+';
      continue;
    }
    const number = /^([a-z])(\d{1,3})$/.exec(word);
    const numberEntry = number && NUMBERS.find(([prefix]) => prefix === number[1]);
    if (numberEntry) {
      const value = Number(number[2]);
      const [, key, min, max] = numberEntry;
      if (value >= min && value <= max) {
        options[key] = value;
        continue;
      }
    }
    unknown.push(raw);
  }
  return { map, options, unknown };
}

// The tokens for a spec's options, in the fixed order: type, teams, switches,
// numbers.
export function roomTokens(options = {}) {
  const tokens = [];
  if (options.type) tokens.push(options.type);
  if (options.teams) tokens.push(`${options.teams}t`);
  for (const [letter, key] of SWITCHES) {
    if (typeof options[key] === 'boolean') tokens.push(`${options[key] ? '+' : '-'}${letter}`);
  }
  for (const [prefix, key] of NUMBERS) {
    if (Number.isInteger(options[key])) tokens.push(`${prefix}${options[key]}`);
  }
  return tokens;
}

// The room's id: the map and its tokens, so the same choices always make the
// same id.
export function roomId(spec) {
  return [spec.map, ...roomTokens(spec.options)].join(' ');
}

// The room spelled out for a person: "mini-hix · 4 teams · no jumping".
const TYPE_NAMES = Object.freeze({
  ctf: 'capture the flag', ffa: 'team free for all', open: 'free for all', rabbit: 'rabbit chase',
});
const SWITCH_NAMES = Object.freeze({
  superflags: ['superflags', 'no superflags'],
  jumping: ['jumping', 'no jumping'],
  ricochet: ['ricochet', 'no ricochet'],
  teamKills: ['team kills', 'no team kills'],
});
export function describeRoom(spec) {
  const { options = {} } = spec;
  const parts = [spec.map];
  if (options.type) parts.push(TYPE_NAMES[options.type]);
  if (options.teams) parts.push(`${options.teams} teams`);
  for (const [, key] of SWITCHES) {
    if (typeof options[key] === 'boolean') parts.push(SWITCH_NAMES[key][options[key] ? 0 : 1]);
  }
  if (options.shots) parts.push(options.shots === 1 ? '1 shot' : `${options.shots} shots`);
  if (options.minutes) parts.push(`${options.minutes} minutes`);
  if (options.goal) parts.push(`first to ${options.goal}`);
  if (Number.isInteger(options.bots)) parts.push(options.bots === 1 ? '1 bot' : `${options.bots} bots`);
  return parts.join(' · ');
}

// What a spec's options set in a game's config (server.json's own keys), over
// the server's. `teams` is left to the server, which knows the map's bases.
export function roomConfig(options = {}) {
  const config = {};
  if (options.type === 'open') config.teamMode = { enabled: false };
  if (options.type === 'ctf' || options.type === 'ffa') {
    config.teamMode = { enabled: true, autoTeam: true };
    config.ctf = options.type === 'ctf';
  }
  if (options.type === 'rabbit') config.rabbit = 'score';
  if (typeof options.superflags === 'boolean') config.superFlags = { count: options.superflags ? 16 : 0 };
  if (typeof options.jumping === 'boolean') config.jumping = options.jumping;
  if (typeof options.ricochet === 'boolean') config.ricochet = options.ricochet;
  if (typeof options.teamKills === 'boolean') config.noTeamKills = !options.teamKills;
  if (options.shots) config.shotMaxActive = options.shots;
  if (options.minutes) config.timeLimit = options.minutes * 60;
  if (options.goal) {
    config.maxTeamScore = options.goal;
    config.maxPlayerScore = options.goal;
  }
  if (Number.isInteger(options.bots)) config.bots = { fill: options.bots };
  return config;
}
