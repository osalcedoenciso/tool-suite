/* =========================================================================
   AGENT STATUS TIMELINE DASHBOARD
   Static, client-side. Data persists in localStorage. No backend.
   ========================================================================= */

const LS_KEY = 'agentStatusTimelineDB_v2';
const LS_KEY_OLD = 'agentStatusTimelineDB_v1';
const THEME_KEY = 'agentStatusTimelineTheme';

// Apply saved theme before first paint to avoid a flash of the wrong theme.
(function initThemeEarly(){
  let theme = 'dark';
  try{ theme = localStorage.getItem(THEME_KEY) || 'dark'; }catch(e){}
  document.documentElement.setAttribute('data-theme', theme);
})();
function applyTheme(theme){
  document.documentElement.setAttribute('data-theme', theme);
  const btn = document.getElementById('themeToggleBtn');
  if(btn) btn.innerHTML = theme==='light' ? '&#9789; Dark mode' : '&#9788; Light mode';
  if(document.readyState==='complete') renderAll();
}
function toggleTheme(){
  const next = document.documentElement.getAttribute('data-theme')==='light' ? 'dark' : 'light';
  try{ localStorage.setItem(THEME_KEY, next); }catch(e){}
  applyTheme(next);
}
document.getElementById('themeToggleBtn').addEventListener('click', toggleTheme);
// Lets the Support Team Suite shell drive this tool's theme when embedded.
window.addEventListener('message', (e)=>{
  if(e.data && e.data.type==='suite-theme' && (e.data.theme==='light'||e.data.theme==='dark')){
    try{ localStorage.setItem(THEME_KEY, e.data.theme); }catch(err){}
    applyTheme(e.data.theme);
  }
});

const ROSTER = [
  'Lucy Padilla', 'Sebastian Sanchez', 'Jonathan Rondon', 'Mariana De Sousa',
  'Santiago Yepes', 'Obed Tejada', 'Andres Mejia', 'Mary Hernandez', 'Laura Posada',
  'Germán', 'Esteban', 'Jessica', 'Aaron', 'Dante'
];

const ALIAS_SEED = {
  'lucy p': 'Lucy Padilla',
  'lucy padilla': 'Lucy Padilla',
  'sebastian s': 'Sebastian Sanchez',
  'sebastian sanchez': 'Sebastian Sanchez',
  'jonathan r': 'Jonathan Rondon',
  'jonathan rondon': 'Jonathan Rondon',
  'mariana d': 'Mariana De Sousa',
  'mariana de sousa': 'Mariana De Sousa',
  'santiago yepes': 'Santiago Yepes',
  'obed tejada': 'Obed Tejada',
  'andres mejia': 'Andres Mejia',
  'mary hernandez': 'Mary Hernandez',
  'laura posada': 'Laura Posada',
  'germán': 'Germán',
  'german': 'Germán',
  'esteban': 'Esteban',
  'jessica': 'Jessica',
  'aaron': 'Aaron',
  'dante': 'Dante'
};

const STATUS_COLOR_DEFAULTS = {
  'Online': '#5DC32E',              // Green — positive/available
  'Away': '#FFD706',                // Yellow — primary accent
  'Transfers only': '#008CFF',      // Blue — secondary
  'Offline': '#807D75',             // OB Tint 4 — muted/inactive
  'Tier 1 (Standard)': '#2DCECE',   // Teal — occasional highlight
  'Primary Chat Agent': '#96C8FF',  // Blue Tint 2
  'Chat Back-up Agent': '#FFC10B',  // Yellow Shade 1
  'End of Day': '#D1CFC4',          // OB Tint 3
  'Ticket Time': '#0067BE'          // Blue Shade 1
};
const COLOR_PALETTE = ['#5DC32E','#FFD706','#008CFF','#807D75','#2DCECE','#96C8FF','#FFC10B','#D1CFC4','#0067BE','#FF5126','#FCFBF7','#32312D'];
const AGENT_COLOR_PALETTE = ['#96C8FF','#2DCECE','#FFC10B','#5DC32E','#D1CFC4','#0067BE','#FF5126','#FCFBF7','#FFD706'];

/* ---------------- Timezones & shift schedule (from Tier 1 Support Schedule PDF, eff. 7/27/2026) ---------------- */
// Offsets are fixed minutes relative to CST, matching the PDF's own converted tables.
const TIMEZONES = {
  CST: { label: 'CST — Central', offset: 0 },
  MST: { label: 'MST — Mountain', offset: -60 },
  PST: { label: 'PST — Pacific', offset: -120 },
  EST: { label: 'EST — Eastern', offset: 60 },
  IST: { label: 'IST — India', offset: 690 },
  PHT: { label: 'PHT — Philippines', offset: 840 }
};

// Each agent's fixed shift (applies every day, chat-week or not, per the PDF).
// A/B core rotation agents work every day; Aaron and Dante only work their listed days.
const AGENT_SHIFT_TYPE = {
  'Lucy Padilla': 'A', 'Germán': 'A', 'Esteban': 'A', 'Jessica': 'A', 'Jonathan Rondon': 'A',
  'Santiago Yepes': 'B', 'Andres Mejia': 'B', 'Mariana De Sousa': 'B', 'Obed Tejada': 'B', 'Sebastian Sanchez': 'B',
  'Aaron': 'AARON', 'Dante': 'DANTE'
};

function normMod(x, m) { return ((x % m) + m) % m; }
function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }

// Returns base shift windows in CST, expressed as minutes-since-midnight {start,end}.
// These are each agent's actual work shift (per the PDF's "Agent/Shift/Days" column),
// not the narrower "Chat Window" sub-range some agents cover within it.
function getBaseCSTWindows(agentKey, dateObj) {
  const type = AGENT_SHIFT_TYPE[agentKey];
  if (!type) return [];
  const dow = dateObj.getDay(); // 0=Sun..6=Sat
  if (type === 'A') return [{ start: 450, end: 990 }];   // 7:30 AM – 4:30 PM, every day
  if (type === 'B') return [{ start: 540, end: 1080 }];  // 9:00 AM – 6:00 PM, every day
  if (type === 'AARON') {
    if (dow >= 1 && dow <= 5) return [{ start: 300, end: 840 }]; // M-F, 5:00 AM – 2:00 PM
    return [];
  }
  if (type === 'DANTE') {
    if (dow >= 0 && dow <= 3) return [{ start: 540, end: 1200 }]; // Sun-Wed, 9:00 AM – 8:00 PM
    return [];
  }
  return [];
}

