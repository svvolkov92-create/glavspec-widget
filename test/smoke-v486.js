'use strict';
// 4.86 walkthrough: «Карточки» are «Задачи» now; «Люди → Список» — column widths, sorting, filters; «Загрузка» — filters, weeks.
const electron = require('electron');
const { app } = electron;
const fs = require('node:fs');
const path = require('node:path');

const outDir = process.argv.at(-1);
const log = [];
const wait = ms => new Promise(r => setTimeout(r, ms));
const check = (name, ok, extra = '') => log.push(`${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
const dataDir = path.join(app.getPath('appData'), 'GlavspecWidget');
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ notifyHour: 23 }));

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, message, line, source) => { if (level >= 2) log.push(`[console ${level}] ${message} (${source}:${line})`); });
  win.webContents.once('did-finish-load', async () => {
    if (win.webContents.getURL().startsWith('data:')) return;
    const js = code => win.webContents.executeJavaScript(code);
    const shot = async name => fs.writeFileSync(path.join(outDir, name + '.png'), (await win.webContents.capturePage()).toPNG());
    const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.message); } };
    const act = (a, extra = {}) => js(`(() => { const b = document.createElement('button'); b.dataset.act = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(extra)}); document.body.append(b); b.click(); b.remove(); })()`);
    const txt = sel => js(`document.querySelector(${JSON.stringify(sel)})?.textContent || ''`);
    const setF = (k, v) => js(`(() => { const s = document.querySelector('select.ppl-f[data-f="${k}"]'); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const rowsN = sel => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
    try {
      win.setSize(1300, 860); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await js(`document.querySelector('[data-act="seed-demo"]').click()`); await wait(900);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);

      await step('«Задачи» instead of «Карточки»', async () => {
        const m = await js(`[...document.querySelectorAll('#tabs .tab .lbl')].map(x => x.textContent.trim())`);
        check('the menu item says «Задачи»', m.includes('Задачи') && !m.includes('Карточки'), m.join(' · '));
        check('no «карточ…» on «Мой день»', !/карточ/i.test(await txt('#app')));
        await act('tab', { id: 'tasks' }); await wait(500);
        check('no «карточ…» on «Задачи»', !/карточ/i.test(await txt('#app')), (await txt('#app')).match(/.{0,30}карточ.{0,30}/i)?.[0] || '');
        await act('tab', { id: 'people' }); await wait(400);
        check('«Люди → Карточки» keeps its name', /Карточки/.test(await txt('.people-h .seg')));
      });

      await step('«Список»: filters', async () => {
        await act('people-mode', { v: 'list' }); await wait(400);
        const all = await rowsN('.staff-t tbody tr');
        await setF('role', 'specialist'); await wait(400);
        const sp = await rowsN('.staff-t tbody tr');
        check('«Специалисты» — fewer rows', sp > 0 && sp < all, `${sp} of ${all}`);
        check('the count says «из N»', / из \d+/.test(await txt('.people-h .cnt')));
        check('the filter is lit', await js(`!!document.querySelector('select.ppl-f[data-f="role"][data-on]')`));
        await shot('v486-01-list-filter');
        await setF('st', 'away'); await wait(300);
        const away = await rowsN('.staff-t tbody tr');
        check('state + role narrow further or say none', away < sp || /Никого не нашли/.test(await txt('#app')));
        await act('ppl-f-reset'); await wait(300);
        check('«Сбросить» — all back', (await rowsN('.staff-t tbody tr')) === all);
      });

      await step('«Список»: sorting and widths', async () => {
        await js(`document.querySelector('.staff-t th[data-k="active"]').click()`); await wait(300);
        const a = await js(`[...document.querySelectorAll('.staff-t tbody tr')].map(r => Number(r.children[3].textContent.trim()) || 0)`);
        check('a click on «В работе» sorts up', a.every((v, i) => !i || a[i - 1] <= v), a.join(','));
        await js(`document.querySelector('.staff-t th[data-k="active"]').click()`); await wait(300);
        const d = await js(`[...document.querySelectorAll('.staff-t tbody tr')].map(r => Number(r.children[3].textContent.trim()) || 0)`);
        check('again — down', d.every((v, i) => !i || d[i - 1] >= v), d.join(','));
        const w0 = await js(`document.querySelector('.staff-t th[data-col="role"]').getBoundingClientRect().width`);
        await js(`(() => { const h = document.querySelector('.staff-t th[data-col="role"] .col-rs'), r = h.getBoundingClientRect(), x0 = r.left + r.width / 2, y0 = r.top + r.height / 2;
          const ev = (t, x) => (t === 'pointerdown' ? h : document).dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: x, clientY: y0, button: 0, pointerId: 1 }));
          ev('pointerdown', x0); ev('pointermove', x0 + 40); ev('pointermove', x0 + 90); ev('pointerup', x0 + 90);
          h.dispatchEvent(new MouseEvent('click', { bubbles: true })); })()`); await wait(300);
        const w1 = await js(`document.querySelector('.staff-t th[data-col="role"]').getBoundingClientRect().width`);
        check('dragging the border widens the column', w1 > w0 + 40, `${w0} → ${w1}`);
        check('the width is remembered', await js(`(JSON.parse(localStorage.getItem('glavspec.pplCols') || '{}').role || 0) > ${w0 + 40}`));
        check('the drag did not sort by «Роль»', await js(`JSON.parse(localStorage.getItem('glavspec.pplSort') || '{}').k === 'active'`));
        await act('people-mode', { v: 'cards' }); await wait(200); await act('people-mode', { v: 'list' }); await wait(300);
        check('after a redraw the width stays', Math.abs((await js(`document.querySelector('.staff-t th[data-col="role"]').getBoundingClientRect().width`)) - w1) < 3);
        await shot('v486-02-list-wide');
      });

      await step('«Загрузка»: filters and weeks', async () => {
        await act('people-mode', { v: 'load' }); await wait(400);
        const all = await rowsN('.load-t tbody tr');
        await setF('role', 'chief'); await wait(300);
        const ch = await rowsN('.load-t tbody tr');
        check('the role filter works here too', ch > 0 && ch < all, `${ch} of ${all}`);
        await act('load-weeks', { v: '12' }); await wait(300);
        check('12 weeks', (await rowsN('.load-t thead th')) === 13);
        await shot('v486-03-load');
        await act('ppl-f-reset'); await act('load-weeks', { v: '8' }); await wait(200);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
