'use strict';
// 4.40 — «Экспертиза» is only a link to the outside table of remarks (Google Таблицы…); the block «Изменения (РВИ)»
// is gone. (4.15–4.39 kept cycles and remarks in the base — they stay there untouched, the window no longer shows them.)
const electron = require('electron');
const { app } = electron;
const fs = require('node:fs');
const path = require('node:path');

const outDir = process.argv.at(-1);
const log = [];
const wait = ms => new Promise(r => setTimeout(r, ms));
const check = (name, ok, extra = '') => log.push(`${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
electron.dialog.showSaveDialog = async (_w, o) => ({ canceled: false, filePath: path.join(outDir, path.basename(o.defaultPath)) });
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
      const ex = () => data().projects['demo-p1'].expertise || {};
      const page = () => js(`document.querySelector('#app')?.textContent || ''`);

      await step('the block is a place for the link; no «Изменения (РВИ)»', async () => {
        await js(`window.AppBridge.openTarget('project:demo-p1')`); await wait(700);
        check('«Экспертиза» with the field for the link, no cycles or remarks', (await page()).includes('Экспертиза') && await js(`!!document.querySelector('[data-ex-url="demo-p1"]') && !document.querySelector('[data-act="ex-cycle-new"], [data-act="ex-new"], .ex-kpis, .ex-t')`));
        check('no «Изменения (РВИ)» block', !(await page()).includes('Изменения (РВИ)') && await js(`!document.querySelector('[data-act="rvi-new"]')`));
        check('says the link is not given yet', (await js(`[...document.querySelectorAll('.pt-block, section')].find(x => x.textContent.includes('Экспертиза') && x.querySelector('[data-ex-url]'))?.textContent || ''`)).includes('ссылка не указана'));
      });

      await step('a wrong link is refused, a right one saved and opened', async () => {
        await setVal('[data-ex-url="demo-p1"]', 'docs.google.com/spreadsheets/d/abc'); await wait(500);
        check('without https:// — refused, the field marked', !ex().url && await js(`document.querySelector('[data-ex-url="demo-p1"]').classList.contains('field-bad')`));
        const url = 'https://docs.google.com/spreadsheets/d/1AbC_test/edit#gid=0';
        await setVal('[data-ex-url="demo-p1"]', url); await wait(700);
        check('the link saved in the project', ex().url === url, JSON.stringify(ex()));
        check('the title shows the site', (await page()).includes('docs.google.com'));
        await js(`window.__opened = []; window.api.openExternal = u => { window.__opened.push(u); return Promise.resolve({ ok: true }); }`);
        await click('[data-act="ex-link-open"][data-id="demo-p1"]'); await wait(200);
        check('«Открыть таблицу замечаний» opens the link', (await js(`window.__opened`))[0] === url);
        await js(`document.querySelector('[data-ex-url]')?.closest('section, .pt-block')?.scrollIntoView({ block: 'start' })`); await wait(200);
        await shot('440-01-expertise-link');
      });

      await step('someone who cannot edit the project sees only the button', async () => {
        const spec = await js(`[...window.AppBridge.state.users.values()].find(u => u.role === 'specialist')?.id || ''`);
        await js(`window.api.switchUser(${JSON.stringify(spec)})`); await wait(800);
        await js(`window.AppBridge.openTarget('project:demo-p1')`); await wait(700);
        const st = await js(`({ field: !!document.querySelector('[data-ex-url]'), btn: !!document.querySelector('[data-act="ex-link-open"]') })`);
        check('no field, the button is there', !st.field && st.btn, JSON.stringify(st));
        await js(`window.api.switchUser('u-gip')`); await wait(700);
      });

      await step('an empty field takes the link away', async () => {
        await js(`window.AppBridge.openTarget('project:demo-p1')`); await wait(700);
        await setVal('[data-ex-url="demo-p1"]', ''); await wait(700);
        check('no link in the project', !ex().url && !(await js(`!!document.querySelector('[data-act="ex-link-open"]')`)), JSON.stringify(ex()));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
