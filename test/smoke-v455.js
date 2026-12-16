'use strict';
// 4.55 walkthrough: quick dates, readiness fill on Gantt bars, status icons, the sticky first column, hints for terms.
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
      await click('[data-act="seed-demo"]'); await wait(800);
      const iso = d => d.toISOString().slice(0, 10);
      const today = await js(`window.AppBridge.state.today`);
      const plus = n => { const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

      await step('quick dates under «Финиш»', async () => {
        await act('open-task', { id: 'demo-t8' }); await wait(800);
        check('the buttons are there', await js(`!!document.querySelector('.qd[data-for="t-finish"] [data-act="qd"][data-v="+7"]')`));
        const before = await js(`document.getElementById('t-finish').value`);
        await click('.qd[data-for="t-finish"] [data-act="qd"][data-v="+7"]'); await wait(200);
        const after = await js(`document.getElementById('t-finish').value`);
        const want = (() => { const d = new Date(before + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 7); return iso(d); })();
        check('«+1 неделя» counts from the field', after === want, `${before} → ${after}`);
        await type('.qd-in', '+3');
        await js(`document.querySelector('.qd-in').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`); await wait(200);
        check('«+3» typed counts from today', await js(`document.getElementById('t-finish').value`) === plus(3));
        await type('.qd-in', 'абв');
        await js(`document.querySelector('.qd-in').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`); await wait(200);
        check('nonsense is marked, the date stays', await js(`document.querySelector('.qd-in').classList.contains('bad') && document.getElementById('t-finish').value`) === plus(3));
        check('status chip has an icon', await js(`!!document.querySelector('.drawer .chip .st-ic, .drawer-b .chip .st-ic, .chip .st-ic')`));
        await shot('455-01-quick-dates');
        await act('discard'); await wait(300);
      });

      await step('status icons on the kanban columns', async () => {
        await act('tab', { id: 'kanban' }); await wait(700);
        const n = await js(`document.querySelectorAll('.kb-col-h .st-ic').length`);
        check('every column header has an icon', n > 0 && n === await js(`document.querySelectorAll('.kb-col-h').length`), String(n));
      });

      await step('Gantt: readiness inside the bar, hints for terms', async () => {
        await act('tab', { id: 'gantt' }); await wait(800);
        check('bars show readiness', await js(`document.querySelectorAll('#gantt .tl-bar .tl-fill').length`) > 0);
        check('a short bar keeps its name outside', await js(`[...document.querySelectorAll('#gantt .tl-out')].every(s => s.textContent.trim().length > 0)`));
        if (!(await js(`window.AppBridge.state.gantt.crit`))) { await act('g-crit'); await wait(600); }
        check('«запас» / «сдача» are explained', await js(`document.querySelectorAll('#gantt .term[title]').length`) > 0);
        await shot('455-02-gantt');
        await act('settings'); await wait(600);
        const box = '.settings-modal [data-act="terms-on"]';
        check('the switch is in Settings, on', await js(`document.querySelector(${JSON.stringify(box)})?.checked === true`));
        await click(box); await wait(500);
        await js(`document.querySelector('.settings-modal [data-act="close-settings"], .settings-modal .x, .settings-modal [aria-label="Закрыть"]')?.click()`); await wait(400);
        await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(400);
        check('off: no dotted terms left', await js(`document.querySelectorAll('.term').length`) === 0);
        check('off: remembered', await js(`localStorage.getItem('glavspec.termsOn')`) === 'false');
        await act('g-crit'); await wait(300);
      });

      await step('«Все карточки»: the first column stays when scrolled', async () => {
        await act('tab', { id: 'tasks' }); await wait(800);
        const r = await js(`(() => { const w = document.querySelector('.tablewrap.sticky1'); if (!w) return null; const th = w.querySelector('thead th:not(.bulk-c)'); return getComputedStyle(th).position; })()`);
        check('sticky first column (when the table is long)', r === null || r === 'sticky', String(r));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
