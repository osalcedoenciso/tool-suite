/* ============================================================
   Agent Activity Analyzer — Omar Salcedo / Recurly Support
   Reads Zendesk "Agent updates" drill-in exports (Internal
   comments, Public comments, Tickets commented, Tickets solved)
   and renders Individual / Team / Stakeholder activity views.
   ============================================================ */

const STORAGE_KEY = 'recurly_agent_activity_v1';
const THEME_KEY = 'recurly_agent_activity_theme';

// Apply saved theme immediately (before first paint) to avoid a flash of
// the wrong theme. A parent shell can override this later via postMessage.
(function initThemeEarly(){
  let theme='dark';
  try{ theme = localStorage.getItem(THEME_KEY) || 'dark'; }catch(e){}
  document.documentElement.setAttribute('data-theme', theme);
})();
function applyTheme(theme){
  document.documentElement.setAttribute('data-theme', theme);
  const btn = document.getElementById('themeToggleBtn');
  if(btn) btn.innerHTML = theme==='light' ? '&#9789; Dark mode' : '&#9788; Light mode';
  // Chart.js bakes axis/legend colors in at creation time from getCssVar(),
  // so a full re-render (not just chart.update()) is needed for charts to
  // actually pick up the new theme's colors.
  if(typeof renderCurrentPage==='function' && document.readyState==='complete') renderCurrentPage();
}
function toggleTheme(){
  const next = document.documentElement.getAttribute('data-theme')==='light' ? 'dark' : 'light';
  try{ localStorage.setItem(THEME_KEY, next); }catch(e){}
  applyTheme(next);
}
// Lets the Support Team Suite shell drive this tool's theme when embedded
// in an iframe, so one toggle in the shell controls all four tools.
window.addEventListener('message', (e)=>{
  if(e.data && e.data.type==='suite-theme' && (e.data.theme==='light'||e.data.theme==='dark')){
    try{ localStorage.setItem(THEME_KEY, e.data.theme); }catch(err){}
    applyTheme(e.data.theme);
  }
});

const AGENTS = [
  {key:'lucy',      name:'Lucy Padilla',       init:'LP', tier:1, color:'#008CFF'},
  {key:'sebastian', name:'Sebastian Sanchez',  init:'SS', tier:1, color:'#FFD706'},
  {key:'jonathan',  name:'Jonathan Rondon',    init:'JR', tier:1, color:'#D1CFC4'},
  {key:'mariana',   name:'Mariana De Sousa',   init:'MD', tier:1, color:'#807D75'},
  {key:'santiago',  name:'Santiago Yepes',     init:'SY', tier:1, color:'#96C8FF'},
  {key:'obed',      name:'Obed Tejada',        init:'OT', tier:1, color:'#FFC10B'},
  {key:'andres',    name:'Andres Mejia',       init:'AM', tier:1, color:'#0067BE'},
  {key:'mary',      name:'Mary Hernandez',     init:'MH', tier:2, color:'#2DCECE'},
  {key:'laura',     name:'Laura Posada',       init:'LP2',tier:2, color:'#5DC32E'},
];
const AGENT_BY_KEY = Object.fromEntries(AGENTS.map(a=>[a.key,a]));

const NAME_MAP = {
  'lucy p':'lucy','lucy padilla':'lucy',
  'sebastian s':'sebastian','sebastian sanchez':'sebastian',
  'jonathan r':'jonathan','jonathan rondon':'jonathan',
  'mariana d':'mariana','mariana de sousa':'mariana',
  'santiago yepes':'santiago',
  'obed tejeda':'obed','obed tejada':'obed',
  'andres mejia':'andres',
  'mary h':'mary','mary hernandez':'mary',
  'laura posada':'laura',
};

const TZ_OFFSETS = { UTC:0, CST:-6, MST:-7, PST:-8, EST:-5, IST:5.5, PHT:8 };

// ── SHIFT BENCHMARK ────────────────────────────────────────
// Shift windows are always defined in CST, per the Tier 1 Support Schedule,
// regardless of which timezone the display selector is currently showing.
// Both shifts are 9 hours long, so "Hour 1" is each agent's own shift start,
// not a clock time — this is what makes agents on different shifts
// comparable to each other.
const SHIFTS = {
  A: { start: 7.5,  end: 16.5, label: '7:30am–4:30pm CST' },
  B: { start: 9.0,  end: 18.0, label: '9:00am–6:00pm CST' },
};
const AGENT_SHIFT = {
  lucy: 'A', jonathan: 'A',
  sebastian: 'B', mariana: 'B', santiago: 'B', obed: 'B', andres: 'B',
  // mary, laura: intentionally no shift on file — excluded from benchmarking
};
const SHIFT_HOURS = 9;
const BENCH_ELIGIBLE = AGENTS.filter(a => AGENT_SHIFT[a.key]);
const GRADE_BANDS = [
  { key:'well_below', label:'Well below', max:0.70, color:'#FF5126' },
  { key:'below',      label:'Below',      max:0.90, color:'#FFC10B' },
  { key:'on_track',   label:'On track',   max:1.15, color:'#5DC32E' },
  { key:'above',      label:'Above',      max:Infinity, color:'#008CFF' },
];
const DOW_LABELS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const METRIC_HINT = { internal:'internal comments', public:'public comments', commented:'w/comment', solved:'tickets solved' };
const TYPE_LABEL = { internal:'Internal comments', public:'Public comments', commented:'Tickets commented', solved:'Tickets solved', combined:'Combined (all metrics)', unknown:'Unrecognized' };
const TYPE_COLOR = { internal:'#008CFF', public:'#FFD706', commented:'#96C8FF', solved:'#5DC32E', combined:'#FF5126', unknown:'#FF5126' };

let STORE = { raw:{internal:[],public:[],commented:[],solved:[]}, aliases:{}, uploadLog:[], tz:'CST' };
let currentPage = 'upload';
let currentAgentKey = null;
let teamSortState = { col:'solved', dir:'desc' };
let benchMode = 'normal';   // 'normal' | 'grade'
let benchMetric = 'comments'; // 'comments' | 'solved'
let benchAgentKey = null;
let charts = {};

/* ── PERSISTENCE ─────────────────────────────────────────── */
function saveStore(){ try{ localStorage.setItem(STORAGE_KEY, JSON.stringify(STORE)); }catch(e){ console.warn('Could not save to localStorage', e); } }
function loadStore(){
  try{
    const raw = localStorage.getItem(STORAGE_KEY);
    if(raw){
      const parsed = JSON.parse(raw);
      STORE = Object.assign({raw:{internal:[],public:[],commented:[],solved:[]},aliases:{},uploadLog:[],tz:'CST'}, parsed);
      if(!STORE.raw) STORE.raw = {internal:[],public:[],commented:[],solved:[]};
      ['internal','public','commented','solved'].forEach(t=>{ if(!STORE.raw[t]) STORE.raw[t]=[]; });
    }
  }catch(e){ console.warn('Could not load saved data', e); }
}

