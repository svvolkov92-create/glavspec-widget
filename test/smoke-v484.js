'use strict';
// 4.84 walkthrough: the card — a head of five, «Основное · Обсуждение · Ещё», the rare fields under «Ещё поля»;
// the project — «Действия» 4 + «Ещё», the tab «Заказчик» in four blocks, «Для заказчика» in four groups.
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
    const click = sel => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('no ${sel.replace(/'/g, '')}'); el.click(); })()`);
    const shot = async name => fs.writeFileSync(path.join(outDir, name + '.png'), (await win.webContents.capturePage()).toPNG());
    const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.message); } };
    const act = (a, extra = {}) => js(`(() => { const b = document.createElement('button'); b.dataset.act = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(extra)}); document.body.append(b); b.click(); b.remove(); })()`);
    const txt = sel => js(`document.querySelector(${JSON.stringify(sel)})?.textContent || ''`);
    const visible = sel => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return !!el && !!el.offsetParent; })()`);
    try {
      win.setSize(1300, 860); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(900);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      const tid = await js(`[...window.AppBridge.state.tasks.values()].find(t => t.kind !== 'assign' && t.status === 'in_progress')?.id`);

      await step('the card: a head of five', async () => {
        await act('open-task', { id: tid }); await wait(700);
        const keys = await js(`[...document.querySelectorAll('.stamp .st-k')].map(x => x.textContent.trim())`);
        check('Проект · Раздел · Исполнитель · Финиш · Статус', JSON.stringify(keys) === JSON.stringify(['Проект', 'Раздел', 'Исполнитель', 'Финиш', 'Статус']), keys.join(' · '));
        check('one row', await js(`(() => { const c = [...document.querySelectorAll('.stamp .st-c')].map(x => x.getBoundingClientRect().top); return Math.max(...c) - Math.min(...c) < 2; })()`));
        await shot('v484-01-card');
      });

      await step('the card: three tabs, «Ещё» holds the rest', async () => {
        const tabs = await js(`[...document.querySelectorAll('.dtabs .dtab')].map(b => b.textContent.replace(/\\d+|₽|↻/g, '').trim())`);
        check('Основное · Обсуждение · Ещё', JSON.stringify(tabs) === JSON.stringify(['Основное', 'Обсуждение', 'Ещё']), tabs.join(' · '));
        await click('.dtabs [data-act="dtab-more"]'); await wait(300);
        const subs = await js(`[...document.querySelectorAll('.dsubs .dsub')].map(b => b.dataset.id)`);
        check('inside: dates, hours, payment, journal', ['time', 'hours', 'money', 'log'].every(x => subs.includes(x)), subs.join(','));
        check('«Ещё» lit, the dates shown', await js(`document.querySelector('.dtabs [data-top="more"]').getAttribute('aria-selected') === 'true' && !document.querySelector('.dpanel[data-panel="time"]').hidden`));
        await click('.dsubs [data-id="money"]'); await wait(300);
        check('the payment opens, still under «Ещё»', await js(`!document.querySelector('.dpanel[data-panel="money"]').hidden && document.querySelector('.dtabs [data-top="more"]').getAttribute('aria-selected') === 'true'`));
        await shot('v484-02-more');
        await click('.dtabs [data-id="main"]'); await wait(300);
        check('back to «Основное» — the row under the tabs hides', await js(`document.querySelector('.dsubs').hidden && !document.querySelector('.dpanel[data-panel="main"]').hidden`));
        check('readiness and budget under «Ещё поля»', await js(`!!document.querySelector('details.more-fields #t-ready') && !!document.querySelector('details.more-fields #t-budget')`));
        await js(`document.querySelector('[data-act="discard"]').click()`); await wait(300);
      });

      await step('the project: «Действия» 4 + «Ещё»', async () => {
        const pid = await js(`window.AppBridge.state.tasks.get(${JSON.stringify(tid)}).projectId`);
        await act('project-page', { id: pid }); await wait(700);
        await click('.pt-acts [data-act="pt-menu"]'); await wait(300);
        const top = await js(`[...document.querySelectorAll('.pt-menu > [data-act]')].map(b => b.dataset.act)`);
        check('four in sight', top.length === 4 && ['assign-board', 'project-timeline', 'ask-customer', 'open-project'].every(a => top.includes(a)), top.join(','));
        check('the rest under «Ещё»', await js(`!!document.querySelector('.pt-menu details.pt-more [data-act="project-links"]') && !!document.querySelector('.pt-menu details.pt-more [data-act="project-brief"]')`));
        await js(`document.querySelector('.pt-menu details.pt-more').open = true`); await wait(200);
        await shot('v484-03-actions');
        await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(200);
        check('«Чат проекта» stays in the head', await js(`!!document.querySelector('.pt-top [data-act="msg-project"]')`));
      });

      await step('the project: the tab «Заказчик»', async () => {
        await click('.pt-tab[data-v="cust"]'); await wait(400);
        const h = await js(`[...document.querySelectorAll('.pt-pane[data-pane="cust"] .panel-h h3')].map(x => x.textContent.trim())`);
        check('Доступ · Этапы и запросы · Документы и договор · Что показывать', JSON.stringify(h) === JSON.stringify(['Доступ', 'Этапы и запросы', 'Документы и договор', 'Что показывать']), h.join(' · '));
        await shot('v484-04-cust-tab');
        await click('.pt-pane[data-pane="cust"] [data-act="pt-cust"][data-v="flow"]'); await wait(800);
        const nav = await js(`[...document.querySelectorAll('.cust-nav .btn')].map(b => b.textContent.replace(/\\d+/g, '').trim())`);
        check('«Для заказчика» in four groups', JSON.stringify(nav) === JSON.stringify(['Доступ', 'Этапы и запросы', 'Документы и договор', 'Что показывать']), nav.join(' · '));
        const shown = await js(`[...document.querySelectorAll('.dpanel[data-panel="cust"] .sub[data-cs]')].filter(x => x.offsetParent).map(x => x.dataset.cs)`);
        check('«Этапы и запросы» shows the stages, requests, source data and meetings', ['plan', 'req', 'ird', 'meet'].every(x => shown.includes(x)) && !shown.includes('docs'), [...new Set(shown)].join(','));
        await shot('v484-05-cust-flow');
        await click('.cust-nav [data-v="show"]'); await wait(300);
        const shown2 = await js(`[...document.querySelectorAll('.dpanel[data-panel="cust"] .sub[data-cs]')].filter(x => x.offsetParent).map(x => x.dataset.cs)`);
        check('«Что показывать» — the passport and the switches', shown2.includes('pass') && shown2.includes('show'), [...new Set(shown2)].join(','));
        await js(`document.querySelector('[data-act="discard"]')?.click()`); await wait(300);
      });

      await step('«Ждём от заказчика» opens the requests', async () => {
        const pid = await js(`window.AppBridge.state.tasks.get(${JSON.stringify(tid)}).projectId`);
        await act('goto-req', { id: pid }); await wait(800);
        check('the group «Этапы и запросы» is open', await js(`document.querySelector('.dpanel[data-panel="cust"]')?.dataset.cs === 'flow'`));
        await js(`document.querySelector('[data-act="discard"]')?.click()`); await wait(300);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
