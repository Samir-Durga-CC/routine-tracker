/* Routine + EMI tracker. All data stays on the phone (localStorage). */
'use strict';

const KEY = 'routine-tracker-v1';
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9);
const pad = n => String(n).padStart(2, '0');

/* ---------- dates ---------- */
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const todayStr = () => ymd(new Date());
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const timeNow = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtDate = (s, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => parseYmd(s).toLocaleDateString(undefined, opts);
const ym = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const addMonths = (ymStr, n) => { const [y, m] = ymStr.split('-').map(Number); return ym(new Date(y, m - 1 + n, 1)); };
const daysIn = (y, m) => new Date(y, m, 0).getDate();
const dueDateOf = (ymStr, day) => { const [y, m] = ymStr.split('-').map(Number); return `${ymStr}-${pad(Math.min(day, daysIn(y, m)))}`; };
const diffDays = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 864e5);
const money = n => '₹' + Math.round(n).toLocaleString('en-IN');

/* ---------- state ---------- */
function seed() {
  const h = (name, group, extra = {}) => ({ id: uid(), name, group, type: 'check', target: 1, unit: '', bonusEvery: 0, created: todayStr(), ...extra });
  return {
    habits: [
      h('Wake up at 5 AM', 'Morning'),
      h('Squats × 20', 'Fitness'),
      h('Push-ups × 20', 'Fitness'),
      h('Plank 1 min', 'Fitness'),
      h('Dream lost whole day', 'Mind', { bonusEvery: 3 }),
      h('Mala', 'Mind', { type: 'count', target: 1, unit: 'round' }),
    ],
    logs: {},   // { 'YYYY-MM-DD': { habitId: { n: count, at: 'HH:MM' } } }
    loans: [],  // { id, name, amount, dueDay, start:'YYYY-MM', months, paid:{'YYYY-MM':'YYYY-MM-DD'} }
    notes: [],
    notified: '',
  };
}
let S;
try { S = JSON.parse(localStorage.getItem(KEY)) || seed(); } catch { S = seed(); }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* storage blocked: works for this visit only */ } };
S.notes ??= []; // data saved before notes existed
save();

/* ---------- habit maths ---------- */
const entry = (date, id) => S.logs[date]?.[id];
const isDone = (h, date) => { const e = entry(date, h.id); return !!e && e.n >= (h.target || 1); };
const doneDays = h => Object.keys(S.logs).filter(d => isDone(h, d)).sort();

function streaks(h) {
  const days = doneDays(h);
  let best = 0, run = 0, prev = null;
  for (const d of days) { run = prev && diffDays(prev, d) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  // current streak: counts back from today (or yesterday if today not done yet)
  let cur = 0, d = todayStr();
  if (!isDone(h, d)) d = addDays(d, -1);
  while (isDone(h, d)) { cur++; d = addDays(d, -1); }
  return { cur, best, total: days.length };
}

// Goal circle: +1% for every N days in a row, up to 100%. A missed day drops it to 0%
// (today only counts as missed once it is over).
const goalPct = (h, streak) => Math.min(100, Math.floor(streak / h.bonusEvery));

function setCount(h, date, n) {
  S.logs[date] ??= {};
  if (n > 0 && date < h.created) h.created = date; // backfilled before it was added: count from then
  if (n <= 0) delete S.logs[date][h.id];
  else S.logs[date][h.id] = { n, at: S.logs[date][h.id]?.at && n > 1 ? S.logs[date][h.id].at : timeNow() };
  if (!Object.keys(S.logs[date]).length) delete S.logs[date];
  save();
}

function dayScore(date) {
  const list = S.habits.filter(h => h.created <= date);
  if (!list.length) return 0;
  return Math.round(list.filter(h => isDone(h, date)).length / list.length * 100);
}

/* ---------- loan maths ---------- */
function loanInfo(l) {
  const paidCount = Object.keys(l.paid).length;
  const endYm = addMonths(l.start, l.months - 1);
  let next = null;
  for (let i = 0; i < l.months; i++) { const m = addMonths(l.start, i); if (!l.paid[m]) { next = m; break; } }
  const nextDate = next ? dueDateOf(next, l.dueDay) : null;
  const daysLeft = nextDate ? diffDays(todayStr(), nextDate) : null;
  return { paidCount, left: l.months - paidCount, endYm, endDate: dueDateOf(endYm, l.dueDay), next, nextDate, daysLeft,
    total: l.amount * l.months, remaining: l.amount * (l.months - paidCount) };
}
const dueSoon = () => S.loans.map(l => ({ l, i: loanInfo(l) })).filter(x => x.i.next && x.i.daysLeft <= 3);

/* ---------- UI plumbing ---------- */
let tab = 'today', viewDate = todayStr();
const view = $('#view');
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 1800); }

