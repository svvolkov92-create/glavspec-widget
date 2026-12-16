'use strict';
// 4.69 walkthrough: «Проекты» — the portfolio table (light, fact against plan, money, stars «мои», sorting, groups), «Лесенка этапов», «Загрузка по месяцам».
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
    const txt = sel => js(`document.querySelector(${JSON.stringify(sel)})?.textContent || ''`);
    const visible = sel => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return !!el && !!el.offsetParent; })()`);
    try {
      win.setSize(1500, 950); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(1200);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      await act('tab', { id: 'projects' }); await wait(600);
      const live = await js(`[...window.AppBridge.state.projects.values()].filter(p => !p.archived).map(p => ({ id: p.id, name: p.name, client: p.client || '' }))`);
      const names = () => js(`[...document.querySelectorAll('.pj-t tbody tr.pj-row .pj-nm b')].map(b => b.textContent)`);

      await step('4.69: the table of the portfolio', async () => {
        check('the list is one table, a row per project', (await js(`document.querySelectorAll('.pj-t tbody tr.pj-row').length`)) === live.length && await js(`!!document.querySelector('tr#p-demo-p1.pj-row') && !document.querySelector('.pcard')`), String(live.length));
        check('every row has a light', await js(`[...document.querySelectorAll('.pj-t tr.pj-row')].every(r => r.querySelector('.lt-lamp[class*="tone-"]'))`));
        const heads = await js(`[...document.querySelectorAll('.pj-t thead th')].map(t => t.textContent.trim())`);
        check('columns: stage, fact/plan, late, milestone, team', ['Проект', 'Заказчик', 'Стадия · этап', 'Принято / план', 'Сорвано', 'Ближайшая веха', 'Команда'].every(h => heads.some(x => x.startsWith(h))), heads.join('|'));
        check('money columns for who sees money', ['Договор', 'Подрядчики', 'Мастерской'].every(h => heads.some(x => x.startsWith(h))) && await js(`!!document.querySelector('.pj-kpis')`), heads.join('|'));
        check('fact against plan drawn', await js(`!!document.querySelector('.pj-t .pj-pf .lt-bar i')`));
        await shot('v469-01-table');
      });

      await step('sorting and stars «мои»', async () => {
        await click('[data-act="proj-sort"][data-k="name"]'); await wait(250);
        const n1 = await names(), asc = [...n1].sort((a, b) => a.localeCompare(b, 'ru'));
        check('sort by name ↑', JSON.stringify(n1) === JSON.stringify(asc), n1.join(', '));
        await click('[data-act="proj-sort"][data-k="name"]'); await wait(250);
        const n2 = await names();
        check('sort by name ↓', JSON.stringify(n2) === JSON.stringify([...asc].reverse()), n2.join(', '));
        const last = n2.at(-1), lastId = live.find(p => p.name === last).id;
        await click(`[data-act="proj-star"][data-id="${lastId}"]`); await wait(250);
        check('a starred project goes on top', (await names())[0] === last && await js(`document.querySelector('[data-act="proj-star"][data-id="${lastId}"]').getAttribute('aria-pressed') === 'true'`));
        check('the star is kept locally', new RegExp(lastId).test(await js(`localStorage.getItem('projStars') || Object.keys(localStorage).filter(k => /projStars/.test(k)).map(k => localStorage.getItem(k)).join()`)));
        check('the star click does not open the project', await js(`!document.querySelector('.pt-page')`));
        await click(`[data-act="proj-star"][data-id="${lastId}"]`); await wait(200);
        await click('[data-act="proj-sort"][data-k="light"]'); await wait(200);
      });

      await step('groups by customer and by stage', async () => {
        await click('[data-act="proj-group"][data-v="client"]'); await wait(250);
        const clients = new Set(live.map(p => p.client || 'Заказчик не указан'));
        check('a group per customer', (await js(`document.querySelectorAll('.pj-t .pj-gh').length`)) === clients.size, String(clients.size));
        await shot('v469-02-groups');
        await click('[data-act="proj-group"][data-v="stage"]'); await wait(250);
        check('groups by stage', (await js(`document.querySelectorAll('.pj-t .pj-gh').length`)) >= 1);
        await click('[data-act="proj-group"][data-v=""]'); await wait(250);
        check('no groups', (await js(`document.querySelectorAll('.pj-t .pj-gh').length`)) === 0);
      });

      await step('a row opens the project page', async () => {
        await js(`document.querySelector('tr#p-demo-p1 .pj-cl').click()`); await wait(400);
        check('project page', await js(`!!document.querySelector('.pt-page')`));
        await click('[data-act="project-back"]'); await wait(300);
        check('back to the table', await js(`!!document.querySelector('.pj-t')`));
      });

      await step('«Лесенка этапов»', async () => {
        await click('[data-act="proj-mode"][data-v="steps"]'); await wait(400);
        check('a row per project', (await js(`document.querySelectorAll('.pj-steps .pj-srow').length`)) === live.length);
        const st = await js(`(() => { const r = document.querySelector('.pj-srow[data-id="demo-p1"]'); return r ? [...r.querySelectorAll('.pj-step')].map(s => s.className.replace('pj-step st-', '')) : null; })()`);
        check('steps of a project with phases', Array.isArray(st) && st.length >= 6 && st.every(s => ['done', 'now', 'late', 'next', 'none'].includes(s)), JSON.stringify(st));
        await shot('v469-03-steps');
      });

      await step('«Загрузка по месяцам»', async () => {
        await click('[data-act="proj-mode"][data-v="load"]'); await wait(400);
        const m = await js(`(() => { const rows = [...document.querySelectorAll('.pj-heat tbody tr')]; const num = td => Number(td.textContent.trim() || 0); const body = rows.filter(r => !r.classList.contains('pj-total')).map(r => [...r.querySelectorAll('td.pj-h')].map(num)); const tot = [...rows.find(r => r.classList.contains('pj-total')).querySelectorAll('td.pj-h')].map(num); return { n: body.length, cols: tot.length, ok: tot.every((v, i) => v === body.reduce((s, r) => s + r[i], 0)), tot }; })()`);
        check('six months, a row per project and the total', m.n === live.length && m.cols === 6, JSON.stringify(m));
        check('the total is the sum of the projects', m.ok, JSON.stringify(m.tot));
        check('this month marked', await js(`!!document.querySelector('.pj-heat th.pj-cur')`));
        await shot('v469-04-load');
        await click('[data-act="proj-mode"][data-v="portfolio"]'); await wait(400);
        check('the portfolio chart still there', await js(`!!document.querySelector('.pf')`));
        await click('[data-act="proj-mode"][data-v="list"]'); await wait(300);
      });

      await step('stage filter works in the table', async () => {
        await js(`document.querySelector('.stage-bar [data-act="pstage"][data-v="expertise"]')?.click()`); await wait(250);
        const n = live.length;
        check('stage filter narrows the table', (await js(`document.querySelectorAll('.pj-t tr.pj-row').length`)) < n);
        await js(`document.querySelector('.stage-bar [data-act="pstage"][data-v=""]').click()`); await wait(250);
      });

      await step('a specialist sees no money', async () => {
        await js(`window.api.switchUser('demo-u2')`); await wait(900);
        await act('tab', { id: 'projects' }); await wait(500);
        const heads = await js(`[...document.querySelectorAll('.pj-t thead th')].map(t => t.textContent.trim())`);
        check('no money columns', heads.length > 0 && !heads.some(h => /^(Договор|Подрядчики|Мастерской)/.test(h)) && !(await js(`!!document.querySelector('.pj-kpis')`)), heads.join('|'));
        await js(`window.api.switchUser('u-gip')`); await wait(900);
        await act('tab', { id: 'projects' }); await wait(500);
      });

      await step('phone width: no page overflow', async () => {
        win.setSize(400, 860); await wait(700);
        check('table scrolls inside, the page does not', await js(`document.documentElement.scrollWidth <= window.innerWidth + 1`), await js(`document.documentElement.scrollWidth + ' / ' + window.innerWidth`));
        await click('[data-act="proj-mode"][data-v="steps"]'); await wait(300);
        check('steps fit', await js(`document.documentElement.scrollWidth <= window.innerWidth + 1`));
        await shot('v469-05-phone-steps');
        await click('[data-act="proj-mode"][data-v="list"]'); await wait(200);
        win.setSize(1500, 950); await wait(400);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
