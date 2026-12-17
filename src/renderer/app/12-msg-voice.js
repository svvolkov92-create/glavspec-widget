/* ---------- 4.89: voice messages in chats ---------- */
// 🎤 next to 📎: a click starts the recording, «Отправить» sends it at once, ✕ or Esc throws it away (up to 5 minutes).
// A voice message is an ordinary chat file (Opus in WebM, 32 kbit/s — about 240 KB a minute) with its length and
// a little wave ({ dur, wave } beside the file in the message; an older Пульт or server shows it as a file).
// One player for the whole window: ▶ / ❚❚, a click on the wave jumps there, 1× / 1,5× / 2×.
const AUDIO_TYPES = { webm: 'audio/webm', ogg: 'audio/ogg', opus: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', aac: 'audio/aac' };
const isVoice = f => !!AUDIO_TYPES[extOfName(f?.name)];
const VOICE_MAX = 300; // seconds
const VOICE_BARS = 40;
const voiceCan = key => !!key && !key.startsWith('t:') && !key.startsWith('c:') && msgfCan(key) && !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
const voiceTime = s => { const n = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
// The short text of a message for lists and previews: its text, or what it carries.
function msgShort(m, max = 80) {
  // 4.91: an attached task reads «✓ АР» in the lists, not its token.
  const t = String(quoteSplit(m?.text || '').rest || '').replace(CARD_TOKEN, (x, id) => `✓ ${state.tasks.get(id) ? marksText(state.tasks.get(id)) : 'задача'}`).replace(/\s+/g, ' ').trim();
  if (t) return t.slice(0, max);
  const files = (m?.files || []).filter(f => f && f.id);
  const v = files.find(isVoice);
  if (v) return `🎤 Голосовое${v.dur ? ' ' + voiceTime(v.dur) : ''}`;
  return files.length ? `📎 ${files.length === 1 ? files[0].name : `файлов: ${files.length}`}`.slice(0, max) : '';
}

/* ---------- recording ---------- */
let rec = null;           // { key, mr, stream, chunks, t0, levels, mime, ctx, an, buf, timer }
const voiceFailed = {};   // chat key → { blob, name, dur, wave, error } — kept to try again
let voiceBusy = '';       // the chat key whose voice message is being sent
const voiceBtn = key => (voiceCan(key) ? `<button class="btn ghostbtn sm mc-mic" type="button" data-act="vr-start" title="Голосовое сообщение (до 5 минут)" aria-label="Записать голосовое сообщение">${icon('mic')}</button>` : '');
function voiceBarHtml() {
  const secs = rec ? (Date.now() - rec.t0) / 1000 : 0;
  return `<div class="mc-compose vr-bar" id="vr-bar" role="group" aria-label="Запись голосового сообщения">
    <button class="btn ghostbtn sm" type="button" data-act="vr-cancel" title="Не отправлять (Esc)" aria-label="Не отправлять">✕</button>
    <span class="vr-dot" aria-hidden="true"></span><span class="vr-time num" id="vr-time" aria-live="off">${voiceTime(secs)}</span>
    <span class="vr-wave" id="vr-wave" aria-hidden="true">${(rec?.levels || []).slice(-60).map(l => `<i style="height:${Math.max(2, Math.round(l * 22))}px"></i>`).join('')}</span>
    <span class="hint vr-max">до ${voiceTime(VOICE_MAX)}</span>
    <button class="btn primary sm" type="button" data-act="vr-send">${icon('send')}Отправить</button></div>`;
}
function voicePendHtml(key) {
  if (voiceBusy === key) return '<div class="vr-pend"><span class="hint">🎤 Голосовое отправляется…</span></div>';
  const f = voiceFailed[key];
  if (!f) return '';
  return `<div class="vr-pend err" role="alert"><span>🎤 Голосовое ${voiceTime(f.dur)} не отправлено: ${esc(f.error)}</span><button class="btn sm" type="button" data-act="vr-retry">Отправить ещё раз</button><button class="btn ghostbtn sm" type="button" data-act="vr-drop" aria-label="Удалить запись">✕</button></div>`;
}
const MIC_ERRORS = {
  NotAllowedError: 'Нет доступа к микрофону. Разрешите его Пульту: Windows → «Параметры» → «Конфиденциальность» → «Микрофон» (в браузере — значок замка у адреса).',
  SecurityError: 'Нет доступа к микрофону. Разрешите его Пульту: Windows → «Параметры» → «Конфиденциальность» → «Микрофон» (в браузере — значок замка у адреса).',
  NotFoundError: 'Микрофон не найден — подключите его и попробуйте ещё раз.',
  NotReadableError: 'Микрофон занят другой программой (звонок?) или не отвечает.',
};
async function voiceStart(key = msg.chatId) {
  if (rec || voiceBusy) return;
  if (!voiceCan(key)) return toast('Голосовое здесь не записать.', true);
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch (e) { return toast(MIC_ERRORS[e?.name] || `Микрофон не включился: ${e?.message || e}`, true); }
  if (rec || msg.chatId !== key) { stream.getTracks().forEach(t => t.stop()); return; } // pressed twice, or left the chat meanwhile
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported?.(t)) || '';
  let mr;
  try { mr = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined); }
  catch (e) { stream.getTracks().forEach(t => t.stop()); return toast(`Запись не началась: ${e?.message || e}`, true); }
  const r = { key, mr, stream, chunks: [], t0: Date.now(), levels: [], mime: mr.mimeType || mime || 'audio/webm' };
  mr.ondataavailable = e => { if (e.data?.size) r.chunks.push(e.data); };
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    r.ctx = new AC();
    r.an = r.ctx.createAnalyser(); r.an.fftSize = 512; r.buf = new Uint8Array(r.an.fftSize);
    r.ctx.createMediaStreamSource(stream).connect(r.an);
  } catch { r.an = null; } // no level meter — the recording itself goes on
  mr.start(250);
  rec = r;
  delete voiceFailed[key];
  renderMsg();
  r.timer = setInterval(voiceTick, 100);
}
function voiceLevel() {
  if (!rec?.an) return 0.15;
  rec.an.getByteTimeDomainData(rec.buf);
  let s = 0;
  for (const v of rec.buf) { const x = (v - 128) / 128; s += x * x; }
  return Math.min(1, Math.sqrt(s / rec.buf.length) * 4);
}
function voiceTick() {
  if (!rec) return;
  // The conversation was left or the panel closed: the recording is not sent anywhere.
  if (msg.chatId !== rec.key || !document.getElementById('vr-bar')) { voiceStop(false); return toast('Запись голосового отменена.'); }
  const lv = voiceLevel();
  rec.levels.push(lv);
  const secs = (Date.now() - rec.t0) / 1000;
  const t = document.getElementById('vr-time'); if (t) t.textContent = voiceTime(secs);
  const w = document.getElementById('vr-wave');
  if (w) { const i = document.createElement('i'); i.style.height = `${Math.max(2, Math.round(lv * 22))}px`; w.append(i); while (w.children.length > 60) w.firstChild.remove(); }
  if (secs >= VOICE_MAX) { toast('5 минут — запись остановлена и отправляется.'); voiceStop(true); }
}
function voiceRelease(r) {
  clearInterval(r.timer);
  r.stream.getTracks().forEach(t => t.stop());
  r.ctx?.close?.().catch(() => {});
}
// Levels every 0.1 s → VOICE_BARS heights 0…15 (relative to the loudest moment).
function voiceWave(levels, n = VOICE_BARS) {
  if (!levels.length) return [];
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * levels.length / n), b = Math.max(a + 1, Math.floor((i + 1) * levels.length / n));
    out.push(Math.max(...levels.slice(a, b)));
  }
  const top = Math.max(...out) || 1;
  return out.map(v => Math.round(v / top * 15));
}
async function voiceStop(send) {
  const r = rec;
  if (!r) return;
  rec = null;
  clearInterval(r.timer);
  const stopped = new Promise(res => { r.mr.onstop = res; setTimeout(res, 2000); });
  try { if (r.mr.state !== 'inactive') r.mr.stop(); } catch { /* already stopped */ }
  await stopped;
  voiceRelease(r);
  const dur = Math.round((Date.now() - r.t0) / 100) / 10;
  if (!send) { renderMsg(); return; }
  if (dur < 0.8 || !r.chunks.length) { renderMsg(); return toast('Слишком коротко — говорите хотя бы секунду.'); }
  const blob = new Blob(r.chunks, { type: r.mime.split(';')[0] });
  const ext = /mp4/.test(r.mime) ? 'm4a' : /ogg/.test(r.mime) ? 'ogg' : 'webm';
  const d = new Date(), p2 = n => String(n).padStart(2, '0');
  const stamp = `${p2(d.getDate())}.${p2(d.getMonth() + 1)} ${p2(d.getHours())}-${p2(d.getMinutes())}`;
  await voiceSend(r.key, { blob, name: `Голосовое ${stamp}.${ext}`, dur, wave: voiceWave(r.levels) });
}
async function voiceSend(key, v) {
  const c = chatById(key);
  if (!c) return;
  voiceBusy = key; delete voiceFailed[key];
  renderMsg();
  let error = '';
  try {
    const up = await api.attachBytes(msgfScope(key), v.name, new Uint8Array(await v.blob.arrayBuffer()));
    if (!up?.ok) throw new Error(up?.message || 'файл не загрузился');
    const file = { id: up.file.id, name: up.file.name, size: up.file.size, type: up.file.type || '', dur: v.dur, wave: v.wave };
    // Heard at once from the memory: the bytes are here already.
    if (!viewUrls.has(file.id)) viewUrls.set(file.id, URL.createObjectURL(v.blob));
    const r = await api.chatSend(c.id, withReply(c.id, ''), c.kind === 'project' ? c.projectId : undefined, [file]);
    if (!r?.ok) throw new Error(r?.message || 'не отправлено');
  } catch (e) { error = e?.message || String(e); }
  voiceBusy = '';
  if (error) { voiceFailed[key] = { ...v, error }; renderMsg(); return toast(`Голосовое не отправлено: ${error}`, true); }
  await refresh();
}

