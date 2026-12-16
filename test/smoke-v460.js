'use strict';
// 4.60 walkthrough: norms from history, the preliminary schedule, «Что если», the self-check before review, the risk radar.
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
      await click('[data-act="seed-demo"]'); await wait(900);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      // A local date, as the Пульт counts days (toISOString is UTC: a day off before 10:00 in Vladivostok).
      const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
      const W = ops => js(`window.api.write(${JSON.stringify(ops)}, { action: 'test' })`);
      const btn = (act, extra = {}) => js(`(() => { const b = document.createElement('button'); b.dataset.act = ${JSON.stringify(act)}; Object.assign(b.dataset, ${JSON.stringify(extra)}); document.body.append(b); b.click(); b.remove(); })()`);

      await step('the project keeps its object type', async () => {
        await act('open-project', { id: 'demo-p2' }); await wait(700);
        check('the field is in the project card', await js(`!!document.querySelector('#pr-objtype')`));
        await js(`(() => { const s = document.querySelector('#pr-objtype'); s.value = 'warehouse'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        await act('save-close'); await wait(800);
        check('saved', data().projects['demo-p2'].objType === 'warehouse', data().projects['demo-p2'].objType);
      });

      await step('norms from accepted cards of closed projects', async () => {
        const ops = [];
        [['h1', 10], ['h2', 15], ['h3', 20]].forEach(([id, len], i) => {
          ops.push({ type: 'set', col: 'projects', id: 'np-' + id, data: { name: 'Склад ' + id, objType: 'warehouse', status: 'done', passport: { total: '5 000 м²' } } });
          ops.push({ type: 'set', col: 'tasks', id: 'nt-' + id, data: { projectId: 'np-' + id, sections: ['ОВ'], section: 'ОВ', title: 'ОВ', status: 'done', start: '2026-04-06', finish: d(-30), ownerId: 'u-gip', history: [{ type: 'status', to: 'done', date: ['2026-04-17', '2026-04-24', '2026-04-30'][i] }], timeLog: [{ from: '2026-04-06T00:00:00Z', to: new Date(Date.parse('2026-04-06T00:00:00Z') + (100 + 50 * i) * 3600e3).toISOString(), userId: 'u-gip' }] } });
        });
        await W(ops); await wait(800);
        await act('tab', { id: 'overview' }); await wait(600);
        check('«Нормы…» and «Что если…» over the overview', await js(`!!document.querySelector('[data-act="norms"]') && !!document.querySelector('[data-act="whatif"]')`));
        await click('[data-act="norms"]'); await wait(400);
        const row = await js(`[...document.querySelectorAll('.nm-tbl tbody tr')].map(r => [...r.cells].map(c => c.textContent.trim()).join('|'))`);
        check('ОВ for a warehouse: 15 working days, 30 h per 1 000 m², 3 cards', row.some(r => r.startsWith('ОВ|15|') && r.includes('|30|') && r.endsWith('|3')), JSON.stringify(row));
        await shot('460-01-norms');
        await js(`document.querySelector('.norms-modal [data-m="close"]').click()`); await wait(200);
      });

      await step('the preliminary schedule: lengths by the norms, links by the tech card, previewed, then applied', async () => {
        await act('autoplan', { id: 'demo-p2' }); await wait(600);
        const sum = await js(`document.querySelector('#ap-sum').textContent`);
        check('the window shows what will change', /сроки по нормам — у 1/.test(sum) && /нов(ая|ые|ых) связ/.test(sum), sum);
        check('ОВ takes 15 working days (the norm)', await js(`[...document.querySelectorAll('#ap-table tr')].some(r => /ОВ/.test(r.cells[0]?.textContent || '') && /^15 р\\.д\\./.test(r.cells[1]?.textContent || ''))`));
        check('the preview draws the schedule', await js(`document.querySelectorAll('#ap-prev .pv-bar').length >= 4`));
        await shot('460-02-autoplan');
        const links = () => Object.values(data().tasks).filter(t => t.projectId === 'demo-p2').reduce((n, t) => n + (t.dependsOn || []).length, 0);
        const before = data().tasks['demo-t9'], l0 = links();
        await js(`document.querySelector('.plan-modal [data-ap="ok"]').click()`); await wait(900);
        const after = data().tasks['demo-t9'];
        check('applied: links added in the project, ОВ got its norm dates', links() > l0 && after.start !== before.start, JSON.stringify([l0, links(), before.start, after.start]));
      });

      await step('«Что если»: a new object, a shift and a person change the load; «Применить сдвиги» writes only the shift', async () => {
        await click('[data-act="whatif"]'); await wait(500);
        const pBefore = data().tasks['demo-t7'];
        await js(`document.querySelector('#wi-o-name').value = 'Школа'; document.querySelector('#wi-o-type').value = 'school'; document.querySelector('[data-wi="add-object"]').click()`); await wait(300);
        check('the new object is drawn hatched', await js(`document.querySelectorAll('#wi-spans .wi-bar.virt').length === 1`));
        await js(`document.querySelector('#wi-s-proj').value = 'demo-p2'; document.querySelector('#wi-s-days').value = '7'; document.querySelector('[data-wi="add-shift"]').click()`); await wait(300);
        await js(`document.querySelector('#wi-p-dir').value = 'ov'; document.querySelector('[data-wi="add-person"]').click()`); await wait(300);
        check('three changes listed', await js(`document.querySelectorAll('#wi-list .wi-ch').length === 3`));
        check('the load table compares with now', await js(`document.querySelectorAll('#wi-load .wi-d').length > 0`));
        await shot('460-03-whatif');
        await js(`document.querySelector('[data-wi="apply"]').click()`); await wait(900);
        const pAfter = data().tasks['demo-t7'];
        check('the not-started card of the project moved by 7 days', pAfter.start !== pBefore.start, `${pBefore.start} → ${pAfter.start}`);
        check('no project was made from the draft', !Object.values(data().projects).some(p => p.name === 'Школа'));
      });

      await step('self-check: a list for ОВ, ticks in the card, handing in needs all ticks or a reason', async () => {
        await btn('sc-edit', { key: '' }); await wait(300);
        await js(`document.querySelector('#sc-key').value = 'ОВ'; document.querySelector('#sc-items').value = 'Расчёт приложен\\nСпецификация сверена'; document.querySelector('.sc-modal [type="submit"]').click()`); await wait(700);
        check('the list is saved for everyone', Object.values(data().checklists || {}).some(c => c.key === 'ОВ' && c.items.length === 2));
        await W([{ type: 'update', col: 'tasks', id: 'demo-t9', data: { status: 'in_progress' } }]); await wait(600);
        await act('open-task', { id: 'demo-t9' }); await wait(800);
        check('the card shows the list', await js(`document.querySelectorAll('#sc-box [data-sc]').length === 2`));
        await js(`document.querySelector('[data-sc="0"]').click()`); await wait(200);
        await click('[data-act="quick"][data-q="submit"]'); await wait(700);
        check('not handed in without the second tick or a reason', data().tasks['demo-t9'].status === 'in_progress');
        check('…and it says why', /самопроверки/.test(await js(`document.body.textContent`)));
        await js(`document.querySelector('#sc-skip').value = 'Спецификацию сверит смежник'`);
        await click('[data-act="quick"][data-q="submit"]'); await wait(900);
        const t9 = data().tasks['demo-t9'];
        check('handed in with the ticks and the reason', t9.status === 'review' && t9.selfCheck?.items?.filter(x => x.ok).length === 1 && /смежник/.test(t9.selfCheck.skip), JSON.stringify(t9.selfCheck));
        await js(`document.querySelector('[data-act="discard"], [data-act="close-drawer"]')?.click()`); await wait(400);
        await act('open-task', { id: 'demo-t9' }); await wait(800);
        const rq = await js(`document.querySelector('.sc-box.sc-done')?.textContent || ''`);
        check('the one who checks sees what was skipped and why', /Самопроверка/.test(rq) && /1 из 2/.test(rq) && /Спецификация сверена/.test(rq) && /смежник/.test(rq), rq.slice(0, 300));
        await shot('460-04-review');
        await js(`document.querySelector('[data-act="discard"], [data-act="close-drawer"]')?.click()`); await wait(400);
      });

      await step('the radar: a silent customer and a late stage make a project at risk; «Не важно» hides the reason', async () => {
        const p = data().projects['demo-p1'];
        await W([{ type: 'update', col: 'projects', id: 'demo-p1', data: { requests: [...(p.requests || []), { id: 'rq-r', title: 'ТУ на тепло', due: d(-12), why: '' }] } }]); await wait(700);
        await act('tab', { id: 'day' }); await wait(600);
        const txt = await js(`document.querySelector('.radar')?.textContent || ''`);
        check('the project is on the radar with the reason', /заказчик не отвечает 12 дней/.test(txt), txt.slice(0, 300));
        await shot('460-05-radar');
        await js(`[...document.querySelectorAll('.radar [data-act="radar-mute"]')].find(b => b.dataset.key === 'customer')?.click()`); await wait(500);
        check('muted: the reason is gone', !/заказчик не отвечает/.test(await js(`document.querySelector('.radar')?.textContent || ''`)));
      });
      await step('4.61: the card history lives in «Журнал» with reasons and comments; «Сроки и проверка» has no copy', async () => {
        const t = data().tasks['demo-t8'], now = new Date().toISOString(), nf = d(20);
        const hist = [...(t.history || []), { ts: '2026-01-15T03:00:00.000Z', date: '2026-01-15', type: 'status', from: 'not_started', to: 'in_progress', note: 'старое событие до журнала' },
          { ts: now, date: d(0), type: 'finish', from: t.finish, to: nf, reason: 'input', note: 'нет ТУ на тепло' }];
        await W([{ type: 'update', col: 'tasks', id: 'demo-t8', data: { finish: nf, history: hist } }]); await wait(700);
        await act('open-task', { id: 'demo-t8' }); await wait(800);
        check('no «История» block in «Сроки и проверка»', await js(`!document.querySelector('#dform ol.hist') && ![...document.querySelectorAll('#dform .sub h3')].some(h => h.textContent.trim() === 'История')`));
        await click('.dsub[data-id="log"]'); /* 4.84: inside «Ещё» */ await wait(800);
        const log = await js(`document.querySelector('#tlog-box')?.textContent || ''`);
        check('the «Финиш» line carries the reason and the comment', /Финиш:[^]*Задержка исходных данных[^]*нет ТУ на тепло/i.test(log), log.slice(0, 400));
        check('an older history event without a journal entry is there too', /старое событие до журнала/.test(log));
        await shot('460-06-card-log');
        await js(`document.querySelector('[data-act="discard"], [data-act="close-drawer"]')?.click()`); await wait(300);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
