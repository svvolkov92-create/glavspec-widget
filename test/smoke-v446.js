'use strict';
// 4.46 walkthrough: the baseline in the Gantt — fix it, move a card, see the strip, «+N дн.», the plates, the details,
// back to the base; a chief cannot fix one.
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
    const setSel = (sel, v) => js(`(() => { const s = document.querySelector(${JSON.stringify(sel)}); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    try {
      win.setSize(1500, 950); await wait(900);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(800);
      const pid = 'demo-p2';
      const tasks = Object.entries(data().tasks).filter(([, t]) => t.projectId === pid && !t.deletedAt && t.kind !== 'assign' && t.status !== 'done' && t.start && t.finish);
      const [tid, t0] = tasks[0];

      await step('the Gantt has the baseline switch; with a project picked — «Зафиксировать…»', async () => {
        await click('[data-act="tab"][data-id="gantt"]'); await wait(400);
        check('«Базовый план» in the bar', await js(`!!document.querySelector('.gantt-bar [data-act="bl-toggle"]')`));
        await setSel('#gq-project', pid); await wait(400);
        check('«Зафиксировать…» for the project\'s GIP', await js(`!!document.querySelector('[data-act="bl-fix"]')`));
        check('a hint when there is no baseline yet', /Базового плана у проекта нет/.test(await js(`document.querySelector('.bl-sum')?.textContent || ''`)));
      });

      await step('fixing saves the dates of the project\'s cards', async () => {
        await click('[data-act="bl-fix"]'); await wait(300);
        check('the name is «Договорной график» the first time', await js(`document.getElementById('bl-name').value`) === 'Договорной график');
        await click('.modal-back form button[type="submit"]'); await wait(700);
        const p = data().projects[pid];
        const b = (p.baselines || [])[0];
        check('one baseline in the project', (p.baselines || []).length === 1 && b.name === 'Договорной график', JSON.stringify((p.baselines || []).map(x => x.name)));
        check('it holds the card\'s dates', b?.items?.[tid]?.f === t0.finish && b?.items?.[tid]?.s === t0.start, JSON.stringify(b?.items?.[tid]));
        check('base strips under the bars', await js(`document.querySelectorAll('#gantt .tl-base').length`) >= 1);
        check('three plates over the chart', await js(`document.querySelectorAll('.bl-sum .bl-plate').length`) === 3);
      });

      await step('a moved finish shows «+N дн.», the plates count it and name the reason', async () => {
        const to = new Date(Date.parse(t0.finish) + 7 * 864e5).toISOString().slice(0, 10);
        const history = [...(t0.history || []), { ts: new Date().toISOString(), date: to, type: 'finish', from: t0.finish, to, reason: 'customer', note: 'смена ТУ' }];
        await js(`window.api.write([{ type: 'update', col: 'tasks', id: ${JSON.stringify(tid)}, data: { finish: ${JSON.stringify(to)}, history: ${JSON.stringify(history)} } }], { action: 'test' })`); await wait(700);
        const label = await js(`document.querySelector('#gantt .tl-bshift[data-id="${tid}"]')?.textContent || ''`);
        check('«+7 дн.» beside the bar', label === '+7 дн.', label);
        const sum = await js(`document.querySelector('.bl-sum').textContent.replace(/\\s+/g, ' ')`);
        check('«1 позже» in the plates', /1 позже/.test(sum), sum);
        check('the main reason — the customer, +7', /заказчик/i.test(sum) && /\+7 дн/.test(sum), sum);
        await shot('446-01-baseline');
      });

      await step('the details: base and current dates, the move with its reason; back to the base', async () => {
        await click(`#gantt .tl-bshift[data-id="${tid}"]`); await wait(300);
        const pop = await js(`document.querySelector('.bl-pop')?.textContent.replace(/\\s+/g, ' ') || ''`);
        check('the details open', /Базовый/.test(pop) && /Сейчас/.test(pop) && /смена ТУ/.test(pop), pop);
        await shot('446-02-details');
        await click('.bl-pop [data-act="bl-revert"]'); await wait(400);
        check('back to the base asks the reason of the move', await js(`!!document.getElementById('m-reason')`));
        await setSel('#m-reason', 'other'); await click('.modal-back form button[type="submit"]'); await wait(700);
        check('the finish is the base one again', data().tasks[tid].finish === t0.finish, data().tasks[tid].finish);
        check('no «+N дн.» for it now', await js(`!document.querySelector('#gantt .tl-bshift[data-id="${tid}"]')`));
      });

      await step('a second baseline and the choice; hiding the baseline', async () => {
        await click('[data-act="bl-fix"]'); await wait(300);
        check('the name proposes the date', /^План от /.test(await js(`document.getElementById('bl-name').value`)));
        await click('.modal-back form button[type="submit"]'); await wait(700);
        check('two baselines', (data().projects[pid].baselines || []).length === 2);
        check('a choice of the baseline', await js(`document.querySelectorAll('#bl-pick option').length`) === 2);
        await click('[data-act="bl-toggle"]'); await wait(300);
        check('hidden: no strips, no plates', await js(`!document.querySelector('#gantt .tl-base') && !document.querySelector('.bl-sum')`));
        await click('[data-act="bl-toggle"]'); await wait(300);
        await click('[data-act="bl-del"]'); await wait(600);
        check('✕ removes the picked one', (data().projects[pid].baselines || []).length === 1);
      });

      await step('a chief does not fix baselines', async () => {
        const chief = Object.entries(data().users).map(([id, u]) => ({ ...u, id })).find(u => u.role === 'chief' && !u.deletedAt);
        check('a chief in the sample data', !!chief, JSON.stringify(Object.values(data().users).map(u => u.role)));
        await js(`window.api.switchUser(${JSON.stringify(chief.id)})`); await wait(700);
        await click('[data-act="tab"][data-id="gantt"]').catch(() => {}); await wait(300);
        await setSel('#gq-project', pid).catch(() => {}); await wait(300);
        check('no «Зафиксировать…» for a chief', await js(`!document.querySelector('[data-act="bl-fix"]')`));
        const r = await js(`window.api.write([{ type: 'update', col: 'projects', id: ${JSON.stringify(pid)}, data: { baselines: [] } }], { action: 'test' })`);
        check('the rules refuse a chief\'s change of baselines', r && r.ok === false && /ГИП проекта/.test(r.message || ''), JSON.stringify(r));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
