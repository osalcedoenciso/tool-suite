/* ══════════════════════════════════════════════════════════
   TEAM INSIGHTS — reads JSON backups exported from the other 4
   tools and produces rule-based (not AI-generated) findings:
   per-domain call-outs, qualitative badges, and concern flags.
   ══════════════════════════════════════════════════════════ */

const INSIGHTS_KEY = 'recurly_insights_v1';
const THEME_KEY = 'recurly_insights_theme';
const EXCLUDED_AGENTS = ['kamalendu_g'];

// One canonical key per person, covering every name spelling used across
// the four tools (short forms, full names, initials). Anyone not in this
// list (the wider roster tracked only in Status Timeline / Team Trends)
// gets a slugified key derived from their own name instead, so they still
// get consistent identity across those two tools even with no Team
// Metrics / Activity data.
const CORE_ALIAS = {
  'lucy':'lucy','lucy p':'lucy','lucy padilla':'lucy',
  'sebastian':'sebastian','sebastian s':'sebastian','sebastian sanchez':'sebastian',
  'jonathan':'jonathan','jonathan r':'jonathan','jonathan rondon':'jonathan',
  'mariana':'mariana','mariana d':'mariana','mariana de sousa':'mariana',
  'santiago':'santiago','santiago yepes':'santiago',
  'obed':'obed','obed tejada':'obed','obed tejeda':'obed',
  'andres':'andres','andres mejia':'andres',
  'mary':'mary','mary h':'mary','mary hernandez':'mary',
  'laura':'laura','laura posada':'laura',
};
const DISPLAY_NAMES = {
  lucy:'Lucy Padilla', sebastian:'Sebastian Sanchez', jonathan:'Jonathan Rondon',
  mariana:'Mariana De Sousa', santiago:'Santiago Yepes', obed:'Obed Tejada',
  andres:'Andres Mejia', mary:'Mary Hernandez', laura:'Laura Posada'
};
const AGENT_COLORS = {
  lucy:'#008CFF', sebastian:'#FFD706', jonathan:'#FFC10B', mariana:'#FF5126',
  santiago:'#2DCECE', obed:'#5DC32E', andres:'#FF5126', mary:'#A78BFA', laura:'#96C8FF'
};
function slugify(name){ return String(name).trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,''); }
function canon(name){
  if(!name) return null;
  const k = String(name).trim().toLowerCase();
  return CORE_ALIAS[k] || slugify(name);
}
function displayName(key, fallback){ return DISPLAY_NAMES[key] || fallback || key; }
function colorFor(key){ return AGENT_COLORS[key] || '#807D75'; }
const CORE_KEYS = Object.keys(DISPLAY_NAMES);

/* ── STORAGE ─────────────────────────────────────────────── */
let SOURCES = { teamMetrics:null, activity:null, statusTimeline:null, teamTrends:null };
let SOURCE_META = { teamMetrics:null, activity:null, statusTimeline:null, teamTrends:null };
function saveSources(){ try{ localStorage.setItem(INSIGHTS_KEY, JSON.stringify({SOURCES, SOURCE_META})); }catch(e){} }
function loadSources(){
  try{
    const raw = localStorage.getItem(INSIGHTS_KEY);
    if(!raw) return;
    const parsed = JSON.parse(raw);
    SOURCES = Object.assign({teamMetrics:null,activity:null,statusTimeline:null,teamTrends:null}, parsed.SOURCES);
    SOURCE_META = Object.assign({teamMetrics:null,activity:null,statusTimeline:null,teamTrends:null}, parsed.SOURCE_META);
  }catch(e){ console.warn('Could not load insights sources', e); }
}
function hasAnySource(){ return Object.values(SOURCES).some(v=>v!==null); }

