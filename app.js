import { nextLoad, roundTo, warmup, plates } from './strength.js';

const DAY = { mon: 'Понедельник', tue: 'Вторник', wed: 'Среда', thu: 'Четверг', fri: 'Пятница', sat: 'Суббота', sun: 'Воскресенье' };
const FORMAT = { for_time: 'на время', amrap: 'AMRAP', emom: 'EMOM', ladder: 'лесенка', chipper: 'чиппер', max_set: 'один подход', tabata: 'табата', rounds: 'раунды на время' };
const CATEGORY = { barbell: 'Штанга', weightlifting: 'Тяжёлая атлетика', kettlebell: 'Гиря', bodyweight: 'Собственный вес', gymnastics: 'Гимнастика', core: 'Кор', accessory: 'Аксессуары', cardio: 'Кардио', carry: 'Переноски' };
const EQUIP = { 'ab-wheel': 'ролик для пресса', airbike: 'аэробайк', barbell: 'штанга', bench: 'скамья', box: 'тумба', cable: 'блочный тренажёр', 'dip-bars': 'брусья', dumbbell: 'гантели', 'jump-rope': 'скакалка', kettlebell: 'гиря', 'kettlebell-pair': 'две гири', machine: 'тренажёр', 'pull-up-bar': 'турник', rack: 'стойки', rings: 'кольца', rower: 'гребной тренажёр', sled: 'сани', treadmill: 'беговая дорожка', wall: 'стена' };
const SKILL = { basic: 'базовое', technical: 'техничное', advanced: 'сложное' };
const TITLES = { plan: 'План', complexes: 'Комплексы', exercises: 'Упражнения' };

const $ = (s, root = document) => root.querySelector(s);
const view = $('#view');
const title = $('#title');
const sheet = $('#sheet');
const sheetBody = $('#sheet-body');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Повреждённое значение не затираем: копия уходит в tr.broken.<ключ>, чтобы её можно было достать вручную.
const store = {
  get(k, d) {
    let v = null;
    try { v = localStorage.getItem('tr.' + k); } catch { return d; }
    if (v === null) return d;
    try { return JSON.parse(v); } catch {
      try { localStorage.setItem('tr.broken.' + k, v); localStorage.removeItem('tr.' + k); } catch { /* ignore */ }
      return d;
    }
  },
  // false — запись не удалась (память браузера заполнена или недоступна); молча терять отметки нельзя.
  set(k, v) {
    try { localStorage.setItem('tr.' + k, JSON.stringify(v)); return true; } catch {
      toast('Не удалось сохранить: память браузера недоступна или заполнена. Сохраните журнал в файл.', 8000);
      return false;
    }
  },
};
const load = (p) => fetch(p).then((r) => { if (!r.ok) throw new Error(p + ': ' + r.status); return r.json(); });

let EX = new Map();
let CX = new Map();
let MACROS = [];
const USED_IN = new Map(); // упражнение → комплексы, где оно встречается
const macroCache = new Map(); // id → Promise, чтобы быстрые переключения не грузили файл дважды
const loadMacro = (meta) => {
  if (!macroCache.has(meta.id)) macroCache.set(meta.id, load('data/macrocycles/' + meta.file));
  return macroCache.get(meta.id);
};

const exName = (id) => EX.get(id)?.name ?? id;
const cxSummary = (c) => [FORMAT[c.format] ?? c.format, c.scheme, c.rounds && `${c.rounds} р.`, c.time_cap_min && `${c.time_cap_min} мин`].filter(Boolean).join(' · ');
const cxSimple = (c) => c.movements.every((m) => EX.get(m.exercise)?.skill === 'basic');
const icon = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
const movementLine = (m) => `<span>${m.reps ? `<b class="dose">${esc(m.reps)}</b> ` : ''}<button class="link" data-ex="${esc(m.exercise)}">${esc(exName(m.exercise))}</button>${m.load ? ` <span class="muted">· ${esc(m.load)}</span>` : ''}${m.note ? ` <span class="muted">(${esc(m.note)})</span>` : ''}</span>`;

/* ---------- Карточка-диалог ---------- */

// У каждой открытой карточки своя запись в истории: «Назад» в браузере и жест на телефоне
// возвращают к предыдущей карточке, а ссылку на карточку можно открыть напрямую.
const sheetBack = $('#sheet-back');
const SHEETS = { ex: (id) => exerciseSheet(id), cx: (id) => complexSheet(id) };
const NAMES = { ex: (id) => EX.get(id)?.name, cx: (id) => CX.get(id)?.name };
const parseHash = () => { const [tab, kind, id] = location.hash.slice(1).split('/'); return { tab, kind, id: id && decodeURIComponent(id) }; };

function openSheet(html, crumb) {
  sheetBody.innerHTML = html;
  $('#sheet-title').textContent = crumb;
  const prev = history.state?.prev;
  sheetBack.hidden = !prev;
  if (prev) sheetBack.lastChild.textContent = prev;
  // Закрытый диалог не отрисован, и прокрутка у него и так нулевая — не форсируем лишнюю раскладку.
  if (sheet.open) sheetBody.scrollTop = 0; else sheet.showModal();
}

function openItem(kind, id) {
  const h = parseHash();
  if (h.kind === kind && h.id === id && sheet.open) return;
  const d = sheet.open ? (history.state?.d ?? 0) + 1 : 1;
  const prev = sheet.open && h.kind ? NAMES[h.kind](h.id) : null;
  history.pushState({ d, prev }, '', `#${currentTab}/${kind}/${encodeURIComponent(id)}`);
  SHEETS[kind](id);
}

let routing = false;
sheet.addEventListener('close', () => {
  if (routing) return;
  const d = history.state?.d;
  if (d) history.go(-d);
  else if (parseHash().kind) history.replaceState(null, '', '#' + currentTab);
});
sheetBack.addEventListener('click', () => history.back());

function complexSheet(id) {
  const c = CX.get(id);
  if (!c) return;
  openSheet(`<div class="sheet-title"><h2>${esc(c.name)}</h2><button class="icon-btn star${favs.has(id) ? ' on' : ''}" data-fav="${esc(id)}" aria-pressed="${favs.has(id)}" aria-label="В избранное">${icon('star')}</button></div>
    <p class="muted">${esc(cxSummary(c))}${c.aliases?.length ? ' · ' + esc(c.aliases.join(', ')) : ''}</p>
    <ol class="steps">${c.movements.map((m) => `<li>${movementLine(m)}</li>`).join('')}</ol>
    ${c.notes ? `<p class="lead">${esc(c.notes)}</p>` : ''}
    ${historyHtml('cx:' + id)}
    <div class="cta"><button class="btn primary" data-timer="${esc(c.id)}">${icon('timer')} Таймер · ${esc(cfgLabel({ ...T.cfg, ...complexTimer(c) }))}</button>${c.source ? `<a class="btn" href="${esc(c.source.url)}" target="_blank" rel="noopener">${esc(c.source.title)} ${icon('ext')}</a>` : ''}</div>`, 'Комплекс');
}

// Записанные результаты движения в текущем макроцикле, от новых к старым.
function historyHtml(k) {
  const mc = plan.mc ?? palMc;
  if (!mc) return '';
  log.use(mc.id);
  const rows = log.results(k).slice().reverse();
  return rows.length ? `<h3>Мои результаты</h3><ul class="hist">${rows.map((x) => `<li><span>W${x.n} · ${esc(DAY[x.day].toLowerCase())}</span><b>${esc(x.r)}</b></li>`).join('')}</ul>` : '';
}

function exerciseSheet(id) {
  const e = EX.get(id);
  if (!e) return;
  const used = USED_IN.get(id) ?? [];
  const alts = (e.alt ?? []).map((a) => EX.get(a)).filter(Boolean);
  const q = encodeURIComponent(`${e.name_en} ${e.name} техника`);
  openSheet(`<h2>${esc(e.name)}</h2>
    <p class="muted">${esc(e.name_en)} · ${esc(CATEGORY[e.category] ?? e.category)} · ${esc(SKILL[e.skill] ?? e.skill)}</p>
    <p class="lead">${esc(e.cue)}</p>
    ${e.equipment.length ? `<div class="tags">${e.equipment.map((q) => `<span class="tag">${esc(EQUIP[q] ?? q)}</span>`).join('')}</div>` : ''}
    <div class="cta">${e.video ? `<a class="btn primary" href="${esc(e.video.url)}" target="_blank" rel="noopener">${icon('play')} Разбор техники · ${esc(e.video.by)}</a>` : ''}<a class="btn" href="https://www.youtube.com/results?search_query=${q}" target="_blank" rel="noopener">${e.video ? icon('search') : icon('play')} ${e.video ? 'Ещё на YouTube' : 'Видео техники'}</a></div>
    ${historyHtml('ex:' + id)}
    ${alts.length ? `<h3>Замены</h3><ul class="links">${alts.map((a) => `<li><button class="row" data-ex="${esc(a.id)}"><b>${esc(a.name)}</b><span>${esc(cap(a.equipment.map((q) => EQUIP[q] ?? q).join(', ') || 'без оборудования'))}</span></button></li>`).join('')}</ul>` : ''}
    ${used.length ? `<h3>В комплексах</h3><ul class="links">${used.map((c) => `<li><button class="row" data-cx="${esc(c.id)}"><b>${esc(c.name)}</b><span>${esc(cxSummary(c))}</span></button></li>`).join('')}</ul>` : ''}`, 'Упражнение');
}

/* ---------- План ---------- */

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_MS = 864e5;
const weekPick = new Map(); // ручной выбор недели — только до перезапуска приложения
const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const parseDate = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };

// Где мы в макроцикле сегодня: номер недели и ключ дня, либо до старта / после конца.
function today(mc, startStr, now = new Date()) {
  const date = parseDate(startStr);
  if (!date) return null;
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate() - (date.getDay() + 6) % 7); // неделя начинается с понедельника
  const diff = Math.round((midnight(now) - start) / DAY_MS);
  if (diff < 0) return { state: 'before', days: -diff };
  const n = mc.weeks[0].n + Math.floor(diff / 7);
  if (!mc.weeks.some((w) => w.n === n)) return { state: 'after' };
  return { state: 'on', n, day: DAY_KEYS[now.getDay()] };
}

/* Расписание: i-я тренировка недели по программе идёт в i-й выбранный день недели.
   Ключи журнала остаются программными (3/wed/…), поэтому другие дни не сдвигают отметки. */
const slots = (mc) => Math.max(...mc.weeks.map((w) => w.days.length));
const byWeekday = (a, b) => DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b);
function trainDays(mc) {
  const saved = store.get('days.' + mc.id, null);
  if (Array.isArray(saved) && saved.length === slots(mc) && new Set(saved).size === saved.length && saved.every((d) => DAY_ORDER.includes(d))) return [...saved].sort(byWeekday);
  return mc.weeks.find((w) => w.days.length === slots(mc)).days.map((d) => d.day);
}

// Все тренировки макроцикла по порядку: неделя, день программы, день недели и дата (если известен старт).
function sessions(mc, startStr, days) {
  const date = parseDate(startStr);
  const mon = date && new Date(date.getFullYear(), date.getMonth(), date.getDate() - (date.getDay() + 6) % 7);
  const moves = store.get('move.' + mc.id, {});
  const list = mc.weeks.flatMap((wk) => wk.days.map((d, i) => {
    const wd = days[i] ?? d.day;
    const base = mon && new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + (wk.n - mc.weeks[0].n) * 7 + DAY_ORDER.indexOf(wd));
    const moved = base && parseDate(moves[`${wk.n}/${d.day}`]);
    return moved && +moved !== +base ? { wk, d, wd: DAY_KEYS[moved.getDay()], date: moved, base } : { wk, d, wd, date: base };
  }));
  if (mon) list.sort((a, b) => a.date - b.date);
  return list;
}

// Тренировка в фокусе: сегодняшняя, если сегодня день тренировки, иначе ближайшая следующая.
// Без даты старта — первая тренировка программы, после конца макроцикла — ничего.
function focusSession(list, now = new Date()) {
  if (!list[0].date) return { ...list[0], tag: '' };
  const t = midnight(now).getTime();
  const s = list.find((x) => x.date.getTime() >= t);
  return s ? { ...s, tag: s.date.getTime() === t ? 'сегодня' : 'следующая' } : null;
}

