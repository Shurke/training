// Запуск: node --test scripts/
import test from 'node:test';
import assert from 'node:assert/strict';
import { e1rm, nextLoad, warmup, plates } from '../strength.js';

const squat = (rpe, reps = 5) => nextLoad({ prev: { w: 125, reps, rpe }, prevGoal: { reps: 5, rpe: 7 }, goal: { reps: 5, rpe: 7 } });

test('оценка 1ПМ сходится с записями', () => {
  assert.ok(Math.abs(e1rm(125, 5, 7) - 158) < 1);
  assert.ok(Math.abs(e1rm(175, 3, 8) - 204) < 1);
});
test('по плану — вес тот же, легче — один шаг, тяжелее — вниз', () => {
  assert.equal(squat(7).w, 125);
  assert.equal(squat(6).w, 127.5);
  assert.equal(squat(5).w, 127.5);
  assert.ok(squat(9).w < 125);
});
test('недобор повторов не даёт прибавки', () => {
  assert.ok(squat(7, 3).w < 125);
  assert.ok(nextLoad({ prev: { w: 125, reps: 3, rpe: null }, prevGoal: { reps: 5, rpe: 7 }, goal: { reps: 5, rpe: 7 } }).w < 125);
});
test('без RPE вес не меняется', () => assert.deepEqual(squat(null), { w: 125, why: 'norpe' }));
test('смена схемы пересчитывает вес', () => {
  const r = nextLoad({ prev: { w: 125, reps: 5, rpe: 7 }, prevGoal: { reps: 5, rpe: 7 }, goal: { reps: 3, rpe: 8 } });
  assert.ok(r.w > 130 && r.w <= 145, String(r.w));
});
test('шесть недель ровно на RPE 7 не разгоняют вес', () => {
  let w = 125;
  for (let i = 0; i < 5; i++) w = nextLoad({ prev: { w, reps: 5, rpe: 7 }, prevGoal: { reps: 5, rpe: 7 }, goal: { reps: 5, rpe: 7 } }).w;
  assert.equal(w, 125);
});
test('разминка растёт и не доходит до рабочего веса', () => {
  for (const w of [40, 55, 110, 125, 157.5, 200]) {
    const s = warmup(w).map((x) => x.w);
    assert.deepEqual(s, [...s].sort((a, b) => a - b));
    assert.ok(s.at(-1) < w);
  }
});
test('блины собирают вес', () => {
  assert.deepEqual(plates(125), [25, 25, 2.5]);
  assert.deepEqual(plates(157.5), [25, 25, 15, 2.5, 1.25]);
  assert.equal(plates(15), null);
  assert.equal(plates(126), null);
  for (let w = 20; w <= 220; w += 2.5) assert.equal(20 + 2 * plates(w).reduce((a, b) => a + b, 0), w);
});

test('вся волна плана при ровной силе: рост есть, провалов нет', () => {
  const run = (w, plan, cap = 2.5) => {
    const out = [w];
    for (let i = 1; i < plan.length; i++) {
      const [pg, g] = [plan[i - 1], plan[i]].map(([reps, rpe]) => ({ reps, rpe }));
      w = nextLoad({ prev: { w, reps: pg.reps, rpe: pg.rpe }, prevGoal: pg, goal: g, cap }).w;
      out.push(w);
    }
    return out;
  };
  const squatW = run(125, [[5, 7], [5, 7], [5, 7.5], [4, 7], [4, 7.5], [4, 8]]);
  const dead = run(155, [[4, 7], [4, 7], [4, 7.5], [3, 7], [3, 7.5], [3, 8]], 5);
  assert.deepEqual(squatW, [...squatW].sort((a, b) => a - b));
  assert.ok(squatW.at(-1) >= 132.5 && squatW.at(-1) <= 137.5, squatW.join());
  assert.ok(dead.at(-1) >= 162.5 && dead.at(-1) <= 170, dead.join());
});
test('жим 110×6 на RPE 7,5–8 не превращается в 112,5', () => {
  for (const rpe of [7.5, 8]) assert.ok(nextLoad({ prev: { w: 110, reps: 6, rpe }, prevGoal: { reps: 6, rpe: 7 }, goal: { reps: 6, rpe: 7 } }).w <= 110);
});