/* ── HELPERS ─────────────────────────────────────────────── */
function todayStr(){ return new Date().toISOString().slice(0,10); }
function fmt(n){ return (n||0).toLocaleString('en-US'); }
function escHtml(s){ return (s||'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function escAttr(s){ return (s||'').replace(/'/g,"\\'"); }
function getCssVar(name){ return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
function rKey(n){ if(!n) return null; const k=n.trim().toLowerCase(); return NAME_MAP[k] || STORE.aliases[k] || null; }
function pick(row, includesStr){
  const key = Object.keys(row).find(k=>(k||'').toLowerCase().trim().includes(includesStr));
  return key ? row[key] : undefined;
}

// Zendesk exports these timestamps already in the account's local time,
// which for this team's "Agent updates" drill-in is US Central (CST) — the
// timezone the Tier 1 support schedule itself is defined in. So CST is the
// baseline with zero shift; other timezones are applied relative to it.
function tsToLocal(tsStr){
  const baseMs = Date.parse(tsStr.length<=10 ? tsStr+'T00:00:00Z' : tsStr+'Z');
  const deltaH = (TZ_OFFSETS[STORE.tz] ?? TZ_OFFSETS.CST) - TZ_OFFSETS.CST;
  return new Date(baseMs + deltaH*3600*1000);
}
// Always CST, independent of the tz selector — shift windows are defined
// in CST and must stay fixed no matter what timezone the person is viewing
// other charts in.
function tsToCST(tsStr){
  const baseMs = Date.parse(tsStr.length<=10 ? tsStr+'T00:00:00Z' : tsStr+'Z');
  return new Date(baseMs);
}
// Returns 1..SHIFT_HOURS if the timestamp falls inside this agent's shift
// window, or null if the agent has no shift on file or the event fell
// outside their window (excluded from benchmarking, same convention as the
// Status Timeline tool's shift-aware trimming).
function shiftHourOf(agentKey, cstDate){
  const shiftKey = AGENT_SHIFT[agentKey];
  if(!shiftKey) return null;
  const s = SHIFTS[shiftKey];
  const hourDec = cstDate.getUTCHours() + cstDate.getUTCMinutes()/60;
  if(hourDec < s.start || hourDec >= s.end) return null;
  return Math.floor(hourDec - s.start) + 1;
}
function mondayOf(localD){
  const day = localD.getUTCDay(); // 0 Sun .. 6 Sat
  const diff = (day===0 ? -6 : 1-day);
  return new Date(localD.getTime() + diff*86400000).toISOString().slice(0,10);
}
function formatWeekLabel(weekKeyISO){
  const d = new Date(weekKeyISO+'T00:00:00Z');
  return d.toLocaleDateString('en-US', {month:'short', day:'numeric', timeZone:'UTC'});
}
function formatDateFull(localD){
  return localD.toLocaleDateString('en-US', {weekday:'short', month:'short', day:'numeric', year:'numeric', timeZone:'UTC'});
}
function hexToRgb(hex){ hex=hex.replace('#',''); return {r:parseInt(hex.substr(0,2),16), g:parseInt(hex.substr(2,2),16), b:parseInt(hex.substr(4,2),16)}; }
function lerpHex(a,b,t){
  const ca=hexToRgb(a), cb=hexToRgb(b);
  const r=Math.round(ca.r+(cb.r-ca.r)*t), g=Math.round(ca.g+(cb.g-ca.g)*t), bl=Math.round(ca.b+(cb.b-ca.b)*t);
  return `rgb(${r},${g},${bl})`;
}
function heatColor(t){
  if(t<=0) return 'rgba(40,37,29,0.55)';
  if(t<=0.5) return lerpHex('#28251D','#008CFF', t/0.5);
  return lerpHex('#008CFF','#FFD706', (t-0.5)/0.5);
}
function showTip(e, text){
  const t = document.getElementById('tooltip');
  t.textContent = text; t.style.display='block';
  t.style.left = Math.min(e.clientX+12, window.innerWidth-220)+'px';
  t.style.top = (e.clientY+14)+'px';
}
function hideTip(){ document.getElementById('tooltip').style.display='none'; }

/* ── FILE INGEST ─────────────────────────────────────────── */
function detectType(headers){
  const h = (headers||[]).map(x=>(x||'').toLowerCase().trim());
  const hasInternal = h.some(x=>x.includes('internal comments'));
  const hasPublic = h.some(x=>x.includes('public comments'));
  const hasCommented = h.some(x=>x.includes('w/comment') || x.includes('w comment') || x.includes('updated w/'));
  const hasSolved = h.some(x=>x.includes('tickets solved'));
  // The per-agent "Agent updates" drill-in (one row per update, but every
  // metric column together) rather than the four separate single-metric
  // drill-ins the rest of this tool was originally built around.
  if(hasInternal && hasPublic && hasCommented && hasSolved) return 'combined';
  if(hasInternal) return 'internal';
  if(hasPublic) return 'public';
  if(hasCommented) return 'commented';
  if(hasSolved) return 'solved';
  return 'unknown';
}

// One row already carries all four metrics — split it into the same
// {ticketId, ts, group, name, value} shape processFile() uses per type, so
// every existing chart/heatmap/benchmark function needs no changes at all.
function processCombinedFile(filename, rows){
  if(!rows || !rows.length){
    STORE.uploadLog.unshift({name:filename, type:'unknown', rows:0, date:todayStr()});
    return;
  }
  const existing = {};
  ['internal','public','commented','solved'].forEach(t=>{
    existing[t] = new Set(STORE.raw[t].map(r=>r.ticketId+'|'+r.ts+'|'+r.name+'|'+r.value));
  });
  const added = {internal:0, public:0, commented:0, solved:0};
  rows.forEach(row=>{
    const ticketId = pick(row,'ticket id');
    const ts = pick(row,'timestamp');
    const group = pick(row,'ticket group') || '';
    const name = (pick(row,'updater name')||'').trim();
    if(!ticketId || !ts || !name) return;
    [['internal','internal comments'], ['public','public comments'], ['commented','w/comment'], ['solved','tickets solved']].forEach(([type, hint])=>{
      let value = Math.round(parseFloat(pick(row, hint)));
      if(isNaN(value)) value = 0;
      const dedupeKey = ticketId+'|'+ts+'|'+name+'|'+value;
      if(existing[type].has(dedupeKey)) return;
      existing[type].add(dedupeKey);
      STORE.raw[type].push({ticketId:String(ticketId), ts:String(ts), group:String(group), name, value});
      added[type]++;
    });
  });
  const totalAdded = added.internal+added.public+added.commented+added.solved;
  STORE.uploadLog.unshift({name:filename, type:'combined', rows:totalAdded,
    date:todayStr(), detail:`${rows.length} update rows → ${added.internal} internal, ${added.public} public, ${added.commented} commented, ${added.solved} solved`});
}

function processFile(filename, type, rows){
  if(type==='unknown' || !rows || !rows.length){
    STORE.uploadLog.unshift({name:filename, type:'unknown', rows:(rows||[]).length, date:todayStr()});
    return;
  }
  const arr = STORE.raw[type];
  const existing = new Set(arr.map(r=>r.ticketId+'|'+r.ts+'|'+r.name+'|'+r.value));
  const metricHint = METRIC_HINT[type];
  let added = 0;
  rows.forEach(row=>{
    const ticketId = pick(row,'ticket id');
    const ts = pick(row,'timestamp');
    const group = pick(row,'ticket group') || '';
    const name = (pick(row,'updater name')||'').trim();
    if(!ticketId || !ts || !name) return;
    let value = Math.round(parseFloat(pick(row, metricHint)));
    if(isNaN(value)) value = 0;
    const dedupeKey = ticketId+'|'+ts+'|'+name+'|'+value;
    if(existing.has(dedupeKey)) return;
    existing.add(dedupeKey);
    arr.push({ticketId:String(ticketId), ts:String(ts), group:String(group), name, value});
    added++;
  });
  STORE.uploadLog.unshift({name:filename, type, rows:added, date:todayStr()});
}

function handleFiles(fileList){
  const files = Array.from(fileList||[]);
  if(!files.length) return;
  let remaining = files.length;
  files.forEach(f=>{
    Papa.parse(f, {header:true, skipEmptyLines:true, delimiter:',', complete:res=>{
      const fields = res.meta.fields||[];
      const finish = (fields2, rows2)=>{
        const type = detectType(fields2);
        if(type==='combined') processCombinedFile(f.name, rows2);
        else processFile(f.name, type, rows2);
        remaining--;
        if(remaining===0) finalizeUpload();
      };
      if(fields.length<=1){
        Papa.parse(f, {header:true, skipEmptyLines:true, delimiter:';', complete:res2=>finish(res2.meta.fields||[], res2.data)});
      } else {
        finish(fields, res.data);
      }
    }});
  });
  const browseEl = document.getElementById('browseIn');
  if(browseEl) browseEl.value='';
}
function dropHandler(e){
  e.preventDefault();
  document.getElementById('dropZone').classList.remove('drag');
  handleFiles(e.dataTransfer.files);
}
function finalizeUpload(){
  saveStore();
  renderUnresolvedBanner();
  updateDataStatusBadge();
  renderUploadPage();
  if(!currentAgentKey){
    const withData = AGENTS.find(a=> computeAgentMetrics(a.key).solved>0 || computeAgentMetrics(a.key).totalComments>0);
    currentAgentKey = withData ? withData.key : AGENTS[0].key;
  }
  renderCurrentPage();
}

/* ── ALIAS MANAGER ───────────────────────────────────────── */
function renderUnresolvedBanner(){
  const names = new Set();
  ['internal','public','commented','solved'].forEach(type=>{
    STORE.raw[type].forEach(r=>{ if(!rKey(r.name)) names.add(r.name); });
  });
  const banner = document.getElementById('unrecBanner');
  const arr = [...names];
  if(!arr.length){ banner.classList.add('hidden'); return; }
  banner.classList.remove('hidden');
  document.getElementById('unrecNames').innerHTML = arr.map(n=>
    `<span class="unrec-chip" onclick="quickAssign('${escAttr(n)}')">${escHtml(n)} &rarr; assign</span>`
  ).join('');
}
function quickAssign(name){
  const input = document.getElementById('aliasNameInput');
  const select = document.getElementById('aliasAgentSelect');
  if(!input || !select) return;
  input.value = name;
  select.focus();
  document.querySelector('.card .alias-row')?.scrollIntoView({behavior:'smooth', block:'center'});
}
function addAlias(){
  const nameInput = document.getElementById('aliasNameInput');
  const select = document.getElementById('aliasAgentSelect');
  const csvName = (nameInput.value||'').trim();
  const key = select.value;
  if(!csvName || !key){ alert('Enter the CSV name and choose which agent it maps to.'); return; }
  STORE.aliases[csvName.toLowerCase()] = key;
  nameInput.value=''; select.value='';
  saveStore();
  renderUnresolvedBanner();
  renderUploadPage();
  renderCurrentPage();
}
function removeAlias(csvName){
  delete STORE.aliases[csvName.toLowerCase()];
  saveStore();
  renderUnresolvedBanner();
  renderUploadPage();
  renderCurrentPage();
}
function populateAliasAgentSelect(){
  const select = document.getElementById('aliasAgentSelect');
  if(!select) return;
  select.innerHTML = '<option value="">Map to agent…</option>' + AGENTS.map(a=>`<option value="${a.key}">${escHtml(a.name)}</option>`).join('');
}

/* ── DATA ANALYSIS ───────────────────────────────────────── */
function eventsForAgent(agentKey){
  const out = [];
  ['internal','public','solved'].forEach(type=>{
    STORE.raw[type].forEach(r=>{
      if(r.value!==1) return;
      if(rKey(r.name)!==agentKey) return;
      out.push({ts:r.ts, type});
    });
  });
  return out;
}
function eventsTeamWide(){
  const out = [];
  ['internal','public','solved'].forEach(type=>{
    STORE.raw[type].forEach(r=>{ if(r.value===1) out.push({ts:r.ts, type}); });
  });
  return out;
}
function bucketEvents(events){
  const hourDist = new Array(24).fill(0);
  const dowDist = new Array(7).fill(0);
  const heatMatrix = Array.from({length:7}, ()=>new Array(24).fill(0));
  const weekMap = {};
  let minD=null, maxD=null;
  events.forEach(ev=>{
    const localD = tsToLocal(ev.ts);
    const hour = localD.getUTCHours();
    const dowIdx = (localD.getUTCDay()+6)%7;
    hourDist[hour]++;
    dowDist[dowIdx]++;
    heatMatrix[dowIdx][hour]++;
    const wk = mondayOf(localD);
    if(!weekMap[wk]) weekMap[wk] = {solved:0, comments:0};
    if(ev.type==='solved') weekMap[wk].solved++; else weekMap[wk].comments++;
    if(!minD || localD<minD) minD=localD;
    if(!maxD || localD>maxD) maxD=localD;
  });
  const weekKeys = Object.keys(weekMap).sort();
  const weeklySeries = {
    labels: weekKeys.map(formatWeekLabel),
    solved: weekKeys.map(k=>weekMap[k].solved),
    comments: weekKeys.map(k=>weekMap[k].comments),
  };
  return {hourDist, dowDist, heatMatrix, weeklySeries, weeksCovered:weekKeys.length, minD, maxD};
}

function computeAgentMetrics(agentKey){
  const solved = STORE.raw.solved.filter(r=>r.value===1 && rKey(r.name)===agentKey).length;
  const internal = STORE.raw.internal.filter(r=>r.value===1 && rKey(r.name)===agentKey).length;
  const pub = STORE.raw.public.filter(r=>r.value===1 && rKey(r.name)===agentKey).length;
  const commented = STORE.raw.commented.filter(r=>rKey(r.name)===agentKey).length;
  const totalComments = internal+pub;
  const commentsPerSolve = solved ? +(totalComments/solved).toFixed(1) : null;
  const pctPublic = totalComments ? Math.round(pub/totalComments*100) : null;
  const bucket = bucketEvents(eventsForAgent(agentKey));
  const avgSolvedPerWeek = bucket.weeksCovered ? +(solved/bucket.weeksCovered).toFixed(1) : 0;
  return Object.assign({agentKey, solved, internal, pub, commented, totalComments, commentsPerSolve, pctPublic, avgSolvedPerWeek}, bucket);
}

function computeTeamMetrics(){
  const perAgent = AGENTS.map(a=>({agent:a, m:computeAgentMetrics(a.key)}));
  const totalSolved = perAgent.reduce((s,x)=>s+x.m.solved,0);
  const totalComments = perAgent.reduce((s,x)=>s+x.m.totalComments,0);
  const totalTouched = perAgent.reduce((s,x)=>s+x.m.commented,0);
  const activeAgents = perAgent.filter(x=>x.m.solved>0 || x.m.totalComments>0).length;
  const bucket = bucketEvents(eventsTeamWide());
  return {perAgent, totalSolved, totalComments, totalTouched, activeAgents, ...bucket};
}

function hasAnyData(){
  return STORE.raw.internal.length + STORE.raw.public.length + STORE.raw.commented.length + STORE.raw.solved.length > 0;
}

/* ── SHIFT BENCHMARK ─────────────────────────────────────── */
// One 7(day) x 9(shift-hour) matrix of raw counts per eligible agent, split
// by metric (comments = internal+public, solved). Events outside the
// agent's shift window don't map to a shift-hour and are excluded, same as
// events for agents with no shift on file at all.
function computeShiftMatrices(){
  const matrices = {}; // agentKey -> {comments:[7][9], solved:[7][9]}
  BENCH_ELIGIBLE.forEach(a=>{
    matrices[a.key] = { comments: Array.from({length:7},()=>new Array(SHIFT_HOURS).fill(0)),
                         solved:   Array.from({length:7},()=>new Array(SHIFT_HOURS).fill(0)) };
  });
  ['internal','public','solved'].forEach(type=>{
    STORE.raw[type].forEach(r=>{
      if(r.value!==1) return;
      const agentKey = rKey(r.name);
      if(!agentKey || !matrices[agentKey]) return; // not eligible or unmapped
      const cst = tsToCST(r.ts);
      const sh = shiftHourOf(agentKey, cst);
      if(sh===null) return; // outside this agent's shift window
      const dowIdx = (cst.getUTCDay()+6)%7;
      const bucket = type==='solved' ? matrices[agentKey].solved : matrices[agentKey].comments;
      bucket[dowIdx][sh-1]++;
    });
  });
  return matrices;
}
// "What's normal" — mean across eligible agents per (day, shift-hour) cell.
// excludeKey lets an individual's grading view compare against everyone
// else, never partly against their own numbers.
function benchmarkMatrix(matrices, metric, excludeKey){
  const peers = BENCH_ELIGIBLE.filter(a=>a.key!==excludeKey);
  const out = Array.from({length:7},()=>new Array(SHIFT_HOURS).fill(0));
  for(let d=0; d<7; d++){
    for(let h=0; h<SHIFT_HOURS; h++){
      const sum = peers.reduce((s,a)=>s+matrices[a.key][metric][d][h],0);
      out[d][h] = peers.length ? sum/peers.length : 0;
    }
  }
  return out;
}
function gradeFor(value, normal){
  if(normal<=0.0001) return value>0.0001 ? GRADE_BANDS[3] : GRADE_BANDS[2]; // no peer baseline: any activity reads "above", idle-with-idle reads "on track"
  const ratio = value/normal;
  return GRADE_BANDS.find(b=>ratio<=b.max) || GRADE_BANDS[GRADE_BANDS.length-1];
}

/* ── HEATMAP RENDERER ────────────────────────────────────── */
function renderHeatmapHTML(heatMatrix){
  const max = Math.max(1, ...heatMatrix.flat());
  let cols = '<div></div>';
  for(let h=0; h<24; h++){ cols += `<div class="hm-hourlbl">${h%3===0? h : ''}</div>`; }
  let body = '';
  for(let d=0; d<7; d++){
    body += `<div class="hm-daylbl">${DOW_LABELS[d]}</div>`;
    for(let h=0; h<24; h++){
      const v = heatMatrix[d][h];
      const bg = heatColor(v/max);
      body += `<div class="hm-cell" style="background:${bg}" onmousemove="showTip(event,'${DOW_LABELS[d]} ${String(h).padStart(2,'0')}:00 &middot; ${v} action${v===1?'':'s'}')" onmouseleave="hideTip()"></div>`;
    }
  }
  return `<div class="heatmap-wrap"><div class="heatmap">${cols}${body}</div>
    <div class="hm-legend"><span>Less active</span>
      <span class="sw" style="background:${heatColor(0)}"></span>
      <span class="sw" style="background:${heatColor(0.33)}"></span>
      <span class="sw" style="background:${heatColor(0.66)}"></span>
      <span class="sw" style="background:${heatColor(1)}"></span>
      <span>More active</span>
    </div></div>`;
}

/* ── SHIFT BENCHMARK RENDERER ────────────────────────────── */
function renderShiftGridHTML(matrix, opts){
  // opts: { mode:'normal'|'grade', gradeMatrix, unit }
  const max = Math.max(1, ...matrix.flat());
  let cols = '<div></div>';
  for(let h=0; h<SHIFT_HOURS; h++){ cols += `<div class="hm-hourlbl">Hr ${h+1}</div>`; }
  let body = '';
  for(let d=0; d<7; d++){
    body += `<div class="hm-daylbl">${DOW_LABELS[d]}</div>`;
    for(let h=0; h<SHIFT_HOURS; h++){
      const v = matrix[d][h];
      let bg, tip;
      if(opts.mode==='grade'){
        const g = opts.gradeMatrix[d][h];
        bg = g.color + '3D'; // ~24% alpha, keeps text/legend readable
        tip = `${DOW_LABELS[d]} &middot; Hour ${h+1} of shift<br>${v.toFixed(1)} ${opts.unit} &middot; normal ~${opts.normalMatrix[d][h].toFixed(1)}<br><b>${g.label}</b>`;
      } else {
        bg = heatColor(v/max);
        tip = `${DOW_LABELS[d]} &middot; Hour ${h+1} of shift &middot; ${v.toFixed(1)} avg ${opts.unit}`;
      }
      body += `<div class="hm-cell" style="background:${bg}" onmousemove="showTip(event,'${tip}')" onmouseleave="hideTip()"></div>`;
    }
  }
  const legend = opts.mode==='grade'
    ? `<div class="hm-legend">${GRADE_BANDS.map(b=>`<span class="sw" style="background:${b.color}"></span><span>${b.label}</span>`).join(' ')}</div>`
    : `<div class="hm-legend"><span>Lower</span><span class="sw" style="background:${heatColor(0)}"></span><span class="sw" style="background:${heatColor(0.5)}"></span><span class="sw" style="background:${heatColor(1)}"></span><span>Higher</span></div>`;
  return `<div class="heatmap-wrap"><div class="heatmap heatmap-shift">${cols}${body}</div>${legend}</div>`;
}

function renderBenchmark(){
  const body = document.getElementById('benchmarkBody');
  if(!hasAnyData()){
    body.innerHTML = emptyStateHTML('No data yet', 'Upload the four Zendesk activity exports to benchmark agents against their shift.');
    return;
  }
  if(!benchAgentKey || !AGENT_SHIFT[benchAgentKey]) benchAgentKey = BENCH_ELIGIBLE[0]?.key || null;
  const matrices = computeShiftMatrices();
  const unit = benchMetric==='solved' ? 'solves' : 'comments';

  const excluded = AGENTS.filter(a=>!AGENT_SHIFT[a.key]).map(a=>a.name).join(', ');

  body.innerHTML = `
    <div class="page-hdr">
      <div>
        <div class="page-title">Shift Benchmark</div>
        <div class="page-sub">Activity graded by hour-of-shift (Hour 1 = shift start), not clock time — so Shift A and Shift B agents compare on equal footing.</div>
      </div>
      <div class="pill-toggle">
        <button class="${benchMode==='normal'?'active':''}" onclick="setBenchMode('normal')">What's Normal</button>
        <button class="${benchMode==='grade'?'active':''}" onclick="setBenchMode('grade')">Grade an Agent</button>
      </div>
    </div>

    <div class="g g21 mb14" style="align-items:center">
      <div class="pill-toggle">
        <button class="${benchMetric==='comments'?'active':''}" onclick="setBenchMetric('comments')">Comments</button>
        <button class="${benchMetric==='solved'?'active':''}" onclick="setBenchMetric('solved')">Solves</button>
      </div>
      ${benchMode==='grade' ? `
        <select class="ag-select" id="benchAgentSelect" onchange="changeBenchAgent(this.value)">
          ${BENCH_ELIGIBLE.map(a=>`<option value="${a.key}" ${a.key===benchAgentKey?'selected':''}>${escHtml(a.name)}</option>`).join('')}
        </select>` : ''}
    </div>

    <div class="card-note mb10">
      Benchmark pool: ${BENCH_ELIGIBLE.map(a=>a.name).join(', ')} (Shift A/B agents only).
      ${excluded ? `Excluded — no shift on file: ${escHtml(excluded)}.` : ''}
    </div>

    <div class="card">
      <div class="card-lbl">${benchMode==='grade' ? `${escHtml(AGENT_BY_KEY[benchAgentKey].name)} vs. shift-hour normal &middot; ${unit}` : `Team normal &middot; average ${unit} per shift-hour`}</div>
      <div id="benchGridWrap"></div>
    </div>
  `;

  const gridWrap = document.getElementById('benchGridWrap');
  if(benchMode==='normal'){
    const normalMatrix = benchmarkMatrix(matrices, benchMetric, null);
    gridWrap.innerHTML = renderShiftGridHTML(normalMatrix, {mode:'normal', unit});
  } else {
    const own = matrices[benchAgentKey][benchMetric];
    const normalMatrix = benchmarkMatrix(matrices, benchMetric, benchAgentKey);
    const gradeMatrix = own.map((row,d)=>row.map((v,h)=>gradeFor(v, normalMatrix[d][h])));
    gridWrap.innerHTML = renderShiftGridHTML(own, {mode:'grade', unit, gradeMatrix, normalMatrix});
  }
}
function setBenchMode(m){ benchMode=m; renderBenchmark(); }
function setBenchMetric(m){ benchMetric=m; renderBenchmark(); }
function changeBenchAgent(k){ benchAgentKey=k; renderBenchmark(); }

/* ── CHART HELPERS ───────────────────────────────────────── */
function destroyChart(id){ if(charts[id]){ charts[id].destroy(); delete charts[id]; } }
function baseScales(extra){
  return Object.assign({
    x:{ grid:{display:false}, ticks:{color:getCssVar('--dim3'), font:{size:10.5}} },
    y:{ grid:{color:'rgba(255,255,255,0.05)'}, ticks:{color:getCssVar('--dim3'), font:{size:10.5}}, beginAtZero:true }
  }, extra||{});
}
function baseTooltip(){
  return { backgroundColor:'#0D0D0B', titleColor:'#FCFBF7', bodyColor:'#E8E6DE', borderColor:getCssVar('--border2'), borderWidth:1, padding:10, cornerRadius:8, displayColors:true };
}

/* ── PAGE ROUTER ─────────────────────────────────────────── */
function goPage(name){
  currentPage = name;
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.getElementById('page-'+name).classList.add('active');
  document.querySelectorAll('.sb-item').forEach(b=>b.classList.toggle('active', b.dataset.page===name));
  renderCurrentPage();
}
function renderCurrentPage(){
  if(currentPage==='upload') renderUploadPage();
  else if(currentPage==='individual') renderIndividual();
  else if(currentPage==='team') renderTeam();
  else if(currentPage==='stakeholder') renderStakeholder();
  else if(currentPage==='benchmark') renderBenchmark();
}
function onTzChange(){
  STORE.tz = document.getElementById('tzSelect').value;
  saveStore();
  renderCurrentPage();
}
function updateDataStatusBadge(){
  const n = STORE.raw.internal.length + STORE.raw.public.length + STORE.raw.commented.length + STORE.raw.solved.length;
  document.getElementById('dataDot').style.background = n>0 ? 'var(--green)' : 'var(--dim3)';
  document.getElementById('dataStatus').textContent = n>0 ? `${fmt(n)} rows loaded` : 'No data loaded';
}

/* ── BACKUP / RESET ──────────────────────────────────────── */
function exportBackup(){
  const blob = new Blob([JSON.stringify(STORE,null,2)], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'agent_activity_backup_'+todayStr()+'.json';
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
function importBackup(file){
  if(!file) return;
  const reader = new FileReader();
  reader.onload = ()=>{
    try{
      const parsed = JSON.parse(reader.result);
      if(!parsed.raw) throw new Error('This file does not look like an Activity Analyzer backup.');
      STORE = parsed;
      if(!STORE.tz) STORE.tz = 'CST';
      saveStore();
      document.getElementById('tzSelect').value = STORE.tz;
      renderUnresolvedBanner();
      updateDataStatusBadge();
      renderUploadPage();
      renderCurrentPage();
      alert('Backup restored.');
    }catch(e){ alert('Could not read backup file: '+e.message); }
  };
  reader.readAsText(file);
  document.getElementById('restoreIn').value='';
}
function resetAllData(){
  if(!confirm('Reset all uploaded data and aliases? This cannot be undone.')) return;
  STORE = {raw:{internal:[],public:[],commented:[],solved:[]}, aliases:{}, uploadLog:[], tz:STORE.tz};
  currentAgentKey = null;
  saveStore();
  renderUnresolvedBanner();
  updateDataStatusBadge();
  renderUploadPage();
  renderCurrentPage();
}

/* ============================================================
   UPLOAD PAGE
   ============================================================ */
function renderUploadPage(){
  renderBuiltInAliases();
  renderCustomAliases();

  const logEl = document.getElementById('uploadLog');
  if(!STORE.uploadLog.length){
    logEl.innerHTML = '<div class="empty-state" style="padding:30px 10px"><div class="ico">&#128203;</div><p style="font-size:12.5px">No uploads yet this session</p></div>';
  } else {
    logEl.innerHTML = STORE.uploadLog.slice(0,12).map(l=>{
      const color = TYPE_COLOR[l.type]||'#807D75';
      const tagText = l.type==='unknown' ? 'Unrecognized' : (l.detail || (fmt(l.rows)+' rows &middot; '+TYPE_LABEL[l.type]));
      return `<div class="log-item">
        <div><div class="log-name">${escHtml(l.name)}</div><div class="log-meta">${l.date}</div></div>
        <div class="log-tag" style="background:${color}22;color:${color}">${tagText}</div>
      </div>`;
    }).join('');
  }

  const summaryCard = document.getElementById('dataSummaryCard');
  const grid = document.getElementById('dataSummaryGrid');
  if(!hasAnyData()){ summaryCard.style.display='none'; return; }
  summaryCard.style.display='block';
  grid.innerHTML = ['internal','public','commented','solved'].map(type=>{
    const rows = STORE.raw[type];
    const activeRows = type==='internal'||type==='solved' ? rows.filter(r=>r.value===1) : rows;
    let range = '—';
    if(rows.length){
      const times = rows.map(r=>Date.parse(r.ts.length<=10?r.ts+'T00:00:00Z':r.ts+'Z')).filter(t=>!isNaN(t));
      if(times.length){
        const min = new Date(Math.min(...times)), max = new Date(Math.max(...times));
        range = `${min.toISOString().slice(0,10)} &rarr; ${max.toISOString().slice(0,10)}`;
      }
    }
    return `<div class="kpi">
      <div class="kpi-lbl">${TYPE_LABEL[type]}</div>
      <div class="kpi-val" style="color:${TYPE_COLOR[type]}">${fmt(activeRows.length)}</div>
      <div class="kpi-sub">${range}</div>
    </div>`;
  }).join('');
}
function renderBuiltInAliases(){
  const el = document.getElementById('builtInAliases');
  if(!el) return;
  el.innerHTML = Object.entries(NAME_MAP).map(([csv,key])=>
    `<span class="alias-chip">${escHtml(csv)} &rarr; <b>${escHtml(AGENT_BY_KEY[key]?.name||key)}</b></span>`
  ).join('');
}
function renderCustomAliases(){
  const el = document.getElementById('customAliases');
  if(!el) return;
  const entries = Object.entries(STORE.aliases);
  if(!entries.length){ el.innerHTML = '<span style="font-size:12px;color:var(--dim3)">None yet.</span>'; return; }
  el.innerHTML = entries.map(([csv,key])=>
    `<span class="alias-chip">${escHtml(csv)} &rarr; <b>${escHtml(AGENT_BY_KEY[key]?.name||key)}</b>
      <button onclick="removeAlias('${escAttr(csv)}')" style="border:none;background:none;color:var(--poppy);cursor:pointer;font-weight:700;margin-left:4px">&times;</button>
    </span>`
  ).join('');
}

/* ============================================================
   INDIVIDUAL PAGE
   ============================================================ */
function renderIndividual(){
  const body = document.getElementById('individualBody');
  if(!hasAnyData()){
    body.innerHTML = emptyStateHTML('No data yet', 'Upload the four Zendesk activity exports to see per-agent timing and activity charts.');
    return;
  }
  const present = AGENTS.filter(a=> computeAgentMetrics(a.key).solved>0 || computeAgentMetrics(a.key).totalComments>0);
  const list = present.length ? present : AGENTS;
  if(!currentAgentKey || !list.find(a=>a.key===currentAgentKey)) currentAgentKey = list[0].key;
  const agent = AGENT_BY_KEY[currentAgentKey];
  const m = computeAgentMetrics(currentAgentKey);

  body.innerHTML = `
    <div class="page-hdr">
      <div class="ag-hdr">
        <div class="ag-av" style="background:${agent.color}">${agent.init}</div>
        <div>
          <div class="ag-name">${escHtml(agent.name)}</div>
          <div class="ag-meta">
            <span class="tier-tag">Tier ${agent.tier}</span>
            <span>${m.minD? formatDateFull(m.minD)+' &rarr; '+formatDateFull(m.maxD) : 'No activity recorded'}</span>
          </div>
        </div>
      </div>
      <select class="ag-select" id="agentSelect" onchange="changeAgent(this.value)">
        ${list.map(a=>`<option value="${a.key}" ${a.key===currentAgentKey?'selected':''}>${escHtml(a.name)}</option>`).join('')}
      </select>
    </div>

    <div class="g g5 mb20">
      <div class="kpi kpi-accent-green"><div class="kpi-lbl">Tickets Solved</div><div class="kpi-val">${fmt(m.solved)}</div><div class="kpi-sub">${m.avgSolvedPerWeek}/wk avg</div></div>
      <div class="kpi kpi-accent-blue"><div class="kpi-lbl">Total Comments</div><div class="kpi-val">${fmt(m.totalComments)}</div><div class="kpi-sub">${fmt(m.internal)} internal &middot; ${fmt(m.pub)} public</div></div>
      <div class="kpi"><div class="kpi-lbl">Tickets Touched</div><div class="kpi-val">${fmt(m.commented)}</div><div class="kpi-sub">any comment logged</div></div>
      <div class="kpi kpi-accent-yellow"><div class="kpi-lbl">Comments / Solve</div><div class="kpi-val">${m.commentsPerSolve ?? '—'}</div><div class="kpi-sub">thread depth</div></div>
      <div class="kpi kpi-accent-teal"><div class="kpi-lbl">% Public</div><div class="kpi-val">${m.pctPublic!=null? m.pctPublic+'%':'—'}</div><div class="kpi-sub">of total comments</div></div>
    </div>

    <div class="card mb20">
      <div class="card-lbl">When ${agent.name.split(' ')[0]} is active</div>
      <div class="card-note">Day &times; hour activity in ${STORE.tz} &middot; comments and ticket solves combined</div>
      ${renderHeatmapHTML(m.heatMatrix)}
    </div>

    <div class="g g2 mb20">
      <div class="card"><div class="card-lbl">Activity by hour of day (${STORE.tz})</div><div class="chart-box"><canvas id="indHourChart"></canvas></div></div>
      <div class="card"><div class="card-lbl">Activity by day of week</div><div class="chart-box"><canvas id="indDowChart"></canvas></div></div>
    </div>

    <div class="g g21">
      <div class="card"><div class="card-lbl">Weekly trend</div><div class="chart-box tall"><canvas id="indWeeklyChart"></canvas></div></div>
      <div class="card"><div class="card-lbl">Internal vs. public</div><div class="chart-box tall"><canvas id="indDonutChart"></canvas></div></div>
    </div>
  `;
  renderIndividualCharts(m);
}
function changeAgent(key){ currentAgentKey = key; renderIndividual(); }

function renderIndividualCharts(m){
  ['indHourChart','indDowChart','indWeeklyChart','indDonutChart'].forEach(destroyChart);

  charts.indHourChart = new Chart(document.getElementById('indHourChart'), {
    type:'bar',
    data:{ labels:Array.from({length:24},(_,h)=>h+':00'), datasets:[{data:m.hourDist, backgroundColor:'#008CFF', borderRadius:4, maxBarThickness:16}] },
    options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}, tooltip:baseTooltip()}, scales:baseScales() }
  });
  charts.indDowChart = new Chart(document.getElementById('indDowChart'), {
    type:'bar',
    data:{ labels:DOW_LABELS, datasets:[{data:m.dowDist, backgroundColor:'#FFD706', borderRadius:6, maxBarThickness:40}] },
    options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}, tooltip:baseTooltip()}, scales:baseScales() }
  });
  charts.indWeeklyChart = new Chart(document.getElementById('indWeeklyChart'), {
    type:'line',
    data:{ labels:m.weeklySeries.labels, datasets:[
      {label:'Solved', data:m.weeklySeries.solved, borderColor:'#5DC32E', backgroundColor:'rgba(93,195,46,0.12)', tension:0.35, fill:true, pointRadius:3},
      {label:'Comments', data:m.weeklySeries.comments, borderColor:'#008CFF', backgroundColor:'rgba(0,140,255,0.08)', tension:0.35, fill:true, pointRadius:3},
    ]},
    options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{display:true, position:'top', labels:{color:getCssVar('--dim'), boxWidth:10, font:{size:11}}}, tooltip:baseTooltip()}, scales:baseScales() }
  });
  charts.indDonutChart = new Chart(document.getElementById('indDonutChart'), {
    type:'doughnut',
    data:{ labels:['Internal','Public'], datasets:[{data:[m.internal, m.pub], backgroundColor:['#008CFF','#FFD706'], borderColor:getCssVar('--s1'), borderWidth:3}] },
    options:{ responsive:true, maintainAspectRatio:false, cutout:'68%', plugins:{legend:{position:'bottom', labels:{color:getCssVar('--dim'), boxWidth:10, font:{size:11.5}}}, tooltip:baseTooltip()} }
  });
}

