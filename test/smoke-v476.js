'use strict';
// 4.76 walkthrough: «Создать» opens in full view (nothing on top of it), «＋ Проект» right on the «Проекты» page.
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
      win.setSize(1300, 860); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(900);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      // Is the menu seen: every item's centre is the topmost element there (nothing covers it) and inside the window.
      const seen = sel => js(`(() => { const m = document.querySelector(${JSON.stringify(sel)}); if (!m || m.hidden) return 'hidden';
        const mr = m.getBoundingClientRect(); if (mr.left < 0 || mr.top < 0 || mr.right > innerWidth || mr.bottom > innerHeight) return 'the menu is out of the window';
        // a long menu scrolls inside itself: only the items in its visible part are looked at
        const bad = []; for (const b of m.querySelectorAll('button')) { if (!b.offsetParent) continue; const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
          if (y < mr.top || y > mr.bottom) continue;
          if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) { bad.push('out: ' + b.textContent.trim().slice(0, 20)); continue; }
          const top = document.elementFromPoint(x, y); if (!b.contains(top)) bad.push(b.textContent.trim().slice(0, 20) + ' под ' + (top?.className || top?.tagName)); }
        return bad.join('; '); })()`);

      for (const [w, h, nav] of [[1300, 860, 'left'], [1000, 700, 'left'], [1300, 860, 'mini']]) {
        await step(`«Создать» in full view — ${w}×${h}, ${nav}`, async () => {
          win.setSize(w, h); await wait(500);
          if (nav === 'mini') { await js(`document.querySelector('[data-act="nav-mini"]')?.click()`); await wait(400); }
          for (const tab of ['day', 'projects']) {
            await act('tab', { id: tab }); await wait(500);
            await click('#btn-create'); await wait(300);
            const r = await seen('#create-menu');
            check(`${tab}: every item seen, none covered`, r === '', r);
            await shot(`v476-create-${w}-${nav}-${tab}`);
            await js(`document.querySelector('#btn-create').click()`); await wait(200);
          }
          await click('#btn-file'); await wait(300);
          const rf = await seen('#file-menu');
          check('«Отчёты и данные»: every item seen, none covered', rf === '', rf);
          await shot(`v476-file-${w}-${nav}`);
          await js(`document.querySelector('#btn-file').click()`); await wait(200);
          if (nav === 'mini') { await js(`document.querySelector('[data-act="nav-mini"]')?.click()`); await wait(300); }
        });
      }

      await step('«＋ Проект» on the «Проекты» page opens a new project', async () => {
        win.setSize(1300, 860); await wait(400);
        await act('tab', { id: 'projects' }); await wait(500);
        check('the button is there', await visible('.proj-top [data-act="new-project"]'));
        await click('.proj-top [data-act="new-project"]'); await wait(600);
        check('«Новый проект» opened', /Новый проект/.test(await txt('#drawer, .drawer')), (await txt('#drawer, .drawer')).slice(0, 80));
        await shot('v476-new-project');
        await js(`document.querySelector('[data-act="discard"], [data-act="close-drawer"]')?.click()`); await wait(300);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
