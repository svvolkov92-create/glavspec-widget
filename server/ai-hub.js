'use strict';
// 4.29: the connector of the team's own neural network (a local model, e.g. Qwen 8B on an office computer with a
// video card). The office computer is usually not reachable from the internet, so the server does not call it — the
// Пульт on that computer (the «AI node») takes the requests from here and returns the answers:
//   GET  /api/ai/next    (Authorization: Bearer <node key>) — waits up to 25 s, gives { job } or { job: null }
//   POST /api/ai/result  { id, text } | { id, error }
// The node key is made by the GIP («Сервер Пульта → ИИ»), kept in <data>/ai.json (0600), not in the base and its copies.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

module.exports = function createAiHub({ dataDir, now = () => Date.now() }) {
  const file = path.join(dataDir, 'ai.json');
  let conf = { key: '', customer: true, model: '' };
  try { conf = { ...conf, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* not set up yet */ }
  const save = () => {
    fs.writeFileSync(file + '.tmp', JSON.stringify(conf));
    fs.renameSync(file + '.tmp', file);
    try { fs.chmodSync(file, 0o600); } catch { /* Windows */ }
  };
  const safeEqual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

  let lastSeen = 0, nodeModel = '', nodeName = '';
  const queue = [];                 // jobs not yet taken: { id, messages, options, resolve, reject, at }
  const taken = new Map();          // id → job, given to the node and not answered yet
  const waiting = new Set();        // nodes waiting in /api/ai/next
  const stats = { asked: 0, answered: 0, failed: 0 };
  const ONLINE_MS = 60_000, JOB_MS = 120_000;

  const online = () => !!conf.key && now() - lastSeen < ONLINE_MS;
  const nodeAuth = req => { const h = String(req.headers.authorization || ''); return !!conf.key && h.startsWith('Bearer ') && safeEqual(h.slice(7), conf.key); };

  function give() {
    while (queue.length && waiting.size) {
      const w = waiting.values().next().value;
      waiting.delete(w);
      const job = queue.shift();
      taken.set(job.id, job);
      w(job);
    }
  }
  function fail(job, message) {
    if (!job || job.done) return;
    job.done = true; clearTimeout(job.timer); taken.delete(job.id);
    const i = queue.indexOf(job);
    if (i >= 0) queue.splice(i, 1);
    stats.failed++; job.reject(new Error(message));
  }

  /**
   * Asks the model. Rejects at once when no node is connected, after `timeout` when it does not answer.
   * @param {{ role: string, content: string }[]} messages
   * @param {{ timeout?: number, maxTokens?: number, temperature?: number }} [options]
   * @returns {Promise<string>}
   */
  function ask(messages, options = {}) {
    if (!online()) return Promise.reject(new Error('ИИ сейчас недоступен: компьютер с нейросетью не на связи.'));
    stats.asked++;
    return new Promise((resolve, reject) => {
      const job = { id: crypto.randomBytes(9).toString('base64url'), messages, options: { maxTokens: options.maxTokens || 700, temperature: options.temperature ?? 0.3 }, resolve, reject, at: now(), done: false, timer: null };
      job.timer = setTimeout(() => fail(job, 'ИИ не ответил вовремя.'), options.timeout || JOB_MS);
      queue.push(job);
      give();
    });
  }

  // The node's side. Returns true when the request was one of these addresses.
  async function route(req, res, p, { json, readBody }) {
    if (p !== '/api/ai/next' && p !== '/api/ai/result') return false;
    if (!nodeAuth(req)) { json(res, 401, { ok: false, message: 'Неверный ключ ИИ-узла — включите узел заново в «Сервер Пульта → ИИ».' }); return true; }
    lastSeen = now();
    const dec = v => { try { return decodeURIComponent(String(v || '')); } catch { return String(v || ''); } };
    nodeModel = dec(req.headers['x-ai-model']).slice(0, 80);
    nodeName = dec(req.headers['x-ai-node']).slice(0, 80);
    if (p === '/api/ai/next') {
      const job = queue.shift();
      if (job) { taken.set(job.id, job); json(res, 200, { ok: true, job: { id: job.id, messages: job.messages, options: job.options } }); return true; }
      if (new URL(req.url, 'http://x').searchParams.get('wait') === '0') { json(res, 200, { ok: true, job: null }); return true; }
      let done = false;
      const finish = j => {
        if (done) { if (j) { taken.delete(j.id); queue.unshift(j); } return; }
        done = true; waiting.delete(finish); clearTimeout(t);
        json(res, 200, { ok: true, job: j ? { id: j.id, messages: j.messages, options: j.options } : null });
      };
      const t = setTimeout(() => finish(null), 25_000);
      waiting.add(finish);
      req.on('close', () => { if (!done) { done = true; waiting.delete(finish); clearTimeout(t); } });
      return true;
    }
    const b = JSON.parse((await readBody(req, 512 * 1024)).toString('utf8') || '{}') || {};
    const job = taken.get(String(b.id || ''));
    if (!job) { json(res, 404, { ok: false, message: 'Запрос не найден — возможно, уже истёк.' }); return true; }
    taken.delete(job.id);
    if (b.error || typeof b.text !== 'string') { fail(job, `Нейросеть не ответила: ${String(b.error || 'пустой ответ').slice(0, 200)}`); json(res, 200, { ok: true }); return true; }
    job.done = true; clearTimeout(job.timer); stats.answered++;
    job.resolve(String(b.text).slice(0, 20_000));
    json(res, 200, { ok: true });
    return true;
  }

  return {
    ask, route, online,
    status: () => ({ online: online(), hasKey: !!conf.key, lastSeen: lastSeen ? new Date(lastSeen).toISOString() : null, model: nodeModel, node: nodeName, customer: conf.customer !== false, queue: queue.length, ...stats }),
    customerOn: () => conf.customer !== false && online(),
    // A new node key (the old one stops working): given once to the computer that becomes the node.
    newKey() { conf.key = crypto.randomBytes(24).toString('base64url'); lastSeen = 0; save(); return conf.key; },
    dropKey() { conf.key = ''; lastSeen = 0; save(); for (const j of [...queue, ...taken.values()]) fail(j, 'ИИ-узел отключён.'); },
    setCustomer(on) { conf.customer = !!on; save(); },
  };
};
