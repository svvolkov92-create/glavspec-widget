'use strict';
// 4.51: the Пульт server as an MCP server — personal keys, reading with the person's rights, proposals that only
// the project's GIP turns into changes.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../server/pult-server.js');

const now = new Date().toISOString();
const DATA = {
  version: 1,
  users: {
    'u-gip': { name: 'Волков С.В.', role: 'gip', directions: [], createdAt: now },
    'u-gip2': { name: 'Петров А.', role: 'gip', directions: [], createdAt: now },
    'u-spec': { name: 'Смирнова О.', role: 'specialist', directions: ['ar'], chiefId: 'u-gip', createdAt: now },
  },
  projects: {
    p1: { name: 'Цех', code: '25-047', gipId: 'u-gip', members: ['u-spec'], status: 'p_work', contract: { no: '47-П', sum: 9000000 } },
    p2: { name: 'Склад', code: '25-050', gipId: 'u-gip2', members: [] },
  },
  tasks: {
    t1: { projectId: 'p1', sections: ['АР'], section: 'АР', title: '', ownerId: 'u-spec', status: 'in_progress', start: '2026-01-10', finish: '2026-02-01', budget: 300000, history: [], comments: [] },
    t2: { projectId: 'p2', sections: ['ЭОМ'], section: 'ЭОМ', title: '', ownerId: 'u-gip2', status: 'not_started', start: '2026-11-01', finish: '2027-03-20', budget: 200000, history: [] },
  },
  contractors: {}, chats: {}, depts: {},
};