document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
  tab = b.dataset.tab;
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('active', x === b));
  render(); scrollTo(0, 0);
});
$('#addBtn').onclick = () => tab === 'emi' ? loanForm() : tab === 'notes' ? openNote() : habitForm();

function render() {
  const titles = { today: 'Today', progress: 'Progress', emi: 'EMI Tracker', notes: 'Notes', settings: 'More' };
  $('#title').textContent = titles[tab];
  $('#addBtn').hidden = !['today', 'emi', 'notes'].includes(tab);
  $('#subtitle').textContent = tab === 'today' ? fmtDate(todayStr(), { weekday: 'long', day: 'numeric', month: 'long' })
    : tab === 'emi' ? `${S.loans.length} loan${S.loans.length === 1 ? '' : 's'}` : '';
  ({ today: renderToday, progress: renderProgress, emi: renderEmi, notes: renderNotes, settings: renderSettings })[tab]();
}

/* ---------- TODAY ---------- */
function renderToday() {
  const isToday = viewDate === todayStr();
  const habits = S.habits;
  const score = Math.round(habits.filter(h => isDone(h, viewDate)).length / (habits.length || 1) * 100);
  let html = '';

  for (const { l, i } of dueSoon()) {
    const cls = i.daysLeft < 0 ? 'bad' : 'warn';
    const when = i.daysLeft < 0 ? `overdue by ${-i.daysLeft} day${i.daysLeft === -1 ? '' : 's'}` : i.daysLeft === 0 ? 'due today' : `due in ${i.daysLeft} day${i.daysLeft === 1 ? '' : 's'}`;
    html += `<div class="banner ${cls}">💳 <b>${esc(l.name)}</b> EMI ${money(l.amount)} ${when}</div>`;
  }

  html += `<div class="card daynav">
    <button data-day="-1" aria-label="Previous day">‹</button>
    <div class="grow"><b>${isToday ? 'Today' : fmtDate(viewDate)}</b><div class="small muted">${habits.filter(h => isDone(h, viewDate)).length} of ${habits.length} done</div></div>
    <div class="ring" style="--p:${score}"><b>${score}%</b></div>
    <button data-day="1" aria-label="Next day" ${isToday ? 'disabled' : ''}>›</button>
  </div>`;

  if (!habits.length) html += `<div class="empty">No routines yet.<br>Tap <b>+</b> to add one.</div>`;
  const groups = [...new Set(habits.map(h => h.group || 'Routine'))];
  for (const g of groups) {
    html += `<div class="section-label">${esc(g)}</div><div class="card">`;
    for (const h of habits.filter(h => (h.group || 'Routine') === g)) {
      const e = entry(viewDate, h.id), done = isDone(h, viewDate), st = streaks(h);
      const pct = h.bonusEvery > 0 ? goalPct(h, st.cur) : 0;
      const goal = h.bonusEvery > 0 ? `<div class="ring sm" style="--p:${pct}" role="img" aria-label="${pct}% of goal"><b>${pct}%</b></div>` : '';
      const ctrl = h.type === 'count'
        ? `<div class="stepper"><button data-dec="${h.id}" aria-label="Less">−</button><b class="${done ? 'on' : ''}">${e?.n || 0}/${h.target}</b><button data-inc="${h.id}" aria-label="More">+</button></div>`
        : '';
      html += `<div class="habit ${done ? 'done' : ''}">
        <button class="check ${done ? 'on' : ''}" data-toggle="${h.id}" aria-label="Mark ${esc(h.name)}">${done ? '✓' : ''}</button>
        <div class="info" data-edit="${h.id}">
          <div class="name">${esc(h.name)}${h.type === 'count' ? ` <span class="muted small">(${h.target} ${esc(h.unit || '')})</span>` : ''}</div>
          <div class="meta">${e ? `<span>⏱ ${e.at}</span>` : ''}${st.cur ? `<span>🔥 ${st.cur} day${st.cur > 1 ? 's' : ''}</span>` : ''}<span>${st.total} total</span></div>
        </div>${ctrl}${goal}</div>`;
    }
    html += `<button class="add-row" data-addgroup="${esc(g)}">+ Add to ${esc(g)}</button></div>`;
  }
  html += `<button class="btn primary block" id="addRoutine" style="margin-top:6px">+ Add new routine</button>
    <p class="small muted" style="text-align:center">Tap a routine's name to edit or delete it. Use ‹ to fill in a missed day.</p>`;
  view.innerHTML = html;

  view.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { viewDate = addDays(viewDate, +b.dataset.day); renderToday(); });
  const find = id => S.habits.find(h => h.id === id);
  view.querySelectorAll('[data-toggle]').forEach(b => b.onclick = () => {
    const h = find(b.dataset.toggle), before = streaks(h).total, pctBefore = h.bonusEvery ? goalPct(h, streaks(h).cur) : 0;
    setCount(h, viewDate, isDone(h, viewDate) ? 0 : (h.target || 1));
    const after = streaks(h).total;
    const pctAfter = h.bonusEvery ? goalPct(h, streaks(h).cur) : 0;
    if (pctAfter > pctBefore) toast(`${h.name}: ${pctAfter}%`);
    else if (after > before) { const c = streaks(h).cur; if (c > 1) toast(`🔥 ${c}-day streak`); }
    renderToday();
  });
  view.querySelectorAll('[data-inc]').forEach(b => b.onclick = () => { const h = find(b.dataset.inc); setCount(h, viewDate, (entry(viewDate, h.id)?.n || 0) + 1); renderToday(); });
  view.querySelectorAll('[data-dec]').forEach(b => b.onclick = () => { const h = find(b.dataset.dec); setCount(h, viewDate, (entry(viewDate, h.id)?.n || 0) - 1); renderToday(); });
  view.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => habitForm(find(b.dataset.edit)));
  view.querySelectorAll('[data-addgroup]').forEach(b => b.onclick = () => habitForm(null, b.dataset.addgroup));
  $('#addRoutine').onclick = () => habitForm();
}

