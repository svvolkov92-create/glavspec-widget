/* ---------- 4.56: the path «Проекты › Склад › Гант проекта › ОВ» and «Назад» / «Вперёд» (Alt+← / Alt+→, side mouse buttons) ----------
   A step is where you are: the section, the open project page, the project the Gantt is filtered by, the open card.
   Steps are noted after each render and on opening / closing a card; going back or forward does not add one. */
let navStack = [], navAt = -1, navJumping = false;
const navHere = () => ({
  tab: state.tab,
  p: state.tab === 'projects' ? state.openProjectId || '' : '',
  g: state.tab === 'gantt' ? state.ganttFilter?.project || '' : '',
  card: state.drawer?.kind === 'task' && state.drawer.id ? state.drawer.id : '',
});
const navKey = x => (x ? `${x.tab}|${x.p}|${x.g}|${x.card}` : '');
function navNote() {
  if (navJumping || SOLO || !state.loaded || phoneOn()) return;
  const here = navHere();
  if (navKey(here) === navKey(navStack[navAt])) return renderNavBar();
  navStack = navStack.slice(0, navAt + 1).concat(here).slice(-50);
  navAt = navStack.length - 1;
  renderNavBar();
}
async function navGo(dir) {
  const j = navAt + dir, to = navStack[j];
  if (!to) return;
  // Unsaved edits in the open card: ask as ✕ does, and stay.
  if (state.drawer && navHere().card !== to.card && state.dirtyBase && formSnapshot() !== state.dirtyBase) { requestClose(); return; }
  navJumping = true;
  try {
    navAt = j;
    if (state.tab !== to.tab) { scrollPos[state.tab] = $('#app')?.scrollTop || 0; state.tab = to.tab; saveLocal('tab', to.tab); }
    if (to.tab === 'projects') state.openProjectId = to.p || null;
    if (to.tab === 'gantt') state.ganttFilter = { ...(state.ganttFilter || { mark: '' }), project: to.g };
    if (to.card && state.tasks.has(to.card)) { if (state.drawer?.id !== to.card) openTask(to.card); }
    else if (state.drawer) closeDrawer();
    renderNow();
  } finally { navJumping = false; }
  renderNavBar();
}
// The path of where you are; every step but the last one leads there.
function navCrumbs() {
  const h = navHere(), out = [];
  const tabLabel = TABS.find(t => t.id === h.tab)?.label || '';
  const p = state.projects.get(h.p || h.g);
  if (p) {
    out.push({ label: 'Проекты', act: 'project-back-all' });
    out.push({ label: p.name, act: 'project-page', id: p.id });
    if (h.g) out.push({ label: 'Гант проекта', act: h.card ? 'nav-close-card' : '' });
  } else out.push({ label: tabLabel, act: h.card ? 'nav-close-card' : '' });
  const t = h.card && state.tasks.get(h.card);
  if (t) out.push({ label: `${marksText(t)}${t.title ? ' · ' + t.title : ''}` });
  return out;
}
function navBarHtml() {
  if (SOLO || !state.loaded) return '<div id="nav-bar" hidden></div>';
  const crumbs = navCrumbs(), back = navAt > 0, fwd = navAt < navStack.length - 1;
  if (!back && !fwd && crumbs.length < 2) return '<div id="nav-bar" hidden></div>';
  const prev = navStack[navAt - 1];
  return `<nav id="nav-bar" class="nav-bar" aria-label="Где вы">
    <button class="btn ghostbtn sm" type="button" data-act="nav-back"${back ? '' : ' disabled'} title="Назад${prev ? ' — ' + esc(navLabel(prev)) : ''} (Alt+←, боковая кнопка мыши)">← Назад</button>${fwd ? `<button class="btn ghostbtn sm" type="button" data-act="nav-fwd" title="Вперёд (Alt+→)">→</button>` : ''}
    <ol class="crumbs">${crumbs.map((c, i) => `<li>${i < crumbs.length - 1 && c.act ? `<button class="linkbtn" type="button" data-act="${c.act}"${c.id ? ` data-id="${esc(c.id)}"` : ''}>${esc(c.label)}</button>` : `<span${i === crumbs.length - 1 ? ' aria-current="page"' : ''}>${esc(c.label)}</span>`}</li>`).join('')}</ol></nav>`;
}
function navLabel(x) {
  const t = x.card && state.tasks.get(x.card), p = state.projects.get(x.p || x.g);
  return t ? marksText(t) : p ? (x.g ? `Гант «${p.name}»` : p.name) : TABS.find(z => z.id === x.tab)?.label || '';
}
function renderNavBar() { const old = $('#nav-bar'); if (old) old.outerHTML = navBarHtml(); }
onAct({
  'nav-back': () => { navGo(-1); },
  'nav-fwd': () => { navGo(1); },
  'nav-close-card': () => { requestClose(); },
  'project-back-all': () => { if (state.drawer && state.dirtyBase && formSnapshot() !== state.dirtyBase) { requestClose(); return; } if (state.drawer) closeDrawer(); state.tab = 'projects'; saveLocal('tab', 'projects'); state.openProjectId = null; renderNow(); },
});
document.addEventListener('keydown', e => {
  if (!e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.defaultPrevented) return;
  if (SOLO || phoneOn() || document.querySelector('.modal-back')) return;
  e.preventDefault();
  navGo(e.key === 'ArrowLeft' ? -1 : 1);
});
// Side mouse buttons: 3 — back, 4 — forward.
document.addEventListener('mouseup', e => {
  if (e.button !== 3 && e.button !== 4) return;
  if (SOLO || phoneOn() || document.querySelector('.modal-back')) return;
  e.preventDefault();
  navGo(e.button === 3 ? -1 : 1);
});
