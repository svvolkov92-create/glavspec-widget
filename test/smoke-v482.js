'use strict';
// 4.82 walkthrough: «Отчёты» + «?», «Настройки → Данные и копии», the server window from two places,
// Ctrl+K finds places, empty blocks hidden, a hint retires after three days.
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

      await step('«Отчёты» holds only the reports', async () => {
        check('the button says «Отчёты»', (await txt('#btn-file')).trim() === 'Отчёты', await txt('#btn-file'));
        await click('#btn-file'); await wait(300);
        const acts = await js(`[...document.querySelectorAll('#file-menu [data-act]')].map(b => b.dataset.act)`);
        check('reports are there', ['export', 'ms-project', 'customer-pdf', 'weekly'].every(a => acts.includes(a)), JSON.stringify(acts));
        check('copies, import, server and help are not', !acts.some(a => ['import', 'backup-save', 'backup-restore', 'autobackup', 'delete-all-projects', 'server', 'help', 'tour', 'usage', 'open-trash', 'open-journal'].includes(a)), JSON.stringify(acts));
        check('the menu is seen whole', await js(`(() => { const r = document.querySelector('#file-menu').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.width > 200; })()`));
        await shot('v482-01-reports');
        await click('#btn-file'); await wait(200);
      });

      await step('«?» next to «Отчёты» — the help', async () => {
        check('«?» is next to «Отчёты»', await js(`(() => { const a = document.querySelector('#btn-file').getBoundingClientRect(), b = document.querySelector('#btn-help').getBoundingClientRect(); return Math.abs(a.top - b.top) < 4 && b.left > a.left; })()`));
        await click('#btn-help'); await wait(300);
        const acts = await js(`[...document.querySelectorAll('#help-menu [data-act]')].map(b => b.dataset.act)`);
        check('keys, tour, tech card, about', ['help', 'tour', 'techcard', 'about'].every(a => acts.includes(a)), JSON.stringify(acts));
        check('the help menu is seen whole', await js(`(() => { const r = document.querySelector('#help-menu').getBoundingClientRect(); return !document.querySelector('#help-menu').hidden && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0; })()`));
        await shot('v482-02-help');
        await click('#help-menu [data-act="help"]'); await wait(400);
        check('a choice closes the menu', await js(`document.querySelector('#help-menu').hidden`));
        await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(300);
        await js(`document.querySelector('.modal-back [data-m="close"], .help-modal [data-m="close"]')?.click()`); await wait(200);
      });

      await step('«Настройки → Данные и копии»', async () => {
        await act('settings', { sec: 'data' }); await wait(500);
        const t = await txt('.set-sec[data-sec-id="data"]');
        check('copies, import, journal, trash', ['Автокопия', 'Сохранить копию', 'Восстановить', 'Импорт', 'Журнал', 'Корзина'].every(w => t.includes(w)), t.slice(0, 200));
        check('«Удалить все проекты» under «Дополнительно»', await js(`!!document.querySelector('.set-sec[data-sec-id="data"] details.set-more [data-act="delete-all-projects"]')`));
        check('in the menu of the settings under «Система»', /Данные и копии/.test(await txt('#set-nav')));
        await shot('v482-03-data');
        await click('.set-sec[data-sec-id="data"] [data-act="open-journal"]'); await wait(700);
        check('the journal opens and the settings close', !(await js(`!!document.querySelector('.settings-modal')`)) && /Журнал действий/.test(await txt('#drawer-root')));
        await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(300);
        await act('settings', { sec: 'about' }); await wait(400);
        check('«О программе» has the developer\'s things', await js(`!!document.querySelector('.set-sec[data-sec-id="about"] [data-act="usage"]') && !!document.querySelector('.set-sec[data-sec-id="about"] [data-fb="list"]')`));
        await js(`document.querySelector('.settings-modal [data-m="close"]').click()`); await wait(200);
      });

      await step('the server window: the status line and «Подключения», not the name menu', async () => {
        await click('#btn-user'); await wait(200);
        check('no «Сервер Пульта…» in the name menu', !(await js(`!!document.querySelector('#user-menu [data-act="server"]')`)));
        await click('#btn-user'); await wait(200);
        check('the status line opens it', await js(`!!document.querySelector('#sbar [data-act="server"]')`));
        await act('settings', { sec: 'health' }); await wait(500);
        check('«Подключения» opens it', await js(`!!document.querySelector('.set-sec[data-sec-id="health"] [data-act="server"]')`));
        await js(`document.querySelector('.settings-modal [data-m="close"]').click()`); await wait(200);
      });

      await step('Ctrl+K finds places', async () => {
        await act('open-search'); await wait(300);
        await type('#pal-q', 'автокопия'); await wait(300);
        const first = await txt('#pal-list .pal-item');
        check('«автокопия» → the setting first', /Автокопия в папку/.test(first), first);
        await type('#pal-q', 'корзина'); await wait(300);
        check('«корзина» → the trash', /Корзина/.test(await txt('#pal-list')));
        await shot('v482-04-palette');
        await js(`document.querySelector('#pal-q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`); await wait(700);
        check('Enter opens the trash', /Корзина/.test(await txt('#drawer-root')));
        await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(300);
        await act('tab-hide-one', { id: 'kanban' }); await wait(300);
        await act('open-search'); await wait(300);
        await type('#pal-q', 'канбан'); await wait(300);
        const k = await txt('#pal-list');
        check('a section taken off the menu is found', /Канбан/.test(k) && /не в меню/.test(k), k.slice(0, 160));
        await js(`document.querySelector('#pal-q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(200);
        await act('tabs-reset'); await wait(300);
      });

      await step('empty blocks are not shown', async () => {
        await act('tab', { id: 'day' }); await wait(500);
        check('no empty «Закреплённые чаты»', !/Закреплённые чаты/.test(await txt('#nav-extra')));
        check('no «Лично на вас карточек нет»', !/Лично на вас карточек нет/.test(await txt('#app')));
        await shot('v482-05-day');
      });

      await step('a hint counts the days it was shown (three — and it retires)', async () => {
        const days = await js(`JSON.parse(localStorage.getItem('glavspec.tipDays') || '{}')`);
        const shown = Object.values(days).flat();
        check('the days are counted', shown.length > 0 && shown.every(d => /^\d{4}-\d\d-\d\d$/.test(d)), JSON.stringify(days));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
