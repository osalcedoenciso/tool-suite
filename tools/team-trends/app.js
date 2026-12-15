const STORAGE_KEY = 'recurly_team_trends_v1';
const THEME_KEY = 'recurly_team_trends_theme';

// Kamalendu G is not tracked, per the same team decision already applied
// in the Status Timeline tool — kept in the data (so totals still
// reconcile) but visually excluded from leaderboard highlights.
const EXCLUDED_AGENTS = ['Kamalendu G'];

const AGENT_COLORS = {
  'Aaron Edwards':'#FFD706','Ale G':'#008CFF','Andres Mejia':'#FF5126','Dante Lawrence':'#5DC32E',
  'Esteban P':'#2DCECE','Germán G':'#A78BFA','Jonathan R':'#FFC10B','Kamalendu G':'#5B584F',
  'Lucy P':'#008CFF','Mariana D':'#FF5126','Obed Tejeda':'#5DC32E','Santiago Yepes':'#2DCECE',
  'Sebastian S':'#FFD706'
};
function colorFor(name){ return AGENT_COLORS[name] || '#807D75'; }

let STORE = { agentTotals:[], dailyComments:[], dailyTickets:[], totals:{}, uploadLog:[] };
let charts = {};
let curPage = 'upload';
let lbSort = { col:'solved', dir:'desc' };

