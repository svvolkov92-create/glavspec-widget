'use strict';
// 4.75 walkthrough: joining by pasting the invitation whole (address, code and a login from the surname), the workshop's address by default, a «pult://join/…» link opening «Подключиться», the first-run offer.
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
      const INV = 'Белова Нина Андреевна, приглашение в Пульт «Тандема».\nОткройте ссылку: https://pult.1-2-3-4.sslip.io/join/K7M2P9QX\n— на компьютере нажмите «Открыть в Пульте»\nОстанется придумать пароль. Действует до 21.12.26.\nадрес: https://pult.1-2-3-4.sslip.io\nкод приглашения: K7M2P9QX';

      await step('4.75: an empty Пульт offers to join the team', async () => {
        check('«Вас пригласили в команду?» with «Подключиться к серверу»', await js(`!!document.querySelector('.empty-srv [data-act="server"]')`));
        await shot('v475-01-empty');
      });

      await step('paste the invitation whole', async () => {
        await click('.empty-srv [data-act="server"]'); await wait(700);
        check('the window opens on the invitation field', await js(`document.activeElement?.id === 'sv-inv-in'`));
        await js(`(() => { const t = document.querySelector('#sv-inv-in'); t.value = ${JSON.stringify(INV)}; t.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(200);
        const v = await js(`({ url: document.querySelector('#sv-url').value, code: document.querySelector('#sv-code').value, ph: document.querySelector('#sv-login').placeholder, note: document.querySelector('#sv-parsed').textContent })`);
        check('the address and the code are taken from it', v.url === 'https://pult.1-2-3-4.sslip.io' && v.code === 'K7M2P9QX', JSON.stringify(v));
        check('a login from the surname is offered', /belova/.test(v.ph), v.ph);
        check('what was found is said', /pult\.1-2-3-4\.sslip\.io/.test(v.note) && /K7M2P9QX/.test(v.note), v.note);
        await js(`(() => { const t = document.querySelector('#sv-inv-in'); t.value = 'https://pult.9-9-9-9.sslip.io/join/ABCD2345'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(150);
        check('a bare link works too, without the surname login', !/belova/.test(await js(`document.querySelector('#sv-login').placeholder`)) && (await js(`document.querySelector('#sv-url').value`)) === 'https://pult.9-9-9-9.sslip.io' && (await js(`document.querySelector('#sv-code').value`)) === 'ABCD2345');
        await shot('v475-02-invite');
        await js(`document.querySelector('.srv-modal [data-sv="close"]').click()`); await wait(200);
      });

      await step('the workshop address by default', async () => {
        await js(`window.PULT_HOME_SERVER = 'pult.tandem.example'`);
        await act('server'); await wait(700);
        check('«Подключиться» already has it', (await js(`document.querySelector('#sv-url').value`)) === 'pult.tandem.example' && /сервер мастерской/.test(await txt('#sv-parsed')));
        await js(`document.querySelector('.srv-modal [data-sv="close"]').click()`); await wait(200);
        await js(`window.PULT_HOME_SERVER = ''`);
      });

      await step('a pult://join link opens «Подключиться» filled in', async () => {
        await js(`window.__emit('deep:link', 'pult://join/ZX9Q2W3E?server=' + encodeURIComponent('https://pult.5-5-5-5.sslip.io'))`); await wait(800);
        const v = await js(`({ url: document.querySelector('#sv-url')?.value, code: document.querySelector('#sv-code')?.value, focus: document.activeElement?.id })`);
        check('address and code in place, the password next', v.url === 'https://pult.5-5-5-5.sslip.io' && v.code === 'ZX9Q2W3E' && v.focus === 'sv-pass', JSON.stringify(v));
        await js(`document.querySelector('.srv-modal [data-sv="close"]').click()`); await wait(200);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