/* ============================================================
   TEAM PAGE
   ============================================================ */
function renderTeam(){
  const body = document.getElementById('teamBody');
  if(!hasAnyData()){
    body.innerHTML = emptyStateHTML('No data yet', 'Upload the four Zendesk activity exports to see team-wide comparisons.');
    return;
  }
  const tm = computeTeamMetrics();

  body.innerHTML = `
    <div class="page-hdr">
      <div>
        <div class="page-title">Team Overview</div>
        <div class="page-sub">${tm.minD? formatDateFull(tm.minD)+' &rarr; '+formatDateFull(tm.maxD) : ''} &middot; ${STORE.tz} &middot; ${tm.activeAgents} of ${AGENTS.length} agents active</div>
      </div>
    </div>

    <div class="g g4 mb20">
      <div class="kpi kpi-accent-green"><div class="kpi-lbl">Tickets Solved</div><div class="kpi-val">${fmt(tm.totalSolved)}</div><div class="kpi-sub">team total</div></div>
      <div class="kpi kpi-accent-blue"><div class="kpi-lbl">Total Comments</div><div class="kpi-val">${fmt(tm.totalComments)}</div><div class="kpi-sub">internal + public</div></div>
      <div class="kpi"><div class="kpi-lbl">Tickets Touched</div><div class="kpi-val">${fmt(tm.totalTouched)}</div><div class="kpi-sub">comment actions</div></div>
      <div class="kpi kpi-accent-yellow"><div class="kpi-lbl">Weeks of Data</div><div class="kpi-val">${tm.weeksCovered}</div><div class="kpi-sub">weeks with activity</div></div>
    </div>

    <div class="g g2 mb20">
      <div class="card"><div class="card-lbl">Tickets solved by agent</div><div class="chart-box tall"><canvas id="teamSolvedChart"></canvas></div></div>
      <div class="card"><div class="card-lbl">Internal vs. public comments by agent</div><div class="chart-box tall"><canvas id="teamStackChart"></canvas></div></div>
    </div>

    <div class="card mb20">
      <div class="card-lbl">Leaderboard</div>
      <div class="tbl-wrap"><table class="tbl" id="leaderboardTable"></table></div>
    </div>

    <div class="card mb20">
      <div class="card-lbl">Team weekly trend</div>
      <div class="chart-box tall"><canvas id="teamWeeklyChart"></canvas></div>
    </div>

    <div class="card">
      <div class="card-lbl">When the team is active</div>
      <div class="card-note">Aggregate day &times; hour activity across all agents, in ${STORE.tz}</div>
      ${renderHeatmapHTML(tm.heatMatrix)}
    </div>
  `;
  renderLeaderboardTable(tm.perAgent);
  renderTeamCharts(tm);
}