function windowsForDateInTZ(agentKey, dateObj, offsetMinutes) {
  return getBaseCSTWindows(agentKey, dateObj).map(w => {
    const dur = w.end - w.start;
    return { startMin: normMod(w.start + offsetMinutes, 1440), durMin: dur };
  });
}

function absoluteWindowsForDay(agentKey, dateObj, offsetMinutes) {
  const results = [];
  [dateObj, addDays(dateObj, -1)].forEach(anchorDate => {
    windowsForDateInTZ(agentKey, anchorDate, offsetMinutes).forEach(w => {
      const midnight = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate(), 0, 0, 0);
      const start = new Date(midnight.getTime() + w.startMin * 60000);
      const end = new Date(start.getTime() + w.durMin * 60000);
      results.push({ start, end });
    });
  });
  return results;
}

function parseDateOnly(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// Returns the agent's in-shift ranges for a given calendar date, in seconds-since-midnight,
// clipped to [0,86400). trueStart/trueEnd flag whether that boundary is a real shift edge
// (vs. an artifact of clipping at the day boundary) — used to decide where to draw markers.
function inShiftRangesForDate(agentKey, dateStr, offsetMinutes) {
  const dateObj = parseDateOnly(dateStr);
  const dayStart = dateObj, dayEnd = addDays(dateObj, 1);
  const raw = absoluteWindowsForDay(agentKey, dateObj, offsetMinutes);
  const clipped = [];
  raw.forEach(w => {
    const s = w.start < dayStart ? dayStart : w.start;
    const e = w.end > dayEnd ? dayEnd : w.end;
    if (e > s) {
      clipped.push({
        startSec: (s - dayStart) / 1000,
        endSec: (e - dayStart) / 1000,
        trueStart: w.start >= dayStart,
        trueEnd: w.end <= dayEnd
      });
    }
  });
  clipped.sort((a, b) => a.startSec - b.startSec);
  return clipped;
}

let DB = null;

function loadDB() {
  let raw = null;
  try { raw = localStorage.getItem(LS_KEY); } catch (e) { raw = null; }
  if (raw) {
    try { DB = JSON.parse(raw); } catch (e) { DB = null; }
  }
  let migratedNotice = false;
  if (!DB) {
    let hadOld = false;
    try { hadOld = !!localStorage.getItem(LS_KEY_OLD); } catch (e) { hadOld = false; }
    DB = { snapshots: {}, statusColors: Object.assign({}, STATUS_COLOR_DEFAULTS), aliases: Object.assign({}, ALIAS_SEED), roster: ROSTER.slice(), settings: { tz: 'CST' } };
    if (hadOld) migratedNotice = true;
  }
  if (!DB.statusColors) DB.statusColors = Object.assign({}, STATUS_COLOR_DEFAULTS);
  if (!DB.aliases) DB.aliases = Object.assign({}, ALIAS_SEED);
  if (!DB.roster) DB.roster = ROSTER.slice();
  ROSTER.forEach(r => { if (!DB.roster.includes(r)) DB.roster.push(r); });
  Object.keys(ALIAS_SEED).forEach(k => { if (!DB.aliases[k]) DB.aliases[k] = ALIAS_SEED[k]; });
  if (!DB.snapshots) DB.snapshots = {};
  if (!DB.settings) DB.settings = { tz: 'CST' };
  if (!DB.settings.tz) DB.settings.tz = 'CST';
  if (migratedNotice) {
    setTimeout(() => toast('Data model updated for shift & timezone support \u2014 please re-upload your CSV files', true), 400);
  }
}

function saveDB() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(DB)); }
  catch (e) { toast('Could not save to local storage (' + e.message + ')', true); }
}

function colorForStatus(status) {
  if (DB.statusColors[status]) return DB.statusColors[status];
  const used = new Set(Object.values(DB.statusColors));
  let c = COLOR_PALETTE.find(p => !used.has(p));
  if (!c) {
    let h = 0; for (let i = 0; i < status.length; i++) h = (h * 31 + status.charCodeAt(i)) % 360;
    c = `hsl(${h},65%,60%)`;
  }
  DB.statusColors[status] = c;
  saveDB();
  return c;
}

function canonicalAgent(rawName) {
  const key = (rawName || '').trim().toLowerCase();
  if (!key) return null;
  if (DB.aliases[key]) return DB.aliases[key];
  const firstTok = key.split(' ')[0];
  const matches = DB.roster.filter(r => r.toLowerCase().startsWith(firstTok));
  if (matches.length === 1) return matches[0];
  return null;
}

/* ---------------- CSV parsing ---------------- */

function parseTs(str) {
  if (!str) return null;
  const m = str.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  return new Date(+m[1], +m[2]-1, +m[3], +m[4], +m[5], +m[6]);
}

function fmtDate(d) {
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}
function fmtDateLabel(dateStr) {
  const [y,m,d] = dateStr.split('-').map(Number);
  return new Date(y, m-1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
function fmtHM(secs) {
  const h = Math.floor(secs/3600), m = Math.round((secs%3600)/60);
  if (h === 0) return m + 'm';
  return h + 'h ' + (m ? m+'m' : '');
}
function fmtHours1(secs) { return (secs/3600).toFixed(1); }

function processRows(rows) {
  const byRaw = {};
  rows.forEach(r => {
    if (!r.name || !r.name.trim()) return;
    const start = parseTs(r.start), end = parseTs(r.end);
    if (!start || !end || end <= start) return;
    const key = r.name.trim();
    if (!byRaw[key]) byRaw[key] = [];
    byRaw[key].push({ status: r.status || 'Unknown', start, end });
  });
  return byRaw;
}

function buildSnapshot(rawName, canonicalName, intervalsRaw, sourceFileName) {
  intervalsRaw.sort((a,b) => a.start - b.start);
  let rangeStart = null, rangeEnd = null, totalSeconds = 0;
  intervalsRaw.forEach(iv => {
    if (!rangeStart || iv.start < rangeStart) rangeStart = iv.start;
    if (!rangeEnd || iv.end > rangeEnd) rangeEnd = iv.end;
    totalSeconds += (iv.end - iv.start) / 1000;
    colorForStatus(iv.status);
  });

  const id = 'snap_' + Date.now() + '_' + Math.random().toString(36).slice(2,8);
  return {
    id,
    rawName,
    agentKey: canonicalName,
    sourceFile: sourceFileName,
    uploadedAt: new Date().toISOString(),
    rangeStart: rangeStart ? rangeStart.toISOString() : null,
    rangeEnd: rangeEnd ? rangeEnd.toISOString() : null,
    totalSeconds,
    // Raw intervals preserved (as originally uploaded, assumed CST) so we can recompute
    // per-timezone and per-shift-window views on demand without re-uploading.
    rawIntervals: intervalsRaw.map(iv => ({ status: iv.status, start: iv.start.toISOString(), end: iv.end.toISOString() }))
  };
}

function snapshotFingerprint(snap) {
  return [snap.agentKey, snap.rangeStart, snap.rangeEnd, Math.round(snap.totalSeconds)].join('|');
}

function addSnapshot(snap) {
  const existing = Object.values(DB.snapshots).find(s => snapshotFingerprint(s) === snapshotFingerprint(snap));
  if (existing) return { added: false, reason: 'duplicate', agentKey: snap.agentKey };
  DB.snapshots[snap.id] = snap;
  saveDB();
  return { added: true };
}

function snapshotLabel(snap) {
  const rs = snap.rangeStart ? new Date(snap.rangeStart) : null;
  const re = snap.rangeEnd ? new Date(snap.rangeEnd) : null;
  const rangeStr = rs && re
    ? rs.toLocaleDateString(undefined,{month:'short',day:'numeric'}) + ' \u2013 ' + re.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})
    : '';
  return snap.agentKey + '  \u00b7  ' + rangeStr;
}