function start() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pult-mcp-'));
  const app = createServer({ dataDir: dir, port: 0, host: '127.0.0.1', configFile: path.join(dir, 'none.json'), publicUrl: 'https://pult.example.ru' });
  return new Promise(resolve => app.server.listen(0, '127.0.0.1', () => {
    const base = `http://127.0.0.1:${app.server.address().port}`;
    const call = async (method, p, body, tok, headers = {}) => {
      const r = await fetch(base + p, { method, headers: { 'X-Pult-Protocol': '3', 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await r.text();
      let json = null; try { json = JSON.parse(text); } catch { /* empty */ }
      return { status: r.status, body: json, headers: r.headers };
    };
    const rpc = async (tok, fn, ...args) => (await call('POST', '/api/rpc', { fn, args }, tok)).body;
    let n = 0;
    const mcp = async (tok, method, params) => (await call('POST', '/mcp', { jsonrpc: '2.0', id: ++n, method, ...(params ? { params } : {}) }, tok, { Accept: 'application/json, text/event-stream' })).body;
    const tool = async (tok, name, args) => {
      const r = await mcp(tok, 'tools/call', { name, arguments: args });
      return { isError: r.result?.isError, data: r.result ? JSON.parse(r.result.content[0].text) : r.error };
    };
    resolve({ app, call, rpc, mcp, tool, stop: () => new Promise(r => { app.close(); app.server.closeAllConnections?.(); app.server.close(() => r()); }) });
  }));
}

test('MCP: personal keys, reading with the person rights, proposals decided by the project GIP', async () => {
  const s = await start();
  try {
    const setup = await s.call('POST', '/api/setup', { code: s.app.acc.setupCode, login: 'volkov', password: 'secret123', userId: 'u-gip', data: DATA });
    const gip = setup.body.token;
    const join = async (userId, login) => {
      const inv = await s.rpc(gip, 'inviteCreate', userId);
      return (await s.call('POST', '/api/join', { code: inv.code, login, password: 'secret123' })).body.token;
    };
    const spec = await join('u-spec', 'smirnova');
    const gip2 = await join('u-gip2', 'petrov');

    // Off until the GIP turns it on; only the GIP turns it on.
    assert.equal((await s.rpc(spec, 'mcpTokenNew', 'LM Studio')).ok, false);
    assert.equal((await s.rpc(spec, 'mcpSwitch', true)).ok, false);
    assert.equal((await s.rpc(gip, 'mcpSwitch', true)).on, true);
    const view = await s.call('GET', '/api/view', undefined, gip);
    assert.equal(view.body.server.mcp.on, true);

    const kSpec = (await s.rpc(spec, 'mcpTokenNew', 'LM Studio')).token;
    const kGip = (await s.rpc(gip, 'mcpTokenNew', 'Claude')).token;
    const kGip2 = (await s.rpc(gip2, 'mcpTokenNew', 'ИИ')).token;
    assert.match(kSpec, /^pmcp_/);
    assert.ok(!JSON.stringify(s.app.acc).includes(kSpec), 'only the hash of a key is kept');
    const mine = await s.rpc(spec, 'mcpTokens');
    assert.equal(mine.tokens.length, 1);
    assert.equal(mine.url, 'https://pult.example.ru/mcp');
    assert.equal(mine.all, undefined, 'the list of all keys — for the GIP');
    assert.equal((await s.rpc(gip, 'mcpTokens')).all.length, 3);

    // Without a key, with a session token instead of a key, from another site — no.
    assert.equal((await s.call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status, 401);
    assert.equal((await s.call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, spec)).status, 401, 'a Пульт session is not an MCP key');
    assert.equal((await s.call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' }, kSpec, { Origin: 'https://evil.example' })).status, 403);
    assert.equal((await s.call('GET', '/mcp', undefined, kSpec)).status, 405);

    // The handshake.
    const init = await s.mcp(kSpec, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(init.result.protocolVersion, '2025-06-18');
    assert.ok(init.result.capabilities.tools);
    assert.equal((await s.mcp(kSpec, 'initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-06-18');
    assert.equal((await s.call('POST', '/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, kSpec)).status, 202);
    assert.equal((await s.mcp(kSpec, 'nope')).error.code, -32601);
    assert.equal((await s.call('POST', '/mcp', 'not json', kSpec)).body.error?.code ?? -32600, -32600);
    const tools = (await s.mcp(kSpec, 'tools/list')).result.tools.map(t => t.name);
    assert.deepEqual(tools.sort(), ['list_projects', 'list_tasks', 'my_day', 'project_overview', 'propose_comment', 'propose_deadline', 'propose_task', 'search', 'task_details']);

    // Reading — with the rights of the key's person: the specialist sees his project only.
    const projs = await s.tool(kSpec, 'list_projects', {});
    assert.deepEqual(projs.data.map(p => p.code), ['25-047']);
    assert.equal((await s.tool(kSpec, 'project_overview', { project: '25-050' })).isError, true);
    const over = await s.tool(kSpec, 'project_overview', { project: 'Цех' });
    assert.equal(over.data.cards, 1);
    assert.equal(over.data.overdue.length, 1, 'АР is past its finish');
    assert.ok(!JSON.stringify(over.data).includes('9000000'), 'no money in the answers');
    assert.equal((await s.tool(kSpec, 'task_details', { task: 't2' })).isError, true, 'a card of another project is not seen');
    assert.equal((await s.tool(kSpec, 'my_day', {})).data.overdue[0].id, 't1');
    assert.equal((await s.tool(kSpec, 'search', { query: 'эом' })).data.tasks.length, 0);
    assert.equal((await s.tool(kGip2, 'search', { query: 'эом' })).data.tasks.length, 1);
    assert.equal((await s.tool(kSpec, 'list_tasks', { overdue: true })).data.length, 1);

    // Proposals: checked, stored, nothing written.
    assert.equal((await s.tool(kSpec, 'propose_deadline', { task: 't1', finish: '2026-13-01', reason: 'input', why: 'x' })).isError, true);
    assert.equal((await s.tool(kSpec, 'propose_deadline', { task: 't1', finish: '2027-01-15', reason: 'bad', why: 'x' })).isError, true);
    const pd = await s.tool(kSpec, 'propose_deadline', { task: 't1', finish: '2027-01-15', reason: 'input', why: 'Нет исходных от заказчика' });
    assert.equal(pd.data.proposed, true, JSON.stringify(pd.data));
    const pc = await s.tool(kSpec, 'propose_comment', { task: 't1', text: 'Нужны отметки чистого пола' });
    const pt = await s.tool(kSpec, 'propose_task', { project: 'p1', sections: ['КЖ'], finish: '2027-02-01', why: 'В составе нет КЖ' });
    assert.equal(pt.data.proposed, true, JSON.stringify(pt.data));
    assert.equal((await s.tool(kSpec, 'propose_task', { project: 'p2', sections: ['КЖ'], finish: '2027-02-01', why: 'x' })).isError, true, 'not into a project he does not see');
    assert.equal(s.app.store.data.tasks.t1.finish, '2026-02-01', 'nothing changed yet');

    // Who sees them in Пульт: the proposer (cannot decide) and the project's GIP (decides); not the other GIP.
    const pv = async tok => (await s.call('GET', '/api/view', undefined, tok)).body.server.mcp.proposals;
    assert.equal((await pv(spec)).length, 3);
    assert.ok((await pv(spec)).every(x => !x.canDecide));
    assert.equal((await pv(gip2)).length, 0);
    const forGip = await pv(gip);
    assert.equal(forGip.length, 3);
    assert.ok(forGip.every(x => x.canDecide));
    assert.equal((await s.rpc(spec, 'aiProposalDecide', pd.data.id, true)).ok, false, 'the specialist does not decide');
    assert.equal((await s.rpc(gip2, 'aiProposalDecide', pd.data.id, true)).ok, false, 'another project GIP does not decide');

    // Accepted: the change goes through the usual rules as the GIP, with the reason in the card history.
    assert.equal((await s.rpc(gip, 'aiProposalDecide', pd.data.id, true)).ok, true);
    const t1 = s.app.store.data.tasks.t1;
    assert.equal(t1.finish, '2027-01-15');
    assert.equal(t1.history.at(-1).reason, 'input');
    assert.match(t1.history.at(-1).note, /ИИ/);
    assert.equal((await s.rpc(gip, 'aiProposalDecide', pd.data.id, true)).ok, false, 'once');
    assert.equal((await s.rpc(gip, 'aiProposalDecide', pc.data.id, true)).ok, true);
    assert.match(s.app.store.data.tasks.t1.comments.at(-1).text, /ИИ \(LM Studio\): Нужны отметки/);
    assert.equal((await s.rpc(gip, 'aiProposalDecide', pt.data.id, false)).ok, true);
    assert.ok(!Object.values(s.app.store.data.tasks).some(t => t.sections?.includes('КЖ')), 'rejected — not created');
    const pt2 = await s.tool(kGip, 'propose_task', { project: '25-047', sections: ['КЖ'], start: '2027-01-10', finish: '2027-02-01', why: 'В составе нет КЖ' });
    assert.equal((await s.rpc(gip, 'aiProposalDecide', pt2.data.id, true)).ok, true);
    const kj = Object.values(s.app.store.data.tasks).find(t => t.sections?.includes('КЖ'));
    assert.ok(kj && kj.projectId === 'p1' && kj.ownerId === 'u-gip' && kj.finish === '2027-02-01');
    assert.equal((await pv(gip)).length, 0);

    // Revoking: the specialist removes his key; the GIP removes anyone's; a turned-off person's key stops working.
    const id = (await s.rpc(spec, 'mcpTokens')).tokens[0].id;
    assert.equal((await s.rpc(gip2, 'mcpTokenDel', 'zzzzzzzzzzzz')).ok, false);
    assert.equal((await s.rpc(spec, 'mcpTokenDel', id)).ok, true);
    assert.equal((await s.call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' }, kSpec)).status, 401);
    assert.equal((await s.call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' }, kGip2)).status, 200);
    await s.rpc(gip, 'accountDisable', 'u-gip2', true);
    assert.equal((await s.call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' }, kGip2)).status, 401);
    // Turned off by the GIP — no MCP at all.
    await s.rpc(gip, 'mcpSwitch', false);
    assert.equal((await s.call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' }, kGip)).status, 403);
  } finally { await s.stop(); }
});

// The server installer carries every module the server needs (net-guard.js was once missing from a bundle).
test('server installer: every ./module the server requires is copied', () => {
  const sh = fs.readFileSync(path.join(__dirname, '..', 'server', 'build-installer.sh'), 'utf8');
  const seen = new Set(), todo = ['pult-server.js'];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    const src = fs.readFileSync(path.join(__dirname, '..', 'server', f), 'utf8');
    for (const m of src.matchAll(/require\('\.\/([A-Za-z0-9_-]+\.js)'\)/g)) todo.push(m[1]);
  }
  for (const f of seen) assert.ok(sh.includes(`server/${f}`), `build-installer.sh copies server/${f}`);
});