function sortTeamTable(col){
  if(teamSortState.col===col) teamSortState.dir = teamSortState.dir==='desc'?'asc':'desc';
  else { teamSortState.col = col; teamSortState.dir='desc'; }
  renderTeam();
}
function renderLeaderboardTable(perAgent){
  const table = document.getElementById('leaderboardTable');
  const cols = [
    {key:'name', label:'Agent'},
    {key:'tier', label:'Tier'},
    {key:'solved', label:'Solved'},
    {key:'avgSolvedPerWeek', label:'Avg / Wk'},
    {key:'totalComments', label:'Comments'},
    {key:'pctPublic', label:'% Public'},
    {key:'commentsPerSolve', label:'Comments/Solve'},
  ];
  const rows = perAgent.map(x=>({name:x.agent.name, tier:x.agent.tier, color:x.agent.color, ...x.m}));
  const dir = teamSortState.dir==='desc' ? -1 : 1;
  rows.sort((a,b)=>{
    const av=a[teamSortState.col], bv=b[teamSortState.col];
    if(av==null && bv==null) return 0;
    if(av==null) return 1; if(bv==null) return -1;
    if(typeof av==='string') return av.localeCompare(bv)*dir;
    return (av-bv)*dir;
  });
  table.innerHTML = `<thead><tr>${cols.map(c=>
    `<th onclick="sortTeamTable('${c.key}')">${c.label}${teamSortState.col===c.key?`<span class="arrow">${teamSortState.dir==='desc'?'&#9660;':'&#9650;'}</span>`:''}</th>`
  ).join('')}</tr></thead><tbody>${rows.map(r=>`
    <tr>
      <td><div class="agent-cell"><span class="agent-dot" style="background:${r.color}"></span>${escHtml(r.name)}</div></td>
      <td>T${r.tier}</td>
      <td>${fmt(r.solved)}</td>
      <td>${r.avgSolvedPerWeek}</td>
      <td>${fmt(r.totalComments)}</td>
      <td>${r.pctPublic!=null? r.pctPublic+'%':'—'}</td>
      <td>${r.commentsPerSolve ?? '—'}</td>
    </tr>`).join('')}</tbody>`;
}

