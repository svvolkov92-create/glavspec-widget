'use strict';
// 4.51 walkthrough: the proposals of the neural network (MCP) in «Мой день» and «Настройки → ИИ по MCP».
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
      // A server is faked in the window: its view carries the proposals, the MCP commands are recorded.
      await js(`(() => {
        window.__mcpCalls = [];
        window.__props = [
          { id: 'pr1', kind: 'deadline', text: 'Перенести «ВК» 01.12 → 15.01 (Задержка исходных данных)', why: 'Нет исходных', projectId: 'demo-p2', taskId: 'demo-t8', by: 'Смирнова О.', via: 'LM Studio', at: new Date().toISOString(), canDecide: true },
          { id: 'pr2', kind: 'task', text: 'Новая карточка «КЖ»', why: '', projectId: 'demo-p2', taskId: '', by: 'Смирнова О.', via: 'LM Studio', at: new Date().toISOString(), canDecide: false },
        ];
        const g = window.api.getData;
        const remote = () => ({ online: true, pending: 0, conflicts: 0, failed: [], url: 'https://pult.test', server: { name: 'Тест', version: '1.24.0', mcp: { on: true, proposals: window.__props } } });
        window.api.getData = async () => ({ ...(await g()), remote: remote() });
        window.api.serverInfo = async () => ({ mode: 'server', ...remote(), conflicts: [] });
        window.api.mcpCall = async (fn, ...args) => {
          window.__mcpCalls.push([fn, ...args]);
          if (fn === 'mcpTokens') return { ok: true, on: true, url: 'https://pult.test/mcp', tokens: window.__tok ? [{ id: 'abcdefabcdef', userId: 'u-gip', name: 'LM Studio', created: new Date().toISOString(), used: null }] : [], all: [] };
          if (fn === 'mcpTokenNew') { window.__tok = true; return { ok: true, token: 'pmcp_TESTKEY' }; }
          if (fn === 'mcpTokenDel') { window.__tok = false; return { ok: true }; }
          if (fn === 'aiProposalDecide') { window.__props = window.__props.filter(x => x.id !== args[0]); return { ok: true }; }
          return { ok: true };
        };
      })()`);
      await js(`window.api.write([{ type: 'update', col: 'tasks', id: 'demo-t8', data: { note: 'обновить вид' } }], { action: 'test' })`); await wait(700);

      await step('«Мой день» shows the proposals; the GIP accepts', async () => {
        await act('tab', { id: 'day' }); await wait(600);
        const rows = await js(`document.querySelectorAll('.day-row.ai-prop').length`);
        check('two proposals in «Сначала это»', rows === 2, String(rows));
        check('«Принять» only where he decides; the other «ждёт ГИПа»', await js(`document.querySelectorAll('[data-act="ai-prop"][data-v="1"]').length === 1 && /ждёт ГИПа/.test(document.querySelectorAll('.day-row.ai-prop')[1].textContent)`));
        await shot('451-01-day');
        await click('[data-act="ai-prop"][data-v="1"]'); await wait(900);
        const calls = await js(`JSON.stringify(window.__mcpCalls)`);
        check('accept is sent to the server', calls.includes('["aiProposalDecide","pr1",true]'), calls);
        check('the accepted one is gone after the refresh', await js(`document.querySelectorAll('.day-row.ai-prop').length`) === 1);
      });

      await step('Settings → «ИИ по MCP»: a key is shown once with its config', async () => {
        await act('settings', { sec: 'mcp' }); await wait(400);
        await act('set-cat', { v: 'mcp' }); await wait(700);
        check('the section is there with the switch', await js(`!!document.querySelector('#mcp-box [data-act="mcp-switch"]')`));
        await click('#mcp-box [data-act="mcp-new"]'); await wait(300);
        await type('#m-text', 'LM Studio');
        await click('.modal-back form button[type="submit"]'); await wait(800);
        const conf = await js(`document.getElementById('mcp-conf')?.value || ''`);
        check('config with the address and the key', conf.includes('https://pult.test/mcp') && conf.includes('Bearer pmcp_TESTKEY'), conf);
        check('the key is in «Мои подключения»', /Мои подключения/.test(await js(`document.getElementById('mcp-box').textContent`)));
        await shot('451-02-settings');
        await click('#mcp-box [data-act="mcp-del"]'); await wait(700);
        check('removed: the key and its config are gone', await js(`!document.getElementById('mcp-conf') && !/Мои подключения/.test(document.getElementById('mcp-box').textContent)`));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