const iso = (d) => d.toLocaleDateString('sv');
const shortDate = (d) => d.toLocaleDateString('ru', { weekday: 'short', day: 'numeric', month: 'short' });
const dateLabel = (s) => `${DAY[s.wd]}${s.date ? ', ' + s.date.toLocaleDateString('ru', { day: 'numeric', month: 'long' }) : ''}`;

// Просим браузер не вычищать данные сайта при нехватке места на устройстве. Спрашиваем один раз,
// на первой отметке: это жест пользователя, и запрос разрешения в Firefox появится к месту.
let persistAsked = false;
function persist() {
  if (persistAsked || !navigator.storage?.persist) return;
  persistAsked = true;
  navigator.storage.persisted().then((on) => on || navigator.storage.persist()).catch(() => {});
}

/* Журнал: отметка о выполнении и результат по каждому пункту плана, хранится на устройстве.
   Ключ пункта — неделя/день/блок/пункт; k — что это за движение, чтобы найти прошлый результат. */
const log = {
  mc: null, data: {}, idx: null,
  use(mcId) { if (this.mc !== mcId) { this.mc = mcId; this.data = store.get('log.' + mcId, {}); this.idx = null; } },
  get(key) { return this.data[key]; },
  put(key, patch) {
    // Перечитываем перед записью: журнал могли изменить в другой вкладке, и её отметки не должны пропасть.
    this.data = store.get('log.' + this.mc, {});
    const e = { ...this.data[key], ...patch, at: Date.now() };
    if (!e.d && !e.r) delete this.data[key]; else this.data[key] = e;
    this.idx = null;
    store.set('log.' + this.mc, this.data);
    persist();
  },
  // Ключ пункта позиционный, поэтому правка плана (вставили блок, переставили пункты) сдвинула бы отметки
  // на чужие упражнения. Сверяем, что под ключом то же движение; если нет — ищем его в том же дне.
  // Не нашли — запись уходит в tr.orphan.<макроцикл>: в плане её не видно, но она попадает в файл копии.
  migrate(mc) {
    const days = new Map(mc.weeks.flatMap((w) => w.days.map((d) => [`${w.n}/${d.day}`, d])));
    const at = (key) => { const [n, day, bi, ii] = key.split('/'); return days.get(`${n}/${day}`)?.blocks[bi]?.items[ii]; };
    const kindAt = (key) => { const i = at(key); return i ? itemKind(i) ?? undefined : null; };
    const fits = (key, e) => kindAt(key) === e.k;
    const data = this.data;
    const out = {};
    const lost = [];
    let moved = 0;
    for (const [key, e] of Object.entries(data)) if (fits(key, e)) out[key] = e;
    const pos = (key) => key.split('/').slice(2).map(Number);
    const rest = Object.entries(data).filter(([key, e]) => !fits(key, e));
    rest.sort(([a], [b]) => { const [x, y] = [pos(a), pos(b)]; return x[0] - y[0] || x[1] - y[1]; });
    for (const [key, e] of rest) {
      const [n, day] = key.split('/');
      const d = days.get(`${n}/${day}`);
      let to = null;
      if (d && e.k) d.blocks.some((b, bi) => b.items.some((_, ii) => { const k2 = `${n}/${day}/${bi}/${ii}`; if (!out[k2] && kindAt(k2) === e.k) to = k2; return to; }));
      if (to) { out[to] = e; moved++; } else lost.push([key, e]);
    }
    if (!moved && !lost.length) return;
    if (lost.length) {
      const orphans = store.get('orphan.' + this.mc, {});
      for (const [key, e] of lost) orphans[key] = e;
      if (!store.set('orphan.' + this.mc, orphans)) return;
    }
    this.data = out;
    this.idx = null;
    store.set('log.' + this.mc, out);
    const parts = [moved && `Перенесено отметок: ${moved}.`, lost.length && `Нет в новом плане: ${lost.length}, они останутся в файле журнала.`];
    toast(`План изменился. ${parts.filter(Boolean).join(' ')}`, 8000);
  },
  // Результаты по движению в порядке тренировок; строится один раз до следующего изменения.
  results(k) {
    if (!this.idx) {
      this.idx = new Map();
      for (const [key, e] of Object.entries(this.data)) {
        if (!e.k || !e.r) continue;
        const [n, day] = key.split('/');
        if (!this.idx.has(e.k)) this.idx.set(e.k, []);
        this.idx.get(e.k).push({ n: +n, day, r: e.r, s: e.s, d: e.d, q: e.q, pos: +n * 7 + DAY_ORDER.indexOf(day) });
      }
      for (const list of this.idx.values()) list.sort((a, b) => a.pos - b.pos);
    }
    return this.idx.get(k) ?? [];
  },
};
const plan = { el: null, mc: null, t: null, n: 0, view: 'day', pick: null, list: [], focus: null };
const migrated = new Set();
const DAY_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const itemKind = (i) => (i.exercise ? 'ex:' + i.exercise : i.complex ? 'cx:' + i.complex : null);

// Последний записанный результат того же движения до этой тренировки.
function prevResult(k, n, day) {
  const pos = n * 7 + DAY_ORDER.indexOf(day);
  return log.results(k).findLast((x) => x.pos < pos) ?? null;
}

function itemHtml(i, key, n, day, b, one = plan.view === 'day') {
  const k = itemKind(i);
  const e = log.get(key);
  const sp = setPlan(i, b);
  const prev = k && prevResult(k, n, day);
  let head;
  let extra = '';
  if (i.complex) {
    const c = CX.get(i.complex);
    head = `<button class="link" data-cx="${esc(i.complex)}">${esc(c?.name ?? i.complex)}</button>`;
    if (c) extra = `<span>${c.movements.map((m) => esc(exName(m.exercise))).join(', ')}</span>`;
  } else {
    head = i.exercise ? `<button class="link" data-ex="${esc(i.exercise)}">${esc(exName(i.exercise))}</button>` : esc(i.name);
  }
  // Когда есть прошлый результат, вес считается от него, и прогноз из плана только сбивал бы с толку.
  const known = sp && i.load && !isDeload(n) && prevSets(k, n, day)?.n === n - 1;
  const meta = [sp?.rpe && `RPE ${num(sp.rpe)}`, !known && i.load, i.note].filter(Boolean).map(esc).join(' · ');
  if (i.pace) extra = `<span>${esc(i.pace)}</span>`;
  if (i.steps && one) extra += `<button class="btn go" data-timer="${esc(i.complex)}" data-item="${key}">${icon('play')} ${e?.r ? 'Ещё раз' : 'Старт'}</button>`;
  return `<div class="it${e?.d ? ' done' : ''}" data-k="${key}"${k ? ` data-kind="${esc(k)}"` : ''}${sp ? ' data-sets=""' : ''}>
    <button class="chk" aria-pressed="${!!e?.d}" aria-label="Выполнено: ${esc(i.exercise ? exName(i.exercise) : i.complex ? CX.get(i.complex)?.name ?? i.complex : i.name)}"></button>
    <div class="it-body"><b>${head} <span class="dose">· ${esc(i.dose)}</span></b>${meta ? `<span>${meta}</span>` : ''}${extra}${prev && !(sp?.main && sp.rpe && one) ? `<span class="prev">W${prev.n}: ${esc(prev.r)}</span>` : ''}${sp ? setsHtml(i, sp, e, n, day, one) : k && (e?.r || (e?.d && one)) ? resHtml(e?.r) : ''}</div>
  </div>`;
}

// Пустая кнопка результата — только у выполненного пункта и только в одной тренировке:
// в неделе она повторялась под каждым пунктом. Записанный результат виден везде.
const resHtml = (r) => `<button class="res${r ? ' has' : ''}" aria-label="Результат">${r ? esc(r) : '+ результат'}</button>`;

/* ---------- Подходы: вес и повторы каждого подхода, одно касание на подход ---------- */

// «4×5», «3×10–12», «2×6–8 / сторона» — подходы × повторы. Время, метры и разминка пишутся текстом.
const DOSE_RE = /^(\d+)(?:–(\d+))?\s*×\s*(\d+)(?:–(\d+))?(?:\s*\/\s*сторона)?$/;
function setPlan(i, b) {
  if (!i.exercise || /разминк/i.test(b.title)) return null;
  const e = EX.get(i.exercise);
  const m = DOSE_RE.exec(i.dose ?? '');
  if (!e || !m || (e.category === 'core' && !e.equipment.length)) return null;
  return { ex: i.exercise, core: e.category === 'core' && m[3] === (m[4] ?? m[3]), sets: +m[1], lo: +m[3], hi: +(m[4] ?? m[3]), added: e.category === 'gymnastics' || e.category === 'bodyweight', inc: weightStep(e), main: e.category === 'barbell' && /сила/i.test(b.title), rpe: i.rpe ?? null, rest: e.category === 'barbell' && /сила/i.test(b.title) ? (/лёгк/i.test(b.title) ? 120 : 180) : 90 };
}

// Шаг веса: штанга в приседе и тяге — 5 кг, в жимах — 2,5; гантели — 2 кг; гири — следующая гиря.
function weightStep(e) {
  const q = e.equipment;
  if (q.includes('kettlebell') || q.includes('kettlebell-pair')) return 4;
  if (q.includes('dumbbell')) return 2;
  if (q.includes('machine') || q.includes('cable')) return 5;
  if (q.includes('barbell') && /^(squat|hinge|lunge)/.test(e.pattern)) return 5;
  return 2.5;
}

// Вес из плана: «~120–125 кг» → 120, «+15–20 кг» → 15, «собственный вес» → 0.
function planWeight(load) {
  if (!load) return null;
  if (/собствен/i.test(load)) return 0;
  const m = /(\d+(?:[.,]\d+)?)\s*(?:–\s*\d+(?:[.,]\d+)?\s*)?кг/.exec(load);
  return m ? parseFloat(m[1].replace(',', '.')) : null;
}

const num = (x) => String(x).replace('.', ',');
const wLabel = (w, added) => (w == null ? '' : added ? (w ? `+${num(w)} кг` : 'свой вес') : `${num(w)} кг`);
// «120 кг × 5, 5, 5, 4 · 115 кг × 6» — подряд идущие подходы с одним весом сливаются.
function fmtSets(sets, added) {
  const out = [];
  for (const x of sets) {
    const last = out.at(-1);
    if (last && last.w === x.w) last.reps.push(x.r); else out.push({ w: x.w, reps: [x.r] });
  }
  return out.map((g) => [wLabel(g.w, added), g.reps.join(', ')].filter(Boolean).join(' × ')).join(' · ');
}

// Двойная прогрессия. Первый раз — вес из плана, подбирается на RPE 7. Дальше от прошлой тренировки:
// все подходы по верхней границе повторов — вес на шаг вверх и повторы с нижней границы;
// иначе вес тот же, цель — на повтор больше в каждом подходе. В разгрузку — вес плана, прогрессия не считается.
const isDeload = (n) => !!plan.mc?.weeks.find((w) => w.n === n)?.deload;
function setTarget(i, sp, n, day) {
  const first = sp.lo === sp.hi ? sp.hi : sp.lo;
  const fromPlan = planWeight(i.load) ?? (sp.added ? 0 : null);
  const flat = (w, r, hint = '') => ({ w, reps: Array(sp.sets).fill(r), hint });
  const prev = prevSets(itemKind(i), n, day);
  if (isDeload(n)) {
    const top = sp.main && prev ? Math.max(...prev.s.map((x) => x.w ?? 0)) : 0;
    return flat(top ? Math.min(fromPlan ?? Infinity, roundTo(top * 0.82, 2.5)) : fromPlan, sp.hi, 'Разгрузка: далеко от отказа');
  }
  if (!prev) return flat(fromPlan, first, fromPlan == null ? 'Первый раз: подбери рабочий вес' : '');
  if (sp.main && sp.rpe) return mainTarget(sp, prev, n, day, flat, fromPlan);
  const work = prev.s.slice(0, sp.sets);
  const w = work.every((x) => x.w == null) ? null : Math.max(...work.map((x) => x.w ?? 0));
  // Число подходов сверяем с планом той недели: план мог измениться, и это не повод считать тренировку неполной.
  const full = prev.d || prev.s.length >= (planOf(itemKind(i), prev.n, prev.day)?.sets ?? sp.sets);
  const top = full && work.every((x) => x.w === w && x.r >= sp.hi);
  if (top && sp.added && !w && !/\+\s*\d|отягощ/.test(`${i.load ?? ''} ${i.note ?? ''}`)) return flat(w, sp.hi, `Все по ${sp.hi} — усложни: корпус ниже или пауза вверху`);
  if (top && sp.core) return flat(w, sp.hi, 'Вес тот же: добавляй, только когда корпус совсем не ведёт');
  if (top && w != null) return flat(w + sp.inc, first, `Все подходы по ${sp.hi} — вес +${num(sp.inc)} кг`);
  const reps = Array.from({ length: sp.sets }, (_, j) => Math.max(sp.lo, Math.min(sp.hi, (work[j]?.w === w ? work[j].r : sp.lo - 1) + 1)));
  return { w, reps, hint: sp.lo === sp.hi ? `Не все подходы по ${sp.hi} — вес тот же` : `Вес тот же, цель — на повтор больше, до ${sp.hi}` };
}

