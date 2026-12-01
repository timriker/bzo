#!/usr/bin/env node
/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// server/game-context.cjs: the default game outside any `withGame`, the
// named one inside, nesting, and the game kept across an `await` and a
// timer started inside it.

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  setDefaultGame, currentGame, activeGame, withGame, outsideGames, game, setGameEnterHook,
} = require('../server/game-context.cjs');
const { getShotEffects, useFlagEffectsSource, configureFlagEffects } = await import('../public/js/flags.mjs');
const { TANK, tankDimensionsFor, applyTankDimensions } = await import('../public/js/collision.mjs');

let failures = 0;
const expect = (label, actual, wanted) => {
  if (actual !== wanted) {
    console.error(`FAIL ${label}: got ${actual?.name}, wanted ${wanted?.name}`);
    failures += 1;
  }
};

const main = { name: 'main' };
const hix = { name: 'hix' };
const tt = { name: 'timetrial' };

expect('nothing set', currentGame(), null);
setDefaultGame(main);
expect('default', currentGame(), main);
expect('inside', withGame(hix, () => currentGame()), hix);
expect('nested', withGame(hix, () => withGame(tt, () => currentGame())), tt);
expect('after nesting', withGame(hix, () => { withGame(tt, () => {}); return currentGame(); }), hix);
expect('back outside', currentGame(), main);
expect('null is the default', withGame(null, () => currentGame()), main);

const afterAwait = await withGame(hix, async () => {
  await new Promise((resolve) => setTimeout(resolve, 5));
  return currentGame();
});
expect('across an await', afterAwait, hix);

const fromTimer = await new Promise((resolve) => {
  withGame(tt, () => setTimeout(() => resolve(currentGame()), 5));
});
expect('in a timer started inside', fromTimer, tt);

expect('active inside', withGame(hix, () => activeGame()), hix);
expect('outside games', withGame(hix, () => outsideGames(() => activeGame())), null);
expect('outside games falls back', withGame(hix, () => outsideGames(() => currentGame())), main);
expect('proxy reads the current game', withGame(hix, () => game.name), 'hix');
withGame(tt, () => { game.score = 3; });
expect('proxy writes the current game', tt.score, 3);

// Each game's flag tuning and tank, side by side and nested.
main.GAME_CONFIG = { MGUN_AD_RATE: 10 };
hix.GAME_CONFIG = { MGUN_AD_RATE: 30, TANK_LENGTH: 12 };
useFlagEffectsSource(() => currentGame().GAME_CONFIG);
expect('main machine gun', getShotEffects('MG').rateFactor, 10);
expect('hix machine gun', withGame(hix, () => getShotEffects('MG').rateFactor), 30);
hix.GAME_CONFIG.MGUN_AD_RATE = 20;
configureFlagEffects(hix.GAME_CONFIG);
expect('hix after a change', withGame(hix, () => getShotEffects('MG').rateFactor), 20);
expect('main untouched', getShotEffects('MG').rateFactor, 10);
for (const each of [main, hix, tt]) each.tankDimensions = tankDimensionsFor(each.GAME_CONFIG || {});
let laid = null;
setGameEnterHook((each) => {
  if (each === laid) return;
  applyTankDimensions(each.tankDimensions);
  laid = each;
});
withGame(main, () => {});
const stock = TANK.length;
expect('hix tank inside', withGame(hix, () => TANK.length), 12);
expect('main tank after', TANK.length, stock);
expect('nested back to hix', withGame(hix, () => { withGame(tt, () => {}); return TANK.length; }), 12);
setGameEnterHook(null);
useFlagEffectsSource(null);

if (failures > 0) process.exit(1);
console.log('game context tests passed');
