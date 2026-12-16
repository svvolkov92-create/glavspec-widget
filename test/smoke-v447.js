'use strict';
// 4.47 walkthrough: a rate in «Люди», the card's «Часы и окупаемость» (plan, share, hours by hand), the project's
// «Себестоимость»; a chief without the budget sees hours, not money.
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
      win.setSize(1500, 950); await wait(900);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(800);
      const pid = 'demo-p2', tid = 'demo-t8';
      const chief = { ...data().users['demo-u2'], id: 'demo-u2' }; // the sample chief without the budget, the card's responsible

      await step('a rate in the person\'s form', async () => {
        await act('open-user', { id: chief.id }); await wait(400);
        // 4.54: the rate lives in «Ставки…» (with the date it acts from); «с самого начала» here.
        check('the field «Ставка, ₽ в час» for the GIP', await js(`!!document.getElementById('u-rates') && !!document.querySelector('[data-act="rates-edit"]')`));
        await click('[data-act="rates-edit"]'); await wait(300);
        await js(`(() => { const i = document.querySelector('.modal-back .rates-t [name="rate"]'); i.value = '1 200'; })()`);
        await click('.modal-back form button[type="submit"]'); await wait(300);
        await click('#dform button[type="submit"]'); await wait(700);
        check('the rate is saved', data().users[chief.id].rate === 1200, String(data().users[chief.id].rate));
      });

      await step('the card: plan of hours and the share are saved with it', async () => {
        await act('open-task', { id: tid, tab: 'hours' }); await wait(500);
        check('the tab «Часы и окупаемость» opens', await js(`document.querySelector('.dsub[data-id="hours"]')?.getAttribute('aria-pressed') === 'true' /* 4.84: inside «Ещё» */`));
        await type('#t-plan-h', '100'); await type('#t-share', '300 000');
        await click('[data-act="save-stay"]'); await wait(700);
        const t = data().tasks[tid];
        check('planHours and contractShare in the card', t.planHours === 100 && t.contractShare === 300000, JSON.stringify([t.planHours, t.contractShare]));
      });

      await step('hours by hand for someone else (GIP) are logged and priced', async () => {
        await click('#econ [data-act="hours-add"]'); await wait(300);
        await js(`(() => { const s = document.getElementById('hh-who'); s.value = ${JSON.stringify(chief.id)}; })()`);
        await type('#hh-h', '7,5'); await type('#hh-note', 'расчёт');
        await click('.modal-back form button[type="submit"]'); await wait(700);
        const log1 = data().tasks[tid].timeLog || [];
        const e = log1.at(-1) || {};
        check('an entry of 7.5 h for the chief, by hand', e.userId === chief.id && e.manual === true && Date.parse(e.to) - Date.parse(e.from) === 7.5 * 3600e3 && e.note === 'расчёт', JSON.stringify(e));
        const txt = await js(`document.getElementById('econ').textContent.replace(/\\s+/g, ' ')`);
        check('the hours and their cost in the card', /7,5 ч/.test(txt) && /9\s?000/.test(txt), txt.slice(0, 400));
        check('the payback block is there for the GIP', /Окупаемость раздела/.test(txt) && /Маржа/.test(txt));
        await shot('447-01-card');
      });

      await step('the project\'s «Себестоимость»', async () => {
        await js(`document.querySelector('.drawer [data-act="discard"]')?.click()`); await wait(300);
        await act('project-page', { id: pid }); await wait(600);
        const has = await js(`!!document.querySelector('.econ-t.proj')`);
        check('the block with the table on the project page', has);
        const row = await js(`[...document.querySelectorAll('.econ-t.proj tbody tr')].map(r => r.textContent.replace(/\\s+/g, ' ')).find(t => /ВК/.test(t)) || ''`);
        check('the row of the card with its share', /300\s?000/.test(row), row);
        await shot('447-02-project');
        await click('[data-act="cost-low"][data-v="1"]'); await wait(300);
        check('«Маржа ниже 25%» filters the rows', await js(`[...document.querySelectorAll('.econ-t.proj tbody tr:not(.tot)')].every(r => r.classList.contains('low') || /нет/.test(r.textContent))`));
        const r = await js(`window.api.exportCost(${JSON.stringify(pid)})`);
        check('Excel export runs (save dialog canceled here)', r && (r.canceled || r.ok), JSON.stringify(r));
      });

      await step('a chief without the budget: hours yes, money no', async () => {
        await js(`window.api.switchUser(${JSON.stringify(chief.id)})`); await wait(700);
        check('the rate is not in his view', !(await js(`window.api.getData().then(d => (d.data.users || []).some(u => 'rate' in u))`)));
        await act('open-task', { id: tid, tab: 'hours' }); await wait(500);
        const txt = await js(`document.getElementById('econ')?.textContent.replace(/\\s+/g, ' ') || ''`);
        check('the tab is «Часы» with the hours', /Трудозатраты/.test(txt) && /7,5 ч/.test(txt), txt.slice(0, 200));
        check('no money in it', !/Окупаемость|₽/.test(txt) && !(await js(`!!document.getElementById('t-share')`)));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