function renderTeamCharts(tm){
  ['teamSolvedChart','teamStackChart','teamWeeklyChart'].forEach(destroyChart);
  const sorted = [...tm.perAgent].sort((a,b)=>b.m.solved-a.m.solved);

  charts.teamSolvedChart = new Chart(document.getElementById('teamSolvedChart'), {
    type:'bar',
    data:{ labels:sorted.map(x=>x.agent.name.split(' ')[0]), datasets:[{
      data:sorted.map(x=>x.m.solved), backgroundColor:sorted.map(x=>x.agent.color), borderRadius:6, maxBarThickness:36
    }]},
    options:{ responsive:true, maintainAspectRatio:false, indexAxis:'y', plugins:{legend:{display:false}, tooltip:baseTooltip()}, scales:baseScales({y:{grid:{display:false},ticks:{color:getCssVar('--dim3'),font:{size:11.5,weight:'600'}}}, x:{grid:{color:'rgba(255,255,255,0.05)'},ticks:{color:getCssVar('--dim3')},beginAtZero:true}}) }
  });

  charts.teamStackChart = new Chart(document.getElementById('teamStackChart'), {
    type:'bar',
    data:{ labels:sorted.map(x=>x.agent.name.split(' ')[0]), datasets:[
      {label:'Internal', data:sorted.map(x=>x.m.internal), backgroundColor:'#008CFF', stack:'s'},
      {label:'Public', data:sorted.map(x=>x.m.pub), backgroundColor:'#FFD706', stack:'s'},
    ]},
    options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{position:'top', labels:{color:getCssVar('--dim'), boxWidth:10, font:{size:11}}}, tooltip:baseTooltip()},
      scales:{ x:{stacked:true, grid:{display:false}, ticks:{color:getCssVar('--dim3'), font:{size:10.5}}}, y:{stacked:true, grid:{color:'rgba(255,255,255,0.05)'}, ticks:{color:getCssVar('--dim3')}, beginAtZero:true} } }
  });

  charts.teamWeeklyChart = new Chart(document.getElementById('teamWeeklyChart'), {
    type:'line',
    data:{ labels:tm.weeklySeries.labels, datasets:[
      {label:'Solved', data:tm.weeklySeries.solved, borderColor:'#5DC32E', backgroundColor:'rgba(93,195,46,0.1)', tension:0.35, fill:true, pointRadius:3},
      {label:'Comments', data:tm.weeklySeries.comments, borderColor:'#008CFF', backgroundColor:'rgba(0,140,255,0.08)', tension:0.35, fill:true, pointRadius:3},
    ]},
    options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{display:true, position:'top', labels:{color:getCssVar('--dim'), boxWidth:10, font:{size:11}}}, tooltip:baseTooltip()}, scales:baseScales() }
  });
}

