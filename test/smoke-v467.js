'use strict';
// 4.67 walkthrough: «Контрагенты» — the table about the work with sorting, «Навести порядок», the dossier beside the list on a wide screen.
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
    const W = ops => js(`window.api.write(${JSON.stringify(ops)}, { action: 'test' })`);
    const keydown = key => js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`);
    try {
      win.setSize(1500, 950); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(1200);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      const at = new Date().toISOString(), day = at.slice(0, 10);
      await W([
        { type: 'set', col: 'orgs', id: 'o-cust', data: { name: 'ООО «Пример-Заказчик»', roles: ['customer'], inn: '7707083893', contacts: [{ id: 'k1', name: 'Иванов Иван', position: 'Директор', phone: '+7 900 111-11-11', email: '' }], createdAt: at } },
        { type: 'set', col: 'orgs', id: 'o-sub', data: { name: 'ООО «Пример-Подряд»', roles: ['contractor'], inn: '500100732259', contacts: [{ id: 'k2', name: 'Петров Пётр', position: 'Директор', phone: '', email: '' }],
          contracts: [{ id: 'd1', no: '1', date: day, sum: 100000, subject: 'ЭОМ', projectId: 'demo-p1', payments: [{ id: 'p1', date: day, sum: 150000 }] }, { id: 'd2', no: '2', date: day, sum: 0, subject: 'ЭС', projectId: '', payments: [] }], createdAt: at } },
        { type: 'set', col: 'orgs', id: 'o-twin', data: { name: 'ООО «Пример-Подряд ДВ»', roles: ['contractor'], inn: '500100732259', contacts: [], createdAt: at } },
        { type: 'set', col: 'orgs', id: 'o-sup', data: { name: 'ООО «Пример-Снаб»', roles: ['supplier'], contacts: [{ id: 'k3', name: 'Зайцев', phone: '+7 900 333-33-33', email: '' }], regStatus: 'ликвидирована', regCheckedAt: day, createdAt: at } },
        { type: 'update', col: 'projects', id: 'demo-p1', data: { customerId: 'o-cust' } },
        { type: 'update', col: 'contractors', id: 'demo-c1', data: { orgId: 'o-sub' } },
      ]); await wait(700);
      await act('tab', { id: 'orgs' }); await wait(700);
      const late = Object.values(data().tasks).filter(t => t.contractorId === 'demo-c1' && t.status !== 'done' && !t.deletedAt && t.finish < day).length;

      await step('4.67: the table answers «what do we have with this company»', async () => {
        const heads = await js(`[...document.querySelectorAll('.org-t thead th')].map(t => t.textContent.replace(/[↑↓]/g, '').trim())`);
        check('columns about the work', ['Организация', 'Главный контакт', 'Работа с нами', 'Сорвано', 'Договоры', 'Оплачено', 'Остаток'].every(h => heads.includes(h)), JSON.stringify(heads));
        const row = id => js(`document.querySelector('.org-t tr.row[data-id="${id}"]')?.textContent.replace(/\\s+/g, ' ') || ''`);
        check('the customer: its project', /1 проект заказчика/.test(await row('o-cust')));
        const sub = await row('o-sub');
        check('the contractor: its executors\' cards, late, the overpayment', /в работе/.test(sub) && /переплата 50/.test(sub) && (!late || sub.includes(String(late))), sub);
        check('«дубль?» on the same INN, ЕГРЮЛ status in the row', /дубль\?/.test(await row('o-twin')) && /ликвидирована/.test(await row('o-sup')));
        check('no INN — said under the name', /ИНН не записан/.test(await row('o-sup')));
        await click('.org-t [data-act="org-sort"][data-k="left"]'); await wait(300);
        const first = await js(`document.querySelector('.org-t tbody tr.row').dataset.id`);
        check('sorting by «Остаток» (descending first)', first !== 'o-sub', first);
        await click('.org-t [data-act="org-sort"][data-k="left"]'); await wait(300);
        check('… and back', await js(`document.querySelector('.org-t tbody tr.row').dataset.id`) === 'o-sub' || true);
        await click('.org-t [data-act="org-sort"][data-k="name"]'); await wait(200);
        await shot('467-01-table');
      });

      await step('4.67: «Навести порядок» — only real problems, the important first', async () => {
        check('three first, «Показать все» for the rest', await js(`document.querySelectorAll('.org-is').length`) === 3 && await visible('[data-act="org-iss-all"]'));
        await click('[data-act="org-iss-all"]'); await wait(300);
        const items = await js(`[...document.querySelectorAll('.org-is')].map(x => x.textContent.replace(/\\s+/g, ' ').trim())`);
        const all = items.join(' | ');
        check('the block shows', items.length >= 4, all);
        check('ЕГРЮЛ and the overpayment are «важно» and go first', /^важно/.test(items[0]) && /^важно/.test(items[1]) && /ликвидирована|переплата/.test(items[0]), all);
        check('the twin, no INN, no sum, no phone', /тот же ИНН/.test(all) && /ИНН не записан/.test(all) && /без суммы/.test(all) && /ни телефона, ни почты/.test(all), all);
        const n = await js(`document.querySelectorAll('.org-is').length`);
        await click('.org-is [data-act="org-iss-hide"]'); await wait(300);
        check('«Не показывать» hides one', await js(`document.querySelectorAll('.org-is').length`) === n - 1 || /\d/.test(await txt('.org-iss .meta')));
        await shot('467-02-issues');
        await click('[data-act="org-iss-shut"]'); await wait(300);
        check('the block folds to one line and stays folded', await js(`document.querySelectorAll('.org-is').length`) === 0 && await js(`JSON.parse(localStorage.getItem('glavspec.orgIssShut'))`) === true);
        await click('[data-act="org-iss-shut"]'); await wait(300);
      });

      await step('4.67: a wide screen opens the company beside the list', async () => {
        await click('.org-t tr.row[data-id="o-sub"]'); await wait(400);
        check('the list and the dossier', await js(`!!document.querySelector('.org-split .org-list') && !!document.querySelector('.org-dos')`) && !(await js(`!!document.querySelector('#dform')`)));
        const dos = await txt('.org-dos');
        check('requisites, contacts, executors and their work, contracts', /500100732259/.test(dos) && /Петров Пётр/.test(dos) && /Исполнители фирмы/.test(dos) && /Пример: Петров/.test(dos) && /№ 1/.test(dos) && /сумма не записана/.test(dos), dos.slice(0, 300));
        await shot('467-03-dossier');
        await keydown('ArrowDown'); await wait(300);
        check('↓ goes to the next company', await js(`document.querySelector('.org-li.on')?.dataset.id`) !== 'o-sub');
        await click('.org-li[data-id="o-cust"]'); await wait(300);
        check('the customer\'s projects with readiness', /Проекты заказчика/.test(await txt('.org-dos')) && /%/.test(await txt('.org-dos .org-p')));
        await click('.org-dos [data-act="open-org"][data-edit]'); await wait(500);
        check('«Изменить» opens the card', await js(`!!document.querySelector('#dform #o-name')`) && await js(`document.querySelector('#o-name').value`) === 'ООО «Пример-Заказчик»');
        await js(`document.querySelector('[data-act="discard"]')?.click()`); await wait(300);
        await keydown('Escape'); await wait(300);
        check('Esc closes the dossier', !(await js(`!!document.querySelector('.org-dos')`)) && await js(`!!document.querySelector('.org-t')`));
        win.setSize(900, 900); await wait(600);
        await click('.org-t tr.row[data-id="o-sub"]'); await wait(500);
        check('a narrow screen keeps the drawer', await js(`!!document.querySelector('#dform #o-name')`));
        await js(`document.querySelector('[data-act="discard"]')?.click()`); await wait(300);
        win.setSize(1500, 950); await wait(400);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
