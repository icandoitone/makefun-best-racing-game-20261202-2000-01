// Ember Coast Grand Prix — bootstrap. Creates the input and the game, then
// applies a screenshot scene when the page is opened with ?shot=.

import { createInput } from './input.js';
import { createGame } from './game.js';
import { applyShot, seedRandom } from './shots.js';

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const seed = Number(params.get('seed') || '1') || 1;

if (shot) seedRandom(seed);

const input = createInput();
const state = createGame(input);

if (shot) {
  // Let the first frame settle, then build the scene synchronously.
  requestAnimationFrame(() => {
    try {
      applyShot(state, shot, seed);
    } catch (err) {
      console.error('shot scene failed', err);
    }
  });
}