function snapshotsForAgent(agentKey) {
  return Object.values(DB.snapshots).filter(s => s.agentKey === agentKey).sort((a,b) => new Date(b.rangeEnd) - new Date(a.rangeEnd));
}
function allAgentsWithData() {
  const set = new Set(Object.values(DB.snapshots).map(s => s.agentKey));
  return Array.from(set).sort();
}
function latestSnapshotFor(agentKey) {
  const list = snapshotsForAgent(agentKey);
  return list[0] || null;
}

/* =========================================================================
   EFFECTIVE VIEW: applies timezone offset + shift-window trim/flag
   This is the single source of truth used by every chart/table in the app.
   ========================================================================= */

// Splits one day's segments against the day's in-shift ranges, producing pieces
// tagged with inShift + status (status 'NoData' marks genuine coverage gaps).
function buildDayPieces(daySegments, inShiftRanges) {
  const breakpoints = new Set([0, 86400]);
  daySegments.forEach(s => { breakpoints.add(s.startSec); breakpoints.add(s.startSec + s.durSec); });
  inShiftRanges.forEach(r => { breakpoints.add(r.startSec); breakpoints.add(r.endSec); });
  const pts = Array.from(breakpoints).sort((a,b) => a-b);
  const pieces = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const s = pts[i], e = pts[i+1];
    if (e - s <= 0.001) continue;
    const mid = (s + e) / 2;
    const seg = daySegments.find(sg => mid >= sg.startSec && mid < sg.startSec + sg.durSec);
    const status = seg ? seg.status : 'NoData';
    const inShift = inShiftRanges.some(r => mid >= r.startSec && mid < r.endSec);
    pieces.push({ startSec: s, durSec: e - s, status, inShift });
  }
  return pieces;
}

const effectiveCache = new Map();

function getEffectiveSnapshotData(snap, tzCode) {
  const cacheKey = snap.id + '|' + tzCode;
  if (effectiveCache.has(cacheKey)) return effectiveCache.get(cacheKey);

  const offsetMinutes = TIMEZONES[tzCode] ? TIMEZONES[tzCode].offset : 0;
  const hasShift = !!AGENT_SHIFT_TYPE[snap.agentKey];

  const shifted = (snap.rawIntervals || []).map(iv => ({
    status: iv.status,
    start: new Date(new Date(iv.start).getTime() + offsetMinutes * 60000),
    end: new Date(new Date(iv.end).getTime() + offsetMinutes * 60000)
  })).sort((a,b) => a.start - b.start);

  const daySegMap = {};
  shifted.forEach(iv => {
    let cursor = new Date(iv.start);
    while (cursor < iv.end) {
      const dayEnd = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1, 0, 0, 0);
      const segEnd = iv.end < dayEnd ? iv.end : dayEnd;
      const dur = (segEnd - cursor) / 1000;
      if (dur > 0) {
        const midnight = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate(), 0, 0, 0);
        const dateStr = fmtDate(cursor);
        (daySegMap[dateStr] = daySegMap[dateStr] || []).push({ startSec: (cursor - midnight) / 1000, durSec: dur, status: iv.status });
      }
      cursor = segEnd;
    }
  });

  const dates = Object.keys(daySegMap).sort();
  const dailyStats = {}, dailyTotals = {}, statusTotals = {}, dayPieces = {}, dayMarkers = {};
  let totalSeconds = 0;

  dates.forEach(d => {
    const segs = daySegMap[d].sort((a,b) => a.startSec - b.startSec);
    let inShiftRanges = [];
    if (hasShift) inShiftRanges = inShiftRangesForDate(snap.agentKey, d, offsetMinutes);

    let pieces;
    if (hasShift) {
      pieces = buildDayPieces(segs, inShiftRanges).filter(p => !(p.status === 'Offline' && !p.inShift));
    } else {
      pieces = segs.map(s => Object.assign({}, s, { inShift: true }));
    }

    dailyStats[d] = {}; dailyTotals[d] = 0;
    pieces.forEach(p => {
      if (p.status === 'NoData') return;
      dailyStats[d][p.status] = (dailyStats[d][p.status] || 0) + p.durSec;
      dailyTotals[d] += p.durSec;
      statusTotals[p.status] = (statusTotals[p.status] || 0) + p.durSec;
      totalSeconds += p.durSec;
      colorForStatus(p.status);
    });
    dayPieces[d] = pieces;
    dayMarkers[d] = hasShift ? inShiftRanges.filter(r => r.trueStart || r.trueEnd) : [];
  });

  const result = { dates, dailyStats, dailyTotals, statusTotals, totalSeconds, dayPieces, dayMarkers, hasShift, tzCode };
  effectiveCache.set(cacheKey, result);
  return result;
}

function currentTZ() { return DB.settings.tz || 'CST'; }
function setTZ(tz) { DB.settings.tz = tz; saveDB(); effectiveCache.clear(); renderAll(); }

