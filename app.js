// Full team roster across all four tools (kept here once, shell-side only —
// each underlying tool still keeps its own separate roster/alias logic).
const ROSTER = [
  { key:'lucy', name:'Lucy Padilla', tier:'T1' },
  { key:'sebastian', name:'Sebastian Sanchez', tier:'T1' },
  { key:'jonathan', name:'Jonathan Rondon', tier:'T1' },
  { key:'mariana', name:'Mariana De Sousa', tier:'T1' },
  { key:'santiago', name:'Santiago Yepes', tier:'T1' },
  { key:'obed', name:'Obed Tejada', tier:'T1' },
  { key:'andres', name:'Andres Mejia', tier:'T1' },
  { key:'mary', name:'Mary Hernandez', tier:'T2' },
  { key:'laura', name:'Laura Posada', tier:'T2' },
  { key:'german', name:'Germán', tier:'Status only' },
  { key:'esteban', name:'Esteban', tier:'Status only' },
  { key:'jessica', name:'Jessica', tier:'Status only' },
  { key:'aaron', name:'Aaron', tier:'Status only' },
  { key:'dante', name:'Dante', tier:'Status only' },
];

const TOOLS = [
  { id:'tool-metrics', label:'Team Metrics Dashboard', ico:'\u2696', note:'FRT, CSAT, TTR, SLA, reopens' },
  { id:'tool-activity', label:'Agent Activity Analyzer', ico:'\u{1F4C8}', note:'Comment & solve volume, timing patterns' },
  { id:'tool-status', label:'Status Timeline Dashboard', ico:'\u23F1', note:'Online / Away / Offline presence' },
  { id:'tool-oneonone', label:'1:1 Meeting Template', ico:'\u{1F4DD}', note:'Coaching notes, MBTI-informed' },
];

let curPage = 'home';

// ── THEME ───────────────────────────────────────
const SUITE_THEME_KEY = 'support_team_suite_theme';
(function initThemeEarly(){
  let theme = 'dark';
  try{ theme = localStorage.getItem(SUITE_THEME_KEY) || 'dark'; }catch(e){}
  document.documentElement.setAttribute('data-theme', theme);
})();
function applySuiteTheme(theme, broadcast){
  document.documentElement.setAttribute('data-theme', theme);
  const lbl = document.getElementById('themeLabel');
  if(lbl) lbl.textContent = theme==='light' ? 'Light mode' : 'Dark mode';
  if(broadcast){
    // Tell every tool iframe to match, whether it's already loaded or
    // loads later — each of the four tools listens for this message and
    // keeps its own copy in its own localStorage too, so opening a tool
    // standalone (outside the shell) still remembers the last theme used.
    document.querySelectorAll('.tool-frame').forEach(f=>{
      try{ f.contentWindow && f.contentWindow.postMessage({type:'suite-theme', theme}, '*'); }catch(e){}
    });
  }
}
function toggleSuiteTheme(){
  const next = document.documentElement.getAttribute('data-theme')==='light' ? 'dark' : 'light';
  try{ localStorage.setItem(SUITE_THEME_KEY, next); }catch(e){}
  applySuiteTheme(next, true);
}

function goPage(name){
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.querySelectorAll('.sb-item').forEach(b=>b.classList.remove('active'));
  const pageEl = document.getElementById('page-' + name);
  if(pageEl) pageEl.classList.add('active');
  const navEl = document.querySelector(`.sb-item[data-page="${name}"]`);
  if(navEl) navEl.classList.add('active');
  curPage = name;

  if(name.startsWith('tool-')) lazyLoadFrame(name);
  if(name === 'individual') renderAgentLinks();
}

// Open a tool page directly (used by lens-link buttons on Group/Stakeholder pages)
function openTool(toolId){ goPage(toolId); }

function lazyLoadFrame(toolId){
  const frame = document.getElementById('frame-' + toolId);
  if(frame && !frame.src && frame.dataset.src){
    frame.addEventListener('load', ()=>{
      const theme = document.documentElement.getAttribute('data-theme') || 'dark';
      try{ frame.contentWindow.postMessage({type:'suite-theme', theme}, '*'); }catch(e){}
    });
    frame.src = frame.dataset.src;
  }
}

function populateAgentSelect(){
  const sel = document.getElementById('agentSelect');
  sel.innerHTML = ROSTER.map(a=>`<option value="${a.key}">${a.name}</option>`).join('');
}

function renderAgentLinks(){
  const sel = document.getElementById('agentSelect');
  const agent = ROSTER.find(a=>a.key === sel.value) || ROSTER[0];
  const wrap = document.getElementById('individualLinks');
  wrap.innerHTML = TOOLS.map(t => `
    <a class="lens-link" href="#" onclick="openTool('${t.id}');return false;">
      <span class="ll-ico">${t.ico}</span>
      <span class="ll-body"><b>${t.label} — ${agent.name}</b><span>${t.note} · open the Individual tab and select ${agent.name}</span></span>
    </a>
  `).join('');
}

// INIT
populateAgentSelect();
renderAgentLinks();
applySuiteTheme(document.documentElement.getAttribute('data-theme') || 'dark', false);