/* ---------- PROGRESS ---------- */
function renderProgress() {
  const t = todayStr();
  const last = n => Array.from({ length: n }, (_, i) => addDays(t, i - n + 1));
  const days14 = last(14);
  const avg7 = Math.round(last(7).reduce((a, d) => a + dayScore(d), 0) / 7);
  const prev7 = Math.round(last(14).slice(0, 7).reduce((a, d) => a + dayScore(d), 0) / 7);
  const trend = avg7 - prev7;
  let perfect = 0; for (let d = t; dayScore(d) === 100; d = addDays(d, -1)) perfect++;

  let html = `<div class="card">
    <div class="row"><b>Last 14 days</b><span class="small ${trend >= 0 ? '' : 'muted'}" style="color:${trend > 0 ? 'var(--accent)' : trend < 0 ? 'var(--bad)' : ''}">${trend > 0 ? '▲' : trend < 0 ? '▼' : '•'} ${Math.abs(trend)}% vs prev week</span></div>
    <div class="bars">${days14.map(d => `<div><i class="${d === t ? 'today' : ''}" style="height:${dayScore(d)}%"></i><span>${parseYmd(d).getDate()}</span></div>`).join('')}</div>
    <div class="stats"><div class="stat"><b>${dayScore(t)}%</b><span>today</span></div><div class="stat"><b>${avg7}%</b><span>7-day avg</span></div><div class="stat"><b>${perfect}</b><span>perfect days</span></div></div>
  </div><div class="section-label">Each routine · last 30 days</div>`;

  const days30 = last(30);
  for (const h of S.habits) {
    const st = streaks(h);
    html += `<div class="card"><div class="row"><b>${esc(h.name)}</b><span class="small muted">best ${st.best}</span></div>
      <div class="stats"><div class="stat"><b>🔥 ${st.cur}</b><span>streak</span></div><div class="stat"><b>${st.total}</b><span>days done</span></div><div class="stat"><b>${Math.round(days30.filter(d => isDone(h, d)).length / 30 * 100)}%</b><span>30-day</span></div></div>
      <div class="heat">${days30.map(d => { const e = entry(d, h.id); return `<i title="${d}" class="${isDone(h, d) ? 'on' : e ? 'part' : ''}"></i>`; }).join('')}</div>`;
    if (h.bonusEvery > 0) {
      const pct = goalPct(h, st.cur), days = h.bonusEvery * 100;
      html += `<div class="bonus row"><span>Goal: <b>${Math.min(st.cur, days)}</b> of ${days} days in a row</span><div class="ring sm" style="--p:${pct}"><b>${pct}%</b></div></div>`;
    }
    html += `</div>`;
  }
  if (!S.habits.length) html += `<div class="empty">Add routines on the Today tab.</div>`;
  view.innerHTML = html;
}