/* ---------- listening ---------- */
const vp = { audio: null, scope: '', fid: '', dur: 0, raf: 0, seekTo: null };
const voiceRate = () => { const r = Number(loadLocal('voiceRate', 1)); return [1, 1.5, 2].includes(r) ? r : 1; };
// Bars of a voice message: its own wave, or a quiet even one (an older Пульт sent none).
function voiceBars(f) {
  const w = Array.isArray(f.wave) && f.wave.length ? f.wave : Array.from({ length: VOICE_BARS }, (_, i) => 4 + ((i * 7 + String(f.id).length) % 5));
  return w.map(h => `<i style="height:${Math.max(3, Math.round(Math.min(15, Math.max(0, Number(h) || 0)) / 15 * 22))}px"></i>`).join('');
}
function voiceHtml(scope, f, attrs) {
  const on = vp.fid === f.id && vp.audio && !vp.audio.paused;
  return `<div class="vm${on ? ' play' : ''}" data-vfid="${esc(f.id)}">
    <button class="vm-play" type="button" data-act="vm-play" data-scope="${esc(scope)}" data-fid="${esc(f.id)}" data-name="${esc(f.name)}" data-dur="${Number(f.dur) || 0}"${attrs} aria-label="${on ? 'Пауза' : 'Слушать голосовое'}${f.dur ? ', ' + voiceTime(f.dur) : ''}">${on ? '❚❚' : '▶'}</button>
    <span class="vm-wave" data-act="vm-seek" data-scope="${esc(scope)}" data-fid="${esc(f.id)}" data-name="${esc(f.name)}" data-dur="${Number(f.dur) || 0}" title="Нажмите, чтобы перейти к месту">${voiceBars(f)}</span>
    <span class="vm-time num">${f.dur ? voiceTime(f.dur) : ''}</span>
    <button class="vm-rate" type="button" data-act="vm-rate" title="Скорость">${String(voiceRate()).replace('.', ',')}×</button></div>`;
}
function vpAudio() {
  if (vp.audio) return vp.audio;
  const a = vp.audio = new Audio();
  a.preload = 'auto';
  // A recording from the browser has no length in its header: ask for the end once, the browser finds it.
  a.addEventListener('loadedmetadata', () => { if (a.duration === Infinity) { a.currentTime = 1e7; a.addEventListener('timeupdate', function fix() { a.removeEventListener('timeupdate', fix); a.currentTime = vp.seekTo || 0; vp.seekTo = null; }); } else if (vp.seekTo) { a.currentTime = vp.seekTo; vp.seekTo = null; } });
  a.addEventListener('play', vpPaint); a.addEventListener('pause', vpPaint);
  a.addEventListener('ended', () => { vpPaint(); vpProgress(0); });
  a.addEventListener('error', () => { if (vp.fid) toast('Голосовое не воспроизводится на этом компьютере.', true); });
  return a;
}
const vpLen = () => { const d = vp.audio?.duration; return Number.isFinite(d) && d > 0 ? d : vp.dur || 0; };
function vpProgress(frac) {
  for (const el of document.querySelectorAll(`.vm[data-vfid="${CSS.escape(vp.fid)}"]`)) {
    const bars = el.querySelectorAll('.vm-wave i'), n = bars.length, k = Math.round(frac * n);
    bars.forEach((b, i) => b.classList.toggle('on', i < k));
    const t = el.querySelector('.vm-time');
    if (t) t.textContent = frac > 0 && vp.audio && !vp.audio.ended ? voiceTime(vp.audio.currentTime) : vp.dur ? voiceTime(vp.dur) : '';
  }
}
function vpPaint() {
  for (const el of document.querySelectorAll('.vm')) {
    const on = el.dataset.vfid === vp.fid && vp.audio && !vp.audio.paused;
    el.classList.toggle('play', on);
    const b = el.querySelector('.vm-play'); if (b) b.textContent = on ? '❚❚' : '▶';
  }
  cancelAnimationFrame(vp.raf);
  if (vp.audio && !vp.audio.paused) {
    const step = () => { const L = vpLen(); vpProgress(L ? Math.min(1, vp.audio.currentTime / L) : 0); vp.raf = requestAnimationFrame(step); };
    step();
  }
}
async function voicePlay(scope, fid, name, dur, at = null) {
  const a = vpAudio();
  if (vp.fid === fid && a.src) {
    if (at !== null && vpLen()) a.currentTime = at * vpLen();
    if (a.paused) a.play().catch(e => toast(`Не воспроизводится: ${e?.message || e}`, true)); else if (at === null) a.pause();
    return;
  }
  a.pause();
  const prev = vp.fid;
  Object.assign(vp, { scope, fid, dur: Number(dur) || 0, seekTo: at !== null && dur ? at * dur : null });
  if (prev) { const old = vp.fid; vp.fid = prev; vpProgress(0); vp.fid = old; }
  let url;
  try { url = await viewUrl(scope, fid, name); } catch (e) { vp.fid = ''; return toast(e?.message || 'Не удалось прочитать запись.', true); }
  if (vp.fid !== fid) return; // another one was pressed meanwhile
  a.src = url;
  a.playbackRate = voiceRate();
  a.play().catch(e => { if (e?.name !== 'AbortError') toast(`Не воспроизводится: ${e?.message || e}`, true); });
}
// The blob of a voice message gets its audio type (viewUrl knows pictures and PDF).
const viewUrlType = name => VIEW_TYPES[extOfName(name)] || AUDIO_TYPES[extOfName(name)] || 'application/octet-stream';

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && rec) { e.preventDefault(); e.stopPropagation(); voiceStop(false); }
}, true);
// Leaving the window mid-recording: the microphone is let go.
window.addEventListener('pagehide', () => { if (rec) voiceStop(false); });

onAct({
  'vr-start': () => voiceStart(msg.chatId),
  'vr-cancel': () => voiceStop(false),
  'vr-send': () => voiceStop(true),
  'vr-retry': () => { const f = voiceFailed[msg.chatId]; if (f) voiceSend(msg.chatId, f); },
  'vr-drop': () => { delete voiceFailed[msg.chatId]; renderMsg(); },
  'vm-play': ({ el }) => voicePlay(el.dataset.scope, el.dataset.fid, el.dataset.name, el.dataset.dur),
  'vm-seek': ({ el, e }) => { const r = el.getBoundingClientRect(); const at = Math.min(0.99, Math.max(0, ((e?.clientX ?? r.left) - r.left) / (r.width || 1))); voicePlay(el.dataset.scope, el.dataset.fid, el.dataset.name, el.dataset.dur, at); },
  'vm-rate': () => {
    const next = { 1: 1.5, 1.5: 2, 2: 1 }[voiceRate()] || 1;
    saveLocal('voiceRate', next);
    if (vp.audio) vp.audio.playbackRate = next;
    for (const b of document.querySelectorAll('.vm-rate')) b.textContent = `${String(next).replace('.', ',')}×`;
  },
});