// План подходов того же движения в указанной тренировке.
function planOf(k, n, day) {
  for (const b of plan.mc.weeks.find((w) => w.n === n)?.days.find((d) => d.day === day)?.blocks ?? []) {
    for (const i of b.items) if (itemKind(i) === k) { const sp = setPlan(i, b); if (sp) return sp; }
  }
  return null;
}

// Присед, жим, становая, швунг: вес от RPE последнего подхода прошлого раза, одной строкой — почему он такой.
function mainTarget(sp, prev, n, day, flat, fromPlan) {
  const was = planOf(`ex:${sp.ex}`, prev.n, prev.day);
  const prevGoal = { reps: was?.hi ?? sp.hi, rpe: was?.rpe ?? 7 };
  const top = Math.max(...prev.s.map((x) => x.w ?? 0));
  const last = prev.q != null ? prev.s.at(-1) : prev.s.findLast((x) => x.w === top);
  if (!last.w) return flat(null, sp.hi, 'Прошлый вес не записан: подбери рабочий');
  const reps = Math.min(last.r, ...prev.s.filter((x) => x.w === last.w).map((x) => x.r));
  const t = nextLoad({ prev: { w: last.w, reps: reps < prevGoal.reps ? reps : last.r, rpe: prev.q ?? null }, prevGoal, goal: { reps: sp.hi, rpe: sp.rpe }, cap: sp.inc });
  // Последний подход легче основных (сбросил вес): он не должен тянуть вниз рабочий вес следующей недели.
  if (last.w < top) t.w = Math.min(top, Math.max(roundTo(top * 0.95, 2.5), t.w));
  if (n - prev.n >= 2) {
    // Неделя ещё впереди — это не перерыв, а прогноз плана.
    const date = plan.list.find((x) => x.wk.n === n && x.d.day === day)?.date;
    if (!date || date > midnight(new Date())) return flat(fromPlan, sp.hi, 'Прогноз: точный вес посчитается после прошлой недели');
    return flat(Math.min(t.w, roundTo(top * 0.9, 2.5)), sp.hi, `После W${prev.n} записей нет. Если был перерыв, начни на 10 % легче; если тренировался — поставь свой вес`);
  }
  const from = `W${prev.n}: ${num(last.w)} × ${last.r}${prev.q != null ? `, RPE ${num(prev.q)}` : ''}`;
  const why = {
    norpe: 'RPE не отмечен, вес тот же', miss: t.w < top ? `не добрал повторы, сегодня ${num(t.w)} кг` : 'не добрал повторы, вес тот же', hard: t.w < top ? `было тяжело, сегодня ${num(t.w)} кг` : 'было тяжело, вес тот же',
    up: `сегодня ${num(t.w)} кг`, down: `сегодня легче, ${num(t.w)} кг`, same: 'вес тот же',
  }[last.w < top && t.why !== 'miss' && t.why !== 'hard' ? (t.w < top ? 'down' : 'same') : t.why];
  return flat(t.w, sp.hi, `${from} → ${why}`);
}

// Подходы последней неразгрузочной тренировки с этим движением; старые текстовые записи «120×5,5,5» тоже читаются.
function prevSets(k, n, day) {
  const pos = n * 7 + DAY_ORDER.indexOf(day);
  const list = log.results(k);
  for (let j = list.length - 1; j >= 0; j--) {
    const x = list[j];
    if (x.pos >= pos || isDeload(x.n)) continue;
    const s = x.s?.length ? x.s : parseSets(x.r);
    if (s.length) return { n: x.n, day: x.day, s, d: x.d, q: x.q };
  }
  return null;
}
function parseSets(r) {
  const out = [];
  // «120×5,5,5», «120×5, 125×5×3» (вес × повторы × подходы). Число перед новым «×» — уже следующий вес, а не повторы.
  for (const m of String(r ?? '').matchAll(/(\d+(?:[.,]\d+)?)\s*(?:кг)?\s*[×xх*]\s*(\d+(?:\s*[,/]\s*\d+(?![\d.,]*\s*(?:кг)?\s*[×xх*]))*)(?:\s*[×xх*]\s*(\d+))?/gi)) {
    const w = parseFloat(m[1].replace(',', '.'));
    const reps = m[2].split(/[,/]/).map(Number);
    for (let k = 0; k < Math.min(+(m[3] ?? 1), 10); k++) for (const rep of reps) if (rep > 0 && rep <= 50) out.push({ w, r: rep });
  }
  return out;
}

const RPES = [6, 6.5, 7, 7.5, 8, 9, 10];
// RPE последнего подхода — одно касание; выбранное значение свёрнуто, касание по нему открывает выбор снова.
const rpeHtml = (q) => (q != null ? `<button class="rpe-v" data-rpe="">RPE ${num(q)}${q >= 10 ? '' : ` · запас ${num(10 - q)}`}</button>`
  : `<div class="rpe" role="group" aria-label="RPE последнего подхода"><span>RPE последнего подхода</span>${RPES.map((v) => `<button data-rpe="${v}" aria-label="RPE ${num(v)}">${num(v)}</button>`).join('')}</div>`);

// Разминка и блины на сторону. Гриф 20 кг; становая начинается с 60 кг, чтобы гриф лежал на высоте больших дисков.
function rampHtml(sp, w) {
  const side = plates(w);
  const steps = warmup(w, { first: sp.ex === 'deadlift' ? 60 : 20 });
  return `<div class="ramp">${steps.length ? `<span><b>Разминка</b> ${steps.map((x) => `${num(x.w)}×${x.r}`).join(' · ')}</span>` : ''}${side?.length ? `<span><b>На сторону</b> ${side.map(num).join(' + ')}</span>` : ''}</div>`;
}

function setsHtml(i, sp, e, n, day, one) {
  const done = e?.s ?? [];
  const t = setTarget(i, sp, n, day);
  const w = done.at(-1)?.w ?? t.w;
  const pill = (x) => `${x.w == null || (sp.added && !x.w) ? '' : `${num(x.w)}<i>×</i>`}${x.r}`;
  const pills = done.map((x, j) => `<button class="set on" data-set="${j}" aria-label="Подход ${j + 1}: ${esc(wLabel(x.w, sp.added))} × ${x.r}. Изменить">${pill(x)}</button>`);
  for (let j = done.length; j < sp.sets; j++) {
    const r = t.reps[j] ?? t.reps.at(-1);
    pills.push(`<button class="set" data-set="new" data-r="${r}" aria-label="Записать подход ${j + 1}: ${esc(wLabel(w, sp.added))} × ${r}">${pill({ w, r })}</button>`);
  }
  if (done.length >= sp.sets) pills.push(`<button class="set add" data-set="new" data-r="${done.at(-1)?.r ?? sp.hi}" aria-label="Ещё подход">+</button>`);
  return `<div class="sets" data-w="${w ?? ''}">${pills.join('')}</div>${t.hint && (!done.length || (sp.main && one)) ? `<span class="tgt">${esc(t.hint)}</span>` : ''}${sp.main && one && !done.length && w ? rampHtml(sp, w) : ''}${sp.main && sp.rpe && done.length && (done.length >= sp.sets || e?.d) && (one || e.q != null) ? rpeHtml(e.q) : ''}`;
}

function itemPlan(it) {
  const [n, day, bi, ii] = it.dataset.k.split('/');
  const b = plan.mc.weeks.find((w) => w.n === +n).days.find((d) => d.day === day).blocks[bi];
  const i = b.items[ii];
  return { i, b, n: +n, day, sp: setPlan(i, b) };
}

function saveSets(it, sets) {
  const { sp } = itemPlan(it);
  const cur = log.get(it.dataset.k);
  const d = sets.length >= sp.sets ? true : cur?.d && sets.length ? cur.d : false;
  log.put(it.dataset.k, { s: sets.length ? sets : undefined, r: sets.length ? fmtSets(sets, sp.added) : '', d, k: it.dataset.kind });
  redrawItem(it);
}

function redrawItem(it) {
  const { i, b, n, day } = itemPlan(it);
  const fresh = document.createElement('div');
  fresh.innerHTML = itemHtml(i, it.dataset.k, n, day, b);
  const el = fresh.firstElementChild;
  it.replaceWith(el);
  refreshProgress(el.closest('.card'));
  return el;
}

// Касание пустого подхода записывает его с предложенными весом и повторами; касание записанного — правка.
function tapSet(btn) {
  const it = btn.closest('.it');
  // Открытая правка другого подхода: сначала сохраняем её, потом выполняем касание.
  const ed = it.querySelector('.set-ed');
  if (ed) {
    const j = [...btn.parentElement.children].indexOf(btn);
    ed.querySelector('[data-ed="ok"]').click();
    if (ed.isConnected) return;
    const again = plan.el.querySelector(`.it[data-k="${it.dataset.k}"]`)?.querySelectorAll('.set')[j];
    if (again) tapSet(again);
    return;
  }
  const sets = (log.get(it.dataset.k)?.s ?? []).slice();
  const w = btn.parentElement.dataset.w;
  if (btn.dataset.set === 'new' && w !== '') {
    sets.push({ w: +w, r: +btn.dataset.r });
    saveSets(it, sets);
    navigator.vibrate?.(15);
    afterSet(it, sets.length);
    return;
  }
  editSet(it, btn.dataset.set === 'new' ? sets.length : +btn.dataset.set, btn.dataset.r);
}

// После записанного подхода сам запускается отдых: свёрнутый таймер не закрывает план.
// Идущий таймер комплекса не трогаем, идущий отдых начинается заново.
function afterSet(it, count) {
  const { i, sp } = itemPlan(it);
  if ((T.start || !T.save.hidden) && T.cfg.mode !== 'rest') return;
  clearInterval(T.ticker);
  T.running = false;
  T.cfg = { ...T.cfg, mode: 'rest', rest: sp.rest };
  T.item = null;
  T.title = `${exName(i.exercise)} · ${Math.min(count, sp.sets)}/${sp.sets}`;
  T.el.hidden = false;
  T.el.classList.add('min');
  $('#t-toggle').setAttribute('aria-expanded', 'false');
  beeped.clear();
  timerReset();
  timerToggle();
}

