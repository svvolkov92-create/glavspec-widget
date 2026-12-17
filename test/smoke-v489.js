'use strict';
// 4.89 walkthrough: voice messages in a chat — 🎤 records (a fake microphone), «Отправить» sends at once, the bubble
// plays with its wave and speed, ✕ / Esc / leaving the chat throw the recording away, too short is not sent,
// a failed send keeps the recording to try again, a refused microphone says how to allow it.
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
    const toasts = () => js(`[...document.querySelectorAll('#toasts .toast, .toast')].map(t => t.textContent).join(' | ')`);
    try {
      win.setSize(1500, 950); await wait(900);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(800);
      const pid = 'demo-p2', cid = 'p_' + pid;
      const msgs = () => (data().chats[cid]?.messages || []);
      await click('#tabs [data-act="msg-full"]'); await wait(500);
      await click(`.mp-left [data-act="msg-proj"][data-id="${cid}"]`); await wait(400);
      await click(`.mh [data-id="${cid}"]`); await wait(400);

      await step('🎤 records; the bar shows the time and the level', async () => {
        check('🎤 in the field of a chat', await js(`!!document.querySelector('.mc-compose [data-act="vr-start"]')`));
        await click('[data-act="vr-start"]'); await wait(1900);
        check('the recording bar instead of the field', await js(`!!document.getElementById('vr-bar') && !document.getElementById('msg-text')`));
        check('the time goes', await js(`document.getElementById('vr-time').textContent`).then(t => /^0:0[12]$/.test(t)), await js(`document.getElementById('vr-time')?.textContent`));
        check('the level is drawn', await js(`document.querySelectorAll('#vr-wave i').length >= 10`));
        await shot('489-01-recording');
      });

      await step('«Отправить» — a voice message in the chat', async () => {
        const before = msgs().length;
        await click('#vr-bar [data-act="vr-send"]'); await wait(1500);
        const m = msgs().at(-1), f = m?.files?.[0];
        check('one message with the recording', msgs().length === before + 1 && !!f && /^Голосовое .+\.webm$/.test(f.name), JSON.stringify(f));
        check('its length and wave are kept', f && f.dur >= 1.5 && f.dur <= 3 && Array.isArray(f.wave) && f.wave.length === 40 && Math.max(...f.wave) === 15, JSON.stringify({ dur: f?.dur, n: f?.wave?.length }));
        check('the file is kept beside the chat', f && fs.existsSync(path.join(dataDir, 'attachments', 'chats', cid, f.id)));
        check('the field is back, the microphone let go', await js(`!!document.getElementById('msg-text') && !document.getElementById('vr-bar')`));
        check('a voice bubble, not a file card', await js(`!!document.querySelector('.mc-msgs .vm .vm-play') && document.querySelectorAll('.mc-msgs .vm-wave i').length === 40 && !/webm/i.test([...document.querySelectorAll('.mc-msgs .mf-file')].map(x => x.textContent).join(''))`));
        check('its length is shown', await js(`document.querySelector('.mc-msgs .vm:last-of-type .vm-time')?.textContent || [...document.querySelectorAll('.mc-msgs .vm-time')].at(-1).textContent`).then(t => /^0:0[12]$/.test(t)));
        check('the list says «🎤 Голосовое»', await js(`[...document.querySelectorAll('.mc-prev')].some(x => /🎤 Голосовое 0:0[12]/.test(x.textContent))`));
        await shot('489-02-sent');
      });

      await step('the bubble plays: ❚❚, the wave fills, 1,5×', async () => {
        await js(`[...document.querySelectorAll('.mc-msgs .vm-play')].at(-1).click()`); await wait(900);
        check('it plays', await js(`!!document.querySelector('.mc-msgs .vm.play') && [...document.querySelectorAll('.mc-msgs .vm-play')].at(-1).textContent === '❚❚'`));
        check('the wave fills as it plays', await js(`document.querySelectorAll('.mc-msgs .vm.play .vm-wave i.on').length > 0`));
        await shot('489-03-playing');
        await js(`[...document.querySelectorAll('.mc-msgs .vm-play')].at(-1).click()`); await wait(200);
        check('a second click pauses', await js(`!document.querySelector('.mc-msgs .vm.play')`));
        await click('.mc-msgs .vm-rate'); await wait(100);
        check('speed 1,5× (remembered)', await js(`document.querySelector('.mc-msgs .vm-rate').textContent === '1,5×' && localStorage.getItem('glavspec.voiceRate') === '1.5'`));
        await click('.mc-msgs .vm-rate'); await click('.mc-msgs .vm-rate');
      });

      await step('✕, Esc and leaving the chat throw the recording away; too short is not sent', async () => {
        const before = msgs().length;
        await click('[data-act="vr-start"]'); await wait(1200); await click('#vr-bar [data-act="vr-cancel"]'); await wait(500);
        check('✕ — nothing sent, the field is back', msgs().length === before && await js(`!!document.getElementById('msg-text')`));
        await click('[data-act="vr-start"]'); await wait(1200);
        await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(500);
        check('Esc — nothing sent, the messenger stays open', msgs().length === before && await js(`!!document.getElementById('msg-text') && !document.getElementById('vr-bar')`));
        await click('[data-act="vr-start"]'); await wait(300); await click('#vr-bar [data-act="vr-send"]'); await wait(600);
        check('too short — not sent, said why', msgs().length === before && /коротко/.test(await toasts()), await toasts());
        await click('[data-act="vr-start"]'); await wait(800);
        await js(`(() => { const b = document.createElement('button'); b.dataset.act = 'msg-chat'; b.dataset.id = 'new'; document.body.append(b); b.click(); b.remove(); })()`); await wait(500);
        check('another conversation — the recording is cancelled', msgs().length === before && /отменена/.test(await toasts()), await toasts());
        await click(`.mp-left [data-act="msg-proj"][data-id="${cid}"]`).catch(() => {}); await wait(300);
        await click(`.mh [data-id="${cid}"]`).catch(() => {}); await wait(400);
      });

      await step('a failed send keeps the recording; «Отправить ещё раз»', async () => {
        const before = msgs().length;
        await js(`window.__ab = window.api.attachBytes; window.api.attachBytes = async () => ({ ok: false, message: 'нет связи с сервером' })`);
        await click('[data-act="vr-start"]'); await wait(1300); await click('#vr-bar [data-act="vr-send"]'); await wait(800);
        check('not sent, the recording waits with the reason', msgs().length === before && await js(`/нет связи с сервером/.test(document.querySelector('.vr-pend.err')?.textContent || '')`));
        await shot('489-04-failed');
        await js(`window.api.attachBytes = window.__ab`);
        await click('.vr-pend [data-act="vr-retry"]'); await wait(1300);
        check('sent on the second try', msgs().length === before + 1 && !!msgs().at(-1).files?.[0]?.dur && await js(`!document.querySelector('.vr-pend')`));
      });

      await step('a refused microphone — says where to allow it', async () => {
        await js(`window.__gum = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))`);
        await click('[data-act="vr-start"]'); await wait(400);
        check('the reason and the place in Windows', /Конфиденциальность.+Микрофон/.test(await toasts()) && await js(`!document.getElementById('vr-bar')`), await toasts());
        await js(`navigator.mediaDevices.getUserMedia = window.__gum`);
      });

      await step('no 🎤 in a card\'s discussion (files go to the card there)', async () => {
        const tid = Object.entries(data().tasks).find(([, t]) => t.projectId === pid && !t.deletedAt && t.kind !== 'assign')[0];
        await js(`(() => { const b = document.createElement('button'); b.dataset.act = 'msg-chat'; b.dataset.id = 't:${tid}'; document.body.append(b); b.click(); b.remove(); })()`); await wait(500);
        check('the card\'s discussion has 📎 and no 🎤', await js(`!!document.getElementById('msg-text') && !document.querySelector('[data-act="vr-start"]')`));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