/* ---------- EMI ---------- */
function renderEmi() {
  if (!S.loans.length) { view.innerHTML = `<div class="empty">No loans yet.<br>Tap <b>+</b> to add your first EMI.</div>`; return; }
  const active = S.loans.map(l => ({ l, i: loanInfo(l) })).sort((a, b) => (a.i.nextDate || '9') < (b.i.nextDate || '9') ? -1 : 1);
  const monthly = active.filter(x => x.i.next).reduce((a, x) => a + x.l.amount, 0);
  const owed = active.reduce((a, x) => a + x.i.remaining, 0);
  let html = `<div class="card"><div class="stats" style="grid-template-columns:1fr 1fr;margin:0">
    <div class="stat"><b>${money(monthly)}</b><span>per month</span></div><div class="stat"><b>${money(owed)}</b><span>still to pay</span></div></div></div>`;

  for (const { l, i } of active) {
    const pct = Math.round(i.paidCount / l.months * 100);
    let dueTxt = '🎉 All paid', cls = '';
    if (i.next) {
      cls = i.daysLeft < 0 ? 'bad' : i.daysLeft <= 3 ? 'warn' : '';
      dueTxt = i.daysLeft < 0 ? `Overdue ${-i.daysLeft}d` : i.daysLeft === 0 ? 'Due today' : `${i.daysLeft} day${i.daysLeft === 1 ? '' : 's'} left`;
    }
    html += `<div class="card loan">
      <div class="row"><h3>${esc(l.name)}</h3><b>${money(l.amount)}/mo</b></div>
      <div class="due ${cls}">${dueTxt}</div>
      ${i.next ? `<div class="small muted">Next EMI: ${fmtDate(i.nextDate, { day: 'numeric', month: 'short', year: 'numeric' })} · every month on day ${l.dueDay}</div>` : ''}
      <div class="meter"><i style="width:${pct}%"></i></div>
      <div class="grid2">
        <div><span class="muted">Paid</span><b>${i.paidCount} / ${l.months}</b></div>
        <div><span class="muted">EMIs left</span><b>${i.left}</b></div>
        <div><span class="muted">Remaining</span><b>${money(i.remaining)}</b></div>
        <div><span class="muted">Ends</span><b>${fmtDate(i.endDate, { month: 'short', year: 'numeric' })}</b></div>
        <div style="grid-column:span 2"><span class="muted">Total EMI amount</span><b>${money(i.total)}</b></div>
      </div>
      <div class="actions">
        ${i.next ? `<button class="btn primary" data-pay="${l.id}">✓ Mark ${fmtDate(i.nextDate, { month: 'short' })} paid</button>` : ''}
        ${i.paidCount ? `<button class="btn" data-undo="${l.id}">Undo last</button>` : ''}
        <button class="btn" data-ics="${l.id}">📅 Add reminders</button>
        <button class="btn" data-editloan="${l.id}">Edit</button>
      </div></div>`;
  }
  html += `<p class="small muted" style="text-align:center">“Add reminders” puts every EMI date in your phone calendar with an alert one day before.</p>`;
  view.innerHTML = html;

  const find = id => S.loans.find(l => l.id === id);
  view.querySelectorAll('[data-pay]').forEach(b => b.onclick = () => { const l = find(b.dataset.pay), i = loanInfo(l); l.paid[i.next] = todayStr(); save(); toast('EMI marked paid'); render(); });
  view.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => { const l = find(b.dataset.undo); const last = Object.keys(l.paid).sort().pop(); delete l.paid[last]; save(); render(); });
  view.querySelectorAll('[data-ics]').forEach(b => b.onclick = () => downloadIcs(find(b.dataset.ics)));
  view.querySelectorAll('[data-editloan]').forEach(b => b.onclick = () => loanForm(find(b.dataset.editloan)));
}