/* ── STAKEHOLDER INSIGHTS ────────────────────────────────── */
let showIndivInsightsInPresent = false;

function computeTeamInsights(tm){
  const insights = [];
  const activeCount = tm.activeAgents || 1;
  const avgSolvedPerAgent = tm.totalSolved / activeCount;

  // 1. Volume trend
  const weekTotals = tm.weeklySeries.labels.map((_,i)=>tm.weeklySeries.solved[i]+tm.weeklySeries.comments[i]);
  if(weekTotals.length>=4){
    const lastTwo = weekTotals.slice(-2).reduce((a,b)=>a+b,0)/2;
    const priorTwo = weekTotals.slice(-4,-2).reduce((a,b)=>a+b,0)/2;
    const pct = priorTwo ? Math.round((lastTwo/priorTwo-1)*100) : 0;
    if(pct <= -8){
      insights.push({sev:'warn', ico:'&#128201;', title:'Volume is trending down',
        text:`Team activity is down about ${Math.abs(pct)}% over the last two weeks vs. the two before. Worth checking for backlog buildup, blockers, or a staffing gap before it compounds.`});
    } else if(pct >= 15){
      insights.push({sev:'info', ico:'&#128200;', title:'Volume is trending up',
        text:`Team activity is up about ${pct}% over the last two weeks. Worth cross-checking CSAT/SLA in the Team Metrics Dashboard to confirm quality is keeping pace with the faster clip, and watching for burnout signs if it holds.`});
    } else {
      insights.push({sev:'success', ico:'&#9989;', title:'Volume is steady',
        text:`Team activity has held within a normal range over the last four weeks — no trend-based action needed right now.`});
    }
  }

  // 2. Workload distribution
  const sorted = [...tm.perAgent].sort((a,b)=>b.m.solved-a.m.solved);
  const top = sorted[0], bottomActive = [...sorted].reverse().find(x=>x.m.solved>0 || x.m.totalComments>0);
  if(top && avgSolvedPerAgent>0){
    const topPct = Math.round((top.m.solved/avgSolvedPerAgent-1)*100);
    if(topPct >= 40){
      insights.push({sev:'warn', ico:'&#9878;', title:'Ticket distribution is uneven',
        text:`${escHtml(top.agent.name)} is handling about ${topPct}% more tickets than the team average. Worth checking whether routing rules are concentrating volume on them, and whether that pace is sustainable.`});
    }
  }
  if(bottomActive && avgSolvedPerAgent>0){
    const botPct = Math.round((1-bottomActive.m.solved/avgSolvedPerAgent)*100);
    if(botPct >= 40 && bottomActive.key !== top?.key){
      insights.push({sev:'info', ico:'&#128202;', title:'Capacity may be available',
        text:`${escHtml(bottomActive.agent.name)} is running about ${botPct}% below the team average. Could be capacity worth routing more to, or worth a check-in if something's blocking them.`});
    }
  }

  // 3. Public/internal communication mix
  const teamPub = tm.totalComments ? Math.round(tm.perAgent.reduce((s,x)=>s+x.m.pub,0)/tm.totalComments*100) : null;
  if(teamPub!=null){
    if(teamPub < 30){
      insights.push({sev:'warn', ico:'&#128172;', title:'Low customer-visible communication',
        text:`Only about ${teamPub}% of team comments are public-facing. If customers are waiting on updates they can't see, more frequent public replies could improve perceived responsiveness even before a ticket resolves.`});
    } else if(teamPub > 85){
      insights.push({sev:'info', ico:'&#128172;', title:'Heavy on public replies',
        text:`About ${teamPub}% of comments are public-facing, with relatively little internal notation. Worth a spot-check that enough internal context is being captured for QA and handoffs.`});
    }
  }

  // 4. Thread depth
  const teamCommentsPerSolve = tm.totalSolved ? tm.totalComments/tm.totalSolved : null;
  if(teamCommentsPerSolve!=null){
    if(teamCommentsPerSolve >= 6){
      insights.push({sev:'warn', ico:'&#128172;', title:'Threads are running long',
        text:`The team averages ${teamCommentsPerSolve.toFixed(1)} comments per ticket solved. Consider whether more macros, clearer first-contact templates, or earlier escalation could shorten back-and-forth.`});
    } else if(teamCommentsPerSolve>0 && teamCommentsPerSolve < 1.5){
      insights.push({sev:'warn', ico:'&#128172;', title:'Very few comments per ticket',
        text:`The team averages only ${teamCommentsPerSolve.toFixed(1)} comments per ticket solved. Worth a quick QA pass to confirm documentation is substantive before tickets close (see Handbook Section 2.2).`});
    }
  }

  // 5. Peak-window staffing
  let busiestHour=0, busiestHourVal=-1;
  tm.hourDist.forEach((v,h)=>{ if(v>busiestHourVal){busiestHourVal=v; busiestHour=h;} });
  let busiestDay=0, busiestDayVal=-1;
  tm.dowDist.forEach((v,d)=>{ if(v>busiestDayVal){busiestDayVal=v; busiestDay=d;} });
  if(busiestHourVal>0){
    insights.push({sev:'info', ico:'&#9201;', title:'Known peak window',
      text:`Activity consistently peaks around ${String(busiestHour).padStart(2,'0')}:00 on ${DOW_LABELS[busiestDay]}. Worth confirming staffing/breaks don't thin out right at that window.`});
  }

  return insights;
}

