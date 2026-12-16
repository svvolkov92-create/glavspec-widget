'use strict';
// 4.71 walkthrough: the side panel by default with «Мои проекты» and pinned chats (fold, scroll after five), the search on top of it, the status line, the compact widget's button by a setting.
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

      await step('4.71: the panel is on the left by default', async () => {
        check('shell has nav-left', await js(`document.getElementById('shell').classList.contains('nav-left')`));
        check('the search sits on the panel, not in the header', await visible('.nav-search') && !(await visible('#top-search')));
        const secs = await js(`[...document.querySelectorAll('#nav-extra .ns-h .lbl')].map(x => x.textContent)`);
        check('«Мои проекты» under the menu; no empty «Закреплённые чаты» (4.82)', secs.includes('Мои проекты') && !secs.includes('Закреплённые чаты'), secs.join('|'));
        const n = await js(`document.querySelectorAll('#nav-extra .ns:first-child .ns-i').length`);
        const live = await js(`[...window.AppBridge.state.projects.values()].filter(p => !p.archived).length`);
        check('projects listed with a light', n >= 1 && n <= live && await js(`!!document.querySelector('#nav-extra .ns-i .lt-lamp[class*="tone-"]')`), `${n} of ${live}`);
        check('no pinned chats — no block', !/Закреп/.test(await txt('#nav-extra')));
        await shot('v471-01-panel');
      });

      await step('a project opens from the panel; folding', async () => {
        await click('#nav-extra .ns-i[data-act="project-page"]'); await wait(500);
        check('the project page opens and its line is lit', await js(`!!document.querySelector('.pt-page') && !!document.querySelector('#nav-extra .ns-i.on')`));
        await click('#nav-extra [data-act="ns-fold"][data-k="proj"]'); await wait(200);
        check('«Мои проекты» folds', !(await js(`!!document.querySelector('#nav-extra .ns:first-child .ns-list')`)) && /"proj":true/.test(await js(`localStorage.getItem('glavspec.navFold')`)));
        await click('#nav-extra [data-act="ns-fold"][data-k="proj"]'); await wait(200);
        check('…and opens again', await js(`!!document.querySelector('#nav-extra .ns:first-child .ns-list')`));
      });

      await step('more than five projects scroll inside the list', async () => {
        const ops = Array.from({ length: 6 }, (_, i) => ({ type: 'set', col: 'projects', id: 'p471-' + i, data: { name: 'Проект 471-' + i, members: [] } }));
        await js(`window.api.write(${JSON.stringify(ops)}, { action: 'test' })`); await wait(900);
        for (let i = 0; i < 6; i++) { await act('proj-star', { id: 'p471-' + i }); await wait(120); }
        const m = await js(`(() => { const l = document.querySelector('#nav-extra .ns:first-child .ns-list'); return { n: l.querySelectorAll('.ns-i').length, sh: l.scrollHeight, ch: l.clientHeight }; })()`);
        check('starred ones only; the list scrolls after five', m.n === 6 && m.sh > m.ch + 10, JSON.stringify(m));
      });

      await step('a pinned chat appears in the panel', async () => {
        const key = await js(`(() => { const c = [...(window.AppBridge.state.chats?.values?.() || [])][0]; return c?.id || ''; })()`);
        const pinKey = key || await js(`(() => { const t = [...window.AppBridge.state.tasks.values()].find(x => (x.comments || []).length); return t ? 't:' + t.id : ''; })()`);
        await js(`localStorage.setItem('glavspec.msgPins:u-gip', JSON.stringify([${JSON.stringify(pinKey)}]))`);
        await act('tab', { id: 'overview' }); await wait(500);
        check('the pinned one is listed', (await js(`document.querySelectorAll('#nav-extra .ns:last-child .ns-i').length`)) === 1, pinKey);
        await click('#nav-extra [data-act="ns-chat"]'); await wait(600);
        check('a click opens it in «Сообщения»', await js(`!!document.querySelector('.msg-panel:not([hidden]), .msg-panel.open, .msg-panel.full')`));
        await js(`document.querySelector('.msg-panel [data-act="msg-close"], .msg-panel .x')?.click()`); await wait(200);
      });

      await step('the status line', async () => {
        check('shown at the bottom', await visible('#sbar') && /Данные на этом компьютере|Сервер Пульта/.test(await txt('#sbar')));
        check('the search hint there', /Ctrl\+K/.test(await txt('#sbar')));
        await act('settings', { sec: 'view' }); await wait(500);
        await click('.settings-modal [data-act="set-sbar"]'); await wait(300);
        check('can be turned off in «Внешний вид»', !(await visible('#sbar')));
        await click('.settings-modal [data-act="set-sbar"]'); await wait(300);
        check('…and on again', await visible('#sbar'));
        check('the compact widget button is off by default', !(await visible('#btn-compact')));
        await click('.settings-modal [data-act="set-widget"]'); await wait(300);
        check('a setting shows it', await visible('#btn-compact'));
        await click('.settings-modal [data-act="set-widget"]'); await wait(200);
        await js(`document.querySelector('.settings-modal [data-m="close"]').click()`); await wait(200);
        await shot('v471-02-statusbar');
      });

      await step('the search in the header when the menu is on top', async () => {
        await act('nav-pos-menu', { v: 'top' }); await wait(400);
        check('menu on top: the header search shows, the panel is gone', await visible('#top-search') && !(await visible('.nav-search')) && !(await visible('#nav-extra .ns')));
        await click('#top-search'); await wait(300);
        check('it opens the search', await js(`!!document.querySelector('.palette #pal-q')`));
        await js(`(() => { const i = document.querySelector('#pal-q'); i.value = 'эом'; i.dispatchEvent(new Event('input')); })()`); await wait(200);
        check('finds cards', (await js(`document.querySelectorAll('.pal-item').length`)) >= 1 && /карточка/.test(await txt('.pal-list')));
        await js(`document.querySelector('#pal-q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(200);
        await shot('v471-03-top');
        await act('nav-pos-menu', { v: 'left' }); await wait(300);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
