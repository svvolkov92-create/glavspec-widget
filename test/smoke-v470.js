'use strict';
// 4.70 walkthrough: «Настройки» — the menu in groups, search with counts and marks (dims, not hides; Enter, Esc), «Подключения и здоровье», the narrow window.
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
      win.setSize(1400, 950); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(1200);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      const q = v => js(`(() => { const i = document.querySelector('#set-q'); i.focus(); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      const key = k => js(`document.querySelector('#set-q').dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true }))`);
      const openSec = () => js(`[...document.querySelectorAll('.set-sec')].find(s => !s.hidden)?.dataset.secId`);

      await step('4.70: the menu in groups', async () => {
        await act('settings'); await wait(800);
        const g = await js(`[...document.querySelectorAll('#set-nav .set-g')].map(x => x.textContent)`);
        check('groups «Для вас», «Для всей команды», «Система»', ['Для вас', 'Для всей команды', 'Система'].every(x => g.includes(x)), g.join('|'));
        const items = await js(`[...document.querySelectorAll('#set-nav .set-cat')].map(b => b.dataset.v)`);
        check('«Подключения и здоровье», «Данные и копии», «О программе» — the last', items.indexOf('conn') >= 0 && items.indexOf('conn') === items.indexOf('data') - 1 && items.indexOf('data') === items.indexOf('about') - 1 /* 4.83: pages */, items.join(','));
        check('a page shows its scope', /только у вас/.test(await txt('.set-sec:not([hidden]) h3')));
        await shot('v470-01-menu');
      });

      await step('«Подключения и здоровье»', async () => {
        await act('set-cat', { v: 'health' }); await wait(900);
        const cards = await js(`[...document.querySelectorAll('.set-sec[data-sec-id="health"] .hl-card')].map(c => c.dataset.hl)`);
        check('cards: data here, this Пульт, copies of the base, the cabinet', ['local', 'app', 'bak'].every(x => cards.includes(x)), cards.join(','));
        check('the scope is «система»', /система/.test(await txt('.set-sec[data-sec-id="health"] h3')));
        const bak = await txt('.hl-card[data-hl="bak"]');
        check('copies: the auto copy is off — said so, with a button to turn it on', /выключена/.test(bak) && await js(`!!document.querySelector('.hl-card[data-hl="bak"] [data-act="autobackup"]')`), bak.slice(0, 120));
        check('the worst light shows in the menu', await js(`!!document.querySelector('#set-nav .set-cat[data-v="conn"] .lt-lamp.tone-warn')`));
        await click('.set-sec[data-sec-id="health"] [data-act="health-check"]'); await wait(800);
        check('«Проверить всё» — checked', /проверено/.test(await txt('.hl-sum')));
        await shot('v470-02-health');
      });

      await step('search: counts, dims, marks', async () => {
        await act('set-cat', { v: 'tabs' }); await wait(300);
        await q('масштаб'); await wait(300);
        check('the page without hits gives way to the first with them', (await openSec()) === 'view', await openSec());
        const n = await js(`[...document.querySelectorAll('#set-nav .set-cat')].map(b => [b.dataset.v, b.classList.contains('off'), b.querySelector('.set-n')?.textContent || ''])`);
        check('every section stays in the menu, the rest dimmed', n.length >= 6 && n.filter(x => !x[1]).length >= 1 && n.find(x => x[0] === 'look')[2] !== '' && n.find(x => x[0] === 'people')[1], JSON.stringify(n));
        check('the words are marked and the row lit', await js(`document.querySelectorAll('.set-sec[data-sec-id="view"] mark.set-mark').length >= 1 && !!document.querySelector('.set-sec[data-sec-id="view"] .set-hit')`));
        check('the found bar', /Здесь: \d/.test(await txt('.set-sec:not([hidden]) .set-found')));
        await q('крупнее'); await wait(300);
        check('«крупнее» → the scale (a word people use), its row marked', (await openSec()) === 'view' && /«крупнее» — это масштаб/.test(await txt('.set-found')) && /масштаб/i.test(await txt('.set-sec[data-sec-id="view"] .set-hit')), await txt('.set-found'));
        await shot('v470-03-search');
        await q('копии'); await wait(300);
        check('«копии» → «Данные и копии» (4.82)', (await openSec()) === 'data', await openSec());
        await act('set-cat', { v: 'roles' }); await wait(300);
        check('a dimmed section still opens on a click', (await openSec()) === 'roles' && /Здесь не нашлось|Здесь/.test(await txt('.set-found')));
        await key('Enter'); await wait(300);
        check('Enter opens the first section with hits', (await openSec()) === 'data', await openSec());
        await key('Escape'); await wait(300);
        check('Esc clears the search, the window stays', (await js(`document.querySelector('#set-q').value`)) === '' && await js(`!!document.querySelector('.settings-modal')`) && !(await js(`!!document.querySelector('mark.set-mark')`)));
        await q('абракадабра'); await wait(300);
        check('nothing found — said under the search', /Ничего не нашлось/.test(await txt('#set-qh')) && (await js(`document.querySelectorAll('#set-nav .set-cat:not(.off)').length`)) === 0);
        await q(''); await wait(200);
      });

      await step('↓ from the search, ↑↓ in the menu', async () => {
        await act('set-cat', { v: 'view' }); await wait(200);
        await key('ArrowDown'); await wait(150);
        check('↓ goes to the menu', await js(`document.activeElement?.classList.contains('set-cat')`));
        await js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))`); await wait(250);
        check('↓ in the menu opens the next page', (await openSec()) === 'ov' && await js(`document.activeElement?.dataset.v === 'team'`), await openSec()); // 4.83: «Работа команды» starts with the overview panels
      });

      await step('a narrow window: the list, then the page', async () => {
        await js(`document.querySelector('.settings-modal [data-m="close"]').click()`); await wait(200);
        win.setSize(400, 860); await wait(700);
        await act('settings'); await wait(700);
        check('the list of sections first', await visible('#set-nav') && !(await visible('#set-body')));
        await js(`document.querySelector('#set-nav .set-cat[data-v="conn"]').click()`); await wait(400);
        check('a section opens as a page with «← Все разделы»', await visible('#set-body') && !(await visible('#set-nav')) && await visible('.set-sec:not([hidden]) .set-back'));
        check('no page overflow', await js(`document.documentElement.scrollWidth <= window.innerWidth + 1`));
        await shot('v470-04-phone-health');
        await js(`document.querySelector('.set-sec:not([hidden]) .set-back').click()`); await wait(300);
        check('back to the list', await visible('#set-nav') && !(await visible('#set-body')));
        await js(`document.querySelector('.settings-modal [data-m="close"]').click()`); await wait(200);
        win.setSize(1400, 950); await wait(400);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
