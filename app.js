const DAY = { mon: 'Понедельник', tue: 'Вторник', wed: 'Среда', thu: 'Четверг', fri: 'Пятница', sat: 'Суббота', sun: 'Воскресенье' };
const FORMAT = { for_time: 'на время', amrap: 'AMRAP', emom: 'EMOM', ladder: 'лесенка', chipper: 'чиппер', max_set: 'один подход', tabata: 'табата', rounds: 'раунды на время' };
const CATEGORY = { barbell: 'Штанга', weightlifting: 'Тяжёлая атлетика', kettlebell: 'Гиря', bodyweight: 'Собственный вес', gymnastics: 'Гимнастика', core: 'Кор', accessory: 'Аксессуары', cardio: 'Кардио', carry: 'Переноски' };
const SKILL = { basic: 'базовое', technical: 'техничное', advanced: 'сложное' };

const view = document.getElementById('view');
const sheet = document.getElementById('sheet');
const sheetBody = document.getElementById('sheet-body');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('tr.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('tr.' + k, JSON.stringify(v)); } catch { /* ignore */ } },
};
const load = (p) => fetch(p).then((r) => { if (!r.ok) throw new Error(p + ': ' + r.status); return r.json(); });

let EX = new Map();
let CX = new Map();
let MACROS = [];
const macroCache = new Map();

const exName = (id) => EX.get(id)?.name ?? id;
const cxSummary = (c) => [FORMAT[c.format] ?? c.format, c.scheme, c.rounds && `${c.rounds} р.`, c.time_cap_min && `${c.time_cap_min} мин`].filter(Boolean).join(' · ');
const cxSimple = (c) => c.movements.every((m) => EX.get(m.exercise)?.skill === 'basic');
const icon = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
const movementLine = (m) => `<span>${m.reps ? `<b class="dose">${esc(m.reps)}</b> ` : ''}<button class="link" data-ex="${esc(m.exercise)}">${esc(exName(m.exercise))}</button>${m.load ? ` <span class="muted">· ${esc(m.load)}</span>` : ''}${m.note ? ` <span class="muted">(${esc(m.note)})</span>` : ''}</span>`;

function openSheet(html, crumb) {
  sheetBody.innerHTML = html;
  document.getElementById('sheet-title').textContent = crumb;
  if (!sheet.open) sheet.showModal();
  sheetBody.scrollTop = 0;
}

function complexSheet(id) {
  const c = CX.get(id);
  if (!c) return;
  openSheet(`<h2>${esc(c.name)}</h2>
    <p class="muted">${esc(cxSummary(c))}${c.aliases?.length ? ' · ' + esc(c.aliases.join(', ')) : ''}</p>
    <ol class="steps">${c.movements.map((m) => `<li>${movementLine(m)}</li>`).join('')}</ol>
    ${c.notes ? `<p class="lead">${esc(c.notes)}</p>` : ''}
    ${c.source ? `<div class="cta"><a class="btn" href="${esc(c.source.url)}" target="_blank" rel="noopener">${esc(c.source.title)} ${icon('ext')}</a></div>` : ''}`, 'Комплекс');
}

function exerciseSheet(id) {
  const e = EX.get(id);
  if (!e) return;
  const used = [...CX.values()].filter((c) => c.movements.some((m) => m.exercise === id));
  const q = encodeURIComponent(`${e.name_en} ${e.name} техника`);
  openSheet(`<h2>${esc(e.name)}</h2>
    <p class="muted">${esc(e.name_en)} · ${esc(CATEGORY[e.category] ?? e.category)} · ${esc(SKILL[e.skill] ?? e.skill)}</p>
    <p class="lead">${esc(e.cue)}</p>
    ${e.equipment.length ? `<div class="tags">${e.equipment.map((q) => `<span class="tag">${esc(q)}</span>`).join('')}</div>` : ''}
    <div class="cta"><a class="btn" href="https://www.youtube.com/results?search_query=${q}" target="_blank" rel="noopener">${icon('play')} Видео техники</a></div>
    ${used.length ? `<h3>В комплексах</h3><ul class="links">${used.map((c) => `<li><button class="row" data-cx="${esc(c.id)}"><b>${esc(c.name)}</b><span>${esc(cxSummary(c))}</span></button></li>`).join('')}</ul>` : ''}`, 'Упражнение');
}

function itemHtml(i) {
  if (i.complex) {
    const c = CX.get(i.complex);
    return `<div class="it"><b><button class="link" data-cx="${esc(i.complex)}">${esc(c?.name ?? i.complex)}</button> <span class="dose">· ${esc(i.dose)}</span></b>
      <span>${[i.load, i.note].filter(Boolean).map(esc).join(' · ')}</span>
      ${c ? `<span>${c.movements.map((m) => esc(exName(m.exercise))).join(', ')}</span>` : ''}</div>`;
  }
  const name = i.exercise ? `<button class="link" data-ex="${esc(i.exercise)}">${esc(exName(i.exercise))}</button>` : esc(i.name);
  return `<div class="it"><b>${name} <span class="dose">· ${esc(i.dose)}</span></b><span>${[i.load, i.note].filter(Boolean).map(esc).join(' · ')}</span></div>`;
}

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

