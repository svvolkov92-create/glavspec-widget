'use strict';
// 4.56 walkthrough: short «Основное», absence on the finish, load in the executor list, executor in the table, «Назад», numbers as links, «Запуск мастерской».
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
    try {
      win.setSize(1400, 900); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(800);
      const day = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
      const key = (k, extra = {}) => js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true, ...${JSON.stringify(extra)} }))`);

      await step('«Запуск мастерской» in «Мой день»', async () => {
        await act('tab', { id: 'day' }); await wait(900);
        check('the card is there, the server step first', await js(`(document.querySelector('.panel.launch .launch-list li')?.textContent || '').includes('База на сервере')`));
        await shot('456-01-launch');
        await click('[data-act="launch-hide"]'); await wait(400);
        check('«Скрыть» removes it', await js(`!document.querySelector('.panel.launch')`));
        await act('launch-show'); await wait(400);
        check('and it can come back', await js(`!!document.querySelector('.panel.launch')`));
      });

      await step('the card: short «Основное»', async () => {
        await act('open-task', { id: 'demo-t8' }); await wait(800);
        const r = await js(`(() => { const d = document.querySelector('#dform details.more-fields'); const who = document.querySelector('#dform .who-box'); return { closed: !!d && !d.open, inside: !!d?.querySelector('#t-project') && !!d?.querySelector('#t-title'), whoFirst: !!who && who.compareDocumentPosition(d) === Node.DOCUMENT_POSITION_FOLLOWING, note: !document.querySelector('#t-note').closest('details') }; })()`);
        check('project, sections, folder under closed «Ещё поля»; the note in sight', r.closed && r.inside && r.whoFirst && r.note, JSON.stringify(r));
        await shot('456-02-card-main');
        await act('discard'); await wait(300);
      });

      await step('absence on the finish: «после отсутствия»', async () => {
        await js(`window.api.write([{ type: 'update', col: 'users', id: 'demo-u2', data: { absences: [{ id: 'a1', kind: 'vacation', from: '${day(10)}', to: '${day(14)}' }] } }], { action: 'test' })`); await wait(600);
        await act('open-task', { id: 'demo-t8' }); await wait(800);
        check('the warning offers a date after it', await js(`!!document.querySelector('#abs-warn:not([hidden]) [data-act="abs-after"]')`));
        await shot('456-03-absence');
        const v = await js(`document.querySelector('#abs-warn [data-act="abs-after"]').dataset.v`);
        await click('#abs-warn [data-act="abs-after"]'); await wait(300);
        check('the finish moves after the absence', await js(`document.getElementById('t-finish').value`) === v && v > day(14), v);
        check('no more offer for the new date', await js(`!document.querySelector('#abs-warn [data-act="abs-after"]')`));
        await js(`document.getElementById('t-exec-q').focus()`); await wait(300);
        check('the executor list shows the load', await js(`document.querySelectorAll('#t-exec-list .ep-load').length`) > 0 && await js(`/в работе|свободен/.test(document.querySelector('#t-exec-list .ep-load').textContent)`));
        await shot('456-04-exec-load');
        await act('discard'); await wait(300);
      });

      await step('«Все карточки»: a staff executor right in the table', async () => {
        await act('tab', { id: 'tasks' }); await wait(800);
        await js(`(() => { const td = document.querySelector('tr.row[data-id="demo-t8"] td[data-edit="contractor"]'); td.querySelector('.ced').click(); })()`); await wait(300);
        check('staff and outside in the list', await js(`!!document.querySelector('td[data-edit="contractor"] select optgroup[label="Штатные"] option[value="u:demo-u3"]')`));
        await js(`(() => { const s = document.querySelector('td[data-edit="contractor"] select'); s.value = 'u:demo-u3'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await wait(800);
        const t = data().tasks['demo-t8'];
        check('saved: executor and in coOwnerIds', t.execUserId === 'demo-u3' && (t.coOwnerIds || []).includes('demo-u3') && !t.contractorId, JSON.stringify({ e: t.execUserId, co: t.coOwnerIds }));
      });

      await step('the path and «Назад»', async () => {
        await act('project-page', { id: 'demo-p2' }); await wait(700);
        await click('[data-act="project-gantt"]'); await wait(800);
        const crumbs = await js(`[...document.querySelectorAll('#nav-bar .crumbs li')].map(l => l.textContent.trim())`);
        check('«Проекты › проект › Гант проекта»', crumbs.length === 3 && crumbs[0] === 'Проекты' && crumbs[2] === 'Гант проекта', JSON.stringify(crumbs));
        await shot('456-05-path');
        await key('ArrowLeft', { altKey: true }); await wait(600);
        check('Alt+← — back on the project page', await js(`window.AppBridge.state.tab === 'projects' && window.AppBridge.state.openProjectId === 'demo-p2'`));
        await key('ArrowLeft', { altKey: true }); await wait(600);
        check('Alt+← — back in «Все карточки»', await js(`window.AppBridge.state.tab`) === 'tasks');
        await key('ArrowRight', { altKey: true }); await wait(600);
        check('Alt+→ — forward again', await js(`window.AppBridge.state.openProjectId`) === 'demo-p2');
        await act('open-task', { id: 'demo-t9' }); await wait(700);
        check('the open card is the last step', await js(`(document.querySelector('#nav-bar .crumbs li:last-child')?.textContent || '').length > 0 && document.querySelectorAll('#nav-bar .crumbs li').length === 3`));
        await click('[data-act="nav-back"]'); await wait(600);
        check('«← Назад» closes the card', await js(`!window.AppBridge.state.drawer`));
      });

      await step('numbers open their cards', async () => {
        await act('project-page', { id: 'demo-p2' }); await wait(700);
        const n = await js(`Number(document.querySelector('.pt-kpi.go[data-f="review"] b')?.textContent)`);
        await click('.pt-kpi.go[data-f="review"]'); await wait(700);
        const f = await js(`JSON.stringify(window.AppBridge.state.filters)`);
        check('«на проверке» → the list of this project', await js(`window.AppBridge.state.tab`) === 'tasks' && /"project":"demo-p2"/.test(f) && /"status":"review"/.test(f), f);
        check('as many rows as the number', await js(`document.querySelectorAll('tr.row[data-id]').length`) === n, String(n));
        await act('project-page', { id: 'demo-p2' }); await wait(600);
        await click('.pt-kpi.go[data-f="grp:work"]'); await wait(700);
        check('«в работе» works too', await js(`document.querySelector('.lc-tok[data-tok="status"]')?.dataset.v`) === 'grp:work');
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