function computeIndividualInsights(tm){
  const active = tm.perAgent.filter(x=>x.m.solved>0 || x.m.totalComments>0);
  if(!active.length) return [];
  const avgSolvedPerWeek = active.reduce((s,x)=>s+x.m.avgSolvedPerWeek,0)/active.length;
  const cps = active.map(x=>x.m.commentsPerSolve).filter(v=>v!=null);
  const avgCPS = cps.length ? cps.reduce((a,b)=>a+b,0)/cps.length : null;
  const pubs = active.map(x=>x.m.pctPublic).filter(v=>v!=null);
  const avgPub = pubs.length ? pubs.reduce((a,b)=>a+b,0)/pubs.length : null;

  const flagged = [];
  tm.perAgent.forEach(x=>{
    const m = x.m, reasons = [];
    const hasActivity = m.solved>0 || m.totalComments>0;
    if(!hasActivity){
      flagged.push({agent:x.agent, kind:'attention', reasons:['No activity recorded in this period for this agent — worth confirming there isn\'t a name-mapping/alias issue before assuming they were idle.']});
      return;
    }
    if(avgSolvedPerWeek>0 && (m.internal+m.pub+m.solved) >= 3){
      const ratio = m.avgSolvedPerWeek/avgSolvedPerWeek;
      if(ratio<=0.6) reasons.push(`Solving about ${Math.round((1-ratio)*100)}% fewer tickets/week than the team average (${m.avgSolvedPerWeek} vs. ${avgSolvedPerWeek.toFixed(1)}). Worth a check-in on workload or blockers.`);
      else if(ratio>=1.5) reasons.push(`Solving about ${Math.round((ratio-1)*100)}% more tickets/week than the team average (${m.avgSolvedPerWeek} vs. ${avgSolvedPerWeek.toFixed(1)}). Worth recognizing — and confirming the pace is sustainable.`);
    }
    if(avgCPS && m.commentsPerSolve!=null){
      const ratio = m.commentsPerSolve/avgCPS;
      if(ratio>=1.6) reasons.push(`Threads run longer than typical — ${m.commentsPerSolve} comments/solve vs. a team average of ${avgCPS.toFixed(1)}. Could point to a harder queue, or an efficiency opportunity worth exploring together.`);
      else if(ratio<=0.5) reasons.push(`Notably few comments per ticket — ${m.commentsPerSolve} vs. a team average of ${avgCPS.toFixed(1)}. Worth confirming documentation is substantive before closing (Handbook Section 2.2).`);
    }
    if(avgPub!=null && m.pctPublic!=null && avgPub>=10){
      if(m.pctPublic <= avgPub*0.5) reasons.push(`Public-facing replies are relatively rare — ${m.pctPublic}% of comments vs. a team average of ${Math.round(avgPub)}%. Customers on their tickets may be getting fewer visible updates.`);
    }
    // individual trend
    if(m.weeklySeries && m.weeklySeries.labels.length>=4){
      const wt = m.weeklySeries.labels.map((_,i)=>m.weeklySeries.solved[i]+m.weeklySeries.comments[i]);
      const lastTwo = wt.slice(-2).reduce((a,b)=>a+b,0)/2;
      const priorTwo = wt.slice(-4,-2).reduce((a,b)=>a+b,0)/2;
      if(priorTwo>=2){
        const pct = Math.round((lastTwo/priorTwo-1)*100);
        if(pct<=-40) reasons.push(`Activity has dropped about ${Math.abs(pct)}% over their last two weeks compared to the two before — worth checking in.`);
      }
    }
    if(reasons.length) flagged.push({agent:x.agent, kind:reasons.some(r=>/recognizing|more tickets/.test(r)) && reasons.length===1 ? 'strong' : 'attention', reasons});
  });
  return flagged;
}

function renderInsightBoxHTML(ins){
  const cls = {warn:'box-warn', info:'box-info', success:'box-success', error:'box-error'}[ins.sev] || 'box-info';
  return `<div class="box ${cls}"><span class="ico">${ins.ico}</span><div><b>${ins.title}</b><br>${ins.text}</div></div>`;
}
function renderIndividualInsightsHTML(flags){
  if(!flags.length) return `<div class="box box-success"><span class="ico">&#9989;</span><div>No individual outliers this period — activity looks fairly balanced across the team.</div></div>`;
  return flags.map(f=>`
    <div class="indiv-flag">
      <div class="indiv-flag-hdr">
        <span class="agent-dot" style="background:${f.agent.color}"></span>
        <b>${escHtml(f.agent.name)}</b>
        <span class="flag-tag ${f.kind}">${f.kind==='strong'?'Notably strong':'Needs attention'}</span>
      </div>
      <ul class="indiv-flag-reasons">${f.reasons.map(r=>`<li>${r}</li>`).join('')}</ul>
    </div>
  `).join('');
}
function toggleIndivInsightsPresent(checked){
  showIndivInsightsInPresent = checked;
  const card = document.getElementById('indivInsightsCard');
  if(card) card.classList.toggle('hide-when-presenting', !checked);
}