// Карточка, которую подсвечиваем: тренировка сегодня, иначе ближайшая следующая на этой неделе.
function targetDay(wk, day) {
  const order = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const i = order.indexOf(day);
  const exact = wk.days.find((d) => d.day === day);
  if (exact) return { day: exact.day, label: 'Сегодня' };
  const next = wk.days.find((d) => order.indexOf(d.day) > i);
  return next ? { day: next.day, label: 'Следующая' } : null;
}

async function renderPlan() {
  const macroId = store.get('macro', MACROS[0]?.id);
  const meta = MACROS.find((m) => m.id === macroId) ?? MACROS[0];
  if (!meta) { view.innerHTML = '<p class="muted">Макроциклов пока нет.</p>'; return; }
  if (!macroCache.has(meta.id)) macroCache.set(meta.id, await load('data/macrocycles/' + meta.file));
  const mc = macroCache.get(meta.id);
  const start = store.get('start.' + mc.id, '');
  const t = today(mc, start);
  let n = weekPick.get(mc.id) ?? (t?.state === 'on' ? t.n : store.get('week.' + mc.id, 1));
  if (!mc.weeks.some((w) => w.n === n)) n = mc.weeks[0].n;
  const wk = mc.weeks.find((w) => w.n === n);
  const cur = t?.state === 'on' ? targetDay(mc.weeks.find((w) => w.n === t.n), t.day) : null;
  const hl = t?.state === 'on' && t.n === n ? cur : null;
  document.getElementById('title').textContent = mc.title;

  const status = !t ? 'Укажи дату старта, и неделя с днём будут выбираться сами.'
    : t.state === 'before' ? `До старта <b>${t.days} дн.</b>`
    : t.state === 'after' ? 'Макроцикл завершён.'
    : `Сейчас <b>W${t.n}</b>, ${DAY[t.day].toLowerCase()}${cur ? '' : '. На этой неделе тренировок больше нет'}.`;

  view.innerHTML = `
    <section class="plan-head">
      <p class="goal">${esc(mc.goal)}</p>
      <div class="meta">
        ${MACROS.length > 1 ? `<select id="macro" aria-label="Макроцикл">${MACROS.map((m) => `<option value="${esc(m.id)}"${m.id === mc.id ? ' selected' : ''}>${esc(m.title)}</option>`).join('')}</select>` : ''}
        <label>Старт <input type="date" id="start" value="${esc(start)}"></label>
        <span class="status">${status}</span>
      </div>
    </section>
    <div class="scroller"><div class="bar weeks" id="weeks" role="group" aria-label="Недели">${mc.weeks.map((w) => `<button class="wk${w.n === n ? ' on' : ''}${t?.state === 'on' && w.n === t.n ? ' now' : ''}" data-week="${w.n}" aria-pressed="${w.n === n}">W${w.n}${w.deload ? '<small>разгрузка</small>' : ''}</button>`).join('')}</div></div>
    <div class="focus"><h2>${esc(wk.label)}</h2><p>${esc(wk.focus)}</p></div>
    <div class="days">${wk.days.map((d) => `<article class="card${hl?.day === d.day ? ' today' : ''}"${hl?.day === d.day ? ' id="today"' : ''}><header><div><span class="day">${esc(DAY[d.day] ?? d.day)}${hl?.day === d.day ? `<span class="badge">${hl.label}</span>` : ''}</span><h3>${esc(d.title)}</h3></div></header>
      ${d.blocks.map((b) => `<div class="blk${b.optional ? ' opt' : ''}"><h4>${esc(b.title)}</h4>${b.items.map(itemHtml).join('')}</div>`).join('')}</article>`).join('')}</div>
    <details class="principles"><summary>Принципы макроцикла ${icon('down')}</summary><dl>${(mc.principles ?? []).map((p) => `<div><dt>${esc(p.title)}</dt><dd>${esc(p.text)}</dd></div>`).join('')}</dl></details>`;

  view.querySelector('#weeks').addEventListener('click', (e) => {
    const b = e.target.closest('[data-week]');
    if (b) { const w = Number(b.dataset.week); weekPick.set(mc.id, w); store.set('week.' + mc.id, w); renderPlan(); }
  });
  view.querySelector('#start').addEventListener('change', (e) => {
    store.set('start.' + mc.id, parseDate(e.target.value) ? e.target.value : '');
    weekPick.delete(mc.id);
    renderPlan();
  });
  view.querySelector('#macro')?.addEventListener('change', (e) => { store.set('macro', e.target.value); renderPlan(); });
  if (hl && !weekPick.has(mc.id) && matchMedia('(max-width: 900px)').matches) view.querySelector('#today')?.scrollIntoView({ block: 'start' });
}

