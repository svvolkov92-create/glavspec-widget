'use strict';
// 4.57 walkthrough: rows from the keyboard, the frame in the Kanban, «Сейчас открыто у …», reactions.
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
      const key = (code, extra = {}) => js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { code: ${JSON.stringify(code)}, key: ${JSON.stringify(code.replace(/^Key/, '').toLowerCase())}, bubbles: true, ...${JSON.stringify(extra)} }))`);

      await step('«Все карточки» from the keyboard', async () => {
        await act('tab', { id: 'tasks' }); await wait(800);
        await key('KeyJ'); await wait(150); await key('KeyJ'); await wait(150);
        const ids = await js(`[...document.querySelectorAll('#app tr.row[data-id]')].map(r => r.dataset.id)`);
        const cur = await js(`document.querySelector('#app tr.kb-cur')?.dataset.id`);
        check('J J — the second row', cur === ids[1], `${cur} / ${ids.slice(0, 3)}`);
        await key('KeyK'); await wait(150);
        check('K — back to the first', await js(`document.querySelector('#app tr.kb-cur')?.dataset.id`) === ids[0]);
        await key('KeyD'); await wait(250);
        check('D — the finish edits in the row', await js(`!!document.querySelector('#app tr.kb-cur td[data-edit="finish"] .cell-in')`));
        await js(`(() => { const i = document.querySelector('.cell-in'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); })()`); await wait(300);
        await shot('457-01-keys');
        await key('Enter'); await wait(800);
        check('Enter — opens that card', await js(`window.AppBridge.state.drawer?.id`) === ids[0]);
        await act('discard'); await wait(300);
        await key('KeyX'); await wait(300);
        check('X — ticked for bulk actions', await js(`window.AppBridge.state.bulk?.has(${JSON.stringify(ids[0])})`) === true);
        await act('bulk-toggle'); await wait(300);
      });

      await step('Kanban: a frame picks several cards', async () => {
        await act('tab', { id: 'kanban' }); await wait(900);
        const r = await js(`(() => { const col = [...document.querySelectorAll('.kb-col')].find(c => c.querySelectorAll('.kb-card').length >= 2) || document.querySelector('.kb-col'); const cards = [...col.querySelectorAll('.kb-card')].slice(0, 2).map(c => c.getBoundingClientRect()); const b = col.getBoundingClientRect(); return { x: b.left + 3, y: b.top + 3 + (col.querySelector('.kb-col-h')?.getBoundingClientRect().height || 30), x2: b.right - 3, y2: Math.max(...cards.map(c => c.bottom)) + 2, n: cards.length, col: col.dataset.kbCol }; })()`);
        await js(`(() => { const col = document.querySelector('.kb-col[data-kb-col="${r.col}"]'); const el = document.elementFromPoint(${r.x}, ${r.y}) || col; el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: ${r.x}, clientY: ${r.y}, button: 0 })); document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: ${r.x2}, clientY: ${r.y2} })); document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: ${r.x2}, clientY: ${r.y2} })); })()`); await wait(500);
        const n = await js(`window.AppBridge.state.bulk?.size || 0`);
        check('cards in the frame are picked', n >= Math.min(2, r.n) && n > 0, `${n} of ${r.n}`);
        check('the bar of actions at the bottom', await js(`!!document.querySelector('.bulk-float [data-act="bulk-shift"]') && document.querySelectorAll('.kb-card.picked').length === ${n}`));
        await shot('457-02-lasso');
        await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(400);
        check('Esc — picked no more', await js(`!window.AppBridge.state.bulk && !document.querySelector('.bulk-float')`));
      });

      await step('«Сейчас открыто у …» (server stubbed)', async () => {
        await js(`window.__srvCall = window.api.serverCall; window.api.serverCall = async (fn, id, editing) => (fn === 'presence' ? { ok: true, others: id ? [{ userId: 'demo-u3', name: 'Пример: Зайцев И.П.', editing: true }] : [] } : { ok: false }); window.AppBridge.state.remote = { mode: 'server', url: 'pult.example.ru', online: true, pending: 0 };`);
        await act('open-task', { id: 'demo-t8' }); await wait(900);
        check('who else has it open, and that he edits', await js(`(document.querySelector('#presence:not([hidden])')?.textContent || '').includes('Зайцев') && !!document.querySelector('#presence .pr-who.editing') && !!document.querySelector('#presence [data-act="msg-direct"][data-id="demo-u3"]')`));
        await shot('457-03-presence');
        await act('discard'); await wait(300);
        await js(`window.api.serverCall = window.__srvCall; window.AppBridge.state.remote = null;`);
      });

      await step('reactions under a comment and a chat message', async () => {
        await js(`window.api.addComment('demo-t8', 'Проверьте, пожалуйста')`); await wait(500);
        await act('open-task', { id: 'demo-t8' }); await wait(700);
        await click('.dtab[data-id="talk"]'); await wait(500);
        await click('#talk-box .msg-item:last-child .rx-add'); await wait(200);
        await click('#talk-box .msg-item:last-child .rx-opt[data-kind="ok"]'); await wait(700);
        const c = data().tasks['demo-t8'].comments.at(-1);
        check('👍 under the comment saved', (c.reactions?.ok || []).includes('u-gip'), JSON.stringify(c.reactions));
        check('the chip shows 1 and is mine', await js(`(document.querySelector('#talk-box .msg-item:last-child .rx.on')?.textContent || '').includes('1')`));
        await shot('457-04-reaction');
        await click('#talk-box .msg-item:last-child .rx.on'); await wait(700);
        check('pressed again — taken back', !(data().tasks['demo-t8'].comments.at(-1).reactions?.ok || []).length);
        await act('discard'); await wait(300);
        await act('msg-project', { id: 'demo-p2' }); await wait(900);
        const cid = await js(`window.AppBridge.state.chats ? [...window.AppBridge.state.chats.values()].find(c => c.kind === 'project' && c.projectId === 'demo-p2')?.id : ''`);
        await js(`window.api.chatSend(${JSON.stringify(cid || '')}, 'Новые ТУ пришли', 'demo-p2', [])`); await wait(900);
        await js(`document.querySelector('.chat-msg:last-of-type .rx-add, .chat-msg:last-child .rx-add').click()`); await wait(200);
        await js(`[...document.querySelectorAll('.chat-msg')].at(-1).querySelector('.rx-opt[data-kind="seen"]').click()`); await wait(800);
        const m = Object.values(data().chats).find(c => c.kind === 'project' && c.projectId === 'demo-p2').messages.at(-1);
        check('👀 under the chat message saved', (m.reactions?.seen || []).includes('u-gip'), JSON.stringify(m.reactions));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
