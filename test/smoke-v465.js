'use strict';
// 4.65 walkthrough: the project page — a short head, «Действия», five figures, tabs, «Разделы» as a tree, a wall, a matrix, the brief.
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
      await act('project-page', { id: 'demo-p2' }); await wait(700);

      await step('4.65: a short head — chat, Gantt, Kanban, «Действия ▾»; five figures; tabs', async () => {
        const btns = await js(`[...document.querySelectorAll('.pt-top > .btn, .pt-top > button')].filter(b => b.offsetParent).length`);
        check('only a few buttons in the head', btns <= 6, String(btns));
        check('«Канбан проекта» beside «Гант проекта»', await visible('.pt-top [data-act="project-kanban"]') && await visible('.pt-top [data-act="project-gantt"]'));
        check('five figures', await js(`document.querySelectorAll('.pt-strip .pt-sk').length`) === 5);
        check('tabs', await js(`document.querySelectorAll('.pt-tabs .pt-tab').length`) >= 7);
        check('«Обзор» first: the stages and «Что мешает»', await visible('.pt-pane[data-pane="over"] .pt-road') && await visible('.pt-pane[data-pane="over"] .pt-probs'));
        await shot('465-01-over');
      });

      await step('4.65: «Действия ▾» holds the rest', async () => {
        await click('[data-act="pt-menu"]'); await wait(200);
        const items = await js(`[...document.querySelectorAll('.pt-menu:not([hidden]) [data-act]')].map(b => b.dataset.act)`);
        check('the actions are there', ['project-timeline', 'assign-board', 'techcard', 'ask-customer', 'project-brief', 'open-project', 'project-links'].every(a => items.includes(a)), JSON.stringify(items));
        await shot('465-02-menu');
        await js(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`); await wait(100);
        check('a click beside closes it', !(await js(`!!document.querySelector('.pt-menu:not([hidden])')`)));
      });

      await step('4.65: the figures open where to deal with it', async () => {
        await click('.pt-strip [data-v="late"]'); await wait(500);
        check('«Сорвано сроков» → «Разделы», only the overdue', await visible('.pt-pane[data-pane="sec"]') && /только сорванные/.test(await txt('.pt-pane[data-pane="sec"]')));
        await click('[data-act="pt-filter"][data-v=""]'); await wait(300);
        check('the filter goes away', !/только сорванные/.test(await txt('.pt-pane[data-pane="sec"]')));
      });

      await step('4.65: «Разделы» — the tree, «Стена», «Матрица»', async () => {
        check('the tree as before', await js(`!!document.querySelector('.pt-pane[data-pane="sec"] .pt-stage:not([hidden]) .pt-block tr.pt-task, .pt-pane[data-pane="sec"] .pt-stage:not([hidden]) .pt-block tr.row')`));
        await click('[data-act="pt-view"][data-v="wall"]'); await wait(400);
        check('«Стена»: a tile with a ring per section', await js(`document.querySelectorAll('.pt-wall .pw-tile svg.pw-ring').length`) >= 1);
        await shot('465-03-wall');
        await click('[data-act="pt-view"][data-v="matrix"]'); await wait(400);
        check('«Матрица»: the steps of each section', await js(`document.querySelectorAll('.pt-matrix tbody tr').length`) >= 1 && /Проверка главспеца/.test(await txt('.pt-matrix thead')));
        await shot('465-04-matrix');
        await click('[data-act="pt-view"][data-v="table"]'); await wait(300);
        check('the view is remembered', await js(`JSON.parse(localStorage.getItem('glavspec.ptSec') || '{}').view === 'table'`));
      });

      await step('4.65: the other tabs and the remembered tab', async () => {
        for (const k of ['ird', 'asg', 'let', 'people']) { await click(`.pt-tab[data-v="${k}"]`); await wait(200); check(`«${k}» shows its pane`, await visible(`.pt-pane[data-pane="${k}"]`) && !(await visible('.pt-pane[data-pane="over"]'))); }
        await shot('465-05-people');
        await act('project-back'); await wait(300); await act('project-page', { id: 'demo-p2' }); await wait(500);
        check('the project opens on the tab it was left on', await visible('.pt-pane[data-pane="people"]'));
        await click('.pt-tab[data-v="over"]'); await wait(200);
      });

      await step('4.65: «Справка по объекту» and «Канбан проекта»', async () => {
        await click('[data-act="pt-menu"]'); await click('.pt-menu [data-act="project-brief"]'); await wait(400);
        check('the brief: object, stages, risks, milestones', /Справка по объекту/.test(await txt('.brief-modal')) && /Главные риски/.test(await txt('.brief-modal')) && /Ближайшие вехи/.test(await txt('.brief-modal')));
        await shot('465-06-brief');
        await js(`document.querySelector('.brief-modal [data-m="close"]').click()`); await wait(200);
        await click('.pt-top [data-act="project-kanban"]'); await wait(600);
        check('the Kanban filtered to the project', (await js(`window.AppBridge.state.tab`)) === 'kanban' /* 4.83: «Карточки» lit */ && (await js(`document.getElementById('kb-project')?.value`)) === 'demo-p2');
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