function saveStore(){ try{ localStorage.setItem(STORAGE_KEY, JSON.stringify(STORE)); }catch(e){ console.warn('Could not save', e); } }
function loadStore(){
  try{
    const raw = localStorage.getItem(STORAGE_KEY);
    if(raw) STORE = Object.assign({agentTotals:[],dailyComments:[],dailyTickets:[],totals:{},uploadLog:[]}, JSON.parse(raw));
  }catch(e){ console.warn('Could not load', e); }
}
function hasAnyData(){ return STORE.agentTotals.length || STORE.dailyComments.length || STORE.dailyTickets.length || Object.keys(STORE.totals).length; }
function updateDataStatusBadge(){
  document.getElementById('dataStatus').textContent = hasAnyData() ? 'Data loaded' : 'No data loaded';
  document.getElementById('dataDot').style.background = hasAnyData() ? 'var(--green)' : 'var(--dim3)';
}
function escHtml(s){ return String(s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function num(v){ return parseFloat(String(v).replace(/"/g,'').trim()) || 0; }

// "01 Apr 26" -> "2026-04-01"
const MONTHS = {jan:'01',feb:'02',mar:'03',apr:'04',may:'05',jun:'06',jul:'07',aug:'08',sep:'09',oct:'10',nov:'11',dec:'12'};
function parseZDate(s){
  const m = String(s).trim().match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{2})$/);
  if(!m) return null;
  const mon = MONTHS[m[2].toLowerCase()];
  if(!mon) return null;
  return `20${m[3]}-${mon}-${m[1].padStart(2,'0')}`;
}
function fmtDate(iso){
  const d = new Date(iso+'T00:00:00Z');
  return d.toLocaleDateString('en-US', {month:'short', day:'numeric', timeZone:'UTC'});
}

/* ── UPLOAD / DETECTION ──────────────────────────────────── */
function dropHandler(e){ e.preventDefault(); e.currentTarget.classList.remove('drag'); handleFiles(e.dataTransfer.files); }
function handleFiles(files){
  Array.from(files).forEach(f=>{
    Papa.parse(f, {
      complete: (res)=>{
        const rows = res.data.filter(r=>r.length>1 || (r.length===1 && r[0]!==''));
        detectAndStore(f.name, rows);
      },
      error: ()=>logUpload(f.name, 'unknown', 0, false)
    });
  });
}
function normHeader(h){ return String(h).replace(/"/g,'').trim().toLowerCase(); }
function detectAndStore(filename, rows){
  if(!rows.length){ logUpload(filename,'empty',0,false); return; }
  const header = rows[0].map(normHeader);
  const body = rows.slice(1).filter(r=>r.length===rows[0].length && r.some(c=>String(c).trim()!==''));

  if(header[0]==='updater name'){
    // per-agent totals
    let added = 0;
    body.forEach(r=>{
      const name = String(r[0]).replace(/"/g,'').trim();
      if(!name) return;
      const rec = {
        name, updates:num(r[1]), comments:num(r[2]), publicC:num(r[3]), internalC:num(r[4]),
        ticketsCommented:num(r[5]), solved:num(r[6]), created:num(r[7])
      };
      const idx = STORE.agentTotals.findIndex(a=>a.name===name);
      if(idx>=0) STORE.agentTotals[idx] = rec; else STORE.agentTotals.push(rec);
      added++;
    });
    logUpload(filename, `Agent totals (${added} agents)`, added, true);
  } else if(header[0]==='update - date' && header.includes('comments') && header.includes('public comments per ticket')){
    let added=0;
    body.forEach(r=>{
      const date = parseZDate(r[0]); if(!date) return;
      const rec = { date, comments:num(r[1]), publicPerTicket:num(r[2]), internalPerTicket:num(r[3]) };
      const idx = STORE.dailyComments.findIndex(d=>d.date===date);
      if(idx>=0) STORE.dailyComments[idx]=rec; else STORE.dailyComments.push(rec);
      added++;
    });
    STORE.dailyComments.sort((a,b)=>a.date<b.date?-1:1);
    logUpload(filename, `Daily comments (${added} days)`, added, true);
  } else if(header[0]==='update - date' && header.includes('tickets updated w/comment')){
    let added=0;
    body.forEach(r=>{
      const date = parseZDate(r[0]); if(!date) return;
      const rec = { date, ticketsCommented:num(r[1]), solved:num(r[2]), created:num(r[3]), internalCommented:num(r[4]), publicCommented:num(r[5]) };
      const idx = STORE.dailyTickets.findIndex(d=>d.date===date);
      if(idx>=0) STORE.dailyTickets[idx]=rec; else STORE.dailyTickets.push(rec);
      added++;
    });
    STORE.dailyTickets.sort((a,b)=>a.date<b.date?-1:1);
    logUpload(filename, `Daily tickets (${added} days)`, added, true);
  } else if(header.length===1 && body.length && body[0].length===1){
    // single grand-total value files
    const label = header[0];
    const val = num(body[0][0]);
    const map = {
      'internal comments':'internalComments', 'public comments':'publicComments',
      'tickets updated w/comment':'ticketsCommented', 'tickets created':'ticketsCreated',
      'tickets solved':'ticketsSolved'
    };
    const key = map[label];
    if(key){ STORE.totals[key] = val; logUpload(filename, `Grand total — ${label}: ${val}`, 1, true); }
    else logUpload(filename, 'Unrecognized single-value file', 0, false);
  } else {
    logUpload(filename, 'Unrecognized format', 0, false);
  }
  saveStore();
  updateDataStatusBadge();
  renderUploadLog();
  renderCurrentPage();
}
function logUpload(name, detail, rows, ok){
  STORE.uploadLog.unshift({name, detail, rows, ok, date: new Date().toLocaleString()});
  STORE.uploadLog = STORE.uploadLog.slice(0,25);
}
function renderUploadLog(){
  const el = document.getElementById('uploadLog');
  if(!STORE.uploadLog.length){
    el.innerHTML = '<div class="empty-state" style="padding:30px 10px"><div class="ico">&#128203;</div><p style="font-size:12.5px">No uploads yet this session</p></div>';
    return;
  }
  el.innerHTML = STORE.uploadLog.map(u=>`
    <div class="log-item">
      <div><div class="log-name">${escHtml(u.name)}</div><div class="log-meta">${escHtml(u.detail)} &middot; ${escHtml(u.date)}</div></div>
      <span class="log-tag ${u.ok?'':'bad'}">${u.ok?'OK':'Skipped'}</span>
    </div>
  `).join('');
}

/* ── NAV ─────────────────────────────────────────────────── */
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
  if(curPage==='totals') renderTotals();
  else if(curPage==='leaderboard') renderLeaderboard();
  else if(curPage==='trend') renderTrend();
}
function emptyStateHTML(title, sub){
  return `<div class="empty-state"><div class="ico">&#128202;</div><h3>${escHtml(title)}</h3><p>${escHtml(sub)}</p>
    <div style="margin-top:16px"><button class="up-btn" onclick="goPage('upload')">Go to Upload</button></div></div>`;
}
function destroy(key){ if(charts[key]){ charts[key].destroy(); delete charts[key]; } }
function getCssVar(name){ return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

/* ── TEAM TOTALS ─────────────────────────────────────────── */
function renderTotals(){
  const body = document.getElementById('totalsBody');
  const t = STORE.totals;
  if(!Object.keys(t).length && !STORE.agentTotals.length){
    body.innerHTML = emptyStateHTML('No totals yet', 'Upload the grand-total exports (Internal comments, Public comments, Tickets solved, etc.) to see headline KPIs here.');
    return;
  }
  const sumAgents = (field)=>STORE.agentTotals.reduce((s,a)=>s+a[field],0);
  const kpis = [
    { lbl:'Internal Comments', v:t.internalComments, fallback:sumAgents('internalC') },
    { lbl:'Public Comments', v:t.publicComments, fallback:sumAgents('publicC') },
    { lbl:'Tickets Commented', v:t.ticketsCommented, fallback:sumAgents('ticketsCommented') },
    { lbl:'Tickets Solved', v:t.ticketsSolved, fallback:sumAgents('solved') },
    { lbl:'Tickets Created', v:t.ticketsCreated, fallback:sumAgents('created') },
  ];
  body.innerHTML = `
    <div class="page-hdr"><div><div class="page-title">Team Totals</div>
      <div class="page-sub">Grand totals for the uploaded period, whole team.</div></div></div>
    <div class="g g5 mb20">
      ${kpis.map(k=>{
        const hasGrand = k.v!==undefined;
        const val = hasGrand ? k.v : k.fallback;
        return `<div class="kpi"><div class="kpi-lbl">${escHtml(k.lbl)}</div><div class="kpi-val">${val.toLocaleString()}</div>
          <div class="kpi-sub">${hasGrand ? 'from grand-total export' : (STORE.agentTotals.length ? 'summed from agent totals — no grand-total file uploaded' : 'no data yet')}</div></div>`;
      }).join('')}
    </div>
    ${(Object.keys(t).length && STORE.agentTotals.length) ? renderReconciliation() : ''}
  `;
}
function renderReconciliation(){
  const t = STORE.totals;
  const checks = [
    ['Internal comments', t.internalComments, STORE.agentTotals.reduce((s,a)=>s+a.internalC,0)],
    ['Public comments', t.publicComments, STORE.agentTotals.reduce((s,a)=>s+a.publicC,0)],
    ['Tickets solved', t.ticketsSolved, STORE.agentTotals.reduce((s,a)=>s+a.solved,0)],
  ].filter(([,g])=>g!==undefined);
  if(!checks.length) return '';
  const rows = checks.map(([label,grand,summed])=>{
    const diff = grand - summed;
    return `<tr><td>${escHtml(label)}</td><td>${grand.toLocaleString()}</td><td>${summed.toLocaleString()}</td>
      <td style="color:${diff===0?'var(--green)':'var(--poppy)'}">${diff===0?'Matches':(diff>0?'+':'')+diff}</td></tr>`;
  }).join('');
  return `<div class="card">
    <div class="card-lbl">Reconciliation — grand total vs. sum of agent totals</div>
    <div class="card-note">A mismatch usually means the agent-totals export and the grand-total export cover slightly different date ranges, or an agent outside the uploaded roster contributed some of the total.</div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Metric</th><th>Grand total file</th><th>Summed from agents</th><th>Diff</th></tr></thead><tbody>${rows}</tbody></table></div>
  </div>`;
}

/* ── LEADERBOARD ─────────────────────────────────────────── */
const LB_COLS = [
  {key:'name', label:'Agent'}, {key:'updates', label:'Updates'}, {key:'comments', label:'Comments'},
  {key:'publicC', label:'Public'}, {key:'internalC', label:'Internal'},
  {key:'ticketsCommented', label:'Tickets Commented'}, {key:'solved', label:'Solved'}, {key:'created', label:'Created'}
];
function renderLeaderboard(){
  const body = document.getElementById('leaderboardBody');
  if(!STORE.agentTotals.length){
    body.innerHTML = emptyStateHTML('No agent totals yet', 'Upload the per-agent totals export (Updater name, Updates, Comments, …) to see the leaderboard.');
    return;
  }
  const sorted = [...STORE.agentTotals].sort((a,b)=>{
    const va = lbSort.col==='name'?a.name.toLowerCase():a[lbSort.col];
    const vb = lbSort.col==='name'?b.name.toLowerCase():b[lbSort.col];
    if(va<vb) return lbSort.dir==='asc'?-1:1;
    if(va>vb) return lbSort.dir==='asc'?1:-1;
    return 0;
  });
  const eligible = sorted.filter(a=>!EXCLUDED_AGENTS.includes(a.name));
  const topSolved = eligible.length ? eligible.reduce((m,a)=>a.solved>m.solved?a:m, eligible[0]) : null;

  body.innerHTML = `
    <div class="page-hdr"><div><div class="page-title">Agent Leaderboard</div>
      <div class="page-sub">Totals across the uploaded period. Click a column to sort.
      ${EXCLUDED_AGENTS.length ? ` <span class="tag-excluded">${escHtml(EXCLUDED_AGENTS.join(', '))} excluded from highlights — not tracked, per team decision</span>` : ''}
      </div></div></div>
    <div class="card mb20">
      <div class="card-lbl">Tickets Solved by Agent</div>
      <div class="chart-box"><canvas id="lbSolvedChart"></canvas></div>
    </div>
    <div class="card">
      <div class="card-lbl">Full Totals Table</div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr>
        ${LB_COLS.map(c=>`<th onclick="sortLB('${c.key}')">${c.label}${lbSort.col===c.key?`<span class="arrow">${lbSort.dir==='asc'?'&#9650;':'&#9660;'}</span>`:''}</th>`).join('')}
      </tr></thead><tbody>
        ${sorted.map(a=>{
          const excluded = EXCLUDED_AGENTS.includes(a.name);
          return `<tr class="${excluded?'excluded-row':''}">
            <td><div class="agent-cell"><span class="agent-dot" style="background:${colorFor(a.name)}"></span>${escHtml(a.name)}${excluded?'<span class="tag-excluded">excluded</span>':''}${(topSolved&&a.name===topSolved.name)?'<span class="tag-excluded" style="background:var(--yellow2);color:var(--yellow)">top solver</span>':''}</div></td>
            <td>${a.updates.toLocaleString()}</td><td>${a.comments.toLocaleString()}</td><td>${a.publicC.toLocaleString()}</td>
            <td>${a.internalC.toLocaleString()}</td><td>${a.ticketsCommented.toLocaleString()}</td>
            <td>${a.solved.toLocaleString()}</td><td>${a.created.toLocaleString()}</td>
          </tr>`;
        }).join('')}
      </tbody></table></div>
    </div>
  `;
  destroy('lbSolvedChart');
  const barSorted = [...STORE.agentTotals].sort((a,b)=>b.solved-a.solved);
  charts.lbSolvedChart = new Chart(document.getElementById('lbSolvedChart'), {
    type:'bar',
    data:{ labels:barSorted.map(a=>a.name), datasets:[{ data:barSorted.map(a=>a.solved), backgroundColor:barSorted.map(a=>EXCLUDED_AGENTS.includes(a.name)?'rgba(128,125,117,0.4)':colorFor(a.name)), borderRadius:6, maxBarThickness:34 }] },
    options:{ responsive:true, maintainAspectRatio:false, indexAxis:'y', plugins:{legend:{display:false}},
      scales:{ y:{grid:{display:false}, ticks:{color:getCssVar('--text'), font:{size:12}}}, x:{grid:{color:'rgba(129,125,117,0.15)'}, ticks:{color:getCssVar('--dim3')}, beginAtZero:true} } }
  });
}
function sortLB(col){
  if(lbSort.col===col) lbSort.dir = lbSort.dir==='asc'?'desc':'asc';
  else { lbSort.col = col; lbSort.dir = col==='name'?'asc':'desc'; }
  renderLeaderboard();
}

/* ── DAILY TREND ──────────────────────────────────────────── */
function renderTrend(){
  const body = document.getElementById('trendBody');
  if(!STORE.dailyComments.length && !STORE.dailyTickets.length){
    body.innerHTML = emptyStateHTML('No daily data yet', 'Upload the by-date exports (comment averages by date, tickets by date) to see trend lines.');
    return;
  }
  const range = (arr)=>arr.length ? `${fmtDate(arr[0].date)} – ${fmtDate(arr[arr.length-1].date)}` : '—';
  body.innerHTML = `
    <div class="page-hdr"><div><div class="page-title">Daily Trend</div>
      <div class="page-sub">Team-wide volume over time (no per-agent breakdown in this export).</div></div></div>
    ${STORE.dailyComments.length ? `<div class="card mb20">
      <div class="card-lbl">Comments per day &middot; ${range(STORE.dailyComments)}</div>
      <div class="chart-box"><canvas id="trendCommentsChart"></canvas></div>
    </div>` : ''}
    ${STORE.dailyTickets.length ? `<div class="card">
      <div class="card-lbl">Tickets commented / solved / created per day &middot; ${range(STORE.dailyTickets)}</div>
      <div class="chart-box"><canvas id="trendTicketsChart"></canvas></div>
    </div>` : ''}
  `;
  if(STORE.dailyComments.length){
    destroy('trendCommentsChart');
    charts.trendCommentsChart = new Chart(document.getElementById('trendCommentsChart'), {
      type:'line',
      data:{ labels:STORE.dailyComments.map(d=>fmtDate(d.date)),
        datasets:[{ label:'Comments', data:STORE.dailyComments.map(d=>d.comments), borderColor:'#FFD706', backgroundColor:'rgba(255,215,6,0.12)', fill:true, tension:0.3, pointRadius:0, borderWidth:2 }] },
      options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}},
        scales:{ x:{grid:{display:false}, ticks:{color:getCssVar('--dim3'), maxTicksLimit:10}}, y:{grid:{color:'rgba(129,125,117,0.15)'}, ticks:{color:getCssVar('--dim3')}, beginAtZero:true} } }
    });
  }
  if(STORE.dailyTickets.length){
    destroy('trendTicketsChart');
    charts.trendTicketsChart = new Chart(document.getElementById('trendTicketsChart'), {
      type:'line',
      data:{ labels:STORE.dailyTickets.map(d=>fmtDate(d.date)),
        datasets:[
          { label:'Commented', data:STORE.dailyTickets.map(d=>d.ticketsCommented), borderColor:'#008CFF', pointRadius:0, borderWidth:2, tension:0.3 },
          { label:'Solved', data:STORE.dailyTickets.map(d=>d.solved), borderColor:'#5DC32E', pointRadius:0, borderWidth:2, tension:0.3 },
          { label:'Created', data:STORE.dailyTickets.map(d=>d.created), borderColor:'#FF5126', pointRadius:0, borderWidth:2, tension:0.3 },
        ] },
      options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{position:'top', labels:{color:getCssVar('--dim'), boxWidth:10}}},
        scales:{ x:{grid:{display:false}, ticks:{color:getCssVar('--dim3'), maxTicksLimit:10}}, y:{grid:{color:'rgba(129,125,117,0.15)'}, ticks:{color:getCssVar('--dim3')}, beginAtZero:true} } }
    });
  }
}

/* ── DATA MANAGEMENT ─────────────────────────────────────── */
function exportBackup(){
  const blob = new Blob([JSON.stringify(STORE, null, 2)], {type:'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `team_trends_backup_${new Date().toISOString().slice(0,10)}.json`;
  a.click();
}
function importBackup(file){
  if(!file) return;
  const reader = new FileReader();
  reader.onload = (e)=>{
    try{
      const data = JSON.parse(e.target.result);
      STORE = Object.assign({agentTotals:[],dailyComments:[],dailyTickets:[],totals:{},uploadLog:[]}, data);
      saveStore(); updateDataStatusBadge(); renderUploadLog(); renderCurrentPage();
    }catch(err){ alert('Could not read backup file.'); }
  };
  reader.readAsText(file);
}
function resetAllData(){
  if(!confirm('Reset all Team Trends data in this browser? This cannot be undone — export a backup first if unsure.')) return;
  STORE = { agentTotals:[], dailyComments:[], dailyTickets:[], totals:{}, uploadLog:[] };
  saveStore(); updateDataStatusBadge(); renderUploadLog(); renderCurrentPage();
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
  loadStore();
  updateDataStatusBadge();
  renderUploadLog();
  applyTheme(document.documentElement.getAttribute('data-theme') || 'dark');
});