function editSet(it, j, r0) {
  it.querySelector('.set-ed')?.remove();
  const { sp } = itemPlan(it);
  const sets = log.get(it.dataset.k)?.s ?? [];
  const x = sets[j] ?? { w: it.querySelector('.sets').dataset.w === '' ? null : +it.querySelector('.sets').dataset.w, r: +r0 || sp.hi };
  const ed = document.createElement('div');
  ed.className = 'set-ed';
  ed.innerHTML = `<b>Подход ${j + 1}</b>
    <label class="step"><span>${sp.added ? 'доп. вес, кг' : 'вес, кг'}</span><button class="icon-btn" data-d="-${sp.inc}" aria-label="Меньше веса">${icon('minus')}</button><input name="w" inputmode="decimal" value="${x.w == null ? '' : num(x.w)}" aria-label="Вес, кг" enterkeyhint="done"><button class="icon-btn" data-d="${sp.inc}" aria-label="Больше веса">${icon('plus')}</button></label>
    <label class="step"><span>повторы</span><button class="icon-btn" data-d="-1" aria-label="Меньше повторов">${icon('minus')}</button><input name="r" inputmode="numeric" value="${x.r}" aria-label="Повторы" enterkeyhint="done"><button class="icon-btn" data-d="1" aria-label="Больше повторов">${icon('plus')}</button></label>
    <div class="set-ed-act">${j < sets.length ? '<button class="btn" data-ed="del">Удалить</button>' : ''}<button class="btn" data-ed="cancel">Отмена</button><button class="btn primary" data-ed="ok">Готово</button></div>`;
  it.querySelector('.it-body').append(ed);
  const [wi, ri] = ed.querySelectorAll('input');
  const val = (inp) => { const v = parseFloat(inp.value.replace(',', '.')); return Number.isFinite(v) ? v : null; };
  ed.addEventListener('click', (e) => {
    const st = e.target.closest('[data-d]');
    if (st) {
      e.preventDefault();
      const inp = st.closest('.step').querySelector('input');
      inp.value = num(Math.max(0, Math.round(((val(inp) ?? 0) + Number(st.dataset.d)) * 100) / 100));
      return;
    }
    const a = e.target.closest('[data-ed]')?.dataset.ed;
    if (!a) return;
    const next = sets.slice();
    if (a === 'cancel') { ed.remove(); return; }
    if (a === 'del') next.splice(j, 1);
    else {
      const r = Math.round(val(ri) ?? 0);
      if (r <= 0) { ri.focus(); return; }
      next[j] = { w: val(wi), r };
    }
    saveSets(it, next);
    if (a === 'ok' && j >= sets.length) afterSet(it, next.length);
  });
  ed.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); ed.querySelector('[data-ed="ok"]').click(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ed.remove(); }
  });
  ed.scrollIntoView({ block: 'center' });
  (x.w == null ? wi : ri).focus({ preventScroll: true });
  (x.w == null ? wi : ri).select();
}

function dayProgress(n, d) {
  let total = 0; let done = 0;
  d.blocks.forEach((b, bi) => { if (b.optional) return; b.items.forEach((_, ii) => { total++; done += !!log.get(`${n}/${d.day}/${bi}/${ii}`)?.d; }); });
  return { total, done };
}
const progHtml = ({ total, done }) => `<span class="prog${done === total ? ' full' : ''}" style="--p:${total ? done / total : 0}" role="img" aria-label="Выполнено ${done} из ${total}" title="Выполнено без опциональных блоков">${done === total ? icon('check') : ''}${done}/${total}</span>`;

// Объём недели: рабочие подходы обязательных блоков по группам движений, с разницей к прошлой неделе.
const VOL_GROUPS = [
  ['Присед', ['squat', 'squat-push', 'lunge']],
  ['Задняя цепь', ['hinge', 'hinge-pull', 'knee-flexion']],
  ['Жимы', ['push-horizontal', 'push-vertical', 'push-legs']],
  ['Тяги', ['pull-horizontal', 'pull-vertical', 'pull-push']],
  ['Руки и плечи', ['elbow-flexion', 'shoulder-abduction']],
  ['Кор', ['core', 'core-flexion', 'carry']],
];
const PATTERN_GROUP = new Map(VOL_GROUPS.flatMap(([g, ps]) => ps.map((p) => [p, g])));
const volCache = new Map();
function weekVolume(wk) {
  if (volCache.has(wk)) return volCache.get(wk);
  const v = Object.fromEntries(VOL_GROUPS.map(([g]) => [g, 0]));
  for (const d of wk.days) for (const b of d.blocks) {
    if (b.optional || /разминк/i.test(b.title)) continue;
    for (const i of b.items) {
      const g = PATTERN_GROUP.get(EX.get(i.exercise)?.pattern);
      const sets = /^(\d+)\s*[×x]/.exec(i.dose ?? '');
      if (g && sets) v[g] += +sets[1];
    }
  }
  volCache.set(wk, v);
  return v;
}
function volumeHtml(wk, prevWk) {
  const v = weekVolume(wk);
  const p = prevWk && weekVolume(prevWk);
  return `<dl class="vol" aria-label="Рабочие подходы за неделю">${VOL_GROUPS.filter(([g]) => v[g]).map(([g]) => {
    const d = p ? v[g] - p[g] : 0;
    return `<div><dt>${g}</dt><dd>${v[g]}${d ? `<small class="${d > 0 ? 'up' : 'dn'}">${d > 0 ? '+' : '−'}${Math.abs(d)}</small>` : ''}</dd></div>`;
  }).join('')}</dl>`;
}

// В неделе выполненная тренировка свёрнута до заголовка: подробности — по нажатию на название.
function cardHtml(s, { one, tag }) {
  const { wk, d } = s;
  const n = wk.n;
  const p = dayProgress(n, d);
  const folded = !one && p.total && p.done === p.total;
  const i0 = plan.list.findIndex((x) => x.wk === wk && x.d === d);
  const near = s.date && i0 > 0 && Math.round((s.date - plan.list[i0 - 1].date) / DAY_MS) <= 1;
  const line = [dateLabel(s), s.base && `перенесена с ${shortDate(s.base)}`, near && 'меньше двух дней отдыха: только ядро', one && `W${n}${wk.deload ? ', разгрузка' : ''}`, tag].filter(Boolean).join(' · ');
  const title = one ? esc(d.title) : `<button class="open" data-open="${n}/${d.day}">${esc(d.title)}</button>`;
  return `<article class="card${tag ? ' today' : ''}${folded ? ' folded' : ''}" data-n="${n}" data-day="${d.day}" aria-label="${esc(dateLabel(s))}: ${esc(d.title)}"><header><div><h3>${title}</h3><span class="day">${esc(line)}</span></div>${progHtml(p)}</header>
      ${folded ? '' : d.blocks.map((b, bi) => `<div class="blk${b.optional ? ' opt' : ''}"><h4>${esc(b.title)}</h4>${b.items.map((i, ii) => itemHtml(i, `${n}/${d.day}/${bi}/${ii}`, n, d.day, b, one)).join('')}</div>`).join('')}</article>`;
}

function weekHtml() {
  const { mc, n, list, focus } = plan;
  const wk = mc.weeks.find((w) => w.n === n);
  const prevWk = mc.weeks[mc.weeks.indexOf(wk) - 1];
  const isFocus = (s) => focus && s.wk === focus.wk && s.d === focus.d;
  return `<div class="focus"><div class="focus-text"><h2>${esc(wk.label)}</h2><p>${esc(wk.focus)}</p></div>${volumeHtml(wk, prevWk)}</div>
    <div class="days">${list.filter((s) => s.wk === wk).map((s) => cardHtml(s, { tag: isFocus(s) && focus.tag })).join('')}</div>`;
}

// Перенос одной тренировки: отметки привязаны к программе, а не к дате, поэтому ничего не сдвигается.
const moveHtml = (s) => (s.date ? `<div class="shift"><label>Перенести только эту тренировку <input type="date" data-move="${s.wk.n}/${s.d.day}" value="${iso(s.date)}"></label>${s.base ? `<button class="btn" data-unmove="${s.wk.n}/${s.d.day}">Вернуть на ${esc(shortDate(s.base))}</button>` : ''}</div>` : '');

function setMove(key, value) {
  const id = 'move.' + plan.mc.id;
  const m = store.get(id, {});
  if (value) m[key] = value; else delete m[key];
  store.set(id, m);
  weekPick.delete(plan.mc.id);
  schedule();
  renderBody();
}

// Последняя прошедшая тренировка без единой отметки: план сам её не теряет, пока не решишь.
function missedHtml(list, now = new Date()) {
  const t = midnight(now);
  const s = list.findLast((x) => x.date && x.date < t);
  if (!s || (t - s.date) / DAY_MS > 4) return '';
  const key = `${s.wk.n}/${s.d.day}`;
  if (dayProgress(s.wk.n, s.d).done || store.get('skip.' + plan.mc.id, []).includes(key)) return '';
  // Две тренировки в один день не складываем и оставляем 48 часов до следующей.
  const next = list.find((x) => x.date >= t);
  const free = !next || Math.round((next.date - t) / DAY_MS) >= 2;
  return `<div class="notice"><p>Нет записей: <button class="link" data-open="${key}">${esc(s.d.title)}</button>, ${esc(shortDate(s.date).replace(/\.$/, ''))}.</p><div>${free ? `<button class="btn" data-today="${key}">Сделать сегодня</button>` : ''}<button class="btn" data-skip="${key}">Скрыть</button></div></div>`;
}

// Праздники, которые попали на тренировки: предлагаем готовый график, пока он ещё актуален.
function holidayHtml(now = new Date()) {
  const { mc, list } = plan;
  const h = mc.holidays;
  if (!h || !list[0]?.date || store.get('holidays.' + mc.id, false)) return '';
  const start = parseDate(store.get('start.' + mc.id, ''));
  if (iso(new Date(start.getFullYear(), start.getMonth(), start.getDate() - (start.getDay() + 6) % 7)) !== h.start) return '';
  if (trainDays(mc).join() !== mc.weeks[0].days.map((d) => d.day).join()) return '';
  if (midnight(now) > parseDate(Object.values(h.moves).sort()[0])) return '';
  return `<div class="notice"><p>${esc(h.text)}</p><div><button class="btn primary" data-holidays="1">Перенести</button><button class="btn" data-holidays="">Не нужно</button></div></div>`;
}

// Весь блок на одном экране: прогноз плана и то, что уже поднято.
function waveHtml() {
  const { mc } = plan;
  const rows = new Map();
  for (const wk of mc.weeks) for (const d of wk.days) d.blocks.forEach((b, bi) => b.items.forEach((i, ii) => {
    const sp = setPlan(i, b);
    if (!sp?.main) return;
    if (!rows.has(i.exercise)) rows.set(i.exercise, []);
    const s = log.get(`${wk.n}/${d.day}/${bi}/${ii}`)?.s;
    const top = s?.length ? Math.max(...s.map((x) => x.w ?? 0)) : null;
    rows.get(i.exercise).push({ n: wk.n, w: top || planWeight(i.load), done: !!top, dose: i.dose });
  }));
  return `<section class="wave"><h3>Блок целиком</h3><p class="muted">Зелёным — сделанное, остальное — прогноз плана, кг.</p>${[...rows].map(([id, cells]) => `<div><button class="link" data-ex="${esc(id)}">${esc(exName(id))}</button><ol>${cells.map((c) => `<li class="${c.done ? 'on' : ''}${c.n === plan.n ? ' cur' : ''}"><small>W${c.n}</small><b>${c.w == null ? '–' : num(c.w)}</b><small>${esc(c.dose)}</small></li>`).join('')}</ol></div>`).join('')}</section>`;
}

// Одна тренировка: выбранная в неделе или та, что в фокусе.
function dayHtml() {
  const { list, focus, pick } = plan;
  const s = pick ? list.find((x) => x.wk.n === pick.n && x.d.day === pick.day) : focus;
  if (!s) return `<p class="empty">Макроцикл завершён. Все тренировки — во вкладке «Неделя».</p>`;
  const tag = !pick || (focus && s.wk === focus.wk && s.d === focus.d) ? focus?.tag : '';
  return (pick ? '' : missedHtml(list)) + cardHtml(s, { one: true, tag }) + moveHtml(s) + `<p class="wk-focus"><b>${esc(s.wk.label)}.</b> ${esc(s.wk.focus)}</p>`;
}

const dayDone = (key) => { const [n, day] = key.split('/'); const p = dayProgress(+n, plan.mc.weeks.find((w) => w.n === +n).days.find((d) => d.day === day)); return p.done === p.total; };

// Итог тренировки: только то, что правда выросло с прошлого раза.
function summary(n, d) {
  const best = [];
  let sets = 0; let kg = 0;
  d.blocks.forEach((b, bi) => b.items.forEach((i, ii) => {
    const e = log.get(`${n}/${d.day}/${bi}/${ii}`);
    if (!e?.s) return;
    sets += e.s.length;
    const sp = setPlan(i, b);
    if (!sp?.main) return;
    for (const x of e.s) kg += (x.w ?? 0) * x.r;
    const prev = prevSets(itemKind(i), n, d.day);
    const top = Math.max(...e.s.map((x) => x.w ?? 0));
    const was = prev && Math.max(...prev.s.map((x) => x.w ?? 0));
    if (was && top > was && !isDeload(n)) best.push(`${exName(i.exercise)} ${num(top)} кг, +${num(top - was)}`);
  }));
  return `<b>Тренировка сделана.</b> ${best.length ? esc(best.join('; ')) + '.' : sets ? `Подходов: ${sets}${kg ? `, в основных движениях поднято ${Math.round(kg).toLocaleString('ru')} кг` : ''}.` : ''}`;
}

