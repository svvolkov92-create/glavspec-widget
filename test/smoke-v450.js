'use strict';
// 4.50 walkthrough: «Выпуск» in the card — files frozen under a number, the tags of the files, shown to the customer.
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
      const tid = 'demo-t8', pid = 'demo-p2';
      const put = async name => js(`window.api.attachBytes(${JSON.stringify(pid)}, ${JSON.stringify(name)}, new TextEncoder().encode('%PDF-1.4 ' + ${JSON.stringify(name)})).then(r => r.file)`);
      const f1 = await put('ВК.pdf'), f2 = await put('ВК-ПЗ.pdf');
      await js(`window.api.write([{ type: 'update', col: 'tasks', id: ${JSON.stringify(tid)}, data: { files: ${JSON.stringify([f1, f2])} } }], { action: 'test' })`); await wait(500);

      await step('the card offers «Выпустить…»; the issue freezes the picked files', async () => {
        await act('open-task', { id: tid }); await wait(500);
        check('«Выпуски» and «Выпустить…» in the card', await js(`!!document.querySelector('#tf-box .iss-box [data-act="iss-new"]')`));
        await click('#tf-box [data-act="iss-new"]'); await wait(300);
        await js(`(() => { document.querySelectorAll('input[name="is-f"]')[1].checked = false; document.getElementById('is-note').value = 'Первый выпуск'; })()`);
        await click('.modal-back form button[type="submit"]'); await wait(700);
        const t = data().tasks[tid];
        check('issue № 1 with one file, shown to the customer', (t.issues || []).length === 1 && t.issues[0].n === 1 && t.issues[0].files.length === 1 && t.issues[0].files[0].id === f1.id && t.issues[0].public === true, JSON.stringify(t.issues));
        check('the file is tagged «в выпуске № 1»', /в выпуске № 1/.test(await js(`document.getElementById('tf-box').textContent`)));
      });

      await step('a new file with the same name is «новая версия»; the second issue gets № 2', async () => {
        const f3 = await put('ВК.pdf');
        const cur = data().tasks[tid];
        await js(`window.api.write([{ type: 'update', col: 'tasks', id: ${JSON.stringify(tid)}, data: { files: ${JSON.stringify([...cur.files.filter(f => f.id !== f1.id), f3])} } }], { action: 'test' })`); await wait(500);
        await act('open-task', { id: tid }); await wait(500);
        check('«новая версия» beside the new file', /новая версия/.test(await js(`document.getElementById('tf-box').textContent`)));
        await shot('450-01-card');
        await click('#tf-box [data-act="iss-new"]'); await wait(300);
        check('the dialog proposes № 2', /Выпуск № 2/.test(await js(`document.querySelector('.modal-back h2').textContent`)));
        await click('.modal-back form button[type="submit"]'); await wait(700);
        check('two issues', (data().tasks[tid].issues || []).length === 2);
        await click('#tf-box [data-act="iss-public"]'); await wait(600);
        check('«Убрать из кабинета» hides the newest from the customer', data().tasks[tid].issues[1].public === false, JSON.stringify(data().tasks[tid].issues.map(x => x.public)));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