function renderComplexes() {
  document.getElementById('title').textContent = 'Комплексы';
  const st = store.get('cx.filter', { q: '', format: '', simple: false });
  const formats = [...new Set([...CX.values()].map((c) => c.format))];
  const draw = () => {
    const q = st.q.trim().toLowerCase();
    const items = [...CX.values()].filter((c) =>
      (!st.format || c.format === st.format) && (!st.simple || cxSimple(c)) &&
      (!q || [c.name, ...(c.aliases ?? []), ...c.movements.map((m) => exName(m.exercise))].join(' ').toLowerCase().includes(q)));
    view.querySelector('#cx-list').innerHTML = items.length ? items.map((c) => `<button class="row" data-cx="${esc(c.id)}"><b>${esc(c.name)}</b>
      <span class="sub">${esc(cxSummary(c))}</span><span>${c.movements.map((m) => esc(exName(m.exercise))).join(', ')}</span>
      ${cxSimple(c) ? '' : '<span class="tags"><span class="tag warn">сложная техника</span></span>'}</button>`).join('') : '<p class="empty">Ничего не найдено</p>';
    view.querySelectorAll('[data-format]').forEach((b) => b.classList.toggle('on', b.dataset.format === st.format));
    view.querySelector('#simple').classList.toggle('on', st.simple);
    store.set('cx.filter', st);
  };
  view.innerHTML = `<div class="filters"><label class="field">${icon('search')}<input id="q" type="search" placeholder="Название или упражнение" value="${esc(st.q)}" autocomplete="off"></label>
    <div class="scroller"><button class="chip" data-format="">Все</button>${formats.map((f) => `<button class="chip" data-format="${esc(f)}">${esc(FORMAT[f] ?? f)}</button>`).join('')}<button class="chip" id="simple">Только базовые движения</button></div></div>
    <div class="list" id="cx-list"></div>`;
  view.querySelector('#q').addEventListener('input', (e) => { st.q = e.target.value; draw(); });
  view.querySelectorAll('[data-format]').forEach((b) => b.addEventListener('click', () => { st.format = b.dataset.format; draw(); }));
  view.querySelector('#simple').addEventListener('click', () => { st.simple = !st.simple; draw(); });
  draw();
}

function renderExercises() {
  document.getElementById('title').textContent = 'Упражнения';
  const st = store.get('ex.filter', { q: '', cat: '' });
  const cats = [...new Set([...EX.values()].map((e) => e.category))];
  const draw = () => {
    const q = st.q.trim().toLowerCase();
    const items = [...EX.values()].filter((e) => (!st.cat || e.category === st.cat) && (!q || `${e.name} ${e.name_en}`.toLowerCase().includes(q)));
    view.querySelector('#ex-list').innerHTML = items.length ? items.map((e) => `<button class="row" data-ex="${esc(e.id)}"><b>${esc(e.name)}</b>
      <span>${esc(e.name_en)} · ${esc(CATEGORY[e.category] ?? e.category)}</span>${e.skill === 'basic' ? '' : `<span class="tags"><span class="tag${e.skill === 'advanced' ? ' warn' : ''}">${esc(SKILL[e.skill])}</span></span>`}</button>`).join('') : '<p class="empty">Ничего не найдено</p>';
    view.querySelectorAll('[data-cat]').forEach((b) => b.classList.toggle('on', b.dataset.cat === st.cat));
    store.set('ex.filter', st);
  };
  view.innerHTML = `<div class="filters"><label class="field">${icon('search')}<input id="q" type="search" placeholder="Название по-русски или по-английски" value="${esc(st.q)}" autocomplete="off"></label>
    <div class="scroller"><button class="chip" data-cat="">Все</button>${cats.map((c) => `<button class="chip" data-cat="${esc(c)}">${esc(CATEGORY[c] ?? c)}</button>`).join('')}</div></div>
    <div class="list" id="ex-list"></div>`;
  view.querySelector('#q').addEventListener('input', (e) => { st.q = e.target.value; draw(); });
  view.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => { st.cat = b.dataset.cat; draw(); }));
  draw();
}

const ROUTES = { plan: renderPlan, complexes: renderComplexes, exercises: renderExercises };
function route() {
  const tab = location.hash.slice(1) in ROUTES ? location.hash.slice(1) : 'plan';
  document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
  scrollTo(0, 0);
  Promise.resolve(ROUTES[tab]()).catch((err) => { view.innerHTML = `<p class="muted">Ошибка: ${esc(err.message)}</p>`; });
}

document.addEventListener('click', (e) => {
  const ex = e.target.closest('[data-ex]');
  if (ex) { exerciseSheet(ex.dataset.ex); return; }
  const cx = e.target.closest('[data-cx]');
  if (cx) complexSheet(cx.dataset.cx);
});
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
window.addEventListener('hashchange', route);

(async () => {
  try {
    const [ex, cx, macros] = await Promise.all([load('data/exercises.json'), load('data/complexes.json'), load('data/macrocycles/index.json')]);
    EX = new Map(ex.map((e) => [e.id, e]));
    CX = new Map(cx.map((c) => [c.id, c]));
    MACROS = macros;
    route();
  } catch (err) {
    view.innerHTML = `<p class="muted">Не удалось загрузить данные: ${esc(err.message)}</p>`;
  }
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
