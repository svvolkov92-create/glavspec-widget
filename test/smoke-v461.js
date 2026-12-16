'use strict';
// 4.61 walkthrough: «Выполнение» in four views — plan, who is behind, tiles, statuses — by projects, directions, groups.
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
    try {
      win.setSize(1400, 900); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(900);
      await click('[data-act="tab"][data-id="overview"]'); await wait(500);
      const panel = () => js(`(() => { const p = document.querySelector('.panel.pg'); return p ? { plan: !!p.querySelector('.pg-v-plan .pgb'), lag: !!p.querySelector('.pgd-row:not(.pgd-h)'), tiles: p.querySelectorAll('.pg-tile svg.pgr').length, matrix: p.querySelectorAll('.pg-hm tbody tr').length, by: p.querySelector('[data-act="pg-by"].on')?.dataset.v, view: p.querySelector('[data-act="pg-view"].on')?.dataset.v, text: p.textContent } : null; })()`);
      const scroll = () => js(`document.querySelector('.panel.pg').scrollIntoView({ block: 'start' })`);

      await step('4.61: «План и факт» is the default view — bullet bars with the plan mark', async () => {
        const p = await panel();
        check('the default view is «План и факт» by projects', p && p.view === 'plan' && p.by === 'proj' && p.plan, JSON.stringify(p && { view: p.view, by: p.by }));
        check('the four views and the groupings are offered', /План и факт/.test(p.text) && /Кто отстаёт/.test(p.text) && /Плитки/.test(p.text) && /Статусы/.test(p.text) && /По направлениям/.test(p.text));
        check('no folding subgroups any more', await js(`!document.querySelector('.panel.pg tr.grp')`));
        await scroll(); await shot('461-01-plan');
      });

      await step('4.61: «Кто отстаёт», «Плитки», «Статусы»', async () => {
        await click('[data-act="pg-view"][data-v="lag"]'); await wait(300);
        let p = await panel();
        check('«Кто отстаёт»: rows centred on the plan', p.view === 'lag' && p.lag);
        await scroll(); await shot('461-02-lag');
        await click('[data-act="pg-view"][data-v="tiles"]'); await wait(300);
        p = await panel();
        check('«Плитки»: one ring per project', p.view === 'tiles' && p.tiles >= 1, String(p.tiles));
        const fits = await js(`[...document.querySelectorAll('.pg-tile .pg-counts > span')].every(s => s.scrollWidth <= s.clientWidth + 1)`);
        check('tile counts fit their cells', fits);
        await scroll(); await shot('461-03-tiles');
        await click('[data-act="pg-view"][data-v="matrix"]'); await wait(300);
        p = await panel();
        check('«Статусы»: a matrix row per project', p.view === 'matrix' && p.matrix >= 1, String(p.matrix));
        await scroll(); await shot('461-04-matrix');
      });

      await step('4.61: grouping by directions; the choice is remembered', async () => {
        await click('[data-act="pg-by"][data-v="dir"]'); await wait(300);
        const p = await panel();
        check('by directions: the matrix lists directions, not projects', p.by === 'dir' && !(await js(`!!document.querySelector('.pg-hm tr[data-act="goto-project"]')`)) && p.matrix >= 1);
        await scroll(); await shot('461-05-matrix-dir');
        check('view and grouping saved locally', await js(`localStorage.getItem('glavspec.pgView') === '"matrix"' && localStorage.getItem('glavspec.pgBy') === '"dir"'`));
        await click('[data-act="tab"][data-id="tasks"]'); await wait(300);
        await click('[data-act="tab"][data-id="overview"]'); await wait(400);
        const q = await panel();
        check('after leaving and coming back the same view is shown', q.view === 'matrix' && q.by === 'dir');
      });

      await step('4.61: a project tile opens the project', async () => {
        await click('[data-act="pg-by"][data-v="proj"]'); await click('[data-act="pg-view"][data-v="tiles"]'); await wait(300);
        await click('.pg-tile[data-act="goto-project"]'); await wait(400);
        check('the tile opened «Проекты»', (await js(`document.querySelector('.tab[aria-selected="true"]').dataset.id`)) === 'projects');
        await click('[data-act="tab"][data-id="overview"]'); await wait(300);
        await click('[data-act="pg-view"][data-v="plan"]'); await wait(200);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