function refreshProgress(card) {
  const n = Number(card.dataset.n);
  const d = plan.mc.weeks.find((w) => w.n === n).days.find((x) => x.day === card.dataset.day);
  const was = card.querySelector('.prog').classList.contains('full');
  const p = dayProgress(n, d);
  card.querySelector('.prog').outerHTML = progHtml(p);
  if (!was && p.done === p.total) toast(summary(n, d), 9000);
  syncWeekMarks();
}

// Неделя с выполненными обязательными пунктами всех дней помечается в переключателе.
function syncWeekMarks() {
  for (const b of plan.el.querySelectorAll('[data-week]')) {
    const w = plan.mc.weeks.find((x) => x.n === Number(b.dataset.week));
    b.classList.toggle('done', w.days.every((d) => { const p = dayProgress(w.n, d); return p.done === p.total; }));
  }
}

function toggleDone(it) {
  const on = !it.classList.contains('done');
  // Галочка на упражнении с подходами значит «сделал по плану»: без записи подходов следующий вес считать не от чего.
  if (on && 'sets' in it.dataset && !log.get(it.dataset.k)?.s?.length) {
    const { i, sp, n, day } = itemPlan(it);
    const t = setTarget(i, sp, n, day);
    if (t.w != null) {
      const sets = t.reps.map((r) => ({ w: t.w, r }));
      const key = it.dataset.k;
      saveSets(it, sets);
      if (dayDone(key)) return;
      toast(`Записано ${esc(fmtSets(sets, sp.added))} <button class="btn" data-undo="${key}">Отменить</button>`, 6000);
      return;
    }
  }
  it.classList.toggle('done', on);
  it.querySelector('.chk').setAttribute('aria-pressed', on);
  log.put(it.dataset.k, { d: on, k: it.dataset.kind });
  const res = it.querySelector('.res');
  if (on && !res && plan.view === 'day' && it.dataset.kind && !('sets' in it.dataset)) it.querySelector('.it-body').insertAdjacentHTML('beforeend', resHtml(''));
  else if (!on && res && !res.classList.contains('has')) res.remove();
  if ('sets' in it.dataset) redrawItem(it); else refreshProgress(it.closest('.card'));
}

