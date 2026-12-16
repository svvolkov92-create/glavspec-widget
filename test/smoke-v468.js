'use strict';
// 4.68 walkthrough: «Сводка» — «Пульс» with the change over a week, «Лента» on three shelves with buttons, «Проекты» as traffic lights, sets, the text for a meeting.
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
      win.setSize(1500, 950); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(1200);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      await act('tab', { id: 'overview' }); await wait(800);
      const a = await js(`(() => { const t = [...window.AppBridge.state.tasks.values()].filter(x => !x.deletedAt); const today = window.AppBridge.state.today; return { late: t.filter(x => ['not_started', 'in_progress', 'revision', 'paused'].includes(x.status) && x.finish && x.finish < today).length, review: t.filter(x => x.status === 'review').length }; })()`);

      await step('4.68: the blocks — «Пульс», «Лента», «Выполнение», «Аналитика», «Проекты»', async () => {
        const keys = await js(`[...document.querySelectorAll('.ov-grid .ov-blk')].map(b => b.dataset.ovKey)`);
        check('the new set of blocks, no old panels', ['pulse', 'feed', 'projects'].every(k => keys.includes(k)) && !(await js(`!!document.querySelector('[data-ov="overdue"], [data-ov="soon"], .cab-inbox')`)), keys.join(','));
        const tiles = await js(`[...document.querySelectorAll('.pl-tile')].map(b => b.querySelector('.pl-k').textContent + '=' + b.querySelector('.pl-n').textContent)`);
        check('eight figures', tiles.length === 8 && tiles.some(t => t.startsWith('Сорвано=')), JSON.stringify(tiles));
        check('three of them with the week\'s change and a chart', await js(`document.querySelectorAll('.pl-tile .spark').length`) === 3 && /за неделю/.test(await txt('.pl-tile')));
        await shot('468-01-overview');
      });

      await step('4.68: «Лента» — three shelves, a card once, the button by it', async () => {
        const shelves = await js(`[...document.querySelectorAll('.fd-sh b')].map(b => b.textContent)`);
        check('the shelves', shelves[0] === 'Решить сегодня' && shelves.includes('На этой неделе'), JSON.stringify(shelves));
        const ids = await js(`[...document.querySelectorAll('.fd-row .att-item')].map(x => x.dataset.id)`);
        const money = await js(`document.querySelectorAll('.fd-row.fd-pay, .fd-row.fd-noact').length`);
        check('a card once (money apart)', new Set(ids).size >= ids.length - money, `${ids.length} / ${new Set(ids).size}`);
        check('who is responsible, as before', await js(`!!document.querySelector('.fd-row .att-item .who-o')`));
        check('late ones have «Новый срок» and «Написать»', await js(`!!document.querySelector('.fd-overdue [data-lcfin]') && !!document.querySelector('.fd-overdue [data-act="lc-chat"]')`));
        check('«осталось разобрать»', /осталось разобрать: \d+/.test(await txt('.fd .panel-h')));
        await click('.pl-tile[data-v="review"]'); await wait(300);
        const kinds = await js(`[...new Set([...document.querySelectorAll('.fd-row')].map(r => [...r.classList].find(c => c.startsWith('fd-') && c !== 'fd-row')))]`);
        check('a figure filters the feed', kinds.join() === 'fd-review' && await visible('.fd-only'), JSON.stringify(kinds));
        const rev = await js(`document.querySelector('.fd-review [data-act="lc-accept"]')?.dataset.id || ''`);
        if (rev) { await click(`.fd-review [data-act="lc-accept"][data-id="${rev}"]`); await wait(800); check('«Принять» from the feed', data().tasks[rev].status === 'done'); }
        else check('a card on review in the demo', a.review === 0);
        await click('.fd-only [data-act="fd-only"]'); await wait(300);
        const pid = await js(`document.querySelector('#fd-proj option:nth-child(2)').value`);
        await js(`(() => { const s = document.querySelector('#fd-proj'); s.value = ${JSON.stringify(pid)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await wait(300);
        check('the project filter', await js(`[...document.querySelectorAll('.fd-row .att-item')].every(x => window.AppBridge.state.tasks.get(x.dataset.id)?.projectId === ${JSON.stringify(pid)})`));
        await js(`(() => { const s = document.querySelector('#fd-proj'); s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await wait(300);
        await click('[data-act="fold"][data-key="o:fd-today"]'); await wait(400);
        check('a shelf folds', await js(`document.querySelector('.fd-shelf').classList.contains('folded')`));
        await click('[data-act="fold"][data-key="o:fd-today"]'); await wait(300);
        await shot('468-02-feed');
      });

      await step('4.68: «Что в ленте» in the settings; sets', async () => {
        await click('.fd [data-act="settings"]'); await wait(300);
        check('feed kinds in «Панели»', await js(`document.querySelectorAll('.settings-modal [data-act="fd-kind"]').length`) >= 12 && await js(`!!document.querySelector('.settings-modal #quiet-days')`));
        await js(`(() => { const c = document.querySelector('.settings-modal [data-act="fd-kind"][data-id="overdue"]'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); })()`); await wait(300);
        await js(`document.querySelector('.settings-modal [data-m="close"]').click()`); await wait(300);
        check('a kind switched off leaves the feed', !(await js(`!!document.querySelector('.fd-overdue')`)) && /скрыто 1/.test(await txt('.fd .panel-h')));
        const set = v => js(`(() => { const s = document.querySelector('#ov-set'); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        await set('s-cust'); await wait(400);
        const keys = await js(`[...document.querySelectorAll('.ov-grid .ov-blk')].map(b => b.dataset.ovKey)`);
        check('«Перед звонком заказчику»: the feed and the projects only', keys.join() === 'feed,projects' || keys.join() === 'projects,feed', keys.join());
        check('… and the set is named in the list', await js(`document.querySelector('#ov-set').value`) === 's-cust');
        await set('s-all'); await wait(400);
        check('«Всё» brings everything back', await js(`document.querySelectorAll('.ov-grid .ov-blk').length`) >= 4 && await js(`!!document.querySelector('.fd-overdue')`) === (a.late > 0));
      });

      await step('4.68: «Проекты» — a light, fact and plan, the next milestone, the main problem', async () => {
        const rows = await js(`[...document.querySelectorAll('.lt-row')].map(r => ({ light: [...r.querySelector('.lt-lamp').classList].find(c => c.startsWith('tone-')), t: r.textContent.replace(/\\s+/g, ' ').trim().slice(0, 140) }))`);
        check('a row per project with a light', rows.length >= 2 && rows.every(r => r.light), JSON.stringify(rows));
        check('worse first', ['tone-bad', 'tone-warn', 'tone-ok'].indexOf(rows[0].light) <= ['tone-bad', 'tone-warn', 'tone-ok'].indexOf(rows.at(-1).light));
        check('stage and goal, as the old table', await js(`document.querySelectorAll('.lt-row .goal').length`) >= 1 && await js(`document.querySelectorAll('.lt-row .stage, .lt-row .lt-sub .hint').length`) >= 2);
        await click('.lt-row'); await wait(500);
        check('a row opens the project', await js(`!!document.querySelector('.pt-tabs, .pt-head, [data-act="pt-tab"]')`));
        await act('tab', { id: 'overview' }); await wait(500);
        await js(`document.querySelector('.lights').scrollIntoView()`); await wait(200);
        await shot('468-03-projects');
      });

      await step('4.68: «Скопировать для планёрки»', async () => {
        await js(`window.__copied = ''; const w = navigator.clipboard.writeText.bind(navigator.clipboard); navigator.clipboard.writeText = t => { window.__copied = t; return w(t).catch(() => {}); };`);
        await click('[data-act="ov-copy-brief"]'); await wait(500);
        const t = await js(`window.__copied || ''`);
        check('the projects and the shelves in words', /ПРОЕКТЫ/.test(t) && /РЕШИТЬ СЕГОДНЯ|НА ЭТОЙ НЕДЕЛЕ/.test(t) && /принято \d+ %/.test(t), t.slice(0, 300));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
