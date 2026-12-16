'use strict';
// 4.83 walkthrough: the menu by role (GIP 7, chief 6, specialist 6 with the Gantt), «Карточки» — Список · Канбан · Гант,
// «Мой стол» → «Мой день» (＋ Добавить блок), «Требует внимания» opens «Мой день», settings in 7 pages, «Подсказки» off.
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
    const txt = sel => js(`document.querySelector(${JSON.stringify(sel)})?.textContent || ''`);
    const menu = () => js(`[...document.querySelectorAll('#tabs .tab .lbl')].map(x => x.textContent.trim())`);
    const as = async id => { await js(`window.api.switchUser(${JSON.stringify(id)})`); await wait(1500); await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200); };
    try {
      win.setSize(1300, 860); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(900);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      const ids = await js(`(() => { const us = [...window.AppBridge.state.users.values()].filter(u => !u.deletedAt); return { chief: us.find(u => u.role === 'chief')?.id, spec: us.find(u => u.role === 'specialist')?.id }; })()`);

      await step('the GIP: 7 items', async () => {
        const m = await menu();
        check('Мой день · Проекты · Карточки · Люди · Сводка · Контрагенты · Сообщения', JSON.stringify(m) === JSON.stringify(['Мой день', 'Проекты', 'Карточки', 'Люди', 'Сводка', 'Контрагенты', 'Сообщения']), m.join(' · '));
        await shot('v483-01-gip-menu');
      });

      await step('«Карточки»: Список · Канбан · Гант', async () => {
        await act('tab', { id: 'tasks' }); await wait(500);
        check('the switch on top', /Список[\s\S]*Канбан[\s\S]*Гант/.test(await txt('.cv-bar')));
        await click('.cv-bar [data-id="kanban"]'); await wait(600);
        check('the Kanban opens, «Карточки» stays lit', await js(`window.AppBridge.state.tab === 'kanban' && document.querySelector('#tabs .tab[data-id="tasks"]').getAttribute('aria-selected') === 'true'`));
        await shot('v483-02-kanban');
        await click('.cv-bar [data-id="gantt"]'); await wait(800);
        check('the Gantt opens', await js(`window.AppBridge.state.tab === 'gantt' && !!document.querySelector('.cv-bar .btn.on[data-id="gantt"]')`));
        await shot('v483-03-gantt');
      });

      await step('«Мой день»: ＋ Добавить блок (the blocks of «Мой стол»)', async () => {
        await act('tab', { id: 'day' }); await wait(500);
        check('the button is there', await js(`!!document.querySelector('.day-h [data-act="day-add"]')`));
        await click('.day-h [data-act="day-add"]'); await wait(300);
        const items = await js(`[...document.querySelectorAll('.day-add .menu button')].map(b => b.textContent.trim())`);
        check('it offers «Пульс», «Лента», «Сообщения»', ['Пульс', 'Лента', 'Сообщения'].every(x => items.includes(x)), items.join(','));
        await shot('v483-04-day-add');
        await click('.day-add .menu [data-id="pulse"]'); await wait(500);
        check('«Пульс» is on the day', await js(`!!document.querySelector('.day-grid .ov-blk[data-ov-key="pulse"]')`));
        await shot('v483-05-day-pulse');
      });

      await step('«Требует внимания» opens «Мой день»', async () => {
        await act('tab', { id: 'projects' }); await wait(300);
        await click('#att-wrap .att-btn'); await wait(400);
        check('→ «Мой день»', await js(`window.AppBridge.state.tab === 'day'`));
      });

      await step('settings: 7 pages', async () => {
        await act('settings'); await wait(500);
        const pages = await js(`[...document.querySelectorAll('#set-nav .set-cat')].map(b => b.textContent.trim())`);
        check('Вид и меню · Работа команды · Люди и права · … · О программе', pages[0] === 'Вид и меню' && pages.at(-1) === 'О программе' && pages.length <= 7 && pages.includes('Подключения') && pages.includes('Данные и копии'), pages.join(' | '));
        const look = await js(`[...document.querySelectorAll('.set-sec:not([hidden])')].map(x => x.dataset.secId)`);
        check('«Вид и меню» holds the look, the menu, the columns, the hints', ['view', 'tabs', 'tips'].every(x => look.includes(x)), look.join(','));
        check('the rare under «Дополнительно»', await js(`!!document.querySelector('.set-sec[data-sec-id="view"] details.set-more [data-act="set-anim"]')`));
        await shot('v483-06-settings');
        await js(`(() => { const i = document.querySelector('#set-q'); i.value = 'анимации'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(400);
        check('search opens «Дополнительно» with the hit', await js(`!!document.querySelector('.set-sec[data-sec-id="view"] details.set-more[open]')`));
        await js(`(() => { const i = document.querySelector('#set-q'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(300);
        await click('.set-sec[data-sec-id="tips"] [data-act="set-hints"]'); await wait(400);
        check('«Подсказки» off → no plates, no lines under the fields', await js(`document.documentElement.classList.contains('no-hints')`));
        await click('.set-sec[data-sec-id="tips"] [data-act="set-hints"]'); await wait(300);
        await act('settings', { sec: 'ai' }); await wait(400);
        check('an old section id opens its page', await js(`[...document.querySelectorAll('.set-sec:not([hidden])')].some(x => x.dataset.secId === 'health')`));
        await js(`document.querySelector('.settings-modal [data-m="close"]').click()`); await wait(200);
      });

      await step('the chief: 6 items', async () => {
        if (!ids.chief) return check('the chief', true, 'no chief in the demo');
        await as(ids.chief);
        const m = await menu();
        // «Контрагенты» — only with the right to see customers or the budget (this demo chief has it)
        check('Мой день · Проекты · Карточки · Люди · Сводка · (Контрагенты) · Сообщения', JSON.stringify(m.filter(x => x !== 'Контрагенты')) === JSON.stringify(['Мой день', 'Проекты', 'Карточки', 'Люди', 'Сводка', 'Сообщения']), m.join(' · '));
      });

      await step('the specialist: 6 items, the Gantt in the menu', async () => {
        await as(ids.spec);
        const m = await menu();
        check('Мой день · Проекты · Мои карточки · Диаграмма Ганта · Люди · Сообщения', JSON.stringify(m) === JSON.stringify(['Мой день', 'Проекты', 'Мои карточки', 'Диаграмма Ганта', 'Люди', 'Сообщения']), m.join(' · '));
        await shot('v483-07-spec-menu');
        await act('tab', { id: 'gantt' }); await wait(600);
        check('his Gantt lights its own item', await js(`document.querySelector('#tabs .tab[data-id="gantt"]').getAttribute('aria-selected') === 'true' && document.querySelector('#tabs .tab[data-id="tasks"]').getAttribute('aria-selected') === 'false'`));
      });

      await step('«Настроить меню»: an item put back stays; «Как для роли» resets', async () => {
        await act('settings', { sec: 'tabs' }); await wait(400);
        await click('.set-sec[data-sec-id="tabs"] [data-act="tab-hide"][data-id="kanban"]'); await wait(400);
        check('the Kanban is back in the menu', (await menu()).includes('Канбан'));
        await click('.set-sec[data-sec-id="tabs"] [data-act="tabs-reset"]'); await wait(400);
        check('«Как для роли» — off again', !(await menu()).includes('Канбан'));
        await js(`document.querySelector('.settings-modal [data-m="close"]').click()`); await wait(200);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
