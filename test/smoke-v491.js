'use strict';
// 4.91 walkthrough: the message field «вариант 2» — 🎤 while empty and ➤ with text; ✓ opens the list of tasks (search,
// ↑ ↓ Enter), the task stands above the field, ✕ takes it off, «#» in the text opens the same list and gives way to the
// task; the message carries the task as a card that opens it; a task alone is sent too; the lists show «✓ АР».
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
    const click = sel => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('no ' + ${JSON.stringify(sel)}); el.click(); })()`);
    const shot = async name => fs.writeFileSync(path.join(outDir, name + '.png'), (await win.webContents.capturePage()).toPNG());
    const data = () => require('./read-base.js')(dataDir);
    const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.message); } };
    const type = v => js(`(() => { const el = document.getElementById('msg-text'); el.focus(); el.value = ${JSON.stringify(v)}; el.setSelectionRange(el.value.length, el.value.length); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const key = k => js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true }))`);
    const vis = sel => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; const s = getComputedStyle(el); return s.opacity !== '0' && s.display !== 'none' && s.pointerEvents !== 'none'; })()`);
    try {
      win.setSize(1500, 950); await wait(900);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(800);
      const pid = 'demo-p2', cid = 'p_' + pid;
      const msgs = () => (data().chats[cid]?.messages || []);
      const ptask = Object.entries(data().tasks).find(([, t]) => t.projectId === pid && !t.deletedAt && t.kind !== 'assign' && (t.title || '').length > 2);
      await click('#tabs [data-act="msg-full"]'); await wait(500);
      await click(`.mp-left [data-act="msg-proj"][data-id="${cid}"]`); await wait(400);
      await click(`.mh [data-id="${cid}"]`); await wait(400);

      await step('the field: one rounded field, 🎤 while empty, ➤ with text', async () => {
        check('@, ✓ and 📎 inside the field, a big round button', await js(`!!document.querySelector('.cx-field [data-act="cx-at"]') && !!document.querySelector('.cx-field [data-act="cx-task"]') && !!document.querySelector('.cx-field .mc-clip') && !!document.querySelector('.cx-go')`));
        check('a short placeholder, the keys in the tooltip', await js(`document.getElementById('msg-text').placeholder === 'Сообщение' && /# — задача/.test(document.getElementById('msg-text').title)`));
        check('empty — 🎤 shown, ➤ hidden', await vis('.cx-mic') && !(await vis('.cx-send')));
        await type('Привет'); await wait(250);
        check('text — ➤ shown, 🎤 hidden', await vis('.cx-send') && !(await vis('.cx-mic')));
        await type(''); await wait(250);
        await shot('491-01-field');
      });

      await step('✓ — the list of tasks, search, Enter attaches', async () => {
        await click('[data-act="cx-task"]'); await wait(300);
        check('the list opens over the field with «Этот проект / Мои / Все»', await js(`!document.getElementById('cx-pick').hidden && [...document.querySelectorAll('.cx-tabs button')].map(b => b.textContent).join('|') === 'Этот проект|Мои|Все' && document.querySelectorAll('.cx-list .cx-tk').length > 0`));
        check('the search field is in focus', await js(`document.activeElement?.id === 'cx-q'`));
        const word = ptask[1].title.split(/\s+/)[0];
        await js(`(() => { const i = document.getElementById('cx-q'); i.value = ${JSON.stringify(word)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(250);
        check('the search finds the task', await js(`[...document.querySelectorAll('.cx-list .cx-tk')].some(b => b.dataset.id === ${JSON.stringify(ptask[0])})`), word);
        await shot('491-02-pick');
        const first = await js(`document.querySelector('.cx-list .cx-tk.cur')?.dataset.id`);
        await key('Enter'); await wait(300);
        check('Enter — the task stands above the field, the list closes', await js(`!!document.querySelector('#cx-att .cx-tk[data-id=${JSON.stringify(first)}]') && document.getElementById('cx-pick').hidden`));
        check('a task alone turns 🎤 into ➤', await vis('.cx-send'));
        await click(`#cx-att [data-act="cx-unattach"]`); await wait(250);
        check('✕ takes it off', await js(`!document.querySelector('#cx-att .cx-tk') && document.getElementById('cx-att').hidden`));
      });

      await step('«#» in the text — the same list; the task replaces «#слово»', async () => {
        const word = ptask[1].title.split(/\s+/)[0].slice(0, 4);
        await type(`Посмотри #${word}`); await wait(300);
        check('the list opens at «#»', await js(`!document.getElementById('cx-pick').hidden && !document.getElementById('cx-q')`));
        await key('Enter'); await wait(300);
        const v = await js(`document.getElementById('msg-text').value`);
        check('«#…» gave way to the task', v.trim() === 'Посмотри' && await js(`document.querySelectorAll('#cx-att .cx-tk').length === 1`), JSON.stringify(v));
        await shot('491-03-attached');
      });

      await step('sent: the text and the task as a card', async () => {
        const before = msgs().length, tid = await js(`document.querySelector('#cx-att .cx-tk').dataset.id`);
        await click('.cx-send'); await wait(1000);
        const m = msgs().at(-1);
        check('the message carries the task', msgs().length === before + 1 && m.text === `Посмотри\n[[task:${tid}]]`, JSON.stringify(m?.text));
        check('the field and the tasks above it are empty again', await js(`!document.getElementById('msg-text').value && document.getElementById('cx-att').hidden`));
        check('the reader sees a card with the section, the status and the term', await js(`(() => { const c = [...document.querySelectorAll('.mc-msgs .msg-card.cx-tk')].at(-1); return !!c && c.dataset.id === ${JSON.stringify(tid)} && !!c.querySelector('.cx-mk') && !!c.querySelector('.chip'); })()`));
        check('the list shows «✓ …», not the token', await js(`![...document.querySelectorAll('.mc-prev')].some(x => /\\[\\[task:/.test(x.textContent))`));
        await shot('491-04-sent');
        await js(`[...document.querySelectorAll('.mc-msgs .msg-card.cx-tk')].at(-1).click()`); await wait(500);
        check('a click opens the task', await js(`window.AppBridge.state.drawer?.kind === 'task' && window.AppBridge.state.drawer.id === ${JSON.stringify(tid)}`));
        await js(`document.querySelector('#dform [data-act="discard"]')?.click()`); await wait(300);
      });

      await step('a task alone is sent too', async () => {
        await click('[data-act="cx-task"]'); await wait(300);
        await key('Enter'); await wait(300);
        const before = msgs().length;
        await click('.cx-send'); await wait(900);
        check('one message with only the task', msgs().length === before + 1 && /^\[\[task:[\w-]+\]\]$/.test(msgs().at(-1).text), msgs().at(-1)?.text);
      });

      await step('the customer chat has no ✓ and no 🎤', async () => {
        await js(`(() => { const b = document.createElement('button'); b.dataset.act = 'msg-chat'; b.dataset.id = 't:' + ${JSON.stringify(ptask[0])}; document.body.append(b); b.click(); b.remove(); })()`); await wait(500);
        check('a task discussion: ✓ yes, 🎤 no, ➤ dimmed while empty', await js(`!!document.querySelector('[data-act="cx-task"]') && !document.querySelector('.cx-mic') && getComputedStyle(document.querySelector('.cx-send')).opacity < 0.6`));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