function editResult(btn) {
  const it = btn.closest('.it');
  const input = document.createElement('input');
  input.className = 'res-input';
  input.value = log.get(it.dataset.k)?.r ?? '';
  input.placeholder = 'вес × повторы, время';
  input.setAttribute('aria-label', 'Результат');
  input.enterKeyHint = 'done';
  btn.replaceWith(input);
  input.focus();
  let finished = false;
  const finish = (save) => {
    if (finished) return;
    finished = true;
    const r = input.value.trim();
    if (save) {
      log.put(it.dataset.k, { r, k: it.dataset.kind, d: r ? true : log.get(it.dataset.k)?.d });
      if (r && !it.classList.contains('done')) { it.classList.add('done'); it.querySelector('.chk').setAttribute('aria-pressed', 'true'); }
    }
    const cur = log.get(it.dataset.k)?.r;
    const b = document.createElement('button');
    b.className = 'res' + (cur ? ' has' : '');
    b.setAttribute('aria-label', 'Результат');
    b.textContent = cur || '+ результат';
    input.replaceWith(b);
    if (save) refreshProgress(it.closest('.card'));
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

// Тело плана перерисовываем отдельно от шапки: переключение — один innerHTML без пересборки всего экрана.
function renderBody() {
  log.use(plan.mc.id);
  const week = plan.view === 'week';
  for (const b of plan.el.querySelectorAll('[data-view]')) { const on = b.dataset.view === plan.view; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  $('.plan-weeks', plan.el).parentElement.hidden = !week;
  for (const b of plan.el.querySelectorAll('[data-week]')) {
    const on = Number(b.dataset.week) === plan.n;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  }
  const body = $('#plan-body', plan.el);
  body.className = week ? '' : 'one';
  body.innerHTML = holidayHtml() + (week ? weekHtml() + waveHtml() : dayHtml());
  syncWeekMarks();
  syncToday();
}

function showWeek(n) {
  plan.n = n;
  plan.view = 'week';
  renderBody();
}

function showDay(pick) {
  plan.view = 'day';
  plan.pick = pick;
  renderBody();
  scrollTo(0, 0);
}

// «Сегодня» в панели инструментов: возвращает к тренировке в фокусе, когда смотришь неделю или другой день.
const todayBtn = $('#go-today');
function syncToday() { todayBtn.hidden = currentTab !== 'plan' || !plan.focus || (plan.view === 'day' && !plan.pick); }
function goToday() {
  if (!plan.mc) return;
  weekPick.delete(plan.mc.id);
  if (currentTab !== 'plan') location.hash = 'plan';
  plan.n = plan.focus?.wk.n ?? plan.n;
  showDay(null);
}
todayBtn.addEventListener('click', goToday);

// Пересчёт расписания: дата старта, дни недели и сегодняшний день.
function schedule() {
  const { mc } = plan;
  const start = store.get('start.' + mc.id, '');
  const t = today(mc, start);
  const list = sessions(mc, start, trainDays(mc));
  const focus = focusSession(list);
  let n = weekPick.get(mc.id) ?? focus?.wk.n ?? store.get('week.' + mc.id, mc.weeks[0].n);
  if (!mc.weeks.some((w) => w.n === n)) n = mc.weeks[0].n;
  Object.assign(plan, { t, list, focus, n });
  const status = $('.status', plan.el);
  if (status) status.innerHTML = !t ? 'Укажи дату старта, и тренировки встанут на даты сами.'
    : t.state === 'before' ? `До старта <b>${t.days} дн.</b>`
    : t.state === 'after' ? 'Макроцикл завершён.'
    : `Сейчас <b>W${t.n}</b>, ${DAY[t.day].toLowerCase()}.`;
  for (const b of plan.el.querySelectorAll('[data-week]')) b.classList.toggle('now', t?.state === 'on' && Number(b.dataset.week) === t.n);
}

const DAY_SHORT = { mon: 'Пн', tue: 'Вт', wed: 'Ср', thu: 'Чт', fri: 'Пт', sat: 'Сб', sun: 'Вс' };
function daysHint(k, need) { return k === need ? '' : `Выбрано ${k} из ${need}`; }

// Выбор дней: сохраняем, только когда выбрано ровно столько дней, сколько тренировок в неделе.
function toggleTrainDay(btn) {
  const on = btn.getAttribute('aria-pressed') !== 'true';
  btn.setAttribute('aria-pressed', on);
  btn.classList.toggle('on', on);
  const picked = [...plan.el.querySelectorAll('[data-wd][aria-pressed="true"]')].map((b) => b.dataset.wd);
  const need = slots(plan.mc);
  $('.days-hint', plan.el).textContent = daysHint(picked.length, need);
  if (picked.length !== need) return;
  store.set('days.' + plan.mc.id, picked);
  schedule();
  renderBody();
}

async function renderPlan() {
  const macroId = store.get('macro', MACROS[0]?.id);
  const meta = MACROS.find((m) => m.id === macroId) ?? MACROS[0];
  if (!meta) { plan.el.innerHTML = '<p class="empty">Макроциклов пока нет</p>'; return; }
  const mc = await loadMacro(meta);
  plan.mc = mc;
  log.use(mc.id);
  if (!migrated.has(mc.id)) { migrated.add(mc.id); log.migrate(mc); }
  palIndex = null;
  const start = store.get('start.' + mc.id, '');
  const days = trainDays(mc);

  // Пока нет даты старта, настройка стоит первой: без неё план не знает, какой сегодня день.
  const setup = `<section class="plan-head">
      <div class="plan-intro"><h2>${esc(mc.title)}</h2><p class="goal">${esc(mc.goal)}</p></div>
      <div class="meta">
        ${MACROS.length > 1 ? `<select id="macro" aria-label="Макроцикл">${MACROS.map((m) => `<option value="${esc(m.id)}"${m.id === mc.id ? ' selected' : ''}>${esc(m.title)}</option>`).join('')}</select>` : ''}
        <label>Старт <input type="date" id="start" value="${esc(start)}"></label>
        <span class="days-lbl" id="days-lbl">Дни тренировок</span>
        <div class="days-pick" role="group" aria-labelledby="days-lbl">${DAY_ORDER.map((d) => `<button class="chip${days.includes(d) ? ' on' : ''}" data-wd="${d}" aria-pressed="${days.includes(d)}" aria-label="${DAY[d]}">${DAY_SHORT[d]}</button>`).join('')}</div>
        <span class="days-hint" aria-live="polite"></span>
      </div>
      <span class="status"></span>
    </section>`;

  plan.el.innerHTML = `
    ${start ? '' : setup}
    <div class="plan-view weeks" role="group" aria-label="Вид плана"><button class="wk" data-view="day">Тренировка</button><button class="wk" data-view="week">Неделя</button></div>
    <div class="scroller"><div class="bar weeks plan-weeks" role="group" aria-label="Недели">${mc.weeks.map((w) => `<button class="wk" data-week="${w.n}"${w.deload ? ` aria-label="W${w.n} разгрузка"` : ''}>W${w.n}${w.deload ? '<small>разгрузка</small>' : ''}</button>`).join('')}</div></div>
    <div id="plan-body"></div>
    ${start ? setup : ''}
    <div class="data-row"><span>Журнал хранится на этом устройстве.</span><button class="btn" data-act="export">${icon('download')} Сохранить файл</button><label class="btn">${icon('upload')} Загрузить файл<input type="file" accept="application/json,.json" data-act="import" hidden></label></div>
    <details class="principles"><summary>Принципы макроцикла ${icon('down')}</summary><dl>${(mc.principles ?? []).map((p) => `<div><dt>${esc(p.title)}</dt><dd>${esc(p.text)}</dd></div>`).join('')}</dl></details>`;
  schedule();
  renderBody();
}

/* ---------- Списки: строки строятся один раз, фильтр только прячет лишние ---------- */

function makeList({ key, items, placeholder, chips, chipOf, toggles = [], row, hay }) {
  const st = { q: '', chip: '', on: {}, ...store.get(key, {}) };
  const el = document.createElement('section');
  el.innerHTML = `<div class="filters"><label class="field">${icon('search')}<input type="search" placeholder="${placeholder}" value="${esc(st.q)}" autocomplete="off" aria-label="Поиск"></label>
    <div class="scroller"><button class="chip" data-chip="">Все</button>${chips.map(([v, label]) => `<button class="chip" data-chip="${esc(v)}">${esc(label)}</button>`).join('')}${toggles.map((t) => `<button class="chip" data-toggle="${t.id}">${t.label}</button>`).join('')}</div></div>
    <div class="list">${items.map(row).join('')}</div><div class="empty" hidden><p>Ничего не найдено</p><button class="btn" data-reset>Сбросить поиск и фильтры</button></div>`;
  const rows = [...el.querySelector('.list').children];
  const hays = items.map((it) => hay(it).toLowerCase());
  const chipEls = [...el.querySelectorAll('[data-chip]')];
  const toggleEls = [...el.querySelectorAll('[data-toggle]')];
  const empty = el.querySelector('.empty');
  const draw = () => {
    const q = st.q.trim().toLowerCase();
    const active = toggles.filter((t) => st.on[t.id]);
    let shown = 0;
    items.forEach((it, i) => {
      const ok = (!st.chip || chipOf(it) === st.chip) && active.every((t) => t.test(it)) && (!q || hays[i].includes(q));
      if (rows[i].hidden === ok) rows[i].hidden = !ok;
      shown += ok;
    });
    empty.hidden = shown > 0;
    for (const b of chipEls) { const on = b.dataset.chip === st.chip; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    for (const b of toggleEls) { const on = !!st.on[b.dataset.toggle]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    store.set(key, st);
  };
  el.querySelector('input').addEventListener('input', (e) => { st.q = e.target.value; draw(); });
  el.addEventListener('click', (e) => {
    const c = e.target.closest('[data-chip]');
    if (c) { st.chip = c.dataset.chip; draw(); return; }
    const t = e.target.closest('[data-toggle]');
    if (t) { st.on[t.dataset.toggle] = !st.on[t.dataset.toggle]; draw(); return; }
    if (e.target.closest('[data-reset]')) { Object.assign(st, { q: '', chip: '', on: {} }); el.querySelector('input').value = ''; draw(); }
  });
  draw();
  el.refresh = draw;
  return el;
}

// Избранные комплексы: звезда в карточке, фильтр в списке, отдельная группа в поиске.
const favs = new Set(store.get('fav', []));
function toggleFav(id) {
  if (favs.has(id)) favs.delete(id); else favs.add(id);
  store.set('fav', [...favs]);
  const on = favs.has(id);
  for (const b of document.querySelectorAll(`[data-fav="${CSS.escape(id)}"]`)) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  const row = panes.complexes?.querySelector(`.row[data-cx="${CSS.escape(id)}"]`);
  row?.classList.toggle('fav', on);
  panes.complexes?.refresh();
  palIndex = null;
}

const unique = (arr) => [...new Set(arr)];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function buildComplexes() {
  const items = [...CX.values()];
  return makeList({
    key: 'cx.list', items, placeholder: 'Название или упражнение',
    chips: unique(items.map((c) => c.format)).map((f) => [f, cap(FORMAT[f] ?? f)]),
    chipOf: (c) => c.format,
    toggles: [{ id: 'fav', label: `${icon('star')} Избранные`, test: (c) => favs.has(c.id) }, { id: 'simple', label: 'Только базовые движения', test: cxSimple }],
    hay: (c) => [c.name, ...(c.aliases ?? []), ...c.movements.map((m) => exName(m.exercise))].join(' '),
    row: (c) => `<button class="row${favs.has(c.id) ? ' fav' : ''}" data-cx="${esc(c.id)}"><b>${esc(c.name)}</b>
      <span class="sub">${esc(cxSummary(c))}</span><span>${c.movements.map((m) => esc(exName(m.exercise))).join(', ')}</span>
      ${cxSimple(c) ? '' : '<span class="tags"><span class="tag warn">сложная техника</span></span>'}</button>`,
  });
}

function buildExercises() {
  const items = [...EX.values()];
  return makeList({
    key: 'ex.list', items, placeholder: 'Название или оборудование',
    chips: unique(items.map((e) => e.category)).map((c) => [c, CATEGORY[c] ?? c]),
    chipOf: (e) => e.category,
    hay: (e) => `${e.name} ${e.name_en} ${e.equipment.map((q) => EQUIP[q] ?? q).join(' ')}`,
    row: (e) => `<button class="row" data-ex="${esc(e.id)}"><b>${esc(e.name)}</b>
      <span>${esc(e.name_en)} · ${esc(CATEGORY[e.category] ?? e.category)}</span>${e.skill === 'basic' ? '' : `<span class="tags"><span class="tag${e.skill === 'advanced' ? ' warn' : ''}">${esc(SKILL[e.skill])}</span></span>`}</button>`,
  });
}

/* ---------- Таймер: на время, AMRAP, EMOM, табата, отдых ---------- */

const T = {
  el: $('#timer'), big: $('#t-big'), sub: $('#t-sub'), label: $('#t-label'), main: $('#t-main'), round: $('#t-round'), param: $('#t-param'),
  cfg: store.get('timer', { mode: 'up', min: 20, rest: 90 }),
  segs: [], start: 0, paused: 0, running: false, ticker: 0, rounds: [], lastBeep: '', title: '', item: null, step: $('#t-step'), save: $('#t-save'),
};
const LEAD = 5; // секунд на «приготовиться» перед стартом

const fmt = (sec) => { sec = Math.max(0, Math.ceil(sec)); const m = Math.floor(sec / 60); const s = sec % 60; return `${m}:${String(s).padStart(2, '0')}`; };
const fmtUp = (sec) => { sec = Math.max(0, Math.floor(sec)); const m = Math.floor(sec / 60); const s = sec % 60; return `${m}:${String(s).padStart(2, '0')}`; };

// Любой режим — это список отрезков; отображение и сигналы считаются от прошедшего времени.
function buildSegs({ mode, min, rest }) {
  const lead = mode === 'rest' ? [] : [{ kind: 'lead', dur: LEAD }];
  if (mode === 'up') return [...lead, { kind: 'work', dur: min ? min * 60 : Infinity, up: true }];
  if (mode === 'down') return [...lead, { kind: 'work', dur: min * 60 }];
  if (mode === 'rest') return [{ kind: 'rest', dur: rest }];
  if (mode === 'emom') return [...lead, ...Array.from({ length: min }, (_, i) => ({ kind: 'work', dur: 60, i: i + 1, of: min }))];
  return [...lead, ...Array.from({ length: 8 }, (_, i) => [{ kind: 'work', dur: 20, i: i + 1, of: 8 }, { kind: 'rest', dur: 10, i: i + 1, of: 8 }]).flat()];
}

const MODE_LABEL = { up: 'На время', down: 'AMRAP', emom: 'EMOM', tabata: 'Табата', rest: 'Отдых' };
function cfgLabel(c) {
  return c.mode === 'rest' ? `Отдых ${fmt(c.rest)}` : c.mode === 'tabata' ? 'Табата 8 × 20/10' : c.mode === 'up' && !c.min ? 'На время' : `${MODE_LABEL[c.mode]} ${c.min} мин`;
}

function renderParam() {
  const c = T.cfg;
  for (const b of T.el.querySelectorAll('[data-mode]')) b.classList.toggle('on', b.dataset.mode === c.mode);
  T.param.innerHTML = c.mode === 'tabata' ? '<span class="muted">8 раундов: 20 с работы, 10 с отдыха</span>'
    : c.mode === 'rest' ? [60, 90, 120, 180].map((s) => `<button class="chip${c.rest === s ? ' on' : ''}" data-rest="${s}">${fmt(s)}</button>`).join('')
    : `<button class="icon-btn" data-step="-1" aria-label="Меньше">${icon('minus')}</button><span class="t-min"><b>${c.min || '—'}</b> ${c.mode === 'up' ? (c.min ? 'мин лимит' : 'без лимита') : 'мин'}</span><button class="icon-btn" data-step="1" aria-label="Больше">${icon('plus')}</button>`;
}

function timerReset() {
  clearInterval(T.ticker);
  T.running = false; T.start = 0; T.paused = 0; T.rounds = []; T.lastBeep = '';
  T.segs = buildSegs(T.cfg);
  T.el.classList.remove('live', 'is-rest', 'is-lead', 'finished');
  T.el.classList.add('idle');
  T.label.textContent = T.title || cfgLabel(T.cfg);
  T.round.hidden = true;
  setMain(false);
  renderParam();
  syncItem();
  paint();
  wake(false);
}

function setMain(running) {
  T.main.innerHTML = running ? `${icon('pause')}<span>Пауза</span>` : `${icon('play')}<span>${T.start ? 'Дальше' : 'Старт'}</span>`;
}

function elapsed() { return T.start ? ((T.running ? performance.now() : T.paused) - T.start) / 1000 : 0; }

function where(t) {
  let acc = 0;
  for (const s of T.segs) {
    if (t < acc + s.dur) return { s, into: t - acc, left: acc + s.dur - t };
    acc += s.dur;
  }
  return null;
}

// Комплекс из плана: что делать в текущем круге, а после паузы — кнопка, которая пишет результат в журнал.
function syncItem() {
  const st = T.item?.steps;
  const up = T.cfg.mode === 'up';
  const j = T.rounds.length;
  T.step.hidden = !st;
  if (st) T.step.textContent = !up ? st[0] : j >= st.length ? 'Все круги сделаны' : st.length > 1 ? `${j + 1} из ${st.length} · ${st[j]}` : st[0];
  T.round.textContent = !st ? '+ раунд' : j >= st.length - 1 ? 'Финиш' : 'Готово';
  if (st && j >= st.length) T.round.hidden = true;
  const ended = T.el.classList.contains('finished');
  T.save.hidden = !T.item || T.running || !(ended || (T.start && elapsed() > LEAD + (up ? 0 : 60)));
  if (!T.save.hidden) T.save.textContent = `Записать ${itemResult()}`;
}
function itemResult() {
  const ended = T.el.classList.contains('finished');
  const sec = ended ? T.cfg.min * 60 : Math.max(0, elapsed() - LEAD);
  if (T.cfg.mode !== 'up') return ended ? `${T.cfg.min} мин` : `${Math.floor(sec / 60)} из ${T.cfg.min} мин`;
  const st = T.item.steps ?? [];
  const time = fmtUp(sec);
  return st.length > 1 && T.rounds.length < st.length ? `${time}, ${T.rounds.length} из ${st.length}` : time;
}
function saveItem() {
  const { key, id } = T.item;
  log.put(key, { r: itemResult(), d: true, k: 'cx:' + id });
  T.item = null;
  timerReset();
  T.el.hidden = true;
  const it = plan.el.querySelector(`.it[data-k="${key}"]`);
  if (it) redrawItem(it);
}

let lastPaint = '';
function paint() {
  const t = elapsed();
  // До старта показываем первый рабочий отрезок, а не обратный отсчёт «приготовиться».
  const w = T.start ? where(t) : (() => { const s = T.segs.find((x) => x.kind !== 'lead'); return { s, into: 0, left: s.dur }; })();
  if (!w) return finish();
  const { s, into, left } = w;
  const big = s.kind === 'lead' ? fmt(left) : s.up ? fmtUp(into) : fmt(left);
  const sub = s.kind === 'lead' ? 'Приготовиться'
    : s.of ? `${T.cfg.mode === 'emom' ? 'Минута' : 'Раунд'} ${s.i} из ${s.of}${T.cfg.mode === 'tabata' ? (s.kind === 'work' ? ' · работа' : ' · отдых') : ''}`
    : s.up && s.dur !== Infinity ? `лимит ${fmt(s.dur)}`
    : T.rounds.length ? `Раундов: ${T.rounds.length} · последний ${fmtUp(T.rounds.at(-1).split)}`
    : T.cfg.mode === 'rest' ? 'Отдых' : '';
  const key = big + sub + s.kind;
  if (key !== lastPaint) {
    lastPaint = key;
    T.big.textContent = big;
    T.sub.textContent = sub;
    T.el.classList.toggle('is-rest', s.kind === 'rest');
    T.el.classList.toggle('is-lead', s.kind === 'lead');
    document.title = T.running ? `${big} · Тренировки` : 'Тренировки';
  }
  if (!T.running) return;
  // Сигналы: короткие на 3-2-1 перед концом отрезка, длинный — на смену отрезка.
  const sec = Math.ceil(left);
  if (left <= 3 && s.dur !== Infinity && sec >= 1) beepOnce(`${T.segs.indexOf(s)}:${sec}`, 660, 0.12);
  if (into < 0.3 && s.kind !== 'lead') beepOnce(`${T.segs.indexOf(s)}:go`, s.kind === 'rest' ? 520 : 990, 0.35);
}

function finish() {
  clearInterval(T.ticker);
  T.running = false;
  beepOnce('end', 990, 0.8);
  navigator.vibrate?.([200, 100, 200]);
  const total = T.segs.reduce((a, s) => a + (s.kind === 'lead' ? 0 : s.dur), 0);
  T.big.textContent = T.cfg.mode === 'up' ? fmtUp(total) : '0:00';
  T.sub.textContent = T.rounds.length ? `Готово · раундов: ${T.rounds.length}` : 'Готово';
  T.el.classList.add('finished');
  T.el.classList.remove('live');
  T.round.hidden = true;
  T.main.innerHTML = `${icon('reset')}<span>Заново</span>`;
  T.start = 0;
  syncItem();
  // Свёрнутый отдых после сигнала больше не нужен и не должен закрывать план.
  if (T.cfg.mode === 'rest') setTimeout(() => { if (T.el.classList.contains('finished') && T.el.classList.contains('min')) { timerReset(); T.el.hidden = true; } }, 20e3);
  document.title = 'Тренировки';
  wake(false);
}

function timerToggle() {
  if (T.el.classList.contains('finished')) { timerReset(); return; }
  if (T.running) {
    T.paused = performance.now();
    T.running = false;
    clearInterval(T.ticker);
    wake(false);
  } else {
    audio();
    const now = performance.now();
    T.start = T.start ? T.start + (now - T.paused) : now;
    T.running = true;
    T.ticker = setInterval(paint, 100);
    wake(true);
  }
  T.el.classList.toggle('live', T.running);
  T.el.classList.toggle('idle', !T.start);
  T.round.hidden = !(T.cfg.mode === 'up' || T.cfg.mode === 'down') || !T.start;
  setMain(T.running);
  syncItem();
  paint();
}

function addRound() {
  const t = elapsed() - (T.segs[0].kind === 'lead' ? LEAD : 0);
  if (t <= 0) return;
  const prev = T.rounds.at(-1)?.t ?? 0;
  T.rounds.push({ t, split: t - prev });
  navigator.vibrate?.(30);
  lastPaint = '';
  if (T.item?.steps && T.rounds.length >= T.item.steps.length && T.running) { timerToggle(); return; }
  syncItem();
  paint();
}

function openTimer(cfg, title = '', item = null) {
  if (T.start && T.cfg.mode !== 'rest' && !T.el.classList.contains('finished') && !confirmReplace()) return;
  beeped.clear();
  T.item = item;
  if (cfg) { T.cfg = { ...T.cfg, ...cfg }; store.set('timer', T.cfg); }
  T.title = title;
  T.el.hidden = false;
  T.el.classList.remove('min');
  timerReset();
}
const confirmReplace = () => { T.el.classList.remove('min'); toast('Таймер уже идёт. Останови его, чтобы начать новый.'); return false; };

// Настройки таймера из описания комплекса.
function complexTimer(c) {
  const min = c.time_cap_min ?? 0;
  if (c.format === 'amrap' && min) return { mode: 'down', min };
  if (c.format === 'emom' && min) return { mode: 'emom', min };
  if (c.format === 'tabata') return { mode: 'tabata' };
  return { mode: 'up', min: 0 }; // без остановки по лимиту: время важно, даже если вышло дольше
}

// Экран не гаснет, пока таймер идёт.
let lock = null;
let wakeQ = Promise.resolve();
const wake = (on) => { wakeQ = wakeQ.then(() => setWake(on)); return wakeQ; }; // по очереди: иначе «выключить» обгоняет «включить»
async function setWake(on) {
  try {
    if (on && !lock && 'wakeLock' in navigator) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
    else if (!on && lock) { await lock.release(); lock = null; }
  } catch { /* ignore */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && T.running) { wake(true); paint(); } });

let ctx = null;
const beeped = new Set();
function audio() { try { ctx ??= new AudioContext(); if (ctx.state === 'suspended') ctx.resume(); } catch { /* ignore */ } }
function beepOnce(id, freq, dur) {
  if (beeped.has(id)) return;
  beeped.add(id);
  if (!ctx) return;
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.frequency.value = freq; o.type = 'sine';
  g.gain.setValueAtTime(0.0001, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
  o.connect(g).connect(ctx.destination);
  o.start(); o.stop(ctx.currentTime + dur + 0.02);
}

T.el.addEventListener('click', (e) => {
  const m = e.target.closest('[data-mode]');
  if (m) { if (T.running) return confirmReplace(); T.cfg.mode = m.dataset.mode; if (T.cfg.mode !== 'up' && !T.cfg.min) T.cfg.min = 10; T.title = ''; T.item = null; store.set('timer', T.cfg); beeped.clear(); timerReset(); return; }
  const st = e.target.closest('[data-step]');
  if (st) { T.cfg.min = Math.max(T.cfg.mode === 'up' ? 0 : 1, Math.min(90, (T.cfg.min || 0) + Number(st.dataset.step))); T.title = ''; store.set('timer', T.cfg); timerReset(); return; }
  const r = e.target.closest('[data-rest]');
  if (r) { T.cfg.rest = Number(r.dataset.rest); T.title = ''; store.set('timer', T.cfg); timerReset(); }
});
T.main.addEventListener('click', () => { if (!T.start) beeped.clear(); timerToggle(); });
$('#t-reset').addEventListener('click', () => { beeped.clear(); timerReset(); });
T.round.addEventListener('click', addRound);
T.save.addEventListener('click', saveItem);
let closeAsked = 0;
$('#t-close').addEventListener('click', () => {
  if (T.item && (T.start || !T.save.hidden) && Date.now() - closeAsked > 5000) { closeAsked = Date.now(); toast('Результат комплекса не записан. Нажми ещё раз, чтобы закрыть без записи.', 5000); return; }
  beeped.clear(); T.item = null; timerReset(); T.el.hidden = true; });
$('#t-toggle').addEventListener('click', () => { const min = T.el.classList.toggle('min'); $('#t-toggle').setAttribute('aria-expanded', !min); });
$('#open-timer').addEventListener('click', () => { if (T.el.hidden) openTimer(); else T.el.classList.remove('min'); });

/* ---------- Резервная копия журнала ---------- */

const toastEl = $('#toast');
let toastTimer = 0;
function toast(html, ms = 3200) {
  toastEl.innerHTML = html;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms);
}

const BACKUP_KEYS = /^tr\.(log|start|days|orphan|move)\./;

async function exportLog() {
  const data = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (BACKUP_KEYS.test(k)) try { data[k.slice(3)] = JSON.parse(localStorage.getItem(k)); } catch { /* битое значение не должно ломать всю копию */ }
  }
  const name = `trenirovki-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([JSON.stringify({ app: 'training', v: 1, data }, null, 1)], name, { type: 'application/json' });
  if (matchMedia('(hover: none)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (err) { if (err.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Из файла берём только известные поля нужных типов: чужой или испорченный файл не сломает план.
const ENTRY_KEY = /^\d+\/(mon|tue|wed|thu|fri|sat|sun)\/\d+\/\d+$/;
function cleanEntry(key, e) {
  if (!ENTRY_KEY.test(key) || !e || typeof e !== 'object') return null;
  const out = { at: Number.isFinite(e.at) ? e.at : 0 };
  if (e.d === true) out.d = true;
  if (typeof e.r === 'string' && e.r.trim()) out.r = e.r.trim().slice(0, 200);
  if (typeof e.k === 'string' && /^(ex|cx):/.test(e.k)) out.k = e.k;
  if (Array.isArray(e.s)) {
    const sets = e.s.slice(0, 50).filter((x) => x && Number.isFinite(x.r) && (x.w == null || Number.isFinite(x.w))).map((x) => (x.w == null ? { r: x.r } : { w: x.w, r: x.r }));
    if (sets.length) out.s = sets;
  }
  if (Number.isFinite(e.q) && e.q >= 5 && e.q <= 10) out.q = e.q;
  return out.d || out.r ? out : null;
}

// Импорт сливается с тем, что уже есть: по каждому пункту остаётся более свежая запись.
async function importLog(input) {
  const f = input.files[0];
  input.value = '';
  if (!f) return;
  try {
    const json = JSON.parse(await f.text());
    if (json?.app !== 'training' || !json.data || typeof json.data !== 'object') throw new Error('не тот файл');
    let n = 0;
    for (const [k, v] of Object.entries(json.data)) {
      if (!BACKUP_KEYS.test('tr.' + k)) continue;
      if (k.startsWith('start.')) { if (typeof v === 'string' && (!v || parseDate(v))) store.set(k, v); continue; }
      if (k.startsWith('days.')) { if (Array.isArray(v) && v.length <= 7 && v.every((d) => DAY_ORDER.includes(d))) store.set(k, v); continue; }
      if (k.startsWith('move.')) {
        const ok = Object.entries(v && typeof v === 'object' ? v : {}).filter(([s, d]) => /^\d+\/[a-z]{3}$/.test(s) && parseDate(d));
        store.set(k, { ...store.get(k, {}), ...Object.fromEntries(ok) });
        continue;
      }
      const cur = store.get(k, {});
      for (const [ik, raw] of Object.entries(v && typeof v === 'object' ? v : {})) {
        const e = cleanEntry(ik, raw);
        if (e && !(cur[ik]?.at > e.at)) { cur[ik] = e; n++; }
      }
      if (!store.set(k, cur)) throw new Error('память браузера заполнена');
    }
    log.mc = null;
    migrated.clear(); // в файле могут быть отметки по прежней версии плана
    await renderPlan();
    toast(`Загружено записей: ${n}`);
  } catch (err) {
    toast(`Не удалось загрузить: ${esc(err.message)}`);
  }
}

/* ---------- Командная палитра: ⌘K или / — переход к чему угодно с клавиатуры ---------- */

const palette = $('#palette');
const palQ = $('#pal-q');
const palList = $('#pal-list');
const norm = (s) => s.toLowerCase().replaceAll('ё', 'е');
let palIndex = null;
let palMc = null; // макроцикл для недель в поиске, даже если план ещё не открывали
let palHits = [];
let palSel = 0;

function buildPalIndex() {
  const out = [
    ...[['plan', 'План', 'plan'], ['complexes', 'Комплексы', 'cx'], ['exercises', 'Упражнения', 'ex']].map(([tab, name, ic]) => ({ group: 'Разделы', name, sub: '', icon: ic, go: () => { location.hash = tab; } })),
    ...[...favs].filter((id) => CX.has(id)).map((id) => { const c = CX.get(id); return { group: 'Избранные', name: c.name, sub: cxSummary(c), icon: 'star', fav: true, go: () => openItem('cx', id) }; }),
    ...((plan.mc ?? palMc)?.weeks ?? []).map((w) => ({ group: 'Недели', name: `W${w.n} · ${w.label}`, sub: w.focus, icon: 'plan', go: () => goWeek(w.n) })),
    ...[...CX.values()].map((c) => ({ group: 'Комплексы', name: c.name, sub: cxSummary(c), extra: (c.aliases ?? []).join(' '), icon: 'cx', go: () => openItem('cx', c.id) })),
    ...[...EX.values()].map((e) => ({ group: 'Упражнения', name: e.name, sub: e.name_en, icon: 'ex', go: () => openItem('ex', e.id) })),
  ];
  for (const it of out) { it.n = norm(it.name); it.h = norm(`${it.name} ${it.sub} ${it.extra ?? ''}`); }
  return out;
}

// Ранжирование: начало названия, затем начало слова, затем любое вхождение.
function palSearch(q) {
  if (!q) return palIndex.filter((it) => it.group === 'Избранные' || it.group === 'Разделы' || it.group === 'Недели');
  const scored = [];
  for (const it of palIndex) {
    if (it.fav) continue; // при поиске избранные и так найдутся среди комплексов
    const i = it.n.indexOf(q);
    const score = i === 0 ? 0 : i > 0 && /[\s(«-]/.test(it.n[i - 1]) ? 1 : i > 0 ? 2 : it.h.includes(q) ? 3 : -1;
    if (score >= 0) scored.push([score, it]);
  }
  // Группы выводим по лучшему совпадению в каждой, внутри группы — по рангу.
  const groups = new Map();
  for (const [, it] of scored.sort((x, y) => x[0] - y[0]).slice(0, 60)) {
    if (!groups.has(it.group)) groups.set(it.group, []);
    groups.get(it.group).push(it);
  }
  return [...groups.values()].flat();
}

function hl(name, q) {
  const i = q ? norm(name).indexOf(q) : -1;
  return i < 0 ? esc(name) : `${esc(name.slice(0, i))}<mark>${esc(name.slice(i, i + q.length))}</mark>${esc(name.slice(i + q.length))}`;
}

function palRender() {
  const q = norm(palQ.value.trim());
  palHits = palSearch(q);
  palSel = 0;
  let group = '';
  palList.innerHTML = palHits.length ? palHits.map((it, i) => `${it.group !== group ? `<div class="pal-group">${(group = it.group)}</div>` : ''}<button class="pal-item${it.fav ? ' fav' : ''}" role="option" id="pal-${i}" data-i="${i}" aria-selected="${i === 0}" tabindex="-1">${icon(it.icon)}<b>${hl(it.name, q)}</b><span>${esc(it.sub)}</span></button>`).join('') : '<p class="empty">Ничего не найдено</p>';
  palQ.setAttribute('aria-activedescendant', palHits.length ? 'pal-0' : '');
}

function palMove(i) {
  if (!palHits.length) return;
  palList.querySelector(`#pal-${palSel}`)?.setAttribute('aria-selected', 'false');
  palSel = (i + palHits.length) % palHits.length;
  const el = palList.querySelector(`#pal-${palSel}`);
  el.setAttribute('aria-selected', 'true');
  el.scrollIntoView({ block: 'nearest' });
  palQ.setAttribute('aria-activedescendant', el.id);
}

function palPick(i) {
  const it = palHits[i];
  if (!it) return;
  palette.close();
  it.go();
}

function openPalette() {
  if (palette.open) { palQ.select(); return; }
  if (!palIndex) palIndex = buildPalIndex();
  palQ.value = '';
  palRender();
  palette.showModal();
  palQ.focus();
}

function goWeek(n) {
  const mc = plan.mc ?? palMc;
  if (!mc) return;
  weekPick.set(mc.id, n);
  store.set('week.' + mc.id, n);
  if (location.hash.slice(1).split('/')[0] !== 'plan') location.hash = 'plan';
  if (plan.mc) { showWeek(n); scrollTo(0, 0); }
}

palQ.addEventListener('input', palRender);
palQ.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); palMove(palSel + 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); palMove(palSel - 1); }
  else if (e.key === 'Enter') { e.preventDefault(); palPick(palSel); }
});
palList.addEventListener('pointermove', (e) => { const b = e.target.closest('[data-i]'); if (b && +b.dataset.i !== palSel) palMove(+b.dataset.i); });
palList.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) palPick(+b.dataset.i); });
palette.addEventListener('click', (e) => { if (e.target === palette) palette.close(); });
$('#open-palette').addEventListener('click', openPalette);
if (!/Mac|iPhone|iPad/.test(navigator.platform)) $('#kbd-k').textContent = 'Ctrl K';