/* ---------------- Toast ---------------- */
function toast(msg, isErr) {
  const stack = document.getElementById('toastStack');
  const el = document.createElement('div');
  el.className = 'toast' + (isErr ? ' err' : '');
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

/* ---------------- Upload flow ---------------- */

let pendingImports = [];

function handleFiles(fileList) {
  const files = Array.from(fileList).filter(f => f.name.toLowerCase().endsWith('.csv'));
  if (!files.length) { toast('No CSV files selected', true); return; }
  let remaining = files.length;
  pendingImports = [];
  files.forEach(file => {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        const rows = res.data.map(r => ({
          name: r['Recent Agent Unified Statuses Agent Name Raw'],
          status: r['Recent Agent Unified Statuses Agent status'],
          start: r['Recent Agent Unified Statuses Start At'],
          end: r['Recent Agent Unified Statuses End At']
        }));
        const byRaw = processRows(rows);
        const rawNames = Object.keys(byRaw);
        if (!rawNames.length) {
          toast(`${file.name}: no valid agent rows found`, true);
        } else {
          rawNames.forEach(rawName => {
            pendingImports.push({
              rawName,
              intervals: byRaw[rawName],
              sourceFileName: file.name,
              canonical: canonicalAgent(rawName)
            });
          });
        }
        remaining--;
        if (remaining === 0) finalizeUploadQueue();
      },
      error: (err) => {
        toast(`${file.name}: parse error \u2013 ${err.message}`, true);
        remaining--;
        if (remaining === 0) finalizeUploadQueue();
      }
    });
  });
}

function finalizeUploadQueue() {
  if (!pendingImports.length) return;
  const needsAssign = pendingImports.filter(p => !p.canonical);
  if (needsAssign.length) {
    openAssignModal(needsAssign);
  } else {
    commitPendingImports();
  }
}

function commitPendingImports() {
  let addedCount = 0, dupCount = 0;
  const touchedAgents = new Set();
  pendingImports.forEach(p => {
    if (!p.canonical) return;
    const snap = buildSnapshot(p.rawName, p.canonical, p.intervals, p.sourceFileName);
    const result = addSnapshot(snap);
    if (result.added) { addedCount++; touchedAgents.add(p.canonical); }
    else dupCount++;
  });
  pendingImports = [];
  effectiveCache.clear();
  if (addedCount) toast(`Imported ${addedCount} snapshot${addedCount>1?'s':''} for ${Array.from(touchedAgents).join(', ')}`);
  if (dupCount) toast(`${dupCount} file(s) matched data already imported \u2013 skipped`, false);
  renderAll();
}

function openAssignModal(rowsNeeding) {
  const modal = document.getElementById('assignModal');
  const container = document.getElementById('assignRows');
  container.innerHTML = '';
  rowsNeeding.forEach((p, idx) => {
    const div = document.createElement('div');
    div.className = 'assign-row';
    const opts = DB.roster.map(r => `<option value="${r}">${r}</option>`).join('');
    div.innerHTML = `
      <div class="raw-name">"${p.rawName}"<div class="mono" style="font-weight:400;margin-top:2px;">${p.sourceFileName}</div></div>
      <select data-idx="${idx}" class="assign-select">
        <option value="">Choose agent\u2026</option>
        ${opts}
        <option value="__new__">+ New agent\u2026</option>
      </select>
    `;
    container.appendChild(div);
  });
  modal.__rowsRef = rowsNeeding;
  modal.classList.add('open');

  container.querySelectorAll('.assign-select').forEach(sel => {
    sel.addEventListener('change', (e) => {
      if (e.target.value === '__new__') {
        const name = prompt('Enter the agent\'s full name:');
        if (name && name.trim()) {
          DB.roster.push(name.trim());
          const opt = document.createElement('option');
          opt.value = name.trim(); opt.textContent = name.trim(); opt.selected = true;
          e.target.insertBefore(opt, e.target.lastElementChild);
        } else {
          e.target.value = '';
        }
      }
    });
  });
}

document.getElementById('assignCancel').addEventListener('click', () => {
  document.getElementById('assignModal').classList.remove('open');
  pendingImports = [];
});

document.getElementById('assignConfirm').addEventListener('click', () => {
  const modal = document.getElementById('assignModal');
  const rowsNeeding = modal.__rowsRef || [];
  const selects = document.querySelectorAll('.assign-select');
  let ok = true;
  selects.forEach((sel, idx) => {
    const val = sel.value;
    if (!val || val === '__new__') { ok = false; sel.style.borderColor = 'var(--poppy)'; return; }
    const p = rowsNeeding[idx];
    p.canonical = val;
    DB.aliases[p.rawName.trim().toLowerCase()] = val;
  });
  if (!ok) { toast('Please choose an agent for every file', true); return; }
  saveDB();
  modal.classList.remove('open');
  commitPendingImports();
});

document.getElementById('btnUpload').addEventListener('click', () => document.getElementById('fileInput').click());
document.getElementById('fileInput').addEventListener('change', (e) => { handleFiles(e.target.files); e.target.value = ''; });

const dz = document.getElementById('dropzone');
dz.addEventListener('click', () => document.getElementById('fileInput').click());
dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
dz.addEventListener('drop', (e) => {
  e.preventDefault(); dz.classList.remove('dragover');
  handleFiles(e.dataTransfer.files);
});

/* ---------------- Timezone selector ---------------- */
const tzSelectEl = document.getElementById('tzSelect');
Object.keys(TIMEZONES).forEach(code => {
  const opt = document.createElement('option');
  opt.value = code; opt.textContent = TIMEZONES[code].label;
  tzSelectEl.appendChild(opt);
});
tzSelectEl.addEventListener('change', (e) => setTZ(e.target.value));

/* ---------------- Manage data modal ---------------- */

document.getElementById('btnManage').addEventListener('click', () => {
  renderManageList();
  document.getElementById('manageModal').classList.add('open');
});
document.getElementById('manageClose').addEventListener('click', () => document.getElementById('manageModal').classList.remove('open'));

function renderManageList() {
  const container = document.getElementById('manageList');
  const snaps = Object.values(DB.snapshots).sort((a,b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
  if (!snaps.length) {
    container.innerHTML = '<p class="mono" style="padding:16px 0;">No snapshots stored yet.</p>';
    return;
  }
  container.innerHTML = `<table class="rank-table"><thead><tr>
      <th>Agent</th><th>Range</th><th>Source file</th><th>Uploaded</th><th></th>
    </tr></thead><tbody>
    ${snaps.map(s => `
      <tr>
        <td>${s.agentKey}</td>
        <td class="mono">${s.rangeStart ? new Date(s.rangeStart).toLocaleDateString() : '\u2013'} \u2013 ${s.rangeEnd ? new Date(s.rangeEnd).toLocaleDateString() : '\u2013'}</td>
        <td class="mono">${s.sourceFile || '\u2013'}</td>
        <td class="mono">${new Date(s.uploadedAt).toLocaleDateString()}</td>
        <td><button class="btn btn-danger btn-small" data-del="${s.id}">Delete</button></td>
      </tr>`).join('')}
  </tbody></table>`;
  container.querySelectorAll('[data-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      delete DB.snapshots[btn.dataset.del];
      saveDB();
      effectiveCache.clear();
      renderManageList();
      renderAll();
      toast('Snapshot deleted');
    });
  });
}