function downloadIcs(l) {
  const i = loanInfo(l);
  if (!i.next) return toast('Nothing left to remind');
  const first = i.nextDate.replace(/-/g, '');
  const byDay = l.dueDay >= 29 ? -1 : l.dueDay; // 29–31 → last day of month so no month is skipped
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Routine//EMI//EN', 'BEGIN:VEVENT',
    `UID:${l.id}-${Date.now()}@routine`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART;VALUE=DATE:${first}`, `RRULE:FREQ=MONTHLY;BYMONTHDAY=${byDay};COUNT=${i.left}`,
    `SUMMARY:EMI ${l.name} – ${money(l.amount)}`, `DESCRIPTION:Monthly EMI for ${l.name}. Ends ${i.endDate}.`,
    'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', `DESCRIPTION:EMI ${l.name} due tomorrow`, 'END:VALARM',
    'BEGIN:VALARM', 'TRIGGER:PT9H', 'ACTION:DISPLAY', `DESCRIPTION:EMI ${l.name} due today`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = `EMI-${l.name.replace(/\W+/g, '-')}.ics`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- NOTES ---------- */
// S.notes: { id, title, body, items: null | [{ t, done }], color: 0..5, pin, updated: ms }
const NOTE_COLORS = ['', '#3f2529', '#3b3019', '#1d3b2d', '#1b3543', '#30284a'];
const NOTE_COLOR_NAMES = ['Default', 'Red', 'Yellow', 'Green', 'Blue', 'Purple'];
let noteQuery = '';
const noteBg = n => NOTE_COLORS[n.color] ? `background:${NOTE_COLORS[n.color]}` : '';
const noteText = n => n.items ? n.items.map(i => i.t).join('\n') : n.body;
const noteEmpty = n => !n.title.trim() && !noteText(n).trim();

function renderNotes() {
  view.innerHTML = `<input id="noteSearch" class="search" type="search" placeholder="Search your notes" aria-label="Search your notes" value="${esc(noteQuery)}"><div id="noteList"></div>`;
  $('#noteSearch').oninput = e => { noteQuery = e.target.value; renderNoteList(); };
  renderNoteList();
}

function renderNoteList() {
  const q = noteQuery.trim().toLowerCase();
  const list = S.notes.filter(n => !q || `${n.title}\n${noteText(n)}`.toLowerCase().includes(q)).sort((a, b) => b.updated - a.updated);
  const card = n => {
    const open = n.items?.filter(i => !i.done) || [], done = n.items ? n.items.length - open.length : 0;
    const body = n.items
      ? open.slice(0, 8).map(i => `<span class="tick">☐ ${esc(i.t)}</span>`).join('') + (open.length > 8 ? `<span class="muted small">+ ${open.length - 8} more</span>` : '') + (done ? `<span class="muted small">✓ ${done} done</span>` : '')
      : esc(n.body);
    return `<button class="note" data-note="${esc(n.id)}" style="${noteBg(n)}">${n.title ? `<b>${esc(n.title)}</b>` : ''}<span class="note-body">${body}</span></button>`;
  };
  const block = (label, arr) => arr.length ? `${label ? `<div class="section-label">${label}</div>` : ''}<div class="notes">${arr.map(card).join('')}</div>` : '';
  const pinned = list.filter(n => n.pin), rest = list.filter(n => !n.pin);
  $('#noteList').innerHTML = list.length
    ? block('Pinned', pinned) + block(pinned.length ? 'Others' : '', rest)
    : `<div class="empty">${q ? 'No notes match your search.' : 'No notes yet.<br>Tap <b>+</b> to write one.'}</div>`;
  $('#noteList').querySelectorAll('[data-note]').forEach(b => b.onclick = () => openNote(S.notes.find(n => n.id === b.dataset.note)));
}

const noteDlg = document.createElement('dialog');
noteDlg.className = 'note-dlg';
document.body.append(noteDlg);
let note = null; // the note open in the editor
noteDlg.onclose = () => {
  if (note && noteEmpty(note)) { S.notes = S.notes.filter(n => n !== note); save(); }
  note = null;
  render();
};

function openNote(n) {
  if (!n) { n = { id: uid(), title: '', body: '', items: null, color: 0, pin: false, updated: Date.now() }; S.notes.push(n); }
  note = n;
  drawNote();
  noteDlg.showModal();
  if (noteEmpty(n)) $('#noteBody', noteDlg).focus();
}

function drawNote() {
  const n = note, touch = () => { n.updated = Date.now(); save(); };
  noteDlg.style.background = NOTE_COLORS[n.color] || '';
  noteDlg.innerHTML = `
    <div class="note-bar"><button class="btn" id="noteDone">‹ Done</button><span></span>
      <button class="btn" id="notePin" aria-pressed="${!!n.pin}">${n.pin ? 'Unpin' : 'Pin'}</button></div>
    <input id="noteTitle" placeholder="Title" aria-label="Title" value="${esc(n.title)}">
    <div class="note-main">${n.items
      ? `<div id="noteItems">${n.items.map((it, i) => `<div class="item ${it.done ? 'done' : ''}"><button class="check ${it.done ? 'on' : ''}" data-tick="${i}" aria-label="Tick item">${it.done ? '✓' : ''}</button><input data-item="${i}" aria-label="List item" enterkeyhint="next" value="${esc(it.t)}"><button class="link" data-rm="${i}" aria-label="Remove item">✕</button></div>`).join('')}</div><button class="add-row" id="noteAdd">+ Add item</button>`
      : `<textarea id="noteBody" placeholder="Write a note…" aria-label="Note">${esc(n.body)}</textarea>`}</div>
    <div class="note-tools"><div class="swatches">${NOTE_COLORS.map((c, i) => `<button data-color="${i}" class="${i === (n.color || 0) ? 'on' : ''}" style="background:${c || 'var(--card)'}" aria-label="${NOTE_COLOR_NAMES[i]}"></button>`).join('')}</div>
      <div class="row"><button class="btn" id="noteMode">${n.items ? 'Change to text' : 'Change to checklist'}</button><button class="btn danger" id="noteDel">Delete</button></div></div>`;

  const on = (sel, fn) => { const el = $(sel, noteDlg); if (el) el.onclick = fn; };
  const each = (attr, fn) => noteDlg.querySelectorAll(`[data-${attr}]`).forEach(el => fn(el, +el.dataset[attr]));
  const addItem = at => { n.items.splice(at, 0, { t: '', done: false }); touch(); drawNote(); $(`[data-item="${at}"]`, noteDlg).focus(); };

  $('#noteTitle', noteDlg).oninput = e => { n.title = e.target.value; touch(); };
  const body = $('#noteBody', noteDlg);
  if (body) body.oninput = () => { n.body = body.value; touch(); };
  each('item', (el, i) => {
    el.oninput = () => { n.items[i].t = el.value; touch(); };
    el.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addItem(i + 1); } };
  });
  each('tick', (el, i) => el.onclick = () => { n.items[i].done = !n.items[i].done; touch(); drawNote(); });
  each('rm', (el, i) => el.onclick = () => { n.items.splice(i, 1); touch(); drawNote(); });
  each('color', (el, i) => el.onclick = () => { n.color = i; save(); drawNote(); });
  on('#noteAdd', () => addItem(n.items.length));
  on('#noteDone', () => noteDlg.close());
  on('#notePin', () => { n.pin = !n.pin; save(); drawNote(); });
  on('#noteMode', () => {
    if (n.items) { n.body = noteText(n); n.items = null; }
    else { const lines = n.body.split('\n').filter(t => t.trim()); n.items = (lines.length ? lines : ['']).map(t => ({ t, done: false })); n.body = ''; }
    touch(); drawNote();
  });
  on('#noteDel', e => {
    const b = e.currentTarget;
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to delete'; return; }
    S.notes = S.notes.filter(x => x !== n); save(); noteDlg.close(); toast('Note deleted');
  });
}

/* ---------- SETTINGS ---------- */
function renderSettings() {
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  view.innerHTML = `
    <div class="section-label">Reminders</div>
    <div class="card"><p style="margin-top:0">When you open the app, it alerts you about EMIs due within 3 days.</p>
      <button class="btn block" id="notif" ${perm !== 'default' ? 'disabled' : ''}>${perm === 'granted' ? '✓ Notifications on' : perm === 'denied' ? 'Notifications blocked in phone settings' : perm === 'unsupported' ? 'Notifications not supported here' : 'Turn on notifications'}</button>
      <p class="small muted">For alerts even when the app is closed, use “📅 Add reminders” on each loan.</p></div>
    <div class="section-label">Routines</div>
    <div class="card">${S.habits.map(h => `<div class="row" style="padding:6px 0"><span>${esc(h.name)} <span class="muted small">· ${esc(h.group)}</span></span><button class="link" data-edit="${h.id}">Edit</button></div>`).join('') || '<span class="muted">None</span>'}
      <button class="btn block" id="newHabit" style="margin-top:8px">+ Add routine</button></div>
    <div class="section-label">Backup</div>
    <div class="card"><p style="margin-top:0" class="small muted">Your data lives only on this phone. Export a backup now and then.</p>
      <div class="actions" style="margin-top:0"><button class="btn" id="exp">⬇ Export backup</button><label class="btn" style="margin:0;color:var(--text)">⬆ Import<input type="file" id="imp" accept=".json" hidden></label></div></div>
    <div class="section-label">Install</div>
    <div class="card small"><b>Android (Chrome):</b> menu ⋮ → <i>Add to Home screen / Install app</i>.<br><b>iPhone (Safari):</b> Share → <i>Add to Home Screen</i>.</div>`;
  $('#notif').onclick = async () => { await Notification.requestPermission(); renderSettings(); checkReminders(true); };
  $('#newHabit').onclick = () => habitForm();
  view.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => habitForm(S.habits.find(h => h.id === b.dataset.edit)));
  $('#exp').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }));
    a.download = `routine-backup-${todayStr()}.json`; a.click();
  };
  $('#imp').onchange = async e => {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      if (!Array.isArray(d.habits) || !d.logs || !Array.isArray(d.loans)) throw 0;
      S = d; S.notes = Array.isArray(d.notes) ? d.notes : []; save(); toast('Backup restored'); render();
    } catch { toast('Not a valid backup file'); }
  };
}

/* ---------- forms ---------- */
const sheet = $('#sheet'), form = $('#sheetForm');
function openSheet(html, onSave, onDelete) {
  form.innerHTML = html + `<div class="formbtns">${onDelete ? '<button type="button" class="btn danger" id="del">Delete</button>' : ''}<button type="button" class="btn" id="cancel">Cancel</button><button class="btn primary" value="ok">Save</button></div>`;
  $('#cancel', form).onclick = () => sheet.close();
  // Two taps to delete (pop-up confirm boxes are blocked in some viewers).
  if (onDelete) $('#del', form).onclick = e => {
    const b = e.currentTarget;
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to delete'; return; }
    onDelete(); sheet.close(); render();
  };
  form.onsubmit = e => { e.preventDefault(); const fd = Object.fromEntries(new FormData(form)); if (onSave(fd) !== false) { sheet.close(); render(); } };
  sheet.showModal();
}

function habitForm(h, presetGroup) {
  const groups = [...new Set(S.habits.map(x => x.group))];
  openSheet(`<h2>${h ? 'Edit routine' : 'New routine'}</h2>
    <label>Name<input name="name" required value="${esc(h?.name)}" placeholder="e.g. Read 10 pages"></label>
    <label>Group<input name="group" list="groups" value="${esc(h?.group || presetGroup || 'Routine')}" placeholder="Type a new group or pick one"><datalist id="groups">${groups.map(g => `<option value="${esc(g)}">`).join('')}</datalist></label>
    <label>How to track<select name="type"><option value="check" ${h?.type !== 'count' ? 'selected' : ''}>Tick box (done / not done)</option><option value="count" ${h?.type === 'count' ? 'selected' : ''}>Counter (rounds, reps…)</option></select></label>
    <div class="two"><label>Daily target<input name="target" type="number" min="1" value="${h?.target || 1}"></label><label>Unit<input name="unit" value="${esc(h?.unit)}" placeholder="round"></label></div>
    <p class="hint">Target and unit are used by the Counter type.</p>
    <label>Goal circle: +1% every how many days?<input name="bonusEvery" type="number" min="0" value="${h?.bonusEvery || 0}"></label>
    <p class="hint">Optional. 3 means 100% after 300 days in a row. Missing a day drops it to 0%. 0 = no circle.</p>`,
    fd => {
      const data = { name: fd.name.trim(), group: fd.group.trim() || 'Routine', type: fd.type, target: Math.max(1, +fd.target || 1), unit: fd.unit.trim(), bonusEvery: Math.max(0, +fd.bonusEvery || 0) };
      if (!data.name) return false;
      if (data.type === 'check') data.target = 1;
      if (h) Object.assign(h, data); else S.habits.push({ id: uid(), created: viewDate < todayStr() ? viewDate : todayStr(), ...data });
      save();
    },
    h && (() => { S.habits = S.habits.filter(x => x !== h); for (const d in S.logs) { delete S.logs[d][h.id]; if (!Object.keys(S.logs[d]).length) delete S.logs[d]; } save(); }));
}

function loanForm(l) {
  const startDefault = l?.start || ym(new Date());
  openSheet(`<h2>${l ? 'Edit loan' : 'New loan / EMI'}</h2>
    <label>Loan name<input name="name" required value="${esc(l?.name)}" placeholder="e.g. Home loan – HDFC"></label>
    <div class="two"><label>EMI amount (₹)<input name="amount" type="number" min="1" step="any" required value="${l?.amount || ''}"></label><label>EMI day of month<input name="dueDay" type="number" min="1" max="31" required value="${l?.dueDay || 5}"></label></div>
    <div class="two"><label>First EMI month<input name="start" type="month" required value="${startDefault}"></label><label>Total EMIs (months)<input name="months" type="number" min="1" required value="${l?.months || 12}"></label></div>
    <p class="hint" id="endHint"></p>
    ${l ? '' : `<label>EMIs already paid<input name="already" type="number" min="0" value="0"></label><p class="hint">If the loan started earlier, how many EMIs you have already paid.</p>`}`,
    fd => {
      const data = { name: fd.name.trim(), amount: +fd.amount, dueDay: Math.min(31, Math.max(1, +fd.dueDay)), start: fd.start, months: Math.max(1, +fd.months) };
      if (!data.name || !data.amount || !data.start) return false;
      if (l) { Object.assign(l, data); for (const m in l.paid) if (m < l.start || m > addMonths(l.start, l.months - 1)) delete l.paid[m]; }
      else {
        const paid = {}; const n = Math.min(+fd.already || 0, data.months);
        for (let i = 0; i < n; i++) paid[addMonths(data.start, i)] = todayStr();
        S.loans.push({ id: uid(), paid, ...data });
      }
      save();
    },
    l && (() => { S.loans = S.loans.filter(x => x !== l); save(); }));
  const upd = () => {
    const s = form.start.value, n = +form.months.value, a = +form.amount.value;
    $('#endHint', form).textContent = s && n > 0 ? `Last EMI: ${fmtDate(dueDateOf(addMonths(s, n - 1), +form.dueDay.value || 1), { month: 'long', year: 'numeric' })}${a ? ` · total ${money(a * n)}` : ''}` : '';
  };
  form.oninput = upd; upd();
}

/* ---------- reminders on open ---------- */
function checkReminders(force) {
  const list = dueSoon();
  if (!list.length || !('Notification' in window) || Notification.permission !== 'granted') return;
  if (!force && S.notified === todayStr()) return;
  S.notified = todayStr(); save();
  const body = list.map(({ l, i }) => `${l.name}: ${money(l.amount)} ${i.daysLeft < 0 ? 'overdue' : i.daysLeft === 0 ? 'due today' : `in ${i.daysLeft}d`}`).join('\n');
  const show = reg => reg ? reg.showNotification('EMI reminder', { body, icon: 'icons/icon-192.png', tag: 'emi' }) : new Notification('EMI reminder', { body });
  navigator.serviceWorker?.ready.then(show).catch(() => show());
}

// Roll "today" forward if the app stays open past midnight.
let lastDay = todayStr();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (todayStr() !== lastDay) { if (viewDate === lastDay) viewDate = todayStr(); lastDay = todayStr(); }
  render(); checkReminders();
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
render();
checkReminders();
