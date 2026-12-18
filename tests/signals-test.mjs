// Turn signals: on / switch / off, hazards, blink rhythm, self-cancel after the turn.
import { TurnSignals, BLINK_PERIOD } from '../src/vehicle/TurnSignals.js';
let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const s = new TurnSignals();
s.press(-1);
check('left press switches the left signal on', s.state === -1);
s.press(1);
check('right press switches to the right', s.state === 1);
s.press(1);
check('pressing the same side again switches it off', s.state === 0);
s.toggleHazard();
const seen = new Set();
for (let i = 0; i < 120; i++) { const l = s.update(1 / 60, 0); seen.add(`${l.L}${l.R}`); }
check('hazards blink both sides together', seen.has('truetrue') && seen.has('falsefalse') && !seen.has('truefalse'), [...seen].join(','));
s.press(-1);
check('a signal press during hazards selects that side', s.state === -1);
let flips = 0, last = false;
for (let i = 0; i < 600; i++) { const l = s.update(0.01, 0); if (l.L !== last) flips++; last = l.L; }
check('blinks about 1.5 times a second', flips >= 2 * Math.floor(6 / BLINK_PERIOD) - 1 && flips <= 2 * Math.ceil(6 / BLINK_PERIOD) + 1, `${flips / 2} flashes in 6 s`);
for (let i = 0; i < 60; i++) s.update(1 / 60, 0.1);
check('small steering corrections do not cancel it', s.state === -1);
for (let i = 0; i < 60; i++) s.update(1 / 60, 0.6);
for (let i = 0; i < 60; i++) s.update(1 / 60, 0.0);
check('cancels after turning left and straightening', s.state === 0);
s.press(1);
for (let i = 0; i < 60; i++) s.update(1 / 60, 0.6); // steering left while signalling right
for (let i = 0; i < 60; i++) s.update(1 / 60, 0);
check('turning the other way does not cancel it', s.state === 1);
console.log(failures ? `\n${failures} check(s) failed` : '\nAll turn-signal checks passed');
process.exit(failures ? 1 : 0);