document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
});

/* ---------- Горячие клавиши ---------- */

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const KEYS = [
  [[isMac ? '⌘' : 'Ctrl', 'K'], 'Поиск'], [['/'], 'Поиск'],
  [['1'], 'План'], [['2'], 'Комплексы'], [['3'], 'Упражнения'],
  [['←'], 'Предыдущая неделя'], [['→'], 'Следующая неделя'],
  [['T'], 'Сегодняшняя тренировка'], [['Esc'], 'Закрыть карточку'], [['?'], 'Эта подсказка'],
];

function showKeys() {
  openSheet(`<h2>Горячие клавиши</h2><dl class="keys">${KEYS.map(([k, label]) => `<div><dt>${label}</dt><dd>${k.map((x) => `<kbd class="kbd">${x}</kbd>`).join('')}</dd></div>`).join('')}</dl>`, 'Справка');
}

function stepWeek(d) {
  if (!plan.mc || currentTab !== 'plan') return;
  const i = plan.mc.weeks.findIndex((w) => w.n === plan.n) + d;
  if (i >= 0 && i < plan.mc.weeks.length) goWeek(plan.mc.weeks[i].n);
}

$('#show-keys').addEventListener('click', showKeys);

document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
  if (e.target.closest('input, select, textarea, [contenteditable]') || document.querySelector('dialog[open]')) return;
  const act = { '/': openPalette, '?': showKeys, 1: () => { location.hash = 'plan'; }, 2: () => { location.hash = 'complexes'; }, 3: () => { location.hash = 'exercises'; }, t: goToday, 'е': goToday, ArrowLeft: () => stepWeek(-1), ArrowRight: () => stepWeek(1) }[e.key];
  if (act) { e.preventDefault(); act(); }
});