document.getElementById('btnClearAll').addEventListener('click', () => {
  if (!confirm('This deletes all stored snapshots and settings from this browser. Continue?')) return;
  localStorage.removeItem(LS_KEY);
  loadDB();
  effectiveCache.clear();
  renderManageList();
  renderAll();
  toast('All data cleared');
});

document.getElementById('btnExportJson').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(DB, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'agent-status-dashboard-backup.json';
  a.click();
  URL.revokeObjectURL(url);
});
document.getElementById('btnImportJson').addEventListener('click', () => document.getElementById('jsonImportInput').click());
document.getElementById('jsonImportInput').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const imported = JSON.parse(reader.result);
      if (!imported.snapshots) throw new Error('not a valid backup file');
      Object.assign(DB.snapshots, imported.snapshots);
      Object.assign(DB.statusColors, imported.statusColors || {});
      Object.assign(DB.aliases, imported.aliases || {});
      (imported.roster || []).forEach(r => { if (!DB.roster.includes(r)) DB.roster.push(r); });
      saveDB();
      effectiveCache.clear();
      renderManageList();
      renderAll();
      toast('Backup imported');
    } catch (err) { toast('Import failed: ' + err.message, true); }
  };
  reader.readAsText(file);
  e.target.value = '';
});

/* =========================================================================
   TABS
   ========================================================================= */
let activeTab = 'overview';
let activeAgent = null;
let compareA = null, compareB = null;

document.querySelectorAll('.tab').forEach(tabEl => {
  tabEl.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    tabEl.classList.add('active');
    activeTab = tabEl.dataset.tab;
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    document.getElementById('panel-' + activeTab).classList.add('active');
    renderAll();
  });
});

const charts = {};
function makeChart(canvasId, config) {
  if (charts[canvasId]) { charts[canvasId].destroy(); }
  const ctx = document.getElementById(canvasId);
  if (!ctx) return null;
  charts[canvasId] = new Chart(ctx, config);
  return charts[canvasId];
}

const CHART_FONT = { family: "'Figtree', sans-serif", size: 11, weight: 500 };
Chart.defaults.color = '#807D75';
Chart.defaults.borderColor = 'rgba(129,125,117,0.28)';
Chart.defaults.font.family = "'Figtree', sans-serif";

function renderAll() {
  document.getElementById('headerSub').textContent = Object.keys(DB.snapshots).length
    ? `// ${Object.keys(DB.snapshots).length} snapshot(s) stored across ${allAgentsWithData().length} agent(s)`
    : '// no data loaded yet \u2014 upload a status export CSV to get started';
  if (tzSelectEl.value !== currentTZ()) tzSelectEl.value = currentTZ();

  if (activeTab === 'overview') renderOverview();
  else if (activeTab === 'individual') renderIndividual();
  else if (activeTab === 'compare') renderCompare();
}

function agentColor(agentName) {
  const idx = DB.roster.indexOf(agentName);
  if (idx >= 0) return AGENT_COLOR_PALETTE[idx % AGENT_COLOR_PALETTE.length];
  let h = 0; for (let i=0;i<agentName.length;i++) h = (h*31 + agentName.charCodeAt(i)) % AGENT_COLOR_PALETTE.length;
  return AGENT_COLOR_PALETTE[h];
}
function pct(num, den) { return den ? Math.round((num/den)*1000)/10 : 0; }
function pctNum(num, den) { return den ? (num/den)*100 : 0; }
function avgPctForStatus(effs, status) {
  const vals = effs.map(e => pctNum(e.statusTotals[status] || 0, e.totalSeconds));
  const avg = vals.reduce((a,b) => a+b, 0) / (vals.length || 1);
  return Math.round(avg * 10) / 10;
}
function shiftBadgeHtml(agentKey) {
  const type = AGENT_SHIFT_TYPE[agentKey];
  if (!type) return `<span class="shift-badge none">No shift on file</span>`;
  const label = (type === 'AARON' || type === 'DANTE') ? ('Gap coverage \u00b7 ' + agentKey) : ('Shift ' + type);
  return `<span class="shift-badge">${label} \u00b7 adjusted to ${currentTZ()}</span>`;
}

function emptyStateHtml() {
  return `<div class="empty-state">
    <div class="dz-icon">&#128202;</div>
    <h3>No data yet</h3>
    <p>Upload a status export CSV above to build the first dashboard</p>
  </div>`;
}

/* =========================================================================
   TEAM OVERVIEW
   ========================================================================= */