/* ── DETECTION & INGEST ──────────────────────────────────── */
function detectBackupType(json){
  if(!json || typeof json!=='object') return null;
  if('counts' in json && 'csat' in json && 'sla' in json) return 'teamMetrics';
  if('raw' in json && json.raw && 'internal' in json.raw && 'solved' in json.raw) return 'activity';
  if('snapshots' in json && 'roster' in json) return 'statusTimeline';
  if('agentTotals' in json && 'dailyComments' in json) return 'teamTrends';
  return null;
}
const SOURCE_LABEL = { teamMetrics:'Team Metrics Dashboard', activity:'Agent Activity Analyzer', statusTimeline:'Status Timeline Dashboard', teamTrends:'Team Trends Dashboard' };
function dropHandler(e){ e.preventDefault(); e.currentTarget.classList.remove('drag'); handleFiles(e.dataTransfer.files); }
function handleFiles(files){
  Array.from(files).forEach(f=>{
    const reader = new FileReader();
    reader.onload = (e)=>{
      let json;
      try{ json = JSON.parse(e.target.result); }catch(err){ return; }
      const type = detectBackupType(json);
      if(!type){ alert(`"${f.name}" doesn't match any known backup format.`); return; }
      SOURCES[type] = json;
      SOURCE_META[type] = { filename:f.name, loadedAt:new Date().toLocaleString() };
      saveSources();
      updateDataStatusBadge();
      renderSourceStatus();
      renderCurrentPage();
    };
    reader.readAsText(f);
  });
}
function resetAllData(){
  if(!confirm('Clear all uploaded backups from Insights? This only affects Insights — the original tools keep their own data.')) return;
  SOURCES = { teamMetrics:null, activity:null, statusTimeline:null, teamTrends:null };
  SOURCE_META = { teamMetrics:null, activity:null, statusTimeline:null, teamTrends:null };
  saveSources(); updateDataStatusBadge(); renderSourceStatus(); renderCurrentPage();
}
function updateDataStatusBadge(){
  const n = Object.values(SOURCES).filter(v=>v!==null).length;
  document.getElementById('dataStatus').textContent = n ? `${n} of 4 backups loaded` : 'No backups loaded';
  document.getElementById('dataDot').style.background = n===4 ? 'var(--green)' : (n>0 ? 'var(--yellow)' : 'var(--dim3)');
}
function renderSourceStatus(){
  const grid = document.getElementById('sourceStatusGrid');
  grid.innerHTML = Object.keys(SOURCE_LABEL).map(type=>{
    const loaded = !!SOURCES[type];
    const meta = SOURCE_META[type];
    return `<div class="source-card ${loaded?'loaded':''}">
      <div class="src-name">${SOURCE_LABEL[type]}</div>
      <div class="src-status ${loaded?'ok':''}">${loaded ? `&#10003; ${escHtml(meta.filename)} &middot; ${escHtml(meta.loadedAt)}` : 'Not loaded'}</div>
    </div>`;
  }).join('');
}
function escHtml(s){ return String(s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function pct(n){ return (Math.round(n*10)/10).toLocaleString(); }
function avg(arr){ return arr.length ? arr.reduce((a,b)=>a+b,0)/arr.length : 0; }

/* ══════════════ PARSER 1 — Team Metrics (Quality/SLA) ═══════════════ */
function parseQuality(){
  const src = SOURCES.teamMetrics;
  if(!src) return null;
  const out = {};
  CORE_KEYS.forEach(key=>{
    const c = (src.counts||{})[key]; if(!c) return;
    const csat = (src.csat||{})[key] || {good:0,bad:0};
    const sla = (src.sla||{})[key] || {rate:null};
    const csatTotal = csat.good + csat.bad;
    out[key] = {
      created:c.created||0, solved:c.solved||0, unsolved:c.unsolved||0, reopened:c.reopened||0,
      reopenRate: c.solved ? (c.reopened/c.solved*100) : 0,
      ttr:c.ttr||0, frtMedian:c.frtMedian||0, frtAvg:c.frtAvg||0,
      csatRate: csatTotal ? (csat.good/csatTotal*100) : null,
      slaRate: (sla.rate!==undefined && sla.rate!==null) ? sla.rate : null,
    };
  });
  return out;
}

/* ══════════════ PARSER 2 — Agent Activity Analyzer (Volume) ═══════════════ */
const ACTIVITY_NAME_MAP = {
  'lucy p':'lucy','lucy padilla':'lucy','sebastian s':'sebastian','sebastian sanchez':'sebastian',
  'jonathan r':'jonathan','jonathan rondon':'jonathan','mariana d':'mariana','mariana de sousa':'mariana',
  'santiago yepes':'santiago','obed tejeda':'obed','obed tejada':'obed','andres mejia':'andres',
  'mary h':'mary','mary hernandez':'mary','laura posada':'laura',
};
function parseActivity(){
  const src = SOURCES.activity;
  if(!src || !src.raw) return null;
  const aliases = src.aliases || {};
  const rKey = (name)=>{
    if(!name) return null;
    const k = String(name).trim().toLowerCase();
    return ACTIVITY_NAME_MAP[k] || aliases[k] || null;
  };
  const out = {};
  CORE_KEYS.forEach(k=>out[k] = {solved:0, internalComments:0, publicComments:0, ticketsCommented:0});
  const weekly = {}; // key -> {weekStart: {solved, comments}}
  function weekOf(ts){
    const d = new Date(String(ts).length<=10 ? ts+'T00:00:00Z' : ts+'Z');
    const day = (d.getUTCDay()+6)%7; // Mon=0
    const monday = new Date(d.getTime() - day*86400000);
    return monday.toISOString().slice(0,10);
  }
  (src.raw.solved||[]).forEach(r=>{
    if(r.value!==1) return;
    const key = rKey(r.name); if(!key || !out[key]) return;
    out[key].solved++;
    const w = weekOf(r.ts);
    weekly[key] = weekly[key] || {};
    weekly[key][w] = weekly[key][w] || {solved:0, comments:0};
    weekly[key][w].solved++;
  });
  (src.raw.internal||[]).forEach(r=>{
    if(r.value!==1) return;
    const key = rKey(r.name); if(!key || !out[key]) return;
    out[key].internalComments++;
    const w = weekOf(r.ts);
    weekly[key] = weekly[key] || {};
    weekly[key][w] = weekly[key][w] || {solved:0, comments:0};
    weekly[key][w].comments++;
  });
  (src.raw.public||[]).forEach(r=>{
    if(r.value!==1) return;
    const key = rKey(r.name); if(!key || !out[key]) return;
    out[key].publicComments++;
    const w = weekOf(r.ts);
    weekly[key] = weekly[key] || {};
    weekly[key][w] = weekly[key][w] || {solved:0, comments:0};
    weekly[key][w].comments++;
  });
  (src.raw.commented||[]).forEach(r=>{
    const key = rKey(r.name); if(!key || !out[key]) return;
    out[key].ticketsCommented++;
  });
  // Per-agent trend direction: compare first half vs second half of the
  // weeks we have data for (only possible here, since this is the only
  // source with real per-event timestamps for the core 9).
  const trend = {};
  Object.keys(weekly).forEach(key=>{
    const weeks = Object.keys(weekly[key]).sort();
    if(weeks.length < 2){ trend[key] = null; return; }
    const mid = Math.ceil(weeks.length/2);
    const firstHalf = weeks.slice(0, mid).map(w=>weekly[key][w].solved+weekly[key][w].comments);
    const secondHalf = weeks.slice(mid).map(w=>weekly[key][w].solved+weekly[key][w].comments);
    const a = avg(firstHalf), b = avg(secondHalf);
    const change = a>0 ? ((b-a)/a*100) : (b>0?100:0);
    trend[key] = { change, direction: change>10?'up':(change<-10?'down':'flat') };
  });
  return { totals: out, trend };
}

/* ══════════════ PARSER 3 — Status Timeline (Attendance) ═══════════════
   Ported directly from the Status Timeline tool's own shift-aware
   trimming logic, so Insights agrees with what that tool itself shows:
   Offline outside a known shift window is excluded entirely; Offline
   inside the shift window counts normally; any other status outside the
   shift window is counted but flagged. */
const AGENT_SHIFT_TYPE = {
  'Lucy Padilla': 'A', 'Germán': 'A', 'Esteban': 'A', 'Jessica': 'A', 'Jonathan Rondon': 'A',
  'Santiago Yepes': 'B', 'Andres Mejia': 'B', 'Mariana De Sousa': 'B', 'Obed Tejada': 'B', 'Sebastian Sanchez': 'B',
  'Aaron': 'AARON', 'Dante': 'DANTE'
};
function normMod(x, m){ return ((x % m) + m) % m; }
function addDays(d, n){ return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
function getBaseCSTWindows(agentName, dateObj){
  const type = AGENT_SHIFT_TYPE[agentName]; if(!type) return [];
  const dow = dateObj.getDay();
  if(type==='A') return [{start:450,end:990}];
  if(type==='B') return [{start:540,end:1080}];
  if(type==='AARON') return (dow>=1&&dow<=5) ? [{start:300,end:840}] : [];
  if(type==='DANTE') return (dow>=0&&dow<=3) ? [{start:540,end:1200}] : [];
  return [];
}
function windowsForDateInTZ(agentName, dateObj, offsetMinutes){
  return getBaseCSTWindows(agentName, dateObj).map(w=>({ startMin: normMod(w.start+offsetMinutes,1440), durMin: w.end-w.start }));
}
function absoluteWindowsForDay(agentName, dateObj, offsetMinutes){
  const results = [];
  [dateObj, addDays(dateObj,-1)].forEach(anchorDate=>{
    windowsForDateInTZ(agentName, anchorDate, offsetMinutes).forEach(w=>{
      const midnight = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate(), 0,0,0);
      const start = new Date(midnight.getTime() + w.startMin*60000);
      const end = new Date(start.getTime() + w.durMin*60000);
      results.push({start, end});
    });
  });
  return results;
}
function parseDateOnly(dateStr){ const [y,m,d] = dateStr.split('-').map(Number); return new Date(y,m-1,d); }
function inShiftRangesForDate(agentName, dateStr, offsetMinutes){
  const dateObj = parseDateOnly(dateStr);
  const dayStart = dateObj, dayEnd = addDays(dateObj,1);
  const raw = absoluteWindowsForDay(agentName, dateObj, offsetMinutes);
  const clipped = [];
  raw.forEach(w=>{
    const s = w.start<dayStart?dayStart:w.start, e = w.end>dayEnd?dayEnd:w.end;
    if(e>s) clipped.push({startSec:(s-dayStart)/1000, endSec:(e-dayStart)/1000});
  });
  clipped.sort((a,b)=>a.startSec-b.startSec);
  return clipped;
}
function buildDayPieces(daySegments, inShiftRanges){
  const breakpoints = new Set([0,86400]);
  daySegments.forEach(s=>{ breakpoints.add(s.startSec); breakpoints.add(s.startSec+s.durSec); });
  inShiftRanges.forEach(r=>{ breakpoints.add(r.startSec); breakpoints.add(r.endSec); });
  const pts = Array.from(breakpoints).sort((a,b)=>a-b);
  const pieces = [];
  for(let i=0;i<pts.length-1;i++){
    const s=pts[i], e=pts[i+1]; if(e-s<=0.001) continue;
    const mid=(s+e)/2;
    const seg = daySegments.find(sg=>mid>=sg.startSec && mid<sg.startSec+sg.durSec);
    const status = seg ? seg.status : 'NoData';
    const inShift = inShiftRanges.some(r=>mid>=r.startSec && mid<r.endSec);
    pieces.push({startSec:s, durSec:e-s, status, inShift});
  }
  return pieces;
}
function parseAttendance(){
  const src = SOURCES.statusTimeline;
  if(!src || !src.snapshots) return null;
  const out = {}; // canonKey -> {onlineSec, totalSec, flaggedCount, agentName}
  Object.values(src.snapshots).forEach(snap=>{
    const agentName = snap.agentKey;
    const key = canon(agentName);
    out[key] = out[key] || { onlineSec:0, totalSec:0, flaggedCount:0, agentName, hasShift: !!AGENT_SHIFT_TYPE[agentName] };
    const hasShift = !!AGENT_SHIFT_TYPE[agentName];
    const shifted = (snap.rawIntervals||[]).map(iv=>({ status:iv.status, start:new Date(iv.start), end:new Date(iv.end) })).sort((a,b)=>a.start-b.start);
    const daySegMap = {};
    shifted.forEach(iv=>{
      let cursor = new Date(iv.start);
      while(cursor < iv.end){
        const dayEnd = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate()+1, 0,0,0);
        const segEnd = iv.end < dayEnd ? iv.end : dayEnd;
        const dur = (segEnd-cursor)/1000;
        if(dur>0){
          const midnight = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate(), 0,0,0);
          const dateStr = cursor.toISOString().slice(0,10);
          (daySegMap[dateStr]=daySegMap[dateStr]||[]).push({startSec:(cursor-midnight)/1000, durSec:dur, status:iv.status});
        }
        cursor = segEnd;
      }
    });
    Object.keys(daySegMap).forEach(d=>{
      const segs = daySegMap[d].sort((a,b)=>a.startSec-b.startSec);
      let inShiftRanges = hasShift ? inShiftRangesForDate(agentName, d, 0) : [];
      let pieces;
      if(hasShift) pieces = buildDayPieces(segs, inShiftRanges).filter(p=>!(p.status==='Offline' && !p.inShift));
      else pieces = segs.map(s=>Object.assign({}, s, {inShift:true}));
      pieces.forEach(p=>{
        if(p.status==='NoData') return;
        out[key].totalSec += p.durSec;
        if(p.status==='Online') out[key].onlineSec += p.durSec;
        if(hasShift && !p.inShift && p.status!=='Online') out[key].flaggedCount++;
      });
    });
  });
  Object.keys(out).forEach(key=>{
    const o = out[key];
    o.onlinePct = o.totalSec ? (o.onlineSec/o.totalSec*100) : null;
  });
  return out;
}

/* ══════════════ PARSER 4 — Team Trends (leaderboard + team-wide trend) ═══════════════ */
function parseTrends(){
  const src = SOURCES.teamTrends;
  if(!src) return null;
  const out = { leaderboard:{}, teamTrend:{} };
  (src.agentTotals||[]).forEach(a=>{
    const key = canon(a.name);
    out.leaderboard[key] = Object.assign({agentName:a.name}, a);
  });
  function directionOf(arr, field){
    if(arr.length<4) return null;
    const mid = Math.ceil(arr.length/2);
    const a = avg(arr.slice(0,mid).map(x=>x[field]));
    const b = avg(arr.slice(mid).map(x=>x[field]));
    const change = a>0 ? ((b-a)/a*100) : (b>0?100:0);
    return { change, direction: change>10?'up':(change<-10?'down':'flat'), from:a, to:b };
  }
  if(src.dailyComments && src.dailyComments.length) out.teamTrend.comments = directionOf(src.dailyComments, 'comments');
  if(src.dailyTickets && src.dailyTickets.length){
    out.teamTrend.ticketsCommented = directionOf(src.dailyTickets, 'ticketsCommented');
    out.teamTrend.solved = directionOf(src.dailyTickets, 'solved');
    out.teamTrend.created = directionOf(src.dailyTickets, 'created');
  }
  return out;
}

/* ── NAV ─────────────────────────────────────────────────── */
let curPage = 'upload';
function goPage(name){
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.querySelectorAll('.sb-item').forEach(b=>b.classList.remove('active'));
  document.getElementById('page-'+name).classList.add('active');
  const nav = document.querySelector(`.sb-item[data-page="${name}"]`);
  if(nav) nav.classList.add('active');
  curPage = name;
  renderCurrentPage();
}
function renderCurrentPage(){
  if(curPage==='badges') renderBadges();
  else if(curPage==='quality') renderQuality();
  else if(curPage==='activity') renderActivity();
  else if(curPage==='attendance') renderAttendance();
  else if(curPage==='trends') renderTrends();
  else if(curPage==='concerns') renderConcerns();
}
function emptyStateHTML(title, sub){
  return `<div class="empty-state"><div class="ico">&#128202;</div><h3>${escHtml(title)}</h3><p>${escHtml(sub)}</p>
    <div style="margin-top:16px"><button class="up-btn" onclick="goPage('upload')">Go to Upload</button></div></div>`;
}
let charts = {};
function destroy(k){ if(charts[k]){ charts[k].destroy(); delete charts[k]; } }
function getCssVar(n){ return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }

/* ══════════════ PAGE: QUALITY & SLA ══════════════ */
function renderQuality(){
  const body = document.getElementById('qualityBody');
  const q = parseQuality();
  if(!q){ body.innerHTML = emptyStateHTML('No Team Metrics backup yet', 'Upload the Team Metrics Dashboard JSON backup to see SLA, CSAT, and reopen-rate call-outs.'); return; }
  const rows = Object.keys(q).map(k=>Object.assign({key:k}, q[k]));
  const bySla = [...rows].filter(r=>r.slaRate!==null).sort((a,b)=>b.slaRate-a.slaRate);
  const byReopen = [...rows].sort((a,b)=>b.reopenRate-a.reopenRate);
  const teamAvgReopen = avg(rows.map(r=>r.reopenRate));

  body.innerHTML = `
    <div class="page-hdr"><div><div class="page-title">Quality &amp; SLA</div><div class="page-sub">From the Team Metrics Dashboard backup.</div></div></div>
    ${bySla.length ? `<div class="callout good"><span class="ico">&#10003;</span><div><b>${displayName(bySla[0].key)}</b> has the strongest SLA rate on the team, at ${pct(bySla[0].slaRate)}%.<div class="sub">Team SLA target is 95%.</div></div></div>` : ''}
    ${bySla.length>1 && bySla[bySla.length-1].slaRate<90 ? `<div class="callout warn"><span class="ico">&#9888;</span><div><b>${displayName(bySla[bySla.length-1].key)}</b> is below SLA target at ${pct(bySla[bySla.length-1].slaRate)}%.<div class="sub">Target is 95%.</div></div></div>` : ''}
    ${byReopen[0].reopenRate > teamAvgReopen*1.4 ? `<div class="callout warn"><span class="ico">&#9888;</span><div><b>${displayName(byReopen[0].key)}</b> has the highest reopen rate at ${pct(byReopen[0].reopenRate)}% of solved tickets — well above the team average of ${pct(teamAvgReopen)}%.</div></div>` : ''}
    <div class="card mb20" style="margin-top:16px"><div class="card-lbl">SLA rate by agent</div><div class="chart-box"><canvas id="qSlaChart"></canvas></div></div>
    <div class="card"><div class="card-lbl">Full table</div><div class="tbl-wrap"><table class="tbl"><thead><tr>
      <th>Agent</th><th>Created</th><th>Solved</th><th>Reopened</th><th>Reopen %</th><th>TTR (days)</th><th>FRT median (min)</th><th>CSAT %</th><th>SLA %</th>
    </tr></thead><tbody>${rows.map(r=>`<tr>
      <td>${escHtml(displayName(r.key))}</td><td>${r.created}</td><td>${r.solved}</td><td>${r.reopened}</td>
      <td>${pct(r.reopenRate)}%</td><td>${r.ttr}</td><td>${r.frtMedian}</td>
      <td>${r.csatRate!==null?pct(r.csatRate)+'%':'—'}</td><td>${r.slaRate!==null?pct(r.slaRate)+'%':'—'}</td>
    </tr>`).join('')}</tbody></table></div></div>
  `;
  destroy('qSlaChart');
  const barData = [...rows].sort((a,b)=>(b.slaRate||0)-(a.slaRate||0));
  charts.qSlaChart = new Chart(document.getElementById('qSlaChart'), {
    type:'bar', data:{ labels:barData.map(r=>displayName(r.key)), datasets:[{ data:barData.map(r=>r.slaRate||0), backgroundColor:barData.map(r=>colorFor(r.key)), borderRadius:6 }] },
    options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}},
      scales:{ x:{grid:{display:false}, ticks:{color:getCssVar('--dim3')}}, y:{grid:{color:'rgba(129,125,117,0.15)'}, ticks:{color:getCssVar('--dim3')}, beginAtZero:true, suggestedMax:100} } }
  });
}

/* ══════════════ PAGE: ACTIVITY VOLUME ══════════════ */
function renderActivity(){
  const body = document.getElementById('activityBody');
  const a = parseActivity();
  if(!a){ body.innerHTML = emptyStateHTML('No Activity Analyzer backup yet', 'Upload the Agent Activity Analyzer JSON backup to see solve/comment volume call-outs.'); return; }
  const rows = Object.keys(a.totals).map(k=>Object.assign({key:k}, a.totals[k])).filter(r=>r.solved+r.internalComments+r.publicComments>0);
  if(!rows.length){ body.innerHTML = emptyStateHTML('No matching agents found', 'The uploaded backup didn\'t contain data for any of the core 9 agents.'); return; }
  const bySolved = [...rows].sort((a,b)=>b.solved-a.solved);
  const upTrend = Object.keys(a.trend||{}).filter(k=>a.trend[k] && a.trend[k].direction==='up');
  const downTrend = Object.keys(a.trend||{}).filter(k=>a.trend[k] && a.trend[k].direction==='down');

  body.innerHTML = `
    <div class="page-hdr"><div><div class="page-title">Activity Volume</div><div class="page-sub">From the Agent Activity Analyzer backup — solves and comments.</div></div></div>
    <div class="callout good"><span class="ico">&#10003;</span><div><b>${displayName(bySolved[0].key)}</b> leads the team in tickets solved (${bySolved[0].solved}).</div></div>
    ${downTrend.length ? `<div class="callout warn"><span class="ico">&#9888;</span><div><b>${downTrend.map(k=>displayName(k)).join(', ')}</b> ${downTrend.length>1?'have':'has'} a declining activity trend — more than 10% lower in the second half of the uploaded weeks vs. the first.</div></div>` : ''}
    ${upTrend.length ? `<div class="callout good"><span class="ico">&#8599;</span><div><b>${upTrend.map(k=>displayName(k)).join(', ')}</b> ${upTrend.length>1?'are':'is'} trending up — more than 10% higher activity in the second half of the uploaded weeks.</div></div>` : ''}
    <div class="card mb20" style="margin-top:16px"><div class="card-lbl">Tickets solved by agent</div><div class="chart-box"><canvas id="actSolvedChart"></canvas></div></div>
    <div class="card"><div class="card-lbl">Full table</div><div class="tbl-wrap"><table class="tbl"><thead><tr>
      <th>Agent</th><th>Solved</th><th>Internal comments</th><th>Public comments</th><th>Trend</th>
    </tr></thead><tbody>${rows.map(r=>{
      const t = (a.trend||{})[r.key];
      const tLabel = !t ? '—' : (t.direction==='up'?`&#8599; +${pct(t.change)}%`:(t.direction==='down'?`&#8600; ${pct(t.change)}%`:'flat'));
      return `<tr><td>${escHtml(displayName(r.key))}</td><td>${r.solved}</td><td>${r.internalComments}</td><td>${r.publicComments}</td><td>${tLabel}</td></tr>`;
    }).join('')}</tbody></table></div></div>
  `;
  destroy('actSolvedChart');
  charts.actSolvedChart = new Chart(document.getElementById('actSolvedChart'), {
    type:'bar', data:{ labels:bySolved.map(r=>displayName(r.key)), datasets:[{ data:bySolved.map(r=>r.solved), backgroundColor:bySolved.map(r=>colorFor(r.key)), borderRadius:6 }] },
    options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}},
      scales:{ x:{grid:{display:false}, ticks:{color:getCssVar('--dim3')}}, y:{grid:{color:'rgba(129,125,117,0.15)'}, ticks:{color:getCssVar('--dim3')}, beginAtZero:true} } }
  });
}

/* ══════════════ PAGE: ATTENDANCE ══════════════ */
function renderAttendance(){
  const body = document.getElementById('attendanceBody');
  const att = parseAttendance();
  if(!att){ body.innerHTML = emptyStateHTML('No Status Timeline backup yet', 'Upload the Status Timeline Dashboard JSON backup to see attendance call-outs.'); return; }
  const rows = Object.keys(att).map(k=>Object.assign({key:k}, att[k])).filter(r=>r.totalSec>0);
  if(!rows.length){ body.innerHTML = emptyStateHTML('No tracked time found', 'The uploaded backup had no usable status intervals.'); return; }
  const byOnline = [...rows].filter(r=>r.onlinePct!==null).sort((a,b)=>b.onlinePct-a.onlinePct);
  const byFlagged = [...rows].sort((a,b)=>b.flaggedCount-a.flaggedCount);

  body.innerHTML = `
    <div class="page-hdr"><div><div class="page-title">Attendance</div><div class="page-sub">From the Status Timeline Dashboard backup. Offline time outside a known shift window is already excluded from these percentages, matching that tool's own logic; only time within the scheduled shift (or all tracked time, for agents without a shift on file) counts.</div></div></div>
    ${byOnline.length ? `<div class="callout good"><span class="ico">&#10003;</span><div><b>${displayName(byOnline[0].key, byOnline[0].agentName)}</b> has the cleanest attendance record — Online ${pct(byOnline[0].onlinePct)}% of tracked time.</div></div>` : ''}
    ${byFlagged[0].flaggedCount>0 ? `<div class="callout warn"><span class="ico">&#9888;</span><div><b>${displayName(byFlagged[0].key, byFlagged[0].agentName)}</b> has the most flagged entries (${byFlagged[0].flaggedCount}) — non-Online status logged outside their scheduled shift.</div></div>` : ''}
    <div class="card mb20" style="margin-top:16px"><div class="card-lbl">Online % of tracked time, by agent</div><div class="chart-box"><canvas id="attOnlineChart"></canvas></div></div>
    <div class="card"><div class="card-lbl">Full table</div><div class="tbl-wrap"><table class="tbl"><thead><tr>
      <th>Agent</th><th>Has shift on file</th><th>Online %</th><th>Flagged entries</th>
    </tr></thead><tbody>${rows.map(r=>`<tr><td>${escHtml(displayName(r.key, r.agentName))}</td><td>${r.hasShift?'Yes':'No'}</td><td>${r.onlinePct!==null?pct(r.onlinePct)+'%':'—'}</td><td>${r.flaggedCount}</td></tr>`).join('')}</tbody></table></div></div>
  `;
  destroy('attOnlineChart');
  const barData = byOnline.length ? byOnline : rows;
  charts.attOnlineChart = new Chart(document.getElementById('attOnlineChart'), {
    type:'bar', data:{ labels:barData.map(r=>displayName(r.key, r.agentName)), datasets:[{ data:barData.map(r=>r.onlinePct||0), backgroundColor:barData.map(r=>colorFor(r.key)), borderRadius:6 }] },
    options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}},
      scales:{ x:{grid:{display:false}, ticks:{color:getCssVar('--dim3')}}, y:{grid:{color:'rgba(129,125,117,0.15)'}, ticks:{color:getCssVar('--dim3')}, beginAtZero:true, suggestedMax:100} } }
  });
}

/* ══════════════ PAGE: TEAM TRENDS ══════════════ */
function renderTrends(){
  const body = document.getElementById('trendsBody');
  const t = parseTrends();
  if(!t){ body.innerHTML = emptyStateHTML('No Team Trends backup yet', 'Upload the Team Trends Dashboard JSON backup to see leaderboard and growth/decline call-outs.'); return; }
  const lb = Object.keys(t.leaderboard).map(k=>Object.assign({key:k}, t.leaderboard[k])).filter(r=>!EXCLUDED_AGENTS.includes(r.key));
  const tt = t.teamTrend;
  const dirLabel = (d)=> !d ? null : (d.direction==='up'?`&#8599; up ${pct(d.change)}%`:(d.direction==='down'?`&#8600; down ${pct(Math.abs(d.change))}%`:'holding flat'));

  body.innerHTML = `
    <div class="page-hdr"><div><div class="page-title">Team Trends</div><div class="page-sub">From the Team Trends Dashboard backup — team-wide volume direction (this data has no per-agent daily breakdown).</div></div></div>
    <div class="g g2 mb20">
      ${['comments','ticketsCommented','solved','created'].filter(k=>tt[k]).map(k=>{
        const d = tt[k];
        const labelMap = {comments:'Comments per day', ticketsCommented:'Tickets commented per day', solved:'Tickets solved per day', created:'Tickets created per day'};
        const cls = d.direction==='up' ? 'good' : (d.direction==='down' ? 'warn' : 'neutral');
        return `<div class="callout ${cls}"><span class="ico">${d.direction==='up'?'&#8599;':(d.direction==='down'?'&#8600;':'&#8594;')}</span>
          <div><b>${labelMap[k]}</b> is ${dirLabel(d)}, comparing the first half to the second half of the uploaded date range.
          <div class="sub">${pct(d.from)}/day &rarr; ${pct(d.to)}/day</div></div></div>`;
      }).join('')}
    </div>
    <div class="card"><div class="card-lbl">Agent totals (leaderboard, from Team Trends)</div><div class="tbl-wrap"><table class="tbl"><thead><tr>
      <th>Agent</th><th>Updates</th><th>Comments</th><th>Public</th><th>Internal</th><th>Tickets Commented</th><th>Solved</th><th>Created</th>
    </tr></thead><tbody>${lb.sort((a,b)=>b.solved-a.solved).map(r=>`<tr><td>${escHtml(r.agentName)}</td><td>${r.updates}</td><td>${r.comments}</td><td>${r.publicC}</td><td>${r.internalC}</td><td>${r.ticketsCommented}</td><td>${r.solved}</td><td>${r.created}</td></tr>`).join('')}</tbody></table></div></div>
  `;
}

/* ══════════════ PAGE: AGENT BADGES ══════════════ */
function renderBadges(){
  const body = document.getElementById('badgesBody');
  const q = parseQuality(), a = parseActivity(), att = parseAttendance();
  if(!q && !a && !att){ body.innerHTML = emptyStateHTML('No backups yet', 'Upload at least one tool backup to see per-agent badges.'); return; }

  const qualityRows = q ? Object.keys(q).map(k=>Object.assign({key:k}, q[k])) : [];
  const teamAvgSla = qualityRows.length ? avg(qualityRows.filter(r=>r.slaRate!==null).map(r=>r.slaRate)) : null;
  const teamAvgReopen = qualityRows.length ? avg(qualityRows.map(r=>r.reopenRate)) : null;
  const activityRows = a ? Object.keys(a.totals).map(k=>Object.assign({key:k}, a.totals[k])) : [];
  const teamAvgSolved = activityRows.length ? avg(activityRows.map(r=>r.solved)) : null;
  const attRows = att ? Object.keys(att).map(k=>Object.assign({key:k}, att[k])) : [];

  body.innerHTML = `
    <div class="page-hdr"><div><div class="page-title">Agent Badges</div><div class="page-sub">Qualitative signals per agent, not a single score — see each domain page for the specific numbers behind these.</div></div></div>
    <div id="badgeCards"></div>
  `;
  const cardsEl = document.getElementById('badgeCards');
  cardsEl.innerHTML = CORE_KEYS.filter(k=>!EXCLUDED_AGENTS.includes(k)).map(key=>{
    const badges = [];
    const qr = qualityRows.find(r=>r.key===key);
    if(qr && teamAvgSla!==null && qr.slaRate!==null){
      if(qr.slaRate >= teamAvgSla) badges.push(['strong','Quality']); else badges.push(['watch','Quality']);
    }
    if(qr && teamAvgReopen!==null){
      if(qr.reopenRate > teamAvgReopen*1.4) badges.push(['watch','Reopens']);
    }
    const ar = activityRows.find(r=>r.key===key);
    if(ar && teamAvgSolved!==null && ar.solved+ar.internalComments+ar.publicComments>0){
      if(ar.solved >= teamAvgSolved) badges.push(['strong','Activity']); else badges.push(['watch','Activity']);
    }
    const trendDir = a && a.trend && a.trend[key];
    if(trendDir && trendDir.direction==='up') badges.push(['strong','Trending up']);
    if(trendDir && trendDir.direction==='down') badges.push(['watch','Trending down']);
    const atr = attRows.find(r=>r.key===key);
    if(atr && atr.onlinePct!==null){
      if(atr.onlinePct >= 90) badges.push(['strong','Attendance']); else if(atr.onlinePct < 80) badges.push(['watch','Attendance']);
      if(atr.flaggedCount > 3) badges.push(['watch','Off-schedule entries']);
    }
    if(!badges.length) badges.push(['neutral','No data yet']);

    return `<div class="agent-badge-card">
      <div class="agent-badge-hdr"><span class="agent-dot" style="background:${colorFor(key)}"></span><span class="agent-badge-name">${escHtml(displayName(key))}</span></div>
      <div class="badge-row">${badges.map(([cls,label])=>`<span class="badge ${cls}">${escHtml(label)}</span>`).join('')}</div>
    </div>`;
  }).join('');
}

/* ══════════════ PAGE: CONCERNS & GAPS ══════════════ */
function renderConcerns(){
  const body = document.getElementById('concernsBody');
  const q = parseQuality(), a = parseActivity(), att = parseAttendance();
  if(!q && !a && !att){ body.innerHTML = emptyStateHTML('No backups yet', 'Upload at least one tool backup to see concerns and gaps.'); return; }

  const concerns = [];
  if(q){
    const rows = Object.keys(q).map(k=>Object.assign({key:k}, q[k]));
    const teamAvgReopen = avg(rows.map(r=>r.reopenRate));
    rows.forEach(r=>{
      if(r.slaRate!==null && r.slaRate < 90) concerns.push({sev:'warn', text:`${displayName(r.key)} — SLA rate ${pct(r.slaRate)}%, below the 95% target.`});
      if(r.csatRate!==null && r.csatRate < 85) concerns.push({sev:'warn', text:`${displayName(r.key)} — CSAT rate ${pct(r.csatRate)}%.`});
      if(r.reopenRate > teamAvgReopen*1.4) concerns.push({sev:'warn', text:`${displayName(r.key)} — reopen rate ${pct(r.reopenRate)}% of solved tickets, vs. team average ${pct(teamAvgReopen)}%.`});
    });
  }
  if(a){
    const rows = Object.keys(a.totals).map(k=>Object.assign({key:k}, a.totals[k])).filter(r=>r.solved+r.internalComments+r.publicComments>0);
    const teamAvg = avg(rows.map(r=>r.solved));
    rows.forEach(r=>{
      if(r.solved < teamAvg*0.6) concerns.push({sev:'warn', text:`${displayName(r.key)} — tickets solved (${r.solved}) noticeably below team average (${pct(teamAvg)}).`});
    });
    Object.keys(a.trend||{}).forEach(k=>{
      if(a.trend[k] && a.trend[k].direction==='down') concerns.push({sev:'warn', text:`${displayName(k)} — activity trending down ${pct(Math.abs(a.trend[k].change))}% over the uploaded weeks.`});
    });
  }
  if(att){
    Object.keys(att).forEach(key=>{
      const r = att[key];
      if(r.onlinePct!==null && r.onlinePct < 80) concerns.push({sev:'warn', text:`${displayName(key, r.agentName)} — Online only ${pct(r.onlinePct)}% of tracked time.`});
      if(r.flaggedCount > 3) concerns.push({sev:'warn', text:`${displayName(key, r.agentName)} — ${r.flaggedCount} status entries flagged outside their scheduled shift.`});
    });
  }
  if(EXCLUDED_AGENTS.length) concerns.push({sev:'neutral', text:`Kamalendu G is excluded from all rankings and badges above — not tracked, per team decision.`});

  body.innerHTML = `
    <div class="page-hdr"><div><div class="page-title">Concerns &amp; Gaps</div><div class="page-sub">Threshold-based flags from the uploaded backups — not a diagnosis, a starting point for a conversation.</div></div></div>
    ${concerns.length ? concerns.map(c=>`<div class="callout ${c.sev}"><span class="ico">${c.sev==='warn'?'&#9888;':'&#8226;'}</span><div>${c.text}</div></div>`).join('') : '<div class="callout good"><span class="ico">&#10003;</span><div>No thresholds crossed in the uploaded backups.</div></div>'}
  `;
}

/* ── THEME ───────────────────────────────────────────────── */
(function initThemeEarly(){
  let theme='dark';
  try{ theme = localStorage.getItem(THEME_KEY) || 'dark'; }catch(e){}
  document.documentElement.setAttribute('data-theme', theme);
})();
function applyTheme(theme){
  document.documentElement.setAttribute('data-theme', theme);
  const btn = document.getElementById('themeToggleBtn');
  if(btn) btn.innerHTML = theme==='light' ? '&#9789; Dark mode' : '&#9788; Light mode';
  if(document.readyState==='complete') renderCurrentPage();
}
function toggleTheme(){
  const next = document.documentElement.getAttribute('data-theme')==='light' ? 'dark' : 'light';
  try{ localStorage.setItem(THEME_KEY, next); }catch(e){}
  applyTheme(next);
}
window.addEventListener('message', (e)=>{
  if(e.data && e.data.type==='suite-theme' && (e.data.theme==='light'||e.data.theme==='dark')){
    try{ localStorage.setItem(THEME_KEY, e.data.theme); }catch(err){}
    applyTheme(e.data.theme);
  }
});

/* ── INIT ────────────────────────────────────────────────── */
window.addEventListener('load', ()=>{
  loadSources();
  updateDataStatusBadge();
  renderSourceStatus();
  applyTheme(document.documentElement.getAttribute('data-theme') || 'dark');
});
