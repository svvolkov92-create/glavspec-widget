'use strict';
// 4.30 walkthrough (usability): a button the role has no right for is grey with the reason; «✎» edits a table cell;
// «⋯» opens the card's menu; «Найти настройку…»; card blocks fold; «Ждут ответа»; «Сводка» blocks hide and move.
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
    const act = (a, extra = {}) => js(`(() => { const b = document.createElement('button'); b.dataset.act = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(extra)}); document.body.append(b); b.click(); b.remove(); })()`);
    const shot = async name => fs.writeFileSync(path.join(outDir, name + '.png'), (await win.webContents.capturePage()).toPNG());
    const data = () => require('./read-base.js')(dataDir);
    const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.message); } };
    const tab = id => js(`(() => { const b = document.createElement('button'); b.dataset.act = 'tab'; b.dataset.id = '${id}'; document.body.append(b); b.click(); b.remove(); })()`); // 4.83: also a section off the role's menu
    try {
      win.setSize(1500, 950); await wait(900);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(800);

      await step('«✎» and «⋯» in the table', async () => {
        await tab('tasks'); await wait(400);
        const tid = await js(`document.querySelector('tbody tr.row')?.dataset.id`);
        check('editable cells carry «✎», rows carry «⋯»', await js(`!!document.querySelector('tbody tr.row td[data-edit] .ced') && !!document.querySelector('tbody tr.row .card-more')`));
        await js(`document.querySelector('tbody tr.row[data-id="${tid}"] td[data-edit="finish"] .ced').click()`); await wait(300);
        check('one click on «✎» edits the cell, the card does not open', await js(`!!document.querySelector('tbody tr.row[data-id="${tid}"] td[data-edit="finish"] .cell-edit input[type=date]') && !document.querySelector('.drawer.open, #drawer:not([hidden]) .drawer-h')`));
        await shot('430-01-cell-edit');
        await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(300);
        await js(`document.querySelector('tbody tr.row[data-id="${tid}"] .card-more').click()`); await wait(300);
        check('«⋯» opens the card\'s menu', await js(`!!document.querySelector('#card-menu [data-act="open-task"]')`));
        await shot('430-02-card-more');
        await js(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`); await wait(150);
        await tab('kanban'); await wait(400);
        check('«⋯» on a Kanban card', await js(`!!document.querySelector('.kb-card .card-more')`));
      });

      await step('settings: «Найти настройку…»', async () => {
        await act('settings'); await wait(500);
        await js(`(() => { const i = document.querySelector('#set-q'); i.value = 'прозрачн'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(300);
        const nav = await js(`[...document.querySelectorAll('#set-nav .set-cat:not(.off)')].map(b => b.dataset.v)`);
        check('the sections with the words lit, the first is open', nav.length >= 1 && nav.length < 5 && nav.includes('look') && /* 4.83: pages */ await js(`!document.querySelector('.set-sec[data-sec-id="view"]').hidden`), nav.join(', '));
        await shot('430-03-settings-search');
        await js(`(() => { const i = document.querySelector('#set-q'); i.value = 'абракадабра'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(200);
        check('nothing found — said so', /Ничего не нашлось/.test(await js(`document.querySelector('#set-qh').textContent`)));
        await js(`document.querySelector('.settings-modal [data-m="close"]').click()`); await wait(200);
      });

      await step('card blocks fold', async () => {
        const tid = await js(`[...window.AppBridge.state.tasks.values()].find(t => !t.deletedAt).id`);
        await act('open-task', { id: tid }); await wait(600);
        await js(`document.querySelector('.dtab[data-id="time"], .dtab:nth-child(2)')?.click()`); await wait(300);
        const h = await js(`document.querySelector('.drawer .sub > h3.sub-fold')?.textContent || ''`);
        check('a block title folds it', !!h, h);
        await js(`document.querySelector('.drawer .sub > h3.sub-fold').click()`); await wait(200);
        check('folded and remembered', await js(`document.querySelector('.drawer .sub > h3.sub-fold').parentElement.classList.contains('folded') && JSON.parse(localStorage.getItem('glavspec.cardFold') || '[]').length === 1`));
        await click('.drawer [data-act="card-fold-all"]'); await wait(200);
        check('«Свернуть блоки» folds all', await js(`[...document.querySelectorAll('.drawer .sub > h3')].every(h => h.parentElement.classList.contains('folded'))`));
        await shot('430-04-card-folds');
        await click('.drawer [data-act="card-fold-all"]'); await wait(200);
        await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`); await wait(300);
      });

      await step('«Ждут ответа» in the messages', async () => {
        await js(`window.api.chatSeedDemo?.()`); await wait(500);
        await js(`document.querySelector('[data-act="msg-open"]')?.click()`); await wait(400);
        const tabs = await js(`[...document.querySelectorAll('.mc-tab')].map(b => b.dataset.v)`);
        check('the tab is there, second', tabs[1] === 'wait', tabs.join(','));
        await js(`document.querySelector('.mc-tab[data-v="wait"]').click()`); await wait(300);
        check('it lists something or says all is answered', await js(`!!document.querySelector('.mc-list .mc-item') || /Все ответы даны/.test(document.querySelector('.mc-list')?.textContent || '')`));
        await shot('430-05-wait');
        await js(`document.querySelector('#msg-root [data-act="msg-close"]')?.click()`); await wait(300);
      });

      await step('«Сводка»: hide and move blocks on the page', async () => {
        await tab('overview'); await wait(500);
        const keys = await js(`[...document.querySelectorAll('.ov-blk')].map(b => b.dataset.ovKey)`);
        check('all blocks in one list, «Проекты» among them', keys.includes('projects') && keys.includes('progress') && keys.length >= 4, keys.join(','));
        await js(`document.querySelector('.ov-blk[data-ov-key="projects"] [data-act="ov-hide"]').click()`); await wait(400);
        check('«✕» hides a block', await js(`!document.querySelector('.ov-blk[data-ov-key="projects"]') && /показать все/.test(document.querySelector('.ov-hidden')?.textContent || '')`));
        // Drag the last block above the first with the pointer.
        const moved = await js(`(async () => {
          const blks = [...document.querySelectorAll('.ov-blk')], first = blks[0], last = blks.at(-1), key = last.dataset.ovKey;
          // 4.36: the block follows the pointer's way (the grip shows on hover): the last block's corner → the first one's.
          const g = last.querySelector('.ov-grip'), lr = last.getBoundingClientRect(), fr = first.getBoundingClientRect();
          const ev = (t, x, y) => (t === 'pointerdown' ? g : document).dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1 }));
          ev('pointerdown', lr.left + 20, lr.top + 2); ev('pointermove', lr.left + 40, lr.top - 20); ev('pointermove', fr.left + 20, fr.top + 2); ev('pointerup', fr.left + 20, fr.top + 2);
          await new Promise(r => setTimeout(r, 400));
          return { key, firstNow: document.querySelector('.ov-blk')?.dataset.ovKey };
        })()`);
        check('«⠿» drags a block to another place', moved.firstNow === moved.key, JSON.stringify(moved));
        await shot('430-06-overview');
        await js(`document.querySelector('[data-act="ov-show-all"]').click()`); await wait(300);
      });

      await step('a right the role does not have — grey, with the reason', async () => {
        await act('settings', { sec: 'roles' }); await wait(500);
        await click('[data-act="role-perm"][data-id="chief"][data-key="createTasks"]'); await wait(600);
        await js(`document.querySelector('.settings-modal [data-m="close"]').click()`); await wait(200);
        const chief = Object.entries(data().users).find(([, u]) => u.role === 'chief' && !u.deletedAt)[0];
        await js(`window.api.switchUser(${JSON.stringify(chief)})`); await wait(900);
        await js(`document.querySelector('#create-btn, [data-act="create-menu"]')?.click()`); await wait(300);
        const b = await js(`(() => { const el = document.querySelector('[data-act="new-task"]'); return el ? { grey: el.classList.contains('no-right'), why: el.title } : null; })()`);
        check('«Карточка» in «Создать» is grey with the reason', b?.grey && /Нет права «Создаёт карточки»/.test(b.why), JSON.stringify(b));
        await shot('430-07-no-right');
        await js(`document.querySelector('[data-act="new-task"]').click()`); await wait(300);
        check('a click tells the reason, no card form opens', /Нет права/.test(await js(`document.querySelector('.toast, #toast')?.textContent || ''`)) && await js(`!document.querySelector('#dform')`));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