function renderOverview() {
  const panel = document.getElementById('panel-overview');
  const agents = allAgentsWithData();
  if (!agents.length) { panel.innerHTML = emptyStateHtml(); return; }

  if (!window.__overviewSel) window.__overviewSel = {};
  agents.forEach(a => { if (!window.__overviewSel[a]) window.__overviewSel[a] = latestSnapshotFor(a).id; });

  const chosenSnaps = agents.map(a => DB.snapshots[window.__overviewSel[a]]);
  const chosenEff = chosenSnaps.map(s => getEffectiveSnapshotData(s, currentTZ()));
  const allStatuses = Array.from(new Set(chosenEff.flatMap(e => Object.keys(e.statusTotals))));

  const totalHoursAll = chosenEff.reduce((sum, e) => sum + e.totalSeconds, 0);
  const avgOnlinePct = avgPctForStatus(chosenEff, 'Online');
  const avgAwayPct = avgPctForStatus(chosenEff, 'Away');
  const avgOfflinePct = avgPctForStatus(chosenEff, 'Offline');

  panel.innerHTML = `
    <div class="grid grid-4 section-gap">
      <div class="card">
        <div class="card-label">Agents tracked</div>
        <div class="card-value">${agents.length}</div>
        <div class="card-sub">of ${DB.roster.length} on roster</div>
      </div>
      <div class="card">
        <div class="card-label">Total hours logged</div>
        <div class="card-value">${fmtHours1(totalHoursAll)}</div>
        <div class="card-sub">shift-adjusted \u00b7 ${currentTZ()}</div>
      </div>
      <div class="card">
        <div class="card-label">Avg. % Online</div>
        <div class="card-value" style="color:${colorForStatus('Online')}">${avgOnlinePct}%</div>
        <div class="card-sub">team average</div>
      </div>
      <div class="card">
        <div class="card-label">Avg. % Away / Offline</div>
        <div class="card-value">${avgAwayPct + avgOfflinePct}%</div>
        <div class="card-sub">${avgAwayPct}% away \u00b7 ${avgOfflinePct}% offline</div>
      </div>
    </div>

    <div class="grid grid-12 section-gap">
      <div class="card">
        <div class="card-title">Status breakdown by agent</div>
        <div class="card-desc">% of tracked time \u00b7 out-of-shift Offline already trimmed where a shift is on file</div>
        <div class="chart-wrap tall"><canvas id="ovStackChart"></canvas></div>
      </div>
      <div class="card">
        <div class="card-title">Team status mix</div>
        <div class="card-desc">combined share across all selected snapshots</div>
        <div class="chart-wrap tall"><canvas id="ovDonutChart"></canvas></div>
      </div>
    </div>

    <div class="card section-gap">
      <div class="card-title">Agent detail</div>
      <div class="card-desc">choose which snapshot to display per agent</div>
      <div style="overflow-x:auto;">
      <table class="rank-table">
        <thead><tr>
          <th>Agent</th><th>Snapshot</th><th>Hours tracked</th>
          ${allStatuses.map(s => `<th>${s}</th>`).join('')}
        </tr></thead>
        <tbody>
          ${agents.map((a, i) => {
            const snap = DB.snapshots[window.__overviewSel[a]];
            const eff = chosenEff[i];
            const options = snapshotsForAgent(a).map(s => `<option value="${s.id}" ${s.id===snap.id?'selected':''}>${new Date(s.rangeStart).toLocaleDateString()} \u2013 ${new Date(s.rangeEnd).toLocaleDateString()}${s.sourceFile ? ' ('+s.sourceFile+')':''}</option>`).join('');
            return `<tr>
              <td><span class="agent-pill"><span class="dot" style="background:${agentColor(a)}"></span>${a}</span></td>
              <td><select class="ov-snap-select" data-agent="${a}">${options}</select></td>
              <td class="mono">${fmtHours1(eff.totalSeconds)}h</td>
              ${allStatuses.map(s => `<td class="mono">${eff.statusTotals[s] ? pct(eff.statusTotals[s], eff.totalSeconds) + '%' : '\u2013'}</td>`).join('')}
            </tr>`;
          }).join('')}
        </tbody>
      </table>
      </div>
    </div>
  `;

  panel.querySelectorAll('.ov-snap-select').forEach(sel => {
    sel.addEventListener('change', () => {
      window.__overviewSel[sel.dataset.agent] = sel.value;
      renderOverview();
    });
  });

  makeChart('ovStackChart', {
    type: 'bar',
    data: {
      labels: agents,
      datasets: allStatuses.map(status => ({
        label: status,
        data: chosenEff.map(e => pctNum(e.statusTotals[status] || 0, e.totalSeconds)),
        backgroundColor: colorForStatus(status)
      }))
    },
    options: {
      indexAxis: 'y',
      responsive: true, maintainAspectRatio: false,
      scales: {
        x: { stacked: true, max: 100, ticks: { callback: v => v + '%' }, grid: { color: 'rgba(129,125,117,0.16)' } },
        y: { stacked: true, grid: { display: false } }
      },
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 10, font: CHART_FONT } },
        tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.raw.toFixed(1)}%` } }
      }
    }
  });

  const teamTotals = {};
  chosenEff.forEach(e => allStatuses.forEach(st => { teamTotals[st] = (teamTotals[st]||0) + (e.statusTotals[st]||0); }));
  makeChart('ovDonutChart', {
    type: 'doughnut',
    data: {
      labels: allStatuses,
      datasets: [{ data: allStatuses.map(s => teamTotals[s]), backgroundColor: allStatuses.map(colorForStatus) }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 10, font: CHART_FONT } },
        tooltip: { callbacks: { label: (c) => `${c.label}: ${fmtHM(c.raw)} (${pct(c.raw, totalHoursAll)}%)` } }
      }
    }
  });
}

/* =========================================================================
   INDIVIDUAL AGENT VIEW
   ========================================================================= */
function renderIndividual() {
  const panel = document.getElementById('panel-individual');
  const agents = allAgentsWithData();
  if (!agents.length) { panel.innerHTML = emptyStateHtml(); return; }
  if (!activeAgent || !agents.includes(activeAgent)) activeAgent = agents[0];

  const snapsForAgent = snapshotsForAgent(activeAgent);
  if (!window.__indivSel) window.__indivSel = {};
  if (!window.__indivSel[activeAgent] || !DB.snapshots[window.__indivSel[activeAgent]]) {
    window.__indivSel[activeAgent] = snapsForAgent[0].id;
  }
  const snap = DB.snapshots[window.__indivSel[activeAgent]];
  const eff = getEffectiveSnapshotData(snap, currentTZ());

  const statuses = Object.keys(eff.statusTotals).sort((a,b) => eff.statusTotals[b]-eff.statusTotals[a]);
  const dates = eff.dates;

  panel.innerHTML = `
    <div class="subtabs no-print" id="agentSubtabs">
      ${agents.map(a => `<button class="subtab ${a===activeAgent?'active':''}" data-agent="${a}">
        <span class="agent-dot" style="background:${agentColor(a)}"></span>${a}
      </button>`).join('')}
    </div>

    <div class="print-header">
      <div class="print-header-title">1:1 Status Summary</div>
      <div class="print-header-agent">${activeAgent}</div>
      <div class="print-header-meta">
        ${dates[0] ? fmtDateLabel(dates[0]) : ''} \u2013 ${dates[dates.length-1] ? fmtDateLabel(dates[dates.length-1]) : ''}
        \u00b7 times in ${currentTZ()}
        \u00b7 ${AGENT_SHIFT_TYPE[activeAgent] ? shiftBadgeHtml(activeAgent).replace(/<[^>]+>/g,'') : 'no shift schedule on file'}
      </div>
      <div class="print-header-generated">Generated ${new Date().toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'})}</div>
    </div>

    <div class="snap-select-row no-print">
      <div>
        <label class="field-label">Snapshot</label>
        <select id="indivSnapSelect">
          ${snapsForAgent.map(s => `<option value="${s.id}" ${s.id===snap.id?'selected':''}>${snapshotLabel(s)}${s.sourceFile ? ' \u00b7 '+s.sourceFile : ''}</option>`).join('')}
        </select>
      </div>
      <div class="mono" style="font-size:12px; flex:1;">${snapsForAgent.length} snapshot${snapsForAgent.length>1?'s':''} stored for ${activeAgent}${shiftBadgeHtml(activeAgent)}</div>
      <button class="btn btn-secondary btn-small" id="btnExportPdf">&#128196; Export PDF</button>
    </div>

    <div class="grid grid-4 section-gap">
      <div class="card">
        <div class="card-label">Hours tracked</div>
        <div class="card-value">${fmtHours1(eff.totalSeconds)}</div>
        <div class="card-sub">${dates.length} day${dates.length>1?'s':''}${eff.hasShift ? ' \u00b7 out-of-shift Offline trimmed' : ''}</div>
      </div>
      ${statuses.slice(0,3).map(s => `
        <div class="card">
          <div class="card-label">${s}</div>
          <div class="card-value" style="color:${colorForStatus(s)}">${pct(eff.statusTotals[s], eff.totalSeconds)}%</div>
          <div class="card-sub">${fmtHM(eff.statusTotals[s])}</div>
        </div>`).join('')}
    </div>

    <div class="grid grid-12 section-gap">
      <div class="card">
        <div class="card-title">Daily status mix</div>
        <div class="card-desc">% of tracked time per day, by status</div>
        <div class="chart-wrap"><canvas id="indivDailyChart"></canvas></div>
      </div>
      <div class="card">
        <div class="card-title">Total mix for this period</div>
        <div class="card-desc">${dates[0] ? fmtDateLabel(dates[0]) : ''} \u2013 ${dates[dates.length-1] ? fmtDateLabel(dates[dates.length-1]) : ''}</div>
        <div class="chart-wrap"><canvas id="indivDonutChart"></canvas></div>
      </div>
    </div>

    <div class="card section-gap">
      <div class="card-title">Daily timeline</div>
      <div class="card-desc">
        times shown in ${currentTZ()} \u00b7 hover a segment for exact range
        ${eff.hasShift ? ' \u00b7 yellow lines mark shift start/end \u00b7 red = non-Online status outside shift' : ' \u00b7 no shift schedule on file for this agent'}
      </div>
      <div id="ganttContainer"></div>
      <div class="legend" id="ganttLegend"></div>
    </div>

    <div class="card">
      <div class="card-title">Status totals</div>
      <table class="rank-table">
        <thead><tr><th>Status</th><th>Total time</th><th>% of period</th><th>Avg / day</th></tr></thead>
        <tbody>
          ${statuses.map(s => `<tr>
            <td><span class="agent-pill"><span class="dot" style="background:${colorForStatus(s)}"></span>${s}</span></td>
            <td class="mono">${fmtHM(eff.statusTotals[s])}</td>
            <td class="mono">${pct(eff.statusTotals[s], eff.totalSeconds)}%</td>
            <td class="mono">${fmtHM(eff.statusTotals[s] / dates.length)}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
  `;

  panel.querySelectorAll('#agentSubtabs .subtab').forEach(btn => {
    btn.addEventListener('click', () => { activeAgent = btn.dataset.agent; renderIndividual(); });
  });
  document.getElementById('indivSnapSelect').addEventListener('change', (e) => {
    window.__indivSel[activeAgent] = e.target.value;
    renderIndividual();
  });
  document.getElementById('btnExportPdf').addEventListener('click', () => { window.print(); });

  makeChart('indivDailyChart', {
    type: 'bar',
    data: {
      labels: dates.map(fmtDateLabel),
      datasets: statuses.map(s => ({
        label: s,
        data: dates.map(d => pctNum(eff.dailyStats[d][s] || 0, eff.dailyTotals[d])),
        backgroundColor: colorForStatus(s)
      }))
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: {
        x: { stacked: true, grid: { display: false } },
        y: { stacked: true, max: 100, ticks: { callback: v => v + '%' }, grid: { color: 'rgba(129,125,117,0.16)' } }
      },
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 10, font: CHART_FONT } },
        tooltip: {
          callbacks: {
            label: (c) => {
              const d = dates[c.dataIndex];
              const secs = eff.dailyStats[d][c.dataset.label] || 0;
              return `${c.dataset.label}: ${c.raw.toFixed(1)}% (${fmtHM(secs)})`;
            }
          }
        }
      }
    }
  });

  makeChart('indivDonutChart', {
    type: 'doughnut',
    data: { labels: statuses, datasets: [{ data: statuses.map(s => eff.statusTotals[s]), backgroundColor: statuses.map(colorForStatus) }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 10, font: CHART_FONT } },
        tooltip: { callbacks: { label: (c) => `${c.label}: ${fmtHM(c.raw)} (${pct(c.raw, eff.totalSeconds)}%)` } }
      }
    }
  });

  renderGantt(eff, document.getElementById('ganttContainer'));
  const legend = document.getElementById('ganttLegend');
  let legendHtml = statuses.map(s => `<div class="legend-item"><span class="legend-dot" style="background:${colorForStatus(s)}"></span><b>${s}</b></div>`).join('');
  if (eff.hasShift) {
    legendHtml += `<div class="legend-item flag-legend"><span class="legend-dot"></span><b>Flagged \u2014 non-Online outside shift</b></div>`;
    legendHtml += `<div class="legend-item"><span class="legend-dot" style="background:var(--yellow)"></span><b>Shift start / end</b></div>`;
  }
  legend.innerHTML = legendHtml;
}

