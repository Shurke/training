// Расчёты без интерфейса: оценка 1ПМ, вес на сегодня по RPE, разминочные подходы, блины на штангу.
// Вынесены отдельно, чтобы их проверял scripts/strength.test.mjs без браузера.

// Формула Эпли по повторам до отказа: 5 повторов на RPE 7 — это ещё 3 в запасе, то есть 8 до отказа.
// Ориентир, а не измерение: ошибка в 3–5 % обычна, поэтому шаг веса ниже всегда ограничен.
const toFailure = (reps, rpe) => reps + (10 - rpe);
export const e1rm = (w, reps, rpe) => w * (1 + toFailure(reps, rpe) / 30);
export const loadFor = (max, reps, rpe) => max / (1 + toFailure(reps, rpe) / 30);
export const roundTo = (x, step) => Math.round((x + 1e-9) / step) * step;

// Вес основного движения на сегодня.
// prev: { w, reps, rpe } — последний рабочий подход прошлой тренировки; prevGoal, goal: { reps, rpe } — план тогда и сейчас.
// cap — сколько килограммов можно прибавить сверх пересчёта на новую схему. Вниз — не больше 5 % за раз.
export function nextLoad({ prev, prevGoal, goal, cap = 2.5, step = 2.5 }) {
  const { w, reps, rpe } = prev;
  const missed = reps < prevGoal.reps;
  if (rpe == null) return missed ? { w: roundTo(w * 0.95, step), why: 'miss' } : { w, why: 'norpe' };
  let x = loadFor(e1rm(w, reps, rpe), goal.reps, goal.rpe);
  const base = w * loadFor(1, goal.reps, goal.rpe) / loadFor(1, prevGoal.reps, prevGoal.rpe);
  x = Math.min(x, base + cap);
  const hard = missed || rpe >= Math.max(9, prevGoal.rpe + 1);
  if (hard) x = Math.min(x, w);
  if (x < w && x > w * 0.98) x = w; // разница в пределах точности самой оценки RPE
  const out = Math.max(roundTo(w * 0.95, step), roundTo(x, step));
  return { w: out, why: missed ? 'miss' : hard ? 'hard' : out > w ? 'up' : out < w ? 'down' : 'same' };
}

// Подводящие подходы: гриф, ~50, ~70, ~85 % рабочего веса. Лёгкие рабочие веса — короче.
export function warmup(work, { bar = 20, first = bar } = {}) {
  const steps = [[0.5, 5], [0.7, 3], [0.85, 2]];
  const out = first < work ? [{ w: first, r: first === bar ? 8 : 5 }] : [];
  for (const [p, r] of steps) {
    const w = roundTo(work * p, work < 80 ? 2.5 : 5);
    if (w > (out.at(-1)?.w ?? 0) + 4 && w < work - 2) out.push({ w, r });
  }
  return out;
}

// Блины на одну сторону. null — таким набором вес не собрать.
export function plates(total, { bar = 20, set = [25, 20, 15, 10, 5, 2.5, 1.25] } = {}) {
  let side = (total - bar) / 2;
  if (side < 0) return null;
  const out = [];
  for (const p of set) while (side >= p - 1e-9) { out.push(p); side -= p; }
  return side > 1e-6 ? null : out;
}
