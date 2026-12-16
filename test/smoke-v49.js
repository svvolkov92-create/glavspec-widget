'use strict';
// 4.9 — «Контрагенты»: customers from the projects' text, a company card (roles, INN, contacts, contracts), the customer
// picked in the project window, rights by «видит заказчиков» / «видит бюджет», the trash, cabinet logins for contacts. 4.11: contract payments, a freelancer's firm, a finished project read-only in the cabinet.
const electron = require('electron');
const { app } = electron;
const fs = require('node:fs');
const path = require('node:path');

const outDir = process.argv.at(-1);
const log = [];
const wait = ms => new Promise(r => setTimeout(r, ms));
const check = (name, ok, extra = '') => log.push(`${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
try { electron.Notification.isSupported = () => true; electron.Notification.prototype.show = function () {}; } catch { /* Xvfb */ }
const dataDir = path.join(app.getPath('appData'), 'GlavspecWidget');
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ notifyHour: 23 }));

let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return;
  started = true;
  win.webContents.on('console-message', (_ev, level, message, line, source) => { if (level >= 2) log.push(`[console ${level}] ${message} (${source}:${line})`); });
  win.webContents.once('did-finish-load', async () => {
    if (win.webContents.getURL().startsWith('data:')) return;
    const js = code => win.webContents.executeJavaScript(code);
    const click = sel => js(`(() => { let el = document.querySelector(${JSON.stringify(sel)}); const m = !el && ${JSON.stringify(sel)}.match(/\\[data-act="tab"\\]\\[data-id="(\\w+)"\\]$/); if (m) { el = document.createElement('button'); el.dataset.act = 'tab'; el.dataset.id = m[1]; document.body.append(el); } if (!el) throw new Error('no ${sel.replace(/'/g, '')}'); el.click(); if (m) el.remove(); })()`); // 4.83: a section off the role's menu opens as from Ctrl+K
    const shot = async name => fs.writeFileSync(path.join(outDir, name + '.png'), (await win.webContents.capturePage()).toPNG());
    const data = () => require('./read-base.js')(dataDir);
    const text = sel => js(`document.querySelector(${JSON.stringify(sel)})?.textContent || ''`);
    const setVal = (sel, v) => js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); if (!i) throw new Error('no ${sel.replace(/'/g, '')}'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const setChk = (sel, on) => js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); if (i.checked !== ${on}) i.click(); })()`);
    const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.message); } };
    const tab = async id => { await click(`[data-act="tab"][data-id="${id}"]`); await wait(300); };
    const hasTab = id => js(`!!document.querySelector('#tabs [data-act="tab"][data-id="${id}"]')`);
    const orgByName = n => Object.entries(data().orgs || {}).find(([, o]) => o.name === n);
    const save = async () => { await js(`document.querySelector('#dform').requestSubmit()`); await wait(700); };
    try {
      win.setSize(1400, 950); await wait(900);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(900);
      await js(`window.api.write([{ type: 'set', col: 'projects', id: 'v49-p3', data: { name: 'Пример: Школа на 550 мест', client: 'Пример-Девелопмент, ООО', createdAt: new Date().toISOString() } }], { action: 'test' })`); await wait(500);

      await step('the GIP sees «Контрагенты»; the projects\' text customers are offered, spellings grouped', async () => {
        check('tab for the GIP', await hasTab('orgs'));
        await tab('orgs');
        const row = await js(`[...document.querySelectorAll('.org-sug')].find(r => r.textContent.includes('Пример-Девелопмент'))?.textContent || ''`);
        check('one group for «ООО «Пример-Девелопмент»» and «Пример-Девелопмент, ООО»', row.includes('(2)') && row.includes('и как'), row.replace(/\s+/g, ' ').slice(0, 200));
        await shot('49-01-migration');
        await js(`[...document.querySelectorAll('.org-sug')].find(r => r.textContent.includes('Пример-Девелопмент')).querySelector('[data-act="org-mig-link"]').click()`); await wait(900);
        const o = orgByName('ООО «Пример-Девелопмент»');
        const ps = Object.entries(data().projects).filter(([, p]) => p.customerId === o?.[0]).map(([id, p]) => id + ':' + p.client);
        check('a customer made, both projects point to it, name unified', !!o && o[1].roles.includes('customer') && ps.length === 2 && ps.every(x => x.endsWith('ООО «Пример-Девелопмент»')), ps.join(' | '));
        check('the group is gone from the suggestions', !(await js(`[...document.querySelectorAll('.org-sug .grow')].some(r => r.textContent.includes('Пример-Девелопмент'))`)));
        check('the table lists the customer with 2 projects', (await js(`[...document.querySelectorAll('#app :is(.org-t tr.row, .org-li)')].find(r => r.textContent.includes('Пример-Девелопмент'))?.textContent || ''`)).includes('2'));
      });

      await step('the card: INN checked, duplicates refused, contacts saved', async () => {
        const [oid] = orgByName('ООО «Пример-Девелопмент»');
        await click(`#app :is(.org-t, .org-list) [data-act="open-org"][data-id="${oid}"]`); await wait(300); await js(`document.querySelector('.org-dos [data-act="open-org"][data-edit]')?.click()`); await wait(500); // 4.67: a wide screen opens the dossier first
        await setVal('#o-inn', '7707083894'); await wait(100);
        check('INN hint on a typo', (await text('#o-inn-hint')).includes('контрольной'));
        await click('[data-act="org-contact-add"]'); await wait(150);
        await setVal('[data-oc="0"][data-k="name"]', 'Иванов Иван Иванович');
        await setVal('[data-oc="0"][data-k="position"]', 'директор');
        await setVal('[data-oc="0"][data-k="phone"]', '+7 900 000-00-00');
        await click('[data-act="org-contact-add"]'); await wait(150);
        await setVal('[data-oc="1"][data-k="name"]', 'Петрова А.С.');
        await setVal('[data-oc="1"][data-k="position"]', 'технадзор');
        await save();
        check('a wrong INN is not saved', (await js(`!!document.querySelector('#dform') && !document.querySelector('#form-err').hidden`)) && !orgByName('ООО «Пример-Девелопмент»')[1].inn);
        await setVal('#o-inn', '7707083893'); await save();
        const o = orgByName('ООО «Пример-Девелопмент»')[1];
        check('INN and two contacts saved', o.inn === '7707083893' && o.contacts.length === 2 && o.contacts[0].position === 'директор', JSON.stringify(o.contacts));
        await click('[data-act="new-org"]'); await wait(400);
        await setVal('#o-name', 'ООО «Двойник»'); await setVal('#o-inn', '7707083893'); await save();
        check('the same INN twice is refused', !orgByName('ООО «Двойник»') && (await text('#form-err')).includes('уже есть'));
        await js(`document.querySelector('[data-act="discard"]').click()`); await wait(300);
      });

      await step('a contractor with contracts; the customer\'s card has none', async () => {
        await click('[data-act="new-org"]'); await wait(400);
        check('contracts hidden for a customer', await js(`document.querySelector('#org-contracts-sub').hidden`));
        await setVal('#o-name', 'ООО «СтройПоставка»');
        await setChk('[name="role-customer"]', false); await setChk('[name="role-supplier"]', true); await wait(100);
        check('contracts shown for a supplier', !(await js(`document.querySelector('#org-contracts-sub').hidden`)));
        await click('[data-act="org-contract-add"]'); await wait(150);
        await setVal('[data-ok="0"][data-k="no"]', '15/26');
        await setVal('[data-ok="0"][data-k="date"]', '2026-11-20');
        await setVal('[data-ok="0"][data-k="sum"]', '1 250 000,50');
        await setVal('[data-ok="0"][data-k="projectId"]', 'demo-p1');
        check('the total follows the sum', (await text('#org-ctotal')).replace(/\s/g, '').includes('1250000,5'), await text('#org-ctotal'));
        await shot('49-02-supplier');
        await save();
        const o = orgByName('ООО «СтройПоставка»')?.[1];
        check('saved: role supplier, contract 1 250 000,50 on demo-p1', o && o.roles.join() === 'supplier' && o.contracts[0].sum === 1250000.5 && o.contracts[0].projectId === 'demo-p1', JSON.stringify(o));
        check('filter «Поставщики» shows it', await js(`(() => { document.querySelector('[data-act="org-filter"][data-v="supplier"]').click(); return true; })()`) && (await wait(300), (await js(`[...document.querySelectorAll('#app :is(.org-t tr.row, .org-li)')].map(r => r.textContent).join('|')`)).includes('СтройПоставка')));
        await click('[data-act="org-filter"][data-v="all"]'); await wait(200);
      });

      await step('the project window picks the customer from the catalogue; a rename reaches the projects', async () => {
        const [oid] = orgByName('ООО «Пример-Девелопмент»');
        await tab('projects');
        await js(`document.querySelector('[data-act="project-back"]')?.click()`); await wait(150);
        await click('[data-act="open-project"][data-id="demo-p2"]'); await wait(500);
        check('a text customer: «нет в каталоге»', (await text('#pr-client-hint')).includes('нет в каталоге'));
        check('the list offers catalogue customers', await js(`[...document.querySelectorAll('#org-customers option')].some(o => o.value === 'ООО «Пример-Девелопмент»')`));
        await setVal('#pr-client', 'пример девелопмент');
        check('typed loosely — found in the catalogue', (await text('#pr-client-hint')).includes('из каталога'));
        await save();
        const p = data().projects['demo-p2'];
        check('saved with customerId and the catalogue name', p.customerId === oid && p.client === 'ООО «Пример-Девелопмент»', JSON.stringify({ c: p.client, id: p.customerId }));
        await js(`document.querySelector('[data-act="discard"]')?.click()`); await wait(200);
        await tab('orgs');
        await click(`#app :is(.org-t, .org-list) [data-act="open-org"][data-id="${oid}"]`); await wait(300); await js(`document.querySelector('.org-dos [data-act="open-org"][data-edit]')?.click()`); await wait(500); // 4.67: a wide screen opens the dossier first
        await setVal('#o-name', 'АО «Пример-Девелопмент»'); await save();
        const names = Object.values(data().projects).filter(x => x.customerId === oid).map(x => x.client);
        check('renamed: all 3 projects follow', names.length === 3 && names.every(n => n === 'АО «Пример-Девелопмент»'), names.join(' | '));
      });

      await step('a typed new customer goes to the catalogue with one button', async () => {
        await tab('projects');
        await js(`document.querySelector('[data-act="project-back"]')?.click()`); await wait(150);
        await click('[data-act="new-project"]'); await wait(400);
        await setVal('#pr-name', 'Пример: Котельная'); await setVal('#pr-client', 'МУП «Теплосеть»');
        await click('[data-act="org-from-project"]'); await wait(700);
        check('the customer is in the catalogue, the hint says so', !!orgByName('МУП «Теплосеть»') && (await text('#pr-client-hint')).includes('из каталога'));
        await js(`document.querySelector('[data-act="discard"]')?.click()`); await wait(200);
      });

      await step('rights: a chief without access sees no tab; «видит заказчиков» opens customers only', async () => {
        await js(`window.api.switchUser('demo-u2')`); await wait(700);
        check('chief without access: no «Контрагенты»', !(await hasTab('orgs')));
        await js(`window.api.switchUser('demo-u1')`); await wait(700);
        check('specialist: no «Контрагенты»', !(await hasTab('orgs')));
        await js(`window.api.switchUser('u-gip')`); await wait(600);
        await js(`window.api.write([{ type: 'update', col: 'users', id: 'demo-u2', data: { canSeeContacts: true } }], { action: 'test' })`); await wait(400);
        await js(`window.api.switchUser('demo-u2')`); await wait(700);
        check('chief with «видит заказчиков»: the tab', await hasTab('orgs'));
        await tab('orgs');
        const [cid] = orgByName('АО «Пример-Девелопмент»'), [sid] = orgByName('ООО «СтройПоставка»');
        await click(`#app :is(.org-t, .org-list) [data-act="open-org"][data-id="${cid}"]`); await wait(300); await js(`document.querySelector('.org-dos [data-act="open-org"][data-edit]')?.click()`); await wait(500); // 4.67: a wide screen opens the dossier first
        check('… customer contacts are open', (await js(`document.querySelector('[data-oc="0"][data-k="name"]')?.value`)) === 'Иванов Иван Иванович');
        check('… no contracts column', !(await js(`[...document.querySelectorAll('.org-t th')].some(t => t.textContent === 'Договоры')`)));
        await js(`document.querySelector('[data-act="discard"]').click()`); await wait(200);
        await click(`#app :is(.org-t, .org-list) [data-act="open-org"][data-id="${sid}"]`); await wait(300); await js(`document.querySelector('.org-dos [data-act="open-org"][data-edit]')?.click()`); await wait(500); // 4.67: a wide screen opens the dossier first
        check('… a supplier\'s card is closed', (await text('#dform')).includes('открыты ГИПу') && !(await js(`!!document.querySelector('#o-inn')`)));
        await shot('49-03-chief-closed');
        await js(`document.querySelector('[data-act="request-close"]').click()`); await wait(200);
        await js(`window.api.switchUser('u-gip')`); await wait(600);
      });

      await step('4.9.2: without the server no INN lookup — the card says it works through the Сервер Пульта', async () => {
        await tab('orgs');
        check('no «Сверить с ЕГРЮЛ» without the server', !(await js(`!!document.querySelector('[data-act="orgcheck"]')`)));
        await click('[data-act="new-org"]'); await wait(500);
        check('no «Заполнить по ИНН», a hint instead', !(await js(`!!document.querySelector('[data-act="party-fill"]')`)) && (await text('#o-party')).includes('Сервер'));
        await js(`document.querySelector('[data-act="discard"]').click()`); await wait(200);
      });

      await step('trash and back', async () => {
        await tab('orgs');
        const [id] = orgByName('ООО «СтройПоставка»');
        await click(`#app :is(.org-t, .org-list) [data-act="open-org"][data-id="${id}"]`); await wait(400); await js(`document.querySelector('.org-dos [data-act="open-org"][data-edit]')?.click()`); await wait(500);
        await click('[data-act="ask-delete"]'); await wait(500);
        check('in the trash', !!data().orgs[id].deletedAt && !(await js(`!!document.querySelector('.org-t [data-id="${id}"]')`)));
        await js(`window.api.write([{ type: 'update', col: 'orgs', id: '${id}', data: { deletedAt: null } }], { action: 'test' })`); await wait(500);
        check('restored', !!(await js(`!!document.querySelector('.org-t [data-id="${id}"]')`)));
      });

      await step('cabinet: a login for a contact person sees all projects of the customer, a new project joins', async () => {
        const [oid] = orgByName('АО «Пример-Девелопмент»');
        await tab('projects');
        await js(`document.querySelector('[data-act="project-back"]')?.click()`); await wait(150);
        await click('[data-act="open-project"][data-id="demo-p1"]'); await wait(400);
        await click('[data-act="dtab"][data-id="cust"]'); await wait(300);
        await click('[data-act="cab-local-start"]'); await wait(1800);
        check('project cabinet box points to the company card', (await text('#cab-box')).includes('карточке организации'));
        await js(`document.querySelector('[data-act="discard"]').click()`); await wait(200);
        await tab('orgs');
        await click(`#app :is(.org-t, .org-list) [data-act="open-org"][data-id="${oid}"]`); await wait(1200); await js(`document.querySelector('.org-dos [data-act="open-org"][data-edit]')?.click()`); await wait(500);
        const kid = data().orgs[oid].contacts[0].id;
        await setVal(`#org-login-${kid}`, 'ivanov'); await click(`[data-act="org-cab-open"][data-id="${kid}"]`); await wait(1500);
        const cs = (await js(`window.api.cabinetCustomers()`)).customers || [];
        const c = cs.find(x => x.login === 'ivanov');
        const want = Object.entries(data().projects).filter(([, p]) => p.customerId === oid).map(([pid]) => pid).sort();
        check('the login sees all 3 projects', c && c.projectIds.slice().sort().join() === want.join(), JSON.stringify(c?.projectIds));
        check('the contact keeps the login', data().orgs[oid].contacts[0].cabinetId === c?.id);
        check('the password is shown once', (await text('#org-cab')).includes('Пароль'));
        check('unpublished projects are named', (await text('#org-cab')).includes('Не опубликованы'));
        await js(`document.querySelector('#org-cab').scrollIntoView()`); await wait(200);
        await shot('49-04-cabinet');
        await js(`document.querySelector('[data-act="discard"]').click()`); await wait(200);
        await js(`window.api.write([{ type: 'update', col: 'projects', id: 'v49-p3', data: { customerId: '', client: 'Другой' } }], { action: 'test' })`); await wait(400);
        await tab('projects');
        await js(`document.querySelector('[data-act="project-back"]')?.click()`); await wait(150);
        await click('[data-act="open-project"][data-id="v49-p3"]'); await wait(500);
        await setVal('#pr-client', 'АО «Пример-Девелопмент»'); await save(); await wait(1200);
        const c2 = ((await js(`window.api.cabinetCustomers()`)).customers || []).find(x => x.login === 'ivanov');
        check('a project given to the customer joins the login', c2?.projectIds.includes('v49-p3'), JSON.stringify(c2?.projectIds));
      });

      // ---------- 4.11 ----------
      await step('4.11: payments under a supplier contract — paid and the balance', async () => {
        await tab('orgs');
        const [id] = orgByName('ООО «СтройПоставка»');
        await click(`#app :is(.org-t, .org-list) [data-act="open-org"][data-id="${id}"]`); await wait(300); await js(`document.querySelector('.org-dos [data-act="open-org"][data-edit]')?.click()`); await wait(500); // 4.67: a wide screen opens the dossier first
        await setVal('#org-pay-s-0', '250 000'); await setVal('#org-pay-n-0', 'п/п 41');
        await click('[data-act="org-pay-add"][data-i="0"]'); await wait(200);
        check('the line shows paid and the balance', (await text('[data-pay="0"]')).replace(/\s/g, '').includes('остаток1000000,5'), (await text('[data-pay="0"]')).replace(/\s+/g, ' '));
        await click('[data-act="org-pay-add"][data-i="0"]'); await wait(200);
        check('an empty sum is refused', (await js(`document.querySelectorAll('[data-pay="0"] .pay-chip').length`)) === 1);
        await shot('411-01-payments');
        await save();
        const c = data().orgs[id].contracts[0];
        check('saved: one payment 250 000 with its note', c.payments?.length === 1 && c.payments[0].sum === 250000 && c.payments[0].note === 'п/п 41', JSON.stringify(c.payments));
        await js(`document.querySelector('[data-act="org-close"]')?.click()`); await wait(300); // back from the dossier to the table
        check('the table shows the balance', (await js(`[...document.querySelectorAll('#app :is(.org-t tr.row, .org-li)')].find(r => r.textContent.includes('СтройПоставка'))?.textContent || ''`)).replace(/\s/g, '').includes('1000000'));
      });

      await step('4.11: a freelancer linked to his firm; the firm card lists him', async () => {
        const [id] = orgByName('ООО «СтройПоставка»');
        await click('[data-act="new-contractor"]'); await wait(500);
        check('the contractor form offers the firm', await js(`[...document.querySelectorAll('#c-org option')].some(o => o.value === '${id}')`));
        await setVal('#c-name', 'Сидоров Пётр'); await setVal('#c-org', id);
        await save();
        const c = Object.values(data().contractors).find(x => x.name === 'Сидоров Пётр');
        check('orgId saved', c?.orgId === id, JSON.stringify(c));
        await tab('orgs');
        await click(`#app :is(.org-t, .org-list) [data-act="open-org"][data-id="${id}"]`); await wait(300); await js(`document.querySelector('.org-dos [data-act="open-org"][data-edit]')?.click()`); await wait(500); // 4.67: a wide screen opens the dossier first
        check('the firm card lists the person', (await text('#dform')).includes('Сидоров Пётр'));
        await js(`document.querySelector('[data-act="discard"]').click()`); await wait(200);
      });

      await step('4.11: a finished project is read-only in the cabinet; «Запросить повторное открытие» → «Открыть проект снова»', async () => {
        const v = await js(`window.api.cabinetGet()`), port = v.local?.port;
        check('local cabinet running', !!port);
        const r = await js(`window.api.cabinetCustomerCreate({ name: 'Заказчик 4.11', login: 'zak411', projectIds: ['demo-p1'] })`);
        await js(`window.api.write([{ type: 'update', col: 'projects', id: 'demo-p1', data: { status: 'done' } }], { action: 'test' })`); await wait(400);
        await js(`window.api.cabinetPublish('demo-p1')`); await wait(500);
        const lr = await fetch(`http://127.0.0.1:${port}/login`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ login: 'zak411', password: r.password }) });
        const cookie = (lr.headers.get('set-cookie') || '').split(';')[0];
        const page = await fetch(`http://127.0.0.1:${port}/p/demo-p1`, { headers: { Cookie: cookie } }).then(x => x.text());
        check('the page says read-only', page.includes('только просмотр'));
        check('no answer forms, a reopen form', !/c\/question"/.test(page) && !/c\/answer"/.test(page) && /c\/reopen"/.test(page));
        const csrf = (page.match(/name="csrf" value="([^"]+)"/) || [])[1];
        const post = (u, body) => fetch(`http://127.0.0.1:${port}${u}`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie, Origin: `http://127.0.0.1:${port}` }, body: new URLSearchParams(body) });
        const q = await post('/c/question', { csrf, project: 'demo-p1', text: 'Можно ещё вопрос?' });
        check('a question is refused with «closed»', /ok=closed/.test(q.headers.get('location') || ''), q.status + ' ' + q.headers.get('location'));
        const ro = await post('/c/reopen', { csrf, project: 'demo-p1', text: 'Нужна корректировка по замечаниям экспертизы' });
        check('the reopen request is taken', /ok=reopen/.test(ro.headers.get('location') || ''), ro.status + ' ' + ro.headers.get('location'));
        const again = await fetch(`http://127.0.0.1:${port}/p/demo-p1`, { headers: { Cookie: cookie } }).then(x => x.text());
        check('the page says the request was sent', again.includes('Запрос на повторное открытие отправлен'));
        await js(`window.api.cabinetSync()`); await wait(1200);
        await tab('projects');
        await js(`document.querySelector('[data-act="project-back"]')?.click()`); await wait(150);
        await click('[data-act="open-project"][data-id="demo-p1"]'); await wait(400);
        await click('[data-act="dtab"][data-id="cust"]'); await wait(1500);
        check('the GIP sees the request with «Открыть проект снова»', (await text('#cab-box')).includes('Просьба открыть проект снова') && await js(`!!document.querySelector('[data-act="cab-reopen"]')`));
        await shot('411-02-reopen');
        await click('[data-act="cab-reopen"]'); await wait(1500);
        check('the project is back to «На доработке»', data().projects['demo-p1'].status === 'revision', data().projects['demo-p1'].status);
        const open = await fetch(`http://127.0.0.1:${port}/p/demo-p1`, { headers: { Cookie: cookie } }).then(x => x.text());
        check('the customer can write again', !open.includes('только просмотр') && /c\/question"/.test(open));
        await js(`document.querySelector('[data-act="discard"]')?.click()`); await wait(200);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
