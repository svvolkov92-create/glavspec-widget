'use strict';
// 4.27 walkthrough: the settings window keeps one size whatever section is open; the GIP fills «Согласие и политика»
// for the cabinet; the customer's person meets the two ticks after the login and gets in only with both.
const electron = require('electron');
const { app } = electron;
const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('../server/cabinet-server.js');

const outDir = process.argv.at(-1);
const log = [];
const wait = ms => new Promise(r => setTimeout(r, ms));
const check = (name, ok, extra = '') => log.push(`${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
try { electron.Notification.isSupported = () => false; } catch { /* Xvfb */ }
const dataDir = path.join(app.getPath('appData'), 'GlavspecWidget');
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ notifyHour: 23 }));
const srvDir = path.join(outDir, 'server-data');
const srv = createServer({ dataDir: srvDir, configFile: path.join(srvDir, 'none.json') });

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, message, line, source) => { if (level >= 2) log.push(`[console ${level}] ${message} (${source}:${line})`); });
  win.webContents.once('did-finish-load', async () => {
    if (win.webContents.getURL().startsWith('data:')) return;
    const js = code => win.webContents.executeJavaScript(code);
    const click = sel => js(`(() => { let el = document.querySelector(${JSON.stringify(sel)}); const m = !el && ${JSON.stringify(sel)}.match(/\\[data-act="tab"\\]\\[data-id="(\\w+)"\\]$/); if (m) { el = document.createElement('button'); el.dataset.act = 'tab'; el.dataset.id = m[1]; document.body.append(el); } if (!el) throw new Error('no ${sel.replace(/'/g, '')}'); el.click(); if (m) el.remove(); })()`); // 4.83: a section off the role's menu opens as from Ctrl+K
    const shot = async name => fs.writeFileSync(path.join(outDir, name + '.png'), (await win.webContents.capturePage()).toPNG());
    const setVal = (sel, v) => js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.message); } };
    let base = '', cookie = '';
    const web = async (method, p, form) => {
      const r = await fetch(base + p, { method, redirect: 'manual', headers: { ...(cookie ? { Cookie: cookie } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: form ? new URLSearchParams(form).toString() : undefined });
      const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      return { status: r.status, location: r.headers.get('location'), text: await r.text() };
    };
    try {
      await new Promise(r => srv.server.listen(0, '127.0.0.1', r));
      base = `http://127.0.0.1:${srv.server.address().port}`;
      win.setSize(1500, 950); await wait(900);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(800);
      const conf = await js(`window.api.cabinetConfigure({ url: ${JSON.stringify(base)}, key: ${JSON.stringify(srv.teamKey())} })`); await wait(500);
      check('cabinet connected', conf.ok, JSON.stringify(conf));

      await step('the settings keep one size', async () => {
        await js(`(() => { const b = document.createElement('button'); b.dataset.act = 'settings'; document.body.append(b); b.click(); b.remove(); })()`); await wait(500);
        const secs = await js(`[...document.querySelectorAll('#set-nav [data-v]')].map(b => b.dataset.v)`);
        const sizes = [];
        for (const s of secs) {
          await js(`document.querySelector('#set-nav [data-v="${s}"]').click()`); await wait(150);
          sizes.push(await js(`(() => { const r = document.querySelector('.settings-modal .modal.settings').getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); })()`));
        }
        check('the same width and height in every section', secs.length > 3 && new Set(sizes).size === 1, `${secs.length} sections: ${[...new Set(sizes)].join(' / ')}`);
        await js(`document.querySelector('#set-nav [data-v="roles"]')?.click()`); await wait(150);
        await shot('427-01-settings-roles');
        await js(`document.querySelector('#set-nav [data-v="cab"]')?.click()`); await wait(150);
        check('«Согласие и политика…» in the cabinet section', await js(`!!document.querySelector('.set-sec[data-sec-id="cab"] [data-act="cab-legal"]')`));
        await shot('427-02-settings-cab');
      });

      await step('the GIP fills the requisites', async () => {
        await click('[data-act="cab-legal"]'); await wait(600);
        check('the form shows the fields, consent is off', await js(`!!document.querySelector('#lg-operator') && !!document.querySelector('#lg-inn') && /выключено/.test(document.querySelector('#lg-t').closest('form').innerText)`));
        await setVal('#lg-operator', 'ООО «Проектная мастерская «Тандем»'); await setVal('#lg-inn', '123');
        await js(`document.querySelector('#lg-t').closest('form').requestSubmit()`); await wait(300);
        check('a wrong INN is refused', /ИНН/.test(await js(`document.querySelector('#lg-err')?.textContent || ''`)));
        await setVal('#lg-inn', '7701234567'); await setVal('#lg-email', 'pd@tandem.ru'); await setVal('#lg-address', 'г. Москва, ул. Примерная, д. 1');
        await shot('427-03-legal-form');
        await js(`document.querySelector('#lg-t').closest('form').requestSubmit()`); await wait(900);
        const L = srv.store.data.legal || {};
        check('saved on the cabinet server', L.operator === 'ООО «Проектная мастерская «Тандем»' && L.inn === '7701234567' && L.rev === 1, JSON.stringify(L));
      });

      await step('the customer meets the two ticks', async () => {
        const c = await js(`window.api.cabinetCustomerCreate({ name: 'Сидоров С.С.', login: 'sidorov', projectIds: [] })`);
        await web('POST', '/login', { login: 'sidorov', password: c.password });
        const gate = await web('GET', '/');
        check('the consent page instead of the projects', /Согласие на обработку персональных данных/.test(gate.text) && /name="pd"/.test(gate.text) && /name="policy"/.test(gate.text) && /Сидоров/.test(gate.text));
        const csrf = gate.text.match(/name="csrf" value="([^"]+)"/)?.[1];
        check('one tick is not enough', (await web('POST', '/c/consent', { csrf, pd: '1' })).status === 400);
        await web('POST', '/c/consent', { csrf, pd: '1', policy: '1' });
        check('both ticks — in', !/name="pd"/.test((await web('GET', '/')).text));
        const pol = await web('GET', '/policy');
        check('the policy page is built from the requisites', pol.status === 200 && /7701234567/.test(pol.text) && /pd@tandem\.ru/.test(pol.text));
        const list = await js(`window.api.cabinetCustomers()`);
        check('the GIP sees the consent was given', list.customers.find(x => x.login === 'sidorov')?.consent?.current === true);
      });
    } catch (e) {
      log.push('[smoke error] ' + e.message);
    }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n') + '\n');
    srv.server.close();
    app.exit(0);
  });
});
require('../src/main.js');
