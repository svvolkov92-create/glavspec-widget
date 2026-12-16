'use strict';
// 4.72 walkthrough: the tab strip always there — the main tab, «＋» and Ctrl+T, the menu leading a section's own tab like a browser tab, Ctrl+W.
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
      win.setSize(1400, 950); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(1200);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      await js(`localStorage.removeItem('glavspec.docTabs')`);
      const strip = () => js(`[...document.querySelectorAll('.doc-tabs .dtab:not(.ws-plus)')].map(t => (t.classList.contains('on') ? '*' : '') + (t.dataset.docId || 'main:' + t.textContent.trim()))`);

      await step('4.72: the strip is there with no tabs open', async () => {
        await act('tab', { id: 'overview' }); await wait(400);
        const s = await strip();
        check('the main tab, lit, and «＋»', s.length >= 1 && s[0] === '*main:Сводка' && await js(`!!document.querySelector('.doc-tabs [data-act="ws-plus"]')`), s.join(' | '));
        await shot('v472-01-strip');
      });

      await step('«＋» and Ctrl+T open the view as a tab', async () => {
        await click('.doc-tabs [data-act="ws-plus"]'); await wait(400);
        let s = await strip();
        check('«＋»: a tab «Сводка», lit; the main one dim', s.includes('*tab:overview') && s[0] === 'main:Сводка', s.join(' | '));
        await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 't', code: 'KeyT', ctrlKey: true, bubbles: true }))`); await wait(400);
        s = await strip();
        check('Ctrl+T: one more', s.includes('*tab:overview~2'), s.join(' | '));
      });

      await step('the menu leads the open tab, like a browser', async () => {
        await act('tab', { id: 'tasks' }); await wait(400);
        const s = await strip();
        check('the tab became «Все карточки» in its place, the main tab untouched', s.includes('*tab:tasks') && !s.includes('tab:overview~2') && s[0] === 'main:Сводка', s.join(' | '));
        check('the screen is «Все карточки»', (await js(`window.AppBridge.state.tab`)) === 'tasks');
        await click('.doc-tabs .dtab.main'); await wait(400);
        check('the main tab brings back «Сводка»', (await js(`window.AppBridge.state.tab`)) === 'overview' && (await strip())[0] === '*main:Сводка');
        await act('tab', { id: 'people' }); await wait(400);
        const s2 = await strip();
        check('from the main tab the menu leads the main tab', s2[0] === '*main:Люди' && s2.includes('tab:tasks'), s2.join(' | '));
      });

      await step('Ctrl+W closes the open tab', async () => {
        await click('.doc-tabs [data-act="ws-open"][data-key="tab:tasks"]'); await wait(400);
        await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', ctrlKey: true, bubbles: true }))`); await wait(400);
        check('closed; the main tab comes back', !(await strip()).some(x => x.includes('tab:tasks')) && (await strip())[0] === '*main:Люди' && (await js(`window.AppBridge.state.tab`)) === 'people', (await strip()).join(' | '));
        await shot('v472-02-after');
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