/* ============================================================
   STAKEHOLDER PAGE
   ============================================================ */
function renderStakeholder(){
  const body = document.getElementById('stakeholderBody');
  if(!hasAnyData()){
    body.innerHTML = emptyStateHTML('No data yet', 'Upload the four Zendesk activity exports to build the stakeholder summary.');
    return;
  }
  const tm = computeTeamMetrics();
  const sorted = [...tm.perAgent].sort((a,b)=>b.m.solved-a.m.solved);
  const top = sorted[0];
  const teamAvgSolved = tm.activeAgents ? tm.totalSolved/tm.activeAgents : 0;
  const topPctAbove = teamAvgSolved ? Math.round((top.m.solved/teamAvgSolved-1)*100) : 0;

  // busiest hour / day (team-wide)
  let busiestHour=0, busiestHourVal=-1;
  tm.hourDist.forEach((v,h)=>{ if(v>busiestHourVal){busiestHourVal=v; busiestHour=h;} });
  let busiestDay=0, busiestDayVal=-1;
  tm.dowDist.forEach((v,d)=>{ if(v>busiestDayVal){busiestDayVal=v; busiestDay=d;} });

  // week-over-week trend (last 2 vs prior 2 full weeks of comments+solved combined)
  const weekTotals = tm.weeklySeries.labels.map((_,i)=>tm.weeklySeries.solved[i]+tm.weeklySeries.comments[i]);
  let trendText = 'Not enough weeks of data yet to compare a trend.';
  if(weekTotals.length>=4){
    const lastTwo = weekTotals.slice(-2).reduce((a,b)=>a+b,0)/2;
    const priorTwo = weekTotals.slice(-4,-2).reduce((a,b)=>a+b,0)/2;
    const pct = priorTwo? Math.round((lastTwo/priorTwo-1)*100) : 0;
    if(pct>3) trendText = `Team activity is trending up — the last two weeks ran about ${pct}% higher than the two weeks before.`;
    else if(pct<-3) trendText = `Team activity has cooled — the last two weeks ran about ${Math.abs(pct)}% lower than the two weeks before.`;
    else trendText = `Team activity has held steady over the last four weeks.`;
  }

  body.innerHTML = `
    <div class="stake-hero">
      <div>
        <h1>Team Activity Overview</h1>
        <p>${tm.minD? formatDateFull(tm.minD)+' &rarr; '+formatDateFull(tm.maxD) : ''} &middot; times shown in ${STORE.tz} &middot; generated ${new Date().toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}</p>
      </div>
      <button class="up-btn secondary" id="presentBtn" onclick="togglePresentMode()">Presentation Mode</button>
    </div>

    <div class="g g4 mb26">
      <div class="stake-kpi"><div class="val">${fmt(tm.totalSolved)}</div><div class="lbl">Tickets Solved</div></div>
      <div class="stake-kpi"><div class="val">${fmt(tm.totalComments)}</div><div class="lbl">Comments Logged</div></div>
      <div class="stake-kpi"><div class="val">${(teamAvgSolved/(tm.weeksCovered||1)).toFixed(1)}</div><div class="lbl">Avg Solved / Agent / Wk</div></div>
      <div class="stake-kpi"><div class="val">${tm.weeksCovered}</div><div class="lbl">Weeks of Data</div></div>
    </div>

    <div class="g g21 mb20">
      <div class="card"><div class="card-lbl">Weekly volume</div><div class="chart-box tall"><canvas id="stakeWeeklyChart"></canvas></div></div>
      <div class="card">
        <div class="card-lbl">Highlights</div>
        <div class="highlight-row">
          <div class="highlight-ico" style="background:var(--green2)">&#127942;</div>
          <div><b>${escHtml(top.agent.name)}</b> led the team with ${fmt(top.m.solved)} tickets solved${topPctAbove>0? ` — about ${topPctAbove}% above the team average`:''}.</div>
        </div>
        <div class="highlight-row">
          <div class="highlight-ico" style="background:var(--blue2)">&#8987;</div>
          <div>Team activity peaks around <b>${String(busiestHour).padStart(2,'0')}:00</b> on <b>${DOW_LABELS[busiestDay]}</b> — a good window to expect the fastest turnaround.</div>
        </div>
        <div class="highlight-row">
          <div class="highlight-ico" style="background:var(--yellow2)">&#128200;</div>
          <div>${trendText}</div>
        </div>
      </div>
    </div>

    <div class="card mb20">
      <div class="card-lbl">Tickets solved by agent</div>
      <div class="chart-box tall"><canvas id="stakeLeaderChart"></canvas></div>
    </div>

    <div class="card mb20">
      <div class="card-lbl">Team insights &amp; recommendations</div>
      <div class="card-note">Generated from this period's volume, timing, and communication mix.</div>
      ${computeTeamInsights(tm).map(renderInsightBoxHTML).join('')}
    </div>

    <div class="card mb20 ${showIndivInsightsInPresent?'':'hide-when-presenting'}" id="indivInsightsCard">
      <div class="card-lbl-row">
        <div class="card-lbl">Individual insights</div>
        <label class="toggle-label ctrl-row">
          <input type="checkbox" id="indivInsightsToggle" ${showIndivInsightsInPresent?'checked':''} onchange="toggleIndivInsightsPresent(this.checked)">
          Include in Presentation Mode
        </label>
      </div>
      <div class="card-note">Only agents whose numbers stand out — steady agents aren't listed.</div>
      ${renderIndividualInsightsHTML(computeIndividualInsights(tm))}
    </div>

    <div style="text-align:center;font-size:11px;color:var(--dim3);padding-top:6px">Data reflects Zendesk agent activity exports for the period shown &middot; &copy; 2026 Recurly, Inc.</div>
  `;
  renderStakeholderCharts(tm, sorted);
}
function togglePresentMode(){
  const shell = document.getElementById('shell');
  shell.classList.toggle('present-mode');
  const btn = document.getElementById('presentBtn');
  if(btn) btn.textContent = shell.classList.contains('present-mode') ? 'Exit Presentation Mode' : 'Presentation Mode';
}
function renderStakeholderCharts(tm, sorted){
  ['stakeWeeklyChart','stakeLeaderChart'].forEach(destroyChart);
  charts.stakeWeeklyChart = new Chart(document.getElementById('stakeWeeklyChart'), {
    type:'line',
    data:{ labels:tm.weeklySeries.labels, datasets:[
      {label:'Solved', data:tm.weeklySeries.solved, borderColor:'#5DC32E', backgroundColor:'rgba(93,195,46,0.12)', tension:0.35, fill:true, pointRadius:3, borderWidth:2.5},
      {label:'Comments', data:tm.weeklySeries.comments, borderColor:'#008CFF', backgroundColor:'rgba(0,140,255,0.08)', tension:0.35, fill:true, pointRadius:3, borderWidth:2.5},
    ]},
    options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{display:true, position:'top', labels:{color:getCssVar('--dim'), boxWidth:10, font:{size:12}}}, tooltip:baseTooltip()}, scales:baseScales() }
  });
  charts.stakeLeaderChart = new Chart(document.getElementById('stakeLeaderChart'), {
    type:'bar',
    data:{ labels:sorted.map(x=>x.agent.name), datasets:[{ data:sorted.map(x=>x.m.solved), backgroundColor:'#FFD706', borderRadius:6, maxBarThickness:34 }] },
    options:{ responsive:true, maintainAspectRatio:false, indexAxis:'y', plugins:{legend:{display:false}, tooltip:baseTooltip()},
      scales:{ y:{grid:{display:false}, ticks:{color:getCssVar('--text'), font:{size:12.5, weight:'600'}}}, x:{grid:{color:'rgba(255,255,255,0.05)'}, ticks:{color:getCssVar('--dim3')}, beginAtZero:true} } }
  });
}

/* ── SHARED ──────────────────────────────────────────────── */
function emptyStateHTML(title, sub){
  return `<div class="empty-state">
    <div class="ico">&#128202;</div>
    <h3>${escHtml(title)}</h3>
    <p>${escHtml(sub)}</p>
    <div style="margin-top:16px"><button class="up-btn" onclick="goPage('upload')">Go to Upload</button></div>
  </div>`;
}

/* ── INIT ────────────────────────────────────────────────── */
window.addEventListener('load', ()=>{
  loadStore();
  document.getElementById('tzSelect').value = STORE.tz;
  populateAliasAgentSelect();
  renderUnresolvedBanner();
  updateDataStatusBadge();
  renderUploadPage();
  applyTheme(document.documentElement.getAttribute('data-theme') || 'dark');
});
