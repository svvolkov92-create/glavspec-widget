'use strict';
// 4.62 walkthrough: «Аналитика» in four views — «Динамика», «Табель», «Куда уходят дни», «Выводы».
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
    const click = sel => js(`(() => { let el = document.querySelector(${JSON.stringify(sel)}); const m = !el && ${JSON.stringify(sel)}.match(/\\[data-act="tab"\\]\\[data-id="(\\w+)"\\]$/); if (m) { el = document.createElement('button'); el.dataset.act = 'tab'; el.dataset.id = m[1]; document.body.append(el); } if (!el) throw new Error('no ${sel.replace(/'/g, '')}'); el.click(); if (m) el.remove(); })()`); // 4.83: a section off the role's menu opens as from Ctrl+K
    const shot = async name => fs.writeFileSync(path.join(outDir, name + '.png'), (await win.webContents.capturePage()).toPNG());
    const data = () => require('./read-base.js')(dataDir);
    const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.message); } };
    const act = (a, extra = {}) => js(`(() => { const b = document.createElement('button'); b.dataset.act = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(extra)}); document.body.append(b); b.click(); b.remove(); })()`);
    const type = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const W = ops => js(`window.api.write(${JSON.stringify(ops)}, { action: 'test' })`);
    const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
    try {
      win.setSize(1400, 900); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(900);
      // Accepted cards with a history: two on time (one after a round of remarks), one late; shifts with reasons; the timer.
      const T = data().tasks, ids = Object.keys(T).slice(0, 4), now = new Date().toISOString();
      const st = (date, from, to) => ({ ts: date + 'T03:00:00.000Z', date, type: 'status', from, to });
      const tl = (n, min) => ({ userId: 'u-gip', from: d(n) + 'T01:00:00.000Z', to: new Date(Date.parse(d(n) + 'T01:00:00.000Z') + min * 60000).toISOString() });
      await W([
        { type: 'update', col: 'tasks', id: ids[0], data: { status: 'done', finish: d(-5), history: [st(d(-20), 'in_progress', 'review'), st(d(-10), 'review', 'done')], timeLog: [tl(-25, 240)] } },
        { type: 'update', col: 'tasks', id: ids[1], data: { status: 'done', finish: d(-5), history: [st(d(-30), 'review', 'revision'), st(d(-20), 'revision', 'review'), st(d(-8), 'review', 'done')], timeLog: [tl(-40, 300)] } },
        { type: 'update', col: 'tasks', id: ids[2], data: { status: 'done', finish: d(-130), history: [st(d(-120), 'review', 'done'), { ts: now, date: d(-140), type: 'finish', from: d(-150), to: d(-130), reason: 'input', note: 'ждали ТУ' }] } },
        { type: 'update', col: 'tasks', id: ids[3], data: { history: [{ ts: now, date: d(-15), type: 'finish', from: d(-10), to: d(-3), reason: 'customer', note: 'сменили ТЗ' }] } },
      ]); await wait(700);
      await click('[data-act="tab"][data-id="overview"]'); await wait(600);
      const view = () => js(`document.querySelector('.panel.an')?.dataset.anView || ''`);
      const scroll = () => js(`document.querySelector('.panel.an').scrollIntoView({ block: 'start' })`);

      await step('4.62: «Динамика» is the default — six figures with a 12-month line and the comparison', async () => {
        check('default view', (await view()) === 'trend');
        check('six figures', await js(`document.querySelectorAll('.panel.an .an-kc').length`) === 6);
        check('lines for 12 months', await js(`document.querySelectorAll('.panel.an .an-kc svg.spark').length`) >= 5);
        const txt = await js(`document.querySelector('.panel.an').textContent`);
        const done = Object.values(data().tasks).filter(t => t.status === 'done').length;
        check('on time: 2 of all accepted (the demo has accepted cards without a history)', new RegExp(`Сдано в срок\\s*${Math.round((2 / done) * 100)}%`).test(txt) && txt.includes(`2 из ${done} принятых`), txt.slice(0, 200));
        check('a comparison with the 3 months before', /к прошлым 3 мес\.|мало данных для сравнения/.test(txt));
        await scroll(); await shot('462-01-trend');
      });

      await step('4.62: «Табель» — a row per direction and a total', async () => {
        await click('[data-act="an-view"][data-v="table"]'); await wait(300);
        check('switched', (await view()) === 'table');
        const rows = await js(`[...document.querySelectorAll('.an-sc tbody tr')].map(r => r.cells[0].textContent)`);
        check('directions and «Всего»', rows.length >= 2 && rows.at(-1) === 'Всего', JSON.stringify(rows));
        check('cells are coloured', await js(`!!document.querySelector('.an-sc td.g, .an-sc td.y, .an-sc td.r')`));
        await scroll(); await shot('462-02-table');
      });

      await step('4.62: «Куда уходят дни» — days by reason, the longest shifts open the card', async () => {
        await click('[data-act="an-view"][data-v="days"]'); await wait(300);
        const txt = await js(`document.querySelector('.panel.an').textContent`);
        check('27 days lost', /Потеряно на переносах\s*27\s*дн\./.test(txt), txt.slice(0, 160));
        check('reasons with days', /Задержка исходных данных\s*20 дн\./.test(txt) && /заказчика\s*7 дн\./i.test(txt));
        check('the longest shift first, with its note', /ждали ТУ/.test(await js(`document.querySelector('.an-top .an-go')?.textContent || ''`)));
        await scroll(); await shot('462-03-days');
        await click('.an-top [data-act="open-task"]'); await wait(600);
        check('the card opened', await js(`!!document.querySelector('#dform')`));
        await js(`document.querySelector('[data-act="discard"], [data-act="close-drawer"]')?.click()`); await wait(300);
        await click('[data-act="shift-list"]'); await wait(300);
        check('a reason lists its shifts', await js(`document.querySelectorAll('.modal-back tbody tr.row').length`) >= 1);
        await js(`document.querySelector('.modal-back [data-m="close"]').click()`); await wait(200);
      });

      await step('4.62: «Выводы» — points in words and the copy button; the view is remembered', async () => {
        await click('[data-act="an-view"][data-v="story"]'); await wait(300);
        const items = await js(`[...document.querySelectorAll('.an-story li')].map(li => li.textContent)`);
        check('several points', items.length >= 3, JSON.stringify(items));
        check('the main reason in words', items.some(l => /Главная причина переносов — задержка исходных данных/.test(l)));
        await scroll(); await shot('462-04-story');
        await click('[data-act="an-copy"]'); await wait(400);
        check('copy answers with a toast', /скопирован|Не удалось скопировать/.test(await js(`document.body.textContent`)));
        check('saved locally', await js(`localStorage.getItem('glavspec.anView') === '"story"'`));
        await click('[data-act="tab"][data-id="tasks"]'); await wait(300);
        await click('[data-act="tab"][data-id="overview"]'); await wait(400);
        check('after coming back — the same view', (await view()) === 'story');
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