/* ---------- Маршрутизация: экраны живут в DOM, переключение — смена hidden ---------- */

const panes = {};
let currentTab = '';
const BUILD = {
  plan() { const el = document.createElement('section'); plan.el = el; el.innerHTML = '<div class="skeleton" aria-hidden="true"><i></i><i></i><i></i></div>'; return el; },
  complexes: buildComplexes,
  exercises: buildExercises,
};

function route() {
  const h = parseHash();
  showTab(h.tab in BUILD ? h.tab : 'plan');
  if (h.kind in SHEETS && NAMES[h.kind](h.id)) SHEETS[h.kind](h.id);
  else if (sheet.open) { routing = true; sheet.close(); routing = false; }
}

function ensurePane(tab) {
  if (panes[tab]) return;
  panes[tab] = BUILD[tab]();
  if (tab !== currentTab && currentTab) { panes[tab].classList.add('off'); panes[tab].inert = true; }
  view.append(panes[tab]);
  if (tab === 'plan') renderPlan().catch(fail);
}

// Остальные экраны собираем в простое после первой отрисовки — первый переход на них уже мгновенный.
function prewarm() {
  const idle = window.requestIdleCallback ?? ((f) => setTimeout(f, 200));
  const next = Object.keys(BUILD).find((t) => !panes[t]);
  if (next) idle(() => { ensurePane(next); prewarm(); }, { timeout: 2000 });
}

function showTab(tab) {
  if (tab === currentTab) return;
  ensurePane(tab);
  // Неактивные экраны не удаляются и не прячутся через display: content-visibility сохраняет
  // их раскладку, и возврат на вкладку не пересчитывает её заново.
  for (const [k, el] of Object.entries(panes)) { el.classList.toggle('off', k !== tab); el.inert = k !== tab; }
  currentTab = tab;
  for (const a of document.querySelectorAll('#tabs a')) {
    const on = a.dataset.tab === tab;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  title.textContent = TITLES[tab] ?? 'Тренировки';
  syncToday();
  scrollTo(0, 0);
}

// Приложение вернули из фона спустя время: день мог смениться — пересобираем план и снова встаём на ближайшую тренировку.
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  if (hiddenAt && Date.now() - hiddenAt > 30 * 60e3 && currentTab === 'plan' && plan.mc && !sheet.open) { plan.view = 'day'; plan.pick = null; weekPick.delete(plan.mc.id); renderPlan().catch(fail); }
});

// Журнал изменили в другой вкладке: перечитываем и перерисовываем неделю, если сейчас ничего не вводят.
window.addEventListener('storage', (e) => {
  if (!plan.mc || e.key !== 'tr.log.' + plan.mc.id) return;
  log.mc = null;
  if (!plan.el.querySelector('.res-input')) renderBody();
});

function fail(err) { (plan.el ?? view).innerHTML = `<p class="empty">Ошибка: ${esc(err.message)}</p>`; }

/* ---------- События: одна делегированная подписка на всё приложение ---------- */

function activate(t) {
  if (t.dataset.ex) openItem('ex', t.dataset.ex);
  else if (t.dataset.cx) openItem('cx', t.dataset.cx);
}

// Мышью карточка открывается по нажатию, а не по отпусканию — на 60–100 мс раньше.
let pressed = null;
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse' || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const t = e.target.closest('[data-ex],[data-cx]');
  if (!t) return;
  pressed = t;
  activate(t);
});

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-ex],[data-cx]');
  if (t) { if (t !== pressed) activate(t); pressed = null; return; }
  pressed = null;
  const chk = e.target.closest('.chk');
  if (chk) { toggleDone(chk.closest('.it')); return; }
  const rp = e.target.closest('[data-rpe]');
  if (rp) { const it = rp.closest('.it'); log.put(it.dataset.k, { q: rp.dataset.rpe ? +rp.dataset.rpe : undefined }); redrawItem(it); return; }
  const un = e.target.closest('[data-undo]');
  if (un) { const it = plan.el.querySelector(`.it[data-k="${un.dataset.undo}"]`); toastEl.hidden = true; if (it) { log.put(it.dataset.k, { s: undefined, r: '', d: false, q: undefined }); redrawItem(it); } return; }
  const td = e.target.closest('[data-today]');
  if (td) { setMove(td.dataset.today, iso(new Date())); return; }
  const um = e.target.closest('[data-unmove]');
  if (um) { setMove(um.dataset.unmove, ''); return; }
  const sk = e.target.closest('[data-skip]');
  if (sk) { store.set('skip.' + plan.mc.id, [...store.get('skip.' + plan.mc.id, []), sk.dataset.skip]); renderBody(); return; }
  const hd = e.target.closest('[data-holidays]');
  if (hd) {
    store.set('holidays.' + plan.mc.id, true);
    if (hd.dataset.holidays) store.set('move.' + plan.mc.id, { ...store.get('move.' + plan.mc.id, {}), ...plan.mc.holidays.moves });
    schedule(); renderBody();
    if (hd.dataset.holidays) toast(`Перенесено тренировок: ${Object.keys(plan.mc.holidays.moves).length}. Любую можно сдвинуть или вернуть под её карточкой.`, 7000);
    return;
  }
  const res = e.target.closest('.res');
  if (res) { editResult(res); return; }
  const set = e.target.closest('.set');
  if (set) { tapSet(set); return; }
  if (e.target.closest('[data-act="export"]')) { exportLog(); return; }
  if (e.target.closest('[data-act="reload"]')) { location.reload(); return; }
  const fv = e.target.closest('[data-fav]');
  if (fv) { toggleFav(fv.dataset.fav); return; }
  const tm = e.target.closest('[data-timer]');
  if (tm) { const c = CX.get(tm.dataset.timer); if (sheet.open) sheet.close();
    const key = tm.dataset.item;
    openTimer(complexTimer(c), `${c.name} · ${cfgLabel({ ...T.cfg, ...complexTimer(c) })}`, key ? { key, id: c.id, steps: itemPlan(tm.closest('.it')).i.steps } : null);
    return;
  }
  const w = e.target.closest('[data-week]');
  if (w && plan.el?.contains(w)) {
    const n = Number(w.dataset.week);
    weekPick.set(plan.mc.id, n);
    store.set('week.' + plan.mc.id, n);
    showWeek(n);
    return;
  }
  const v = e.target.closest('[data-view]');
  if (v) { if (v.dataset.view === 'week') showWeek(plan.n); else { weekPick.delete(plan.mc.id); plan.n = plan.focus?.wk.n ?? plan.n; showDay(null); } return; }
  const o = e.target.closest('[data-open]');
  if (o) { const [n, day] = o.dataset.open.split('/'); showDay({ n: +n, day }); return; }
  const wd = e.target.closest('[data-wd]');
  if (wd) toggleTrainDay(wd);
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'start' && plan.mc) {
    store.set('start.' + plan.mc.id, parseDate(e.target.value) ? e.target.value : '');
    // Переносы привязаны к датам прежнего старта.
    store.set('move.' + plan.mc.id, {});
    store.set('holidays.' + plan.mc.id, false);
    weekPick.delete(plan.mc.id);
    renderPlan().catch(fail);
  } else if (e.target.dataset.move) {
    if (parseDate(e.target.value)) setMove(e.target.dataset.move, e.target.value);
  } else if (e.target.dataset.act === 'import') {
    importLog(e.target);
  } else if (e.target.id === 'macro') {
    store.set('macro', e.target.value);
    renderPlan().catch(fail);
  }
});

// Закрываем по фону, только если и нажали, и отпустили на фоне — выделение текста не закрывает карточку.
let downOnBackdrop = false;
sheet.addEventListener('pointerdown', (e) => { downOnBackdrop = e.target === sheet; });
sheet.addEventListener('click', (e) => { if (e.target === sheet && downOnBackdrop) sheet.close(); });
window.addEventListener('hashchange', route);

(async () => {
  try {
    // Файл плана начинает грузиться, как только известен индекс, не дожидаясь базы упражнений.
    const macrosP = load('data/macrocycles/index.json').then((ms) => {
      const meta = ms.find((m) => m.id === store.get('macro')) ?? ms[0];
      if (meta) loadMacro(meta).then((mc) => { palMc = mc; palIndex = null; }, () => {});
      return ms;
    });
    const [ex, cx, macros] = await Promise.all([load('data/exercises.json'), load('data/complexes.json'), macrosP]);
    EX = new Map(ex.map((e) => [e.id, e]));
    CX = new Map(cx.map((c) => [c.id, c]));
    MACROS = macros;
    for (const c of CX.values()) for (const id of unique(c.movements.map((m) => m.exercise))) {
      if (!USED_IN.has(id)) USED_IN.set(id, []);
      USED_IN.get(id).push(c);
    }
    view.textContent = '';
    route();
    prewarm();
  } catch (err) {
    view.innerHTML = `<p class="empty">Не удалось загрузить данные: ${esc(err.message)}</p>`;
  }
})();

// Новая версия приложения или плана: сервис-воркер сообщает, страница предлагает перезагрузиться.
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  const offerReload = () => toast(`Есть новая версия <button class="btn" data-act="reload">Обновить</button>`, 0);
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.type === 'updated') offerReload(); });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) offerReload(); });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
