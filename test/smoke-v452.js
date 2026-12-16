'use strict';
// 4.52 walkthrough: «Гант проекта» from the project page, the chat header in the side panel, «Только отсутствующие».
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
      win.setSize(1500, 950); await wait(900);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(800);

      await step('«Гант проекта» opens the Gantt of this project only', async () => {
        await act('project-page', { id: 'demo-p2' }); await wait(700);
        await click('[data-act="project-gantt"]'); await wait(800);
        check('the Gantt tab, filtered by the project', await js(`document.getElementById('gq-project')?.value`) === 'demo-p2');
        check('grouped by project: one project row', await js(`document.querySelectorAll('#gantt > .tl-row:not(.tl-head)').length`) === 1);
        check('«← к проекту» leads back', await js(`!!document.querySelector('[data-act="goto-project"][data-id="demo-p2"]')`));
        await click('[data-act="goto-project"][data-id="demo-p2"]'); await wait(700);
        check('back on the project page', await js(`!!document.querySelector('[data-act="project-gantt"]')`));
      });

      await step('the critical path summary sits under the project name, not over the lines below', async () => {
        await act('tab', { id: 'gantt' }); await wait(400);
        await js(`(() => { const s = document.getElementById('gq-project'); s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(500);
        await js(`(() => { const b = document.querySelector('[data-act="g-crit"]'); if (b && !b.classList.contains('on')) b.click(); })()`); await wait(700);
        const r = await js(`(() => { const out = []; for (const s of document.querySelectorAll('#gantt .tl-name > .cp-sum')) { const n = s.parentElement, a = s.getBoundingClientRect(), h = n.querySelector(':scope > .hint').getBoundingClientRect(), box = n.getBoundingClientRect(); out.push(a.left >= box.left - 1 && a.right <= box.right + 1 && (a.bottom <= h.top + 1 || a.top >= h.bottom - 1)); } return out; })()`);
        check('summaries inside the name column, apart from the hint', r.length > 0 && r.every(Boolean), JSON.stringify(r));
        await shot('452-01-gantt');
      });

      await step('vacations: dense rows, «Только отсутствующие»', async () => {
        const d = data(), users = Object.keys(d.users).filter(id => !d.users[id].deletedAt && !d.users[id].demo).slice(0, 1);
        const day = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
        await js(`window.api.write(${JSON.stringify(users.map(id => ({ type: 'update', col: 'users', id, data: { absences: [{ id: 'a1', kind: 'vacation', from: day(2), to: day(9) }] } })))}, { action: 'test' })`); await wait(500);
        await act('g-mode', { v: 'vac' }); await wait(600);
        const all = await js(`document.querySelectorAll('.vac > .tl-row:not(.tl-head):not(.vac-sum)').length`);
        const h = await js(`document.querySelector('.vac > .tl-row:not(.tl-head):not(.vac-sum)').getBoundingClientRect().height`);
        check('a row is at most 26 px high', h <= 26, String(h));
        await click('[data-act="vac-only"]'); await wait(500);
        const only = await js(`document.querySelectorAll('.vac > .tl-row:not(.tl-head):not(.vac-sum)').length`);
        check('only the people who are away', only === 1 && all > 1, `${only} of ${all}`);
        await click('[data-act="vac-only"]'); await wait(400);
        await act('g-mode', { v: 'work' }); await wait(300);
      });

      await step('the chat header in the side panel stays one line', async () => {
        await act('project-page', { id: 'demo-p2' }); await wait(500);
        await act('msg-project', { id: 'demo-p2' }); await wait(900);
        const r = await js(`(() => { const h = document.querySelector('.msg-panel .mc-head'); const b = h.getBoundingClientRect(); return { h: b.height, over: [...h.children].some(c => c.getBoundingClientRect().right > b.right + 1), labels: [...h.querySelectorAll('.mc-lbl')].every(l => getComputedStyle(l).display === 'none') }; })()`);
        check('one line, nothing sticks out, icons only', r.h < 64 && !r.over && r.labels, JSON.stringify(r));
        await shot('452-02-chat');
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