function renderGantt(eff, container) {
  container.innerHTML = eff.dates.map(d => {
    const pieces = eff.dayPieces[d];
    const total = 86400;
    let bars = '';
    pieces.forEach(p => {
      const isNoData = p.status === 'NoData';
      const flagged = eff.hasShift && !p.inShift && !isNoData && p.status !== 'Online';
      const bg = isNoData ? '#26241D' : colorForStatus(p.status);
      const cls = 'timeline-seg' + (flagged ? ' flagged' : '');
      const label = isNoData ? 'No data' : (p.status + (flagged ? ' \u2014 outside shift' : ''));
      bars += `<div class="${cls}" style="left:${p.startSec/total*100}%; width:${p.durSec/total*100}%; ${flagged ? '' : `background:${bg};`}" data-tip="${label} \u00b7 ${secToClock(p.startSec)}\u2013${secToClock(p.startSec+p.durSec)} \u00b7 ${fmtHM(p.durSec)}"></div>`;
    });
    const markers = (eff.dayMarkers[d] || []).map(r => {
      let m = '';
      if (r.trueStart) m += `<div class="shift-marker" style="left:${r.startSec/total*100}%" title="Shift start"></div>`;
      if (r.trueEnd) m += `<div class="shift-marker" style="left:${r.endSec/total*100}%" title="Shift end"></div>`;
      return m;
    }).join('');
    const dayTotalSec = eff.dailyTotals[d] || 0;
    return `<div class="timeline-day">
      <div class="timeline-day-label"><span>${fmtDateLabel(d)}</span><span class="mono">${fmtHM(dayTotalSec)} tracked</span></div>
      <div class="timeline-bar">${bars}${markers}</div>
      <div class="timeline-axis"><span>0:00</span><span>6:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
    </div>`;
  }).join('');

  const tip = document.getElementById('segTooltip');
  container.querySelectorAll('.timeline-seg').forEach(seg => {
    seg.addEventListener('mousemove', (e) => {
      tip.style.display = 'block';
      tip.innerHTML = seg.dataset.tip;
      tip.style.left = (e.clientX + 14) + 'px';
      tip.style.top = (e.clientY + 14) + 'px';
    });
    seg.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
  });
}
function secToClock(s) {
  const h = Math.floor(s/3600) % 24, m = Math.floor((s%3600)/60);
  return String(h).padStart(2,'0') + ':' + String(m).padStart(2,'0');
}

