/* ---------- 4.55: quick dates under the card's dates ---------- */
// «15.12», «15.12.27», «завтра», «послезавтра», «+3» (days from `base`), «пн»…«вс» (the nearest such day, today too).
// Returns ГГГГ-ММ-ДД or ''.
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
function shortDate(text, base = state.today) {
  const v = String(text || '').trim().toLowerCase().replace(/ё/g, 'е');
  const d = new Date((isDate(base) ? base : state.today) + 'T00:00:00');
  const m = v.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?$/);
  if (m) {
    const y = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : state.today.slice(0, 4);
    let iso = `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (!m[3] && iso < state.today) iso = `${Number(y) + 1}${iso.slice(4)}`;
    return isDate(iso) ? iso : '';
  }
  if (v === 'сегодня') return state.today;
  if (v === 'завтра' || v === 'послезавтра') { const t = new Date(state.today + 'T00:00:00'); t.setDate(t.getDate() + (v === 'завтра' ? 1 : 2)); return todayStr(t); }
  if (/^[+-]\d{1,3}$/.test(v)) { d.setDate(d.getDate() + Number(v)); return todayStr(d); }
  const wd = WEEKDAYS.indexOf(v.slice(0, 2));
  if (wd >= 0 && v.length <= 11) { const t = new Date(state.today + 'T00:00:00'); t.setDate(t.getDate() + ((wd - t.getDay() + 7) % 7)); return todayStr(t); }
  return '';
}
const endOfMonth = iso => { const d = new Date((isDate(iso) ? iso : state.today) + 'T00:00:00'); return todayStr(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
// The next end of a project stage after the date — «К концу «Стадия П» · 26.12».
function nextStageEnd(p, after) {
  const list = (p?.phases || []).filter(x => x.key !== 'contract' && isDate(x.finish) && x.finish >= (isDate(after) ? after : state.today)).sort((a, b) => a.finish.localeCompare(b.finish));
  return list[0] ? { date: list[0].finish, label: L.phaseLabel(list[0].key) } : null;
}
function quickDatesHtml(forId, t) {
  const st = nextStageEnd(projectOf(t), t?.finish || state.today);
  return `<div class="qd" data-for="${forId}">
    <button class="btn ghostbtn xs" type="button" data-act="qd" data-v="+1">+1 день</button><button class="btn ghostbtn xs" type="button" data-act="qd" data-v="+7">+1 неделя</button><button class="btn ghostbtn xs" type="button" data-act="qd" data-v="eom">Конец месяца</button>${st ? `<button class="btn ghostbtn xs" type="button" data-act="qd" data-v="${st.date}" title="Конец этапа проекта">К концу «${esc(st.label)}» · ${fmtDate(st.date)}</button>` : ''}
    <input class="qd-in" type="text" inputmode="text" placeholder="или: 15.12, пт, +3" aria-label="Дата коротко: 15.12, пт, +3, завтра"></div>`;
}
function setQuickDate(box, v) {
  const input = document.getElementById(box.dataset.for);
  if (!input) return false;
  const base = isDate(input.value) ? input.value : state.today;
  const iso = v === 'eom' ? endOfMonth(base) : isDate(v) ? v : shortDate(v, base);
  if (!isDate(iso)) return false;
  input.value = iso;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}
onAct({ qd: ({ el }) => { const box = el.closest('.qd'); if (box) setQuickDate(box, el.dataset.v); } });
document.addEventListener('keydown', e => {
  const inp = e.target.closest?.('.qd-in');
  if (!inp || e.key !== 'Enter') return;
  e.preventDefault(); e.stopPropagation();
  const box = inp.closest('.qd');
  // «+3» typed here counts from today, like «пт» and «завтра»; the buttons count from the field's date.
  const iso = shortDate(inp.value, state.today);
  if (!iso) { inp.classList.add('bad'); inp.title = 'Не понял дату — например 15.12, 15.12.27, пт, завтра, +3'; return; }
  inp.classList.remove('bad'); inp.title = '';
  setQuickDate(box, iso);
  inp.value = '';
}, true);
