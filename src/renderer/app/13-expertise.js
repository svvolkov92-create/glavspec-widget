/* ---------- 4.40: «Экспертиза» — only a link to the table of remarks (Google Таблицы, Яндекс Документы…) ---------- */
// The remarks are kept in the shared table, not in the base: the project keeps project.expertise.url.
// The cycles and remarks of 4.15–4.39 (project.expertise.cycles, the collection `remarks`) stay in the base untouched,
// the window no longer shows them.
const canEx = p => A.canManageCatalog(state.me) && !p.archived;
const exUrlOk = s => /^https?:\/\/\S+$/i.test(s) && s.length <= 2000;
const exUrlOf = p => (typeof p?.expertise?.url === 'string' && exUrlOk(p.expertise.url) ? p.expertise.url : '');
const exHost = url => { try { return new URL(url).host.replace(/^www\./, ''); } catch { return ''; } };

function expertiseBlock(p) {
  const url = exUrlOf(p), edit = canEx(p);
  if (!url && !edit) return '';
  const open = url ? `<button class="btn sm" type="button" data-act="ex-link-open" data-id="${esc(p.id)}" title="${esc(url)}">Открыть таблицу замечаний</button>` : '';
  const body = `<div class="let ex"><div class="let-bar ex-link">
    ${edit ? `<input class="ex-url" type="url" data-ex-url="${esc(p.id)}" value="${esc(url)}" placeholder="Ссылка на таблицу замечаний экспертизы (Google Таблицы, Яндекс Документы…)" maxlength="2000" aria-label="Ссылка на таблицу замечаний экспертизы">` : ''}
    ${open}</div>
    ${!url && edit ? '<p class="hint let-empty">Вставьте ссылку на общую таблицу с замечаниями и ответами — она откроется отсюда у всех участников проекта.</p>' : ''}</div>`;
  return auxBlock('ex:' + p.id, 'Экспертиза', `<span class="meta">${url ? esc(exHost(url)) : 'ссылка не указана'}</span>`, body);
}

// Saving the link (on change of the field): an empty field takes the link away.
async function exUrlSave(p, el) {
  const v = el.value.trim();
  if (v === exUrlOf(p)) return;
  if (v && !exUrlOk(v)) { el.classList.add('field-bad'); return toast('Нужна ссылка, начинающаяся с https://', true); }
  el.classList.remove('field-bad');
  const ex = { ...(p.expertise || {}) };
  if (v) ex.url = v; else delete ex.url;
  await write(op.update('projects', p.id, { expertise: ex }), v ? `Экспертиза: ссылка на таблицу замечаний` : 'Экспертиза: ссылка убрана');
}

/* ---------- buttons and links of this part: data-act → handler (dispatched in 38-events.js) ---------- */
onAct({
  'ex-link-open': ({ id }) => {
    const url = exUrlOf(state.projects.get(id));
    if (!url) return;
    if (typeof api.openExternal === 'function') Promise.resolve(api.openExternal(url)).catch(e => toast(e?.message || 'Не удалось открыть ссылку.', true));
    else window.open(url, '_blank', 'noopener');
  },
});
