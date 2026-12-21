// Смоук-тест приложения в настоящем браузере: экраны открываются без ошибок, отметки сохраняются,
// офлайн-кэш собирается и приложение открывается без сети, нарушений доступности нет.
// Запуск: python3 -m http.server 8123 & node scripts/smoke.mjs
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const BASE = process.env.BASE ?? 'http://localhost:8123/';
const failures = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); };

// Все файлы офлайн-кэша на месте.
const sw = readFileSync('sw.js', 'utf8');
const list = JSON.parse(/const PRECACHE = (\[[\s\S]*?\]);/.exec(sw)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
for (const f of list.filter((f) => f !== './')) check(existsSync(f), `файл офлайн-кэша есть: ${f}`);

const axeSrc = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const browser = await chromium.launch();

for (const [name, opts] of [
  ['десктоп, светлая', { viewport: { width: 1280, height: 800 }, colorScheme: 'light' }],
  ['телефон, тёмная', { viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true, colorScheme: 'dark' }],
]) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // Дата старта — понедельник текущей недели: в плане есть «Сегодня» и подсвеченная карточка.
  await page.addInitScript(() => {
    if (localStorage.getItem('tr.start.02') !== null) return;
    const d = new Date(); d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    localStorage.setItem('tr.start.02', JSON.stringify(d.toLocaleDateString('sv')));
  });

  const audit = async (label) => {
    await page.addScriptTag({ content: axeSrc });
    const r = await page.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag22aa'] }));
    check(!r.violations.length, `${name}: ${label} без нарушений доступности${r.violations.map((v) => `\n       ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`).join('')}`);
  };

  await page.goto(BASE + '#plan');
  await page.waitForSelector('.card');
  check(await page.locator('.card').count() > 0, `${name}: план открылся`);
  await audit('план');

  const first = page.locator('.it .chk').first();
  await first.click();
  await page.reload();
  await page.waitForSelector('.card');
  check(await page.locator('.it .chk').first().getAttribute('aria-pressed') === 'true', `${name}: отметка пережила перезагрузку`);

  // Резервная копия: сохранённый файл после очистки журнала возвращает всё как было.
  if (!opts.isMobile) {
    // Сравниваем содержимое, а не текст: порядок полей в записи может отличаться.
    const read = () => page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('tr.log.02')), (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v)));
    await page.evaluate(() => { const l = JSON.parse(localStorage.getItem('tr.log.02')); l['1/mon/1/0'] = { d: true, r: '60 кг × 5, 5', k: 'ex:back-squat', s: [{ w: 60, r: 5 }, { w: 60, r: 5 }], at: 1 }; localStorage.setItem('tr.log.02', JSON.stringify(l)); });
    const before = await read();
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-act="export"]')]);
    const file = await download.path();
    await page.evaluate(() => localStorage.removeItem('tr.log.02'));
    await page.setInputFiles('input[data-act="import"]', file);
    await page.locator('#toast:not([hidden])').waitFor();
    const after = await read();
    check(after === before, `${name}: журнал из файла копии совпадает с исходным`);
  }

  for (const tab of ['complexes', 'exercises']) {
    await page.goto(BASE + '#' + tab);
    await page.locator(`a[data-tab="${tab}"][aria-current="page"]`).waitFor();
    const rows = page.locator('#view > section:not(.off) .row');
    check(await rows.count() > 0, `${name}: экран ${tab} открылся`);
    await audit(tab);
  }

  await page.locator('#view > section:not(.off) [data-ex]').first().click();
  check(await page.locator('#sheet[open]').count() === 1, `${name}: карточка упражнения открылась`);
  // Контраст проверяем после анимации открытия: на полупрозрачном кадре axe видит бледный текст.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  await audit('карточка');
  await page.keyboard.press('Escape');
  // Закрытие карточки уходит назад по истории асинхронно: без ожидания оно обрывает reload ниже.
  await page.waitForFunction(() => !location.hash.includes('/'));

  // Офлайн: после установки сервис-воркера приложение открывается без сети.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForSelector('.card, .row');
  await ctx.setOffline(true);
  await page.goto(BASE + '#plan');
  await page.waitForSelector('.card', { timeout: 5000 }).catch(() => {});
  check(await page.locator('.card').count() > 0, `${name}: план открывается без сети`);
  await ctx.setOffline(false);

  check(!errors.length, `${name}: без ошибок в консоли${errors.map((e) => '\n       ' + e).join('')}`);
  await ctx.close();
}

await browser.close();
if (failures.length) { console.error(`\nНе прошло проверок: ${failures.length}`); process.exit(1); }