/* =========================================================================
   COMPARE VIEW
   ========================================================================= */
function renderCompare() {
  const panel = document.getElementById('panel-compare');
  const allSnaps = Object.values(DB.snapshots).sort((a,b) => new Date(b.rangeEnd) - new Date(a.rangeEnd));
  if (allSnaps.length < 1) { panel.innerHTML = emptyStateHtml(); return; }
  if (!compareA) compareA = allSnaps[0].id;
  if (!compareB) compareB = (allSnaps[1] || allSnaps[0]).id;

  const options = allSnaps.map(s => `<option value="${s.id}">${snapshotLabel(s)}${s.sourceFile ? ' \u00b7 '+s.sourceFile : ''}</option>`).join('');

  panel.innerHTML = `
    <div class="snap-select-row">
      <div>
        <label class="field-label">Snapshot A</label>
        <select id="compareASelect">${options}</select>
      </div>
      <div>
        <label class="field-label">Snapshot B</label>
        <select id="compareBSelect">${options}</select>
      </div>
    </div>
    <div id="compareBody"></div>
  `;
  document.getElementById('compareASelect').value = compareA;
  document.getElementById('compareBSelect').value = compareB;
  document.getElementById('compareASelect').addEventListener('change', (e) => { compareA = e.target.value; renderCompare(); });
  document.getElementById('compareBSelect').addEventListener('change', (e) => { compareB = e.target.value; renderCompare(); });

  const snapA = DB.snapshots[compareA], snapB = DB.snapshots[compareB];
  const a = getEffectiveSnapshotData(snapA, currentTZ());
  const b = getEffectiveSnapshotData(snapB, currentTZ());
  const statuses = Array.from(new Set([...Object.keys(a.statusTotals), ...Object.keys(b.statusTotals)]));

  document.getElementById('compareBody').innerHTML = `
    <div class="grid grid-2 section-gap">
      <div class="card">
        <div class="card-title" style="color:${agentColor(snapA.agentKey)}">${snapshotLabel(snapA)}</div>
        <div class="card-desc">${fmtHours1(a.totalSeconds)}h tracked \u00b7 ${a.dates.length} days${shiftBadgeHtml(snapA.agentKey)}</div>
        <div class="chart-wrap"><canvas id="cmpDonutA"></canvas></div>
      </div>
      <div class="card">
        <div class="card-title" style="color:${agentColor(snapB.agentKey)}">${snapshotLabel(snapB)}</div>
        <div class="card-desc">${fmtHours1(b.totalSeconds)}h tracked \u00b7 ${b.dates.length} days${shiftBadgeHtml(snapB.agentKey)}</div>
        <div class="chart-wrap"><canvas id="cmpDonutB"></canvas></div>
      </div>
    </div>

    <div class="card section-gap">
      <div class="card-title">Status mix, side by side</div>
      <div class="card-desc">% of tracked time in each status</div>
      <div class="chart-wrap tall"><canvas id="cmpBarChart"></canvas></div>
    </div>

    <div class="card">
      <div class="card-title">Delta table</div>
      <table class="rank-table">
        <thead><tr><th>Status</th><th>A</th><th>B</th><th>\u0394 (B \u2212 A)</th></tr></thead>
        <tbody>
          ${statuses.map(s => {
            const pa = pctNum(a.statusTotals[s]||0, a.totalSeconds);
            const pb = pctNum(b.statusTotals[s]||0, b.totalSeconds);
            const d = Math.round((pb-pa)*10)/10;
            const cls = d > 0 ? 'delta-pos' : (d < 0 ? 'delta-neg' : '');
            return `<tr>
              <td><span class="agent-pill"><span class="dot" style="background:${colorForStatus(s)}"></span>${s}</span></td>
              <td class="mono">${pa.toFixed(1)}%</td>
              <td class="mono">${pb.toFixed(1)}%</td>
              <td class="mono ${cls}">${d > 0 ? '+' : ''}${d}pp</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;

  makeChart('cmpDonutA', {
    type: 'doughnut',
    data: { labels: Object.keys(a.statusTotals), datasets: [{ data: Object.values(a.statusTotals), backgroundColor: Object.keys(a.statusTotals).map(colorForStatus) }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 9, font: CHART_FONT } }, tooltip: { callbacks: { label: (c) => `${c.label}: ${fmtHM(c.raw)}` } } } }
  });
  makeChart('cmpDonutB', {
    type: 'doughnut',
    data: { labels: Object.keys(b.statusTotals), datasets: [{ data: Object.values(b.statusTotals), backgroundColor: Object.keys(b.statusTotals).map(colorForStatus) }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 9, font: CHART_FONT } }, tooltip: { callbacks: { label: (c) => `${c.label}: ${fmtHM(c.raw)}` } } } }
  });

  makeChart('cmpBarChart', {
    type: 'bar',
    data: {
      labels: statuses,
      datasets: [
        { label: snapshotLabel(snapA), data: statuses.map(s => pctNum(a.statusTotals[s]||0, a.totalSeconds)), backgroundColor: 'rgba(255,215,6,0.85)' },
        { label: snapshotLabel(snapB), data: statuses.map(s => pctNum(b.statusTotals[s]||0, b.totalSeconds)), backgroundColor: 'rgba(0,140,255,0.75)' }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: { y: { max: 100, ticks: { callback: v => v + '%' }, grid: { color: 'rgba(129,125,117,0.16)' } }, x: { grid: { display: false } } },
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: CHART_FONT } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.raw.toFixed(1)}%` } } }
    }
  });
}

/* ---------------- init ---------------- */
loadDB();
renderAll();
applyTheme(document.documentElement.getAttribute('data-theme') || 'dark');
