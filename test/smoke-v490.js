'use strict';
// 4.90 walkthrough: the search in «Сообщения» finds people — a colleague with no conversation yet opens a personal
// chat at once (in the list of chats and in the search across all messages); a colleague with a chat is not repeated.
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
    const type = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.focus(); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    try {
      win.setSize(1500, 950); await wait(900);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(800);
      const me = await js('window.AppBridge.state.me.id');
      const dm = uid => 'd_' + [me, uid].sort().join('_');
      // Someone with no personal chat yet, and someone with one.
      const people = Object.entries(data().users).filter(([id, u]) => id !== me && !u.deletedAt).map(([id, u]) => ({ id, name: u.name }));
      const fresh = people.find(u => !data().chats[dm(u.id)]), talked = people.find(u => data().chats[dm(u.id)]);
      const word = u => u.name.replace(/^Пример:\s*/, '').split(/\s+/)[0];
      await click('#tabs [data-act="msg-full"]'); await wait(500);

      await step('the list search finds a person with no chat', async () => {
        check('the field says it finds people', /человека/.test(await js(`document.getElementById('mc-q').placeholder`)));
        await type('#mc-q', word(fresh).slice(0, 5)); await wait(400);
        check('«Люди» with the person and «написать»', await js(`[...document.querySelectorAll('.mc-list .mc-person')].some(b => b.dataset.id === ${JSON.stringify(fresh.id)} && /написать/.test(b.textContent)) && /Люди · /.test(document.querySelector('.mc-list .mc-sep')?.textContent || '')`), fresh.name);
        await shot('490-01-people');
        await click(`.mc-list .mc-person[data-id="${fresh.id}"]`); await wait(900);
        check('a personal chat is made and opened', !!data().chats[dm(fresh.id)] && (await js(`document.querySelector('.mc-chat .mc-ht b')?.textContent || ''`)) === fresh.name && await js(`!!document.getElementById('msg-text')`), await js(`document.querySelector('.mc-chat .mc-ht b')?.textContent`));
        await shot('490-02-chat');
      });

      await step('a person with a chat is not repeated in «Люди»', async () => {
        if (!talked) return check('(the demo has a personal chat)', false);
        await type('#mc-q', word(talked)); await wait(400);
        check('the chat is in the list, no second line in «Люди»', await js(`!document.querySelector('.mc-list .mc-person[data-id=${JSON.stringify(talked.id)}]') && [...document.querySelectorAll('.mc-list .mc-item')].some(b => b.dataset.id === ${JSON.stringify(dm(talked.id))})`));
        await click('[data-act="mc-q-clear"]'); await wait(300);
        check('cleared — no «Люди»', await js(`!document.querySelector('.mc-list .mc-person')`));
      });

      await step('the search across all messages finds people too', async () => {
        const other = people.find(u => u.id !== fresh.id && !data().chats[dm(u.id)]) || fresh;
        await click('[data-act="msg-rail"][data-v="search"]'); await wait(400);
        await type('#ms-q', word(other)); await wait(400);
        check('«Люди» first, with the person', await js(`/Люди · /.test(document.querySelector('.ms-res .ib-g')?.textContent || '') && !!document.querySelector('.ms-res .ms-person[data-id=${JSON.stringify(other.id)}]')`), other.name);
        await shot('490-03-search');
        await click(`.ms-res .ms-person[data-id="${other.id}"]`); await wait(900);
        check('…and opens the personal chat', !!data().chats[dm(other.id)] && (await js(`document.querySelector('.mc-chat .mc-ht b')?.textContent || ''`)) === other.name);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
