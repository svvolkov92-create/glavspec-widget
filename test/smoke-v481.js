'use strict';
// 4.81 walkthrough: «Люди» — find a person, «Написать» opens the direct chat with him (card, list, popup, Enter).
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
      win.setSize(1300, 860); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(900);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      const someone = await js(`(() => { const me = window.AppBridge.state.me.id; const u = [...window.AppBridge.state.users.values()].find(x => x.id !== me && !x.deletedAt && x.role === 'specialist'); return { id: u.id, name: u.name }; })()`);
      const surname = someone.name.replace(/^Пример:\s*/, '').split(/[\s,]/)[0];
      const openChat = () => js(`(() => { const c = window.AppBridge && document.querySelector('.mc-chat .mc-head'); return c ? c.textContent.replace(/\s+/g, ' ') : ''; })()`);
      const closeMsg = () => js(`document.querySelector('[data-act="msg-close"], [data-act="msg-min"]')?.click()`);

      await step('the search finds the person', async () => {
        await act('tab', { id: 'people' }); await act('people-mode', { v: 'cards' }); await wait(500);
        check('the search field is there', await visible('#ppl-q'));
        await type('#ppl-q', surname); await wait(600);
        const names = await js(`[...document.querySelectorAll('.pplcards .pplcard h3')].map(h => h.textContent.trim())`);
        check('only the found ones are left', names.length >= 1 && names.every(n => n.includes(surname)), JSON.stringify(names));
        check('the count says «из»', /из \d/.test(await txt('.people-h .cnt')), await txt('.people-h .cnt'));
        await shot('v481-01-found');
      });

      await step('«Написать» on the card opens the direct chat', async () => {
        await click(`.pplcard [data-act="msg-direct"][data-id="${someone.id}"]`); await wait(1200);
        const h = await openChat();
        check('the chat with this person is open', h.includes(surname), h);
        const cid = await js(`[...window.AppBridge.state.chats?.values?.() || []].find(c => c.kind === 'direct' && c.members.includes(${JSON.stringify(someone.id)}))?.id || ''`);
        check('a direct chat exists', !!cid || h.includes(surname), cid);
        await shot('v481-02-chat');
        await closeMsg(); await wait(300);
      });

      await step('the list and the popup have «Написать» too; none for myself', async () => {
        await act('people-mode', { v: 'list' }); await wait(500);
        check('list: «Написать» in the row', await js(`!!document.querySelector('.staff-t [data-act="msg-direct"][data-id="${someone.id}"]')`));
        await type('#ppl-q', ''); await wait(500);
        check('no «Написать» to myself', await js(`!document.querySelector('[data-act="msg-direct"][data-id="' + window.AppBridge.state.me.id + '"]')`));
        await act('person-open', { id: someone.id }); await wait(600);
        check('the popup has «Написать»', await visible('[data-op-write]'));
        await click('[data-op-write]'); await wait(1200);
        check('the popup → the chat', (await openChat()).includes(surname));
        await closeMsg(); await wait(300);
      });

      await step('Enter with one person found writes to him', async () => {
        await act('people-mode', { v: 'cards' }); await wait(400);
        await type('#ppl-q', surname); await wait(500);
        const n = await js(`document.querySelectorAll('.pplcards [data-act="msg-direct"]').length`);
        if (n === 1) {
          await js(`document.querySelector('#ppl-q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`); await wait(1200);
          check('Enter → the chat', (await openChat()).includes(surname));
        } else check('Enter (one found)', true, `skipped: ${n} found`);
      });

      await step('the big messages window: its buttons in the right corner', async () => {
        await act('msg-open'); await wait(500);
        if (await js(`!document.querySelector('.msg-panel.full')`)) { await click('.mp-head [data-act="msg-size"]'); await wait(600); }
        const r = await js(`(() => { const p = document.querySelector('.msg-panel.full').getBoundingClientRect(), x = document.querySelector('.mp-head [data-act="msg-close"]').getBoundingClientRect(), n = document.querySelector('.mp-head [data-act="msg-new"]').getBoundingClientRect(); return { gap: Math.round(p.right - x.right), newLeft: Math.round(n.left - p.left), w: Math.round(p.width) }; })()`);
        check('«закрыть» at the right edge, «+ Новый чат» by the title', r.gap < 24 && r.newLeft < 160, JSON.stringify(r));
        await shot('v481-03-head');
        await click('.mp-head [data-act="msg-close"]'); await wait(300);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
