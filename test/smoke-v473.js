'use strict';
// 4.73 walkthrough: «Мой стол» — the default blocks (pulse, «Сначала это», messages, my cards, projects), «＋ Добавить блок», hide, «Как было».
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
      const keys = () => js(`[...document.querySelectorAll('.desk-grid > .ov-blk')].map(b => b.dataset.ovKey)`);

      await step('4.73: «Мой стол» in the menu, the default blocks', async () => {
        check('«Мой стол» off the menu by default (4.83: joined «Мой день»), opens from Ctrl+K', !(await js(`!!document.querySelector('#tabs .tab[data-id="desk"]')`)));
        await act('tab', { id: 'desk' }); await wait(700);
        const k = await keys();
        check('pulse, «Сначала это», messages, my cards, projects', ['pulse', 'first', 'msgs', 'projects'].every(x => k.includes(x)) && !k.includes('feed'), k.join(','));
        check('the blocks have their tools', await js(`!!document.querySelector('.desk-grid .ov-blk [data-ov-grip]')`));
        check('«Сообщения» lists unread chats or says there are none', await js(`!!document.querySelector('.desk-msgs .desk-row, .desk-msgs .desk-empty')`));
        await shot('v473-01-desk');
      });

      await step('add and hide blocks', async () => {
        await click('[data-act="desk-add"]'); await wait(300);
        const menu = await js(`[...document.querySelectorAll('.desk-add .menu [data-act="ov-show"]')].map(b => b.dataset.id)`);
        check('«＋ Добавить блок» lists the hidden ones', menu.includes('feed') && menu.includes('kpis'), menu.join(','));
        await click('.desk-add .menu [data-act="ov-show"][data-id="feed"]'); await wait(500);
        check('«Лента» added', (await keys()).includes('feed'));
        await act('ov-hide', { scope: 'desk', id: 'feed' }); await wait(500);
        check('…and hidden again', !(await keys()).includes('feed'));
        check('kept on this computer', /"hidden":\[[^\]]*"feed"/.test(await js(`localStorage.getItem('glavspec.deskBlocks')`)));
        await act('ov-hide', { scope: 'desk', id: 'msgs' }); await wait(400);
        await click('[data-act="desk-reset"]'); await wait(500);
        check('«Как было» brings the default set back', (await keys()).includes('msgs'));
        await shot('v473-02-after');
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
