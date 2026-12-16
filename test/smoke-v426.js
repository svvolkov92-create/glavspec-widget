'use strict';
// 4.26 walkthrough: «Настройки → Права» — the table «роли × права». The GIP (no director yet) makes a «Зам ГИПа» on
// the GIP base without people and money, gives it to a person, switches to him: the title, no budget, no «Люди» editing.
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
    try {
      win.setSize(1500, 950); await wait(900);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(800);

      await step('the table in the settings', async () => {
        await js(`(() => { const b = document.createElement('button'); b.dataset.act = 'settings'; b.dataset.sec = 'roles'; document.body.append(b); b.click(); b.remove(); })()`); await wait(500);
        const t = await js(`document.querySelector('.set-sec[data-sec-id="roles"]')?.innerText || ''`);
        check('«Права»: roles in columns, rights in rows', /Директор/i.test(t) && /ГИП/i.test(t) && /Главспец/i.test(t) && /Специалист/i.test(t) && /Создаёт карточки/i.test(t) && /Люди и входы/i.test(t), t.slice(0, 200));
        const gipUsers = await js(`document.querySelector('[data-act="role-perm"][data-id="gip"][data-key="users"]').checked`);
        const chiefUsers = await js(`!document.querySelector('[data-act="role-perm"][data-id="chief"][data-key="users"]')`);
        check('defaults: GIP manages people, a chief cannot have it', gipUsers && chiefUsers);
        await shot('426-01-table');
      });

      await step('a new role «Зам ГИПа»', async () => {
        await click('[data-act="role-new"]'); await wait(300);
        await js(`document.querySelector('#rn-name').value = 'Зам ГИПа'; document.querySelector('#rn-base').value = 'gip'; document.querySelector('#rn-name').closest('form').requestSubmit()`); await wait(900);
        const r = Object.entries(data().roles || {}).find(([, x]) => x.label === 'Зам ГИПа');
        check('saved with the GIP’s rights', !!r && r[1].base === 'gip' && r[1].perms.users === true, JSON.stringify(r));
        for (const key of ['users', 'money', 'customerMoney', 'deleteTasks']) { await click(`[data-act="role-perm"][data-id="${r[0]}"][data-key="${key}"]`); await wait(500); }
        const p = data().roles[r[0]].perms;
        check('rights turned off by ticks', p.users === false && p.money === false && p.customerMoney === false && p.deleteTasks === false && p.createTasks === true, JSON.stringify(p));
        await shot('426-02-zam');
        await js(`document.querySelector('.settings-modal [data-act="close-settings"], .settings-modal [data-m="close"], .settings-modal .x')?.click()`); await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`); await wait(300);
      });

      await step('the role given to a person', async () => {
        const zamId = Object.entries(data().roles).find(([, x]) => x.label === 'Зам ГИПа')[0];
        await js(`window.api.write([{ type: 'set', col: 'users', id: 'u-zam', data: { name: 'Петров П.П.', role: 'gip', directions: [], createdAt: new Date().toISOString() } }], {})`); await wait(500);
        await js(`document.querySelector('[data-act="tab"][data-id="people"]').click()`); await wait(400);
        await js(`(() => { const b = document.createElement('button'); b.dataset.act = 'open-user'; b.dataset.id = 'u-zam'; document.body.append(b); b.click(); b.remove(); })()`); await wait(500);
        const has = await js(`[...document.querySelectorAll('#u-role option')].some(o => o.value === 'r:${zamId}')`);
        check('«Свои роли» in the role list', has);
        await js(`(() => { const s = document.querySelector('#u-role'); s.value = 'r:${zamId}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await wait(200);
        check('the hint about the base', /Видит как ГИП/.test(await js(`document.querySelector('#u-role-custom')?.textContent || ''`)));
        await js(`document.querySelector('#dform').requestSubmit()`); await wait(800);
        const u = data().users['u-zam'];
        check('the person: base «gip», roleId', u.role === 'gip' && u.roleId === zamId, JSON.stringify({ role: u.role, roleId: u.roleId }));
        await shot('426-03-user');
      });

      await step('as the «Зам ГИПа»', async () => {
        await js(`window.api.switchUser('u-zam')`); await wait(900);
        const title = await js(`document.querySelector('#app-title')?.textContent || ''`);
        check('the title says the role', title === 'Пульт · Зам ГИПа', title);
        const money = await js(`window.AppBridge ? [...window.AppBridge.state.tasks.values()].some(t => t.budget !== undefined) : null`);
        check('no money in his cards', money === false, String(money));
        const r = await js(`window.api.write([{ type: 'set', col: 'users', id: 'u-x', data: { name: 'X', role: 'specialist', createdAt: '2026-11-29' } }], {})`);
        check('cannot add people', r.ok === false, r.message);
        const tid = await js(`[...window.AppBridge.state.tasks.keys()][0]`);
        const d = await js(`window.api.write([{ type: 'update', col: 'tasks', id: ${JSON.stringify(tid)}, data: { deletedAt: new Date().toISOString() } }], {})`);
        const del = await js(`window.api.write([{ type: 'delete', col: 'tasks', id: ${JSON.stringify(tid)} }], {})`);
        check('cannot delete a card, nor put it in the trash', del.ok === false && d.ok === false, del.message + ' | trash: ' + JSON.stringify(d));
        check('no «Права» in his settings', !(await js(`(() => { const b = document.createElement('button'); b.dataset.act = 'settings'; b.dataset.sec = 'roles'; document.body.append(b); b.click(); b.remove(); return !!document.querySelector('.set-sec[data-sec-id="roles"]'); })()`)));
        await shot('426-04-as-zam');
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
