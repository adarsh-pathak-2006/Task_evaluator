/* ══════════════════════════════════════════════
   Task Evaluation System — app.js  (Supabase)
   ══════════════════════════════════════════════ */

// ── SUPABASE INIT ──────────────────────────────
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// ── STATE ──────────────────────────────────────
let currentUser   = null;
let currentProfile= null;
let _tasks        = [];
let pendingUploadTaskId = null;
let _candSuggestions    = [];
let _hideSuggestionsTimeout = null;
let _realtimeChan  = null;

// ── DB ROW → APP OBJECT ────────────────────────
function rowToTask(r) {
  return {
    id: r.id, name: r.name, platform: r.platform,
    deadline: r.deadline, checklist: r.checklist || [],
    candidateId: r.candidate_id, candidateName: r.candidate_name,
    candidateGmail: r.candidate_gmail, managerId: r.manager_id,
    createdAt: r.created_at, taskStatus: r.task_status,
    submissionTime: r.submission_time, isLate: r.is_late,
    screenshotUrl: r.screenshot_url,
    candidateCheck: r.candidate_check, candidateNotes: r.candidate_notes,
    candidateDeduction: r.candidate_deduction,
    managerCheck: r.manager_check, managerNotes: r.manager_notes,
    managerDeduction: r.manager_deduction,
  };
}

// ── TOAST ──────────────────────────────────────
function toast(msg, type='info', dur=3500) {
  const c = document.getElementById('toast-container');
  const t = document.createElement('div');
  const icons = {success:'✅',error:'❌',info:'ℹ️'};
  t.className = `toast toast-${type}`;
  t.innerHTML = `<span>${icons[type]||'ℹ️'}</span><span>${msg}</span>`;
  c.appendChild(t);
  setTimeout(() => t.remove(), dur);
}

// ── AUTH TABS ──────────────────────────────────
function switchTab(tab) {
  document.getElementById('form-login').classList.toggle('hidden', tab !== 'login');
  document.getElementById('form-signup').classList.toggle('hidden', tab !== 'signup');
  document.getElementById('tab-login').classList.toggle('active', tab === 'login');
  document.getElementById('tab-signup').classList.toggle('active', tab === 'signup');
}

let selectedRole = 'manager';
function selectRole(r) {
  selectedRole = r;
  document.getElementById('role-manager').classList.toggle('selected', r === 'manager');
  document.getElementById('role-candidate').classList.toggle('selected', r === 'candidate');
}

// ── SIGNUP ─────────────────────────────────────
async function doSignup() {
  const name  = document.getElementById('s-name').value.trim();
  const email = document.getElementById('s-email').value.trim().toLowerCase();
  const pass  = document.getElementById('s-password').value;
  if (!name || !email || !pass) return toast('Please fill in all fields','error');
  if (pass.length < 6) return toast('Password must be at least 6 characters','error');
  const btn = document.getElementById('signup-btn');
  btn.disabled = true; btn.textContent = 'Creating…';
  const { data, error } = await sb.auth.signUp({ email, password: pass });
  if (error) { toast(error.message,'error'); btn.disabled=false; btn.textContent='Create Account'; return; }
  const uid = data.user.id;
  const { error: pe } = await sb.from('profiles').insert({ id: uid, name, email, role: selectedRole });
  if (pe) { toast(pe.message,'error'); btn.disabled=false; btn.textContent='Create Account'; return; }
  toast('Account created! Please sign in.','success');
  btn.disabled=false; btn.textContent='Create Account';
  switchTab('login');
  document.getElementById('l-email').value = email;
}

// ── LOGIN ──────────────────────────────────────
async function doLogin() {
  const email = document.getElementById('l-email').value.trim().toLowerCase();
  const pass  = document.getElementById('l-password').value;
  if (!email || !pass) return toast('Please enter email and password','error');
  const btn = document.getElementById('login-btn');
  btn.disabled = true; btn.textContent = 'Signing in…';
  const { data, error } = await sb.auth.signInWithPassword({ email, password: pass });
  if (error) { toast(error.message,'error'); btn.disabled=false; btn.textContent='Sign In'; return; }
  currentUser = data.user;
  await loadProfile();
  btn.disabled=false; btn.textContent='Sign In';
  loadApp();
}

// ── LOGOUT ─────────────────────────────────────
async function doLogout() {
  if (_realtimeChan) { sb.removeChannel(_realtimeChan); _realtimeChan = null; }
  await sb.auth.signOut();
  currentUser = null; currentProfile = null; _tasks = [];
  document.getElementById('app').classList.add('hidden');
  document.getElementById('auth-page').classList.remove('hidden');
  toast('Signed out','info');
}

// ── LOAD PROFILE ───────────────────────────────
async function loadProfile() {
  const { data } = await sb.from('profiles').select('*').eq('id', currentUser.id).single();
  currentProfile = data;
}

// ── LOAD APP ───────────────────────────────────
async function loadApp() {
  document.getElementById('auth-page').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  const initials = currentProfile.name.split(' ').map(w=>w[0]).join('').toUpperCase().slice(0,2);
  document.getElementById('user-avatar-top').textContent = initials;
  document.getElementById('user-name-top').textContent   = currentProfile.name;
  document.getElementById('role-label').textContent = currentProfile.role === 'manager' ? '👔 Manager' : '🧑‍💻 Candidate';
  await loadTasks();
  subscribeRealtime();
  if (currentProfile.role === 'manager') {
    document.getElementById('manager-dash').classList.remove('hidden');
    document.getElementById('candidate-dash').classList.add('hidden');
    await populateCandidateDropdown();
    renderManagerTable(); renderManagerStats();
  } else {
    document.getElementById('candidate-dash').classList.remove('hidden');
    document.getElementById('manager-dash').classList.add('hidden');
    renderCandidateTable(); renderCandidateStats();
  }
}

// ── LOAD TASKS ─────────────────────────────────
async function loadTasks() {
  const { data, error } = await sb.from('tasks').select('*');
  if (error) { toast('Error loading tasks: ' + error.message,'error'); return; }
  _tasks = (data || []).map(rowToTask);
}

// ── REALTIME ───────────────────────────────────
function subscribeRealtime() {
  if (_realtimeChan) sb.removeChannel(_realtimeChan);
  _realtimeChan = sb.channel('tasks-changes')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, async () => {
      await loadTasks();
      if (currentProfile.role === 'manager') { renderManagerTable(); renderManagerStats(); }
      else { renderCandidateTable(); renderCandidateStats(); }
    }).subscribe();
}

// ── CANDIDATE AUTOCOMPLETE ─────────────────────
async function populateCandidateDropdown() {
  const { data } = await sb.from('profiles').select('id,name,email').eq('role','candidate');
  _candSuggestions = data || [];
}

function showCandSuggestions() { filterCandSuggestions(); }
function hideCandSuggestions() {
  _hideSuggestionsTimeout = setTimeout(() =>
    document.getElementById('cand-suggestions').classList.add('hidden'), 180);
}
function filterCandSuggestions() {
  clearTimeout(_hideSuggestionsTimeout);
  const q = document.getElementById('t-cand-name').value.toLowerCase();
  const box = document.getElementById('cand-suggestions');
  const matches = q ? _candSuggestions.filter(c =>
    c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q)) : _candSuggestions;
  if (matches.length === 0) { box.classList.add('hidden'); return; }
  box.innerHTML = matches.map(c => `
    <div class="cand-suggestion-item" onmousedown="selectCandSuggestion('${c.id}','${esc(c.name)}','${c.email}')">
      <span class="cand-suggestion-name">${esc(c.name)}</span>
      <span class="cand-suggestion-email">${esc(c.email)}</span>
    </div>`).join('');
  box.classList.remove('hidden');
}
function selectCandSuggestion(id, name, email) {
  document.getElementById('t-candidate').value  = id;
  document.getElementById('t-cand-name').value  = name;
  document.getElementById('t-cand-gmail').value = email;
  document.getElementById('cand-suggestions').classList.add('hidden');
}

// ── CHECKLIST BUILDER ──────────────────────────
function addCLRow(val='') {
  const builder = document.getElementById('cl-builder');
  const row = document.createElement('div');
  row.className = 'cl-item-row';
  row.innerHTML = `<input class="form-control cl-input" placeholder="Checklist item…" value="${val}"/><button class="cl-remove" onclick="removeCLRow(this)">✕</button>`;
  builder.appendChild(row);
}
function removeCLRow(btn) {
  const builder = document.getElementById('cl-builder');
  if (builder.children.length > 1) btn.closest('.cl-item-row').remove();
  else toast('At least one checklist item required','error');
}
function getChecklist() {
  return [...document.querySelectorAll('.cl-input')].map(i=>i.value.trim()).filter(Boolean);
}
function clearTaskForm() {
  ['t-name','t-platform','t-deadline','t-candidate','t-cand-name','t-cand-gmail'].forEach(id=>document.getElementById(id).value='');
  document.getElementById('cand-suggestions').classList.add('hidden');
  document.getElementById('cl-builder').innerHTML = `<div class="cl-item-row"><input class="form-control cl-input" placeholder="Checklist item…"/><button class="cl-remove" onclick="removeCLRow(this)">✕</button></div>`;
}

// ── CREATE TASK ────────────────────────────────
async function createTask() {
  const name      = document.getElementById('t-name').value.trim();
  const platform  = document.getElementById('t-platform').value.trim();
  const deadline  = document.getElementById('t-deadline').value;
  const candName  = document.getElementById('t-cand-name').value.trim();
  const candGmail = document.getElementById('t-cand-gmail').value.trim().toLowerCase();
  const candId    = document.getElementById('t-candidate').value || null;
  const checklist = getChecklist();
  if (!name||!platform||!deadline) return toast('Fill in Task Name, Platform and Deadline','error');
  if (!candName) return toast('Enter a candidate name','error');
  if (!candGmail) return toast('Enter the candidate Gmail','error');
  if (!/^[^@]+@[^@]+\.[^@]+$/.test(candGmail)) return toast('Enter a valid email','error');
  if (!checklist.length) return toast('Add at least one checklist item','error');
  const btn = document.getElementById('create-task-btn');
  btn.disabled = true;
  const taskNum = _tasks.filter(t=>t.managerId===currentUser.id).length + 1;
  const taskId  = 'TASK-' + String(taskNum).padStart(3,'0');
  const { error } = await sb.from('tasks').insert({
    id: taskId, name, platform,
    deadline: new Date(deadline).toISOString(),
    checklist, candidate_id: candId,
    candidate_name: candName, candidate_gmail: candGmail,
    manager_id: currentUser.id, task_status: 'Pending',
  });
  btn.disabled = false;
  if (error) return toast('Error creating task: ' + error.message,'error');
  clearTaskForm();
  toast(`Task ${taskId} created and assigned to ${candName}!`,'success');
}

// ── SCREENSHOT UPLOAD ──────────────────────────
function triggerUpload(taskId) {
  pendingUploadTaskId = taskId;
  const fi = document.getElementById('global-file-input');
  fi.value = ''; fi.click();
}

async function handleScreenshotUpload(event) {
  const file = event.target.files[0];
  if (!file || !pendingUploadTaskId) return;
  if (!file.type.match('image.*')) return toast('Please upload an image file.','error');
  const task = _tasks.find(t=>t.id===pendingUploadTaskId);
  if (!task) return;
  toast('Uploading screenshot…','info');
  const ext  = file.name.split('.').pop();
  const path = `${pendingUploadTaskId}/${Date.now()}.${ext}`;
  const { error: upErr } = await sb.storage.from('screenshots').upload(path, file, { upsert: true });
  if (upErr) return toast('Upload failed: ' + upErr.message,'error');
  const { data: urlData } = sb.storage.from('screenshots').getPublicUrl(path);
  const url = urlData.publicUrl;
  const now = new Date().toISOString();
  const subTime = task.submissionTime || now;
  const isLate  = new Date(subTime) > new Date(task.deadline);
  const { error } = await sb.from('tasks').update({
    screenshot_url: url,
    submission_time: subTime,
    is_late: isLate,
  }).eq('id', pendingUploadTaskId);
  if (error) return toast('Error saving screenshot URL','error');
  toast('Screenshot uploaded!','success');
}

function openScreenshotViewer(taskId) {
  const task = _tasks.find(t=>t.id===taskId);
  if (!task||!task.screenshotUrl) return;
  document.getElementById('viewer-img').src = task.screenshotUrl;
  document.getElementById('screenshot-viewer').classList.remove('hidden');
}
function closeScreenshotViewer() {
  document.getElementById('screenshot-viewer').classList.add('hidden');
  document.getElementById('viewer-img').src='';
}

// ── MANAGER TABLE ──────────────────────────────
function renderManagerTable() {
  const tasks = _tasks.filter(t=>t.managerId===currentUser.id);
  const q = (document.getElementById('mgr-search')?.value||'').toLowerCase();
  const filtered = q ? tasks.filter(t=>
    t.name.toLowerCase().includes(q)||(t.candidateName||'').toLowerCase().includes(q)||
    (t.candidateGmail||'').toLowerCase().includes(q)||t.platform.toLowerCase().includes(q)||t.id.toLowerCase().includes(q)
  ) : tasks;
  const tbody = document.getElementById('mgr-tbody');
  if (!filtered.length) {
    tbody.innerHTML=`<tr><td colspan="13"><div class="empty-state"><div class="icon">📭</div><p>${q?'No tasks match your search.':'No tasks yet. Create your first task above!'}</p></div></td></tr>`;
    return;
  }
  tbody.innerHTML = filtered.map(t=>{
    const thumb = t.screenshotUrl
      ? `<img src="${t.screenshotUrl}" style="width:52px;height:40px;object-fit:cover;border-radius:6px;border:1px solid var(--border);cursor:pointer;transition:transform .15s" onclick="openScreenshotViewer('${t.id}')" onmouseover="this.style.transform='scale(1.08)'" onmouseout="this.style.transform='scale(1)'" title="Click to view"/>`
      : `<span class="muted">No file</span>`;
    return `<tr>
      <td><span class="badge badge-primary">${t.id}</span></td>
      <td style="font-weight:600">${esc(t.name)}</td>
      <td>${esc(t.platform)}</td>
      <td>${renderChecklistCell(t,'pending')}</td>
      <td>${fmtDeadline(t.deadline)}</td>
      <td><div style="font-weight:600;font-size:.84rem">${esc(t.candidateName)}</div>${t.candidateGmail?`<div style="font-size:.72rem;color:var(--text3);margin-top:.1rem">📧 ${esc(t.candidateGmail)}</div>`:''}</td>
      <td style="text-align:center">${thumb}</td>
      <td>${t.submissionTime?fmtDate(t.submissionTime):'<span class="muted">—</span>'}</td>
      <td>${lateBadge(t.isLate)}</td>
      <td>${renderCandidateSelfEvalCell(t)}</td>
      <td>${renderManagerEvalCell(t)}</td>
      <td>${statusBadge(t.taskStatus)}</td>
      <td><div style="display:flex;gap:.35rem;flex-wrap:wrap">
        <button class="btn btn-sm" style="background:var(--primary-light);color:var(--primary);border:none" onclick="openManagerEvalModal('${t.id}')">✏️ Evaluate</button>
        <button class="btn btn-sm" style="background:var(--danger-light);color:var(--danger);border:none" onclick="deleteTask('${t.id}')">🗑️</button>
      </div></td>
    </tr>`;
  }).join('');
}

// ── CANDIDATE TABLE ────────────────────────────
function renderCandidateTable() {
  const tasks = _tasks.filter(t=>
    t.candidateId===currentUser.id||(t.candidateGmail&&t.candidateGmail===currentProfile.email));
  const tbody = document.getElementById('cand-tbody');
  if (!tasks.length) {
    tbody.innerHTML=`<tr><td colspan="12"><div class="empty-state"><div class="icon">📭</div><p>No tasks assigned to you yet.</p></div></td></tr>`;
    return;
  }
  tbody.innerHTML = tasks.map(t=>{
    const uploadCell = t.screenshotUrl
      ? `<div style="display:flex;flex-direction:column;align-items:flex-start;gap:.3rem">
           <img src="${t.screenshotUrl}" style="width:52px;height:40px;object-fit:cover;border-radius:6px;border:1px solid var(--border);cursor:pointer;transition:transform .15s" onclick="openScreenshotViewer('${t.id}')" onmouseover="this.style.transform='scale(1.08)'" onmouseout="this.style.transform='scale(1)'"/>
           <div style="display:flex;gap:.25rem;flex-wrap:wrap">
             <button class="btn btn-sm" style="background:var(--accent-light);color:var(--accent);border:none;font-size:.7rem" onclick="openScreenshotViewer('${t.id}')">🔍 View</button>
             <button class="btn btn-sm" style="background:var(--surface2);color:var(--text2);border:1px solid var(--border);font-size:.7rem" onclick="triggerUpload('${t.id}')">🔄 Replace</button>
           </div></div>`
      : `<button class="btn btn-sm btn-accent" onclick="triggerUpload('${t.id}')">📤 Upload Screenshot</button>`;
    return `<tr>
      <td><span class="badge badge-primary">${t.id}</span></td>
      <td style="font-weight:600">${esc(t.name)}</td>
      <td>${esc(t.platform)}</td>
      <td>${renderChecklistCell(t,'candidate')}</td>
      <td>${fmtDeadline(t.deadline)}</td>
      <td>${uploadCell}</td>
      <td>${t.submissionTime?fmtDate(t.submissionTime):'<span class="muted">—</span>'}</td>
      <td>${lateBadge(t.isLate)}</td>
      <td>${renderCandidateSelfEvalCell(t)}</td>
      <td>${renderManagerEvalCellForCandidate(t)}</td>
      <td>${statusBadge(t.taskStatus)}</td>
      <td><button class="btn btn-sm btn-accent" onclick="openCandidateEvalModal('${t.id}')" ${t.candidateCheck?'style="opacity:.8"':''}>
        ${t.candidateCheck?'✎ Edit Self-Check':'✅ Submit Self-Check'}</button></td>
    </tr>`;
  }).join('');
}

// ── RENDER HELPERS ─────────────────────────────
function renderChecklistCell(t, context) {
  const statusData = context==='candidate'?t.candidateCheck:(t.candidateCheck||null);
  if (statusData) {
    return statusData.map(cs=>{
      const cls=cs.status==='Completed'?'check-done':cs.status==='Incorrect'?'check-wrong':'check-miss';
      const icon=cs.status==='Completed'?'✓':cs.status==='Incorrect'?'✗':'○';
      return `<div class="checklist-item"><span class="check-dot ${cls}"></span><span>${esc(cs.item)}</span><small style="color:var(--text3)">${icon}</small></div>`;
    }).join('');
  }
  return t.checklist.map(item=>`<div class="checklist-item"><span class="check-dot check-pend"></span><span>${esc(item)}</span></div>`).join('');
}

function renderCandidateSelfEvalCell(t) {
  if (!t.candidateCheck) return '<span class="muted">Not submitted</span>';
  const done=t.candidateCheck.filter(c=>c.status==='Completed').length;
  const total=t.candidateCheck.length;
  const deductBadge=t.candidateDeduction!==null?`<span class="badge ${t.candidateDeduction===0?'badge-success':'badge-danger'}">${t.candidateDeduction} pts deducted</span>`:'';
  return `<div style="font-size:.78rem"><div style="font-weight:600;margin-bottom:.25rem">🧑‍💻 Self-Check</div><div style="color:var(--success)">${done}/${total} items completed</div>${deductBadge}${t.candidateNotes?`<div style="color:var(--text2);margin-top:.2rem;font-style:italic">"${esc(t.candidateNotes)}"</div>`:''}</div>`;
}

function renderManagerEvalCell(t) {
  if (!t.managerCheck) return '<span class="muted">Not evaluated</span>';
  const done=t.managerCheck.filter(c=>c.status==='Completed').length;
  const total=t.managerCheck.length;
  const deductBadge=t.managerDeduction!==null?`<span class="badge ${t.managerDeduction===0?'badge-success':'badge-danger'}">${t.managerDeduction} pts deducted</span>`:'';
  return `<div style="font-size:.78rem"><div style="font-weight:600;margin-bottom:.25rem">👔 Manager Check</div><div style="color:var(--success)">${done}/${total} items OK</div>${deductBadge}${t.managerNotes?`<div style="color:var(--text2);margin-top:.2rem;font-style:italic">"${esc(t.managerNotes)}"</div>`:''}</div>`;
}

function renderManagerEvalCellForCandidate(t) {
  if (!t.managerCheck) return '<span class="muted" style="font-size:.78rem">Awaiting manager review</span>';
  const done=t.managerCheck.filter(c=>c.status==='Completed').length;
  const total=t.managerCheck.length;
  const deductBadge=t.managerDeduction!==null?`<span class="badge ${t.managerDeduction===0?'badge-success':'badge-danger'}">${t.managerDeduction} pts deducted</span>`:'';
  return `<div style="font-size:.78rem"><div style="font-weight:600;margin-bottom:.25rem">👔 Manager Review</div><div>${t.managerCheck.map(cs=>{
    const cls=cs.status==='Completed'?'check-done':cs.status==='Incorrect'?'check-wrong':'check-miss';
    const icon=cs.status==='Completed'?'✓':cs.status==='Incorrect'?'✗':'○';
    return `<div class="checklist-item"><span class="check-dot ${cls}"></span><span>${esc(cs.item)}</span><small>${icon}</small></div>`;
  }).join('')}</div>${deductBadge}${t.managerNotes?`<div style="color:var(--text2);margin-top:.25rem;font-style:italic">"${esc(t.managerNotes)}"</div>`:''}</div>`;
}

function lateBadge(isLate) {
  if (isLate===null||isLate===undefined) return '<span class="muted">—</span>';
  return isLate?'<span class="badge badge-danger">⏰ Yes</span>':'<span class="badge badge-success">✓ No</span>';
}

function statusBadge(s) {
  const map={Pending:'badge-muted',Completed:'badge-success',Incomplete:'badge-danger',Late:'badge-warn',Invalid:'badge-danger',Submitted:'badge-primary'};
  return `<span class="badge ${map[s]||'badge-muted'}">${s}</span>`;
}

function renderManagerStats() {
  const tasks=_tasks.filter(t=>t.managerId===currentUser.id);
  const evaluated=tasks.filter(t=>t.managerCheck).length;
  const submitted=tasks.filter(t=>t.candidateCheck).length;
  const late=tasks.filter(t=>t.isLate).length;
  const pend=tasks.filter(t=>t.taskStatus==='Pending').length;
  document.getElementById('mgr-stats').innerHTML=`${statCard(tasks.length,'Total Tasks','📋')}${statCard(pend,'Pending','⏳')}${statCard(submitted,'Candidate Submitted','🧑‍💻')}${statCard(evaluated,'Manager Evaluated','✅')}${statCard(late,'Late Submissions','⏰')}`;
}

function renderCandidateStats() {
  const tasks=_tasks.filter(t=>t.candidateId===currentUser.id||(t.candidateGmail&&t.candidateGmail===currentProfile.email));
  const submitted=tasks.filter(t=>t.candidateCheck).length;
  const reviewed=tasks.filter(t=>t.managerCheck).length;
  const late=tasks.filter(t=>t.isLate).length;
  document.getElementById('cand-stats').innerHTML=`${statCard(tasks.length,'Assigned Tasks','📋')}${statCard(tasks.length-submitted,'Pending Self-Check','⏳')}${statCard(submitted,'Self-Checked','✅')}${statCard(reviewed,'Manager Reviewed','👔')}${statCard(late,'Late','⏰')}`;
}

function statCard(n,label,icon){
  return `<div class="stat-card anim"><div class="stat-n">${n}</div><div class="stat-label">${icon} ${label}</div></div>`;
}

// ── CANDIDATE SELF-EVAL MODAL ──────────────────
function openCandidateEvalModal(taskId) {
  const task=_tasks.find(t=>t.id===taskId);
  if (!task) return;
  const existing=task.candidateCheck||task.checklist.map(item=>({item,status:'Completed'}));
  document.getElementById('ceval-task-id').value=taskId;
  document.getElementById('ceval-notes').value=task.candidateNotes||'';
  document.getElementById('ceval-deduction').value=task.candidateDeduction!==null?task.candidateDeduction:0;
  document.getElementById('ceval-checklist').innerHTML=existing.map((cs,i)=>`
    <div class="eval-check-row">
      <span class="eval-item-label">${esc(cs.item)}</span>
      <div class="eval-status-btns">
        <button type="button" class="eval-status-btn ${cs.status==='Completed'?'active-ok':''}" onclick="setCEvalStatus(${i},'Completed')">✓ Completed</button>
        <button type="button" class="eval-status-btn ${cs.status==='Incorrect'?'active-warn':''}" onclick="setCEvalStatus(${i},'Incorrect')">✗ Incorrect</button>
        <button type="button" class="eval-status-btn ${cs.status==='Missing'?'active-err':''}" onclick="setCEvalStatus(${i},'Missing')">○ Missing</button>
      </div>
    </div>`).join('');
  window._cevalData=existing.map(cs=>({...cs}));
  document.getElementById('ceval-modal').classList.remove('hidden');
}

function setCEvalStatus(idx,status) {
  window._cevalData[idx].status=status;
  document.querySelectorAll('#ceval-checklist .eval-check-row').forEach((row,i)=>{
    const btns=row.querySelectorAll('.eval-status-btn');
    btns[0].className=`eval-status-btn ${window._cevalData[i].status==='Completed'?'active-ok':''}`;
    btns[1].className=`eval-status-btn ${window._cevalData[i].status==='Incorrect'?'active-warn':''}`;
    btns[2].className=`eval-status-btn ${window._cevalData[i].status==='Missing'?'active-err':''}`;
  });
}

async function saveCandidateEval() {
  const taskId=document.getElementById('ceval-task-id').value;
  const notes=document.getElementById('ceval-notes').value.trim();
  const deduction=parseInt(document.getElementById('ceval-deduction').value)||0;
  const task=_tasks.find(t=>t.id===taskId);
  if (!task) return;
  const now=new Date().toISOString();
  const subTime=task.submissionTime||now;
  const isLate=new Date(subTime)>new Date(task.deadline);
  const newStatus=task.taskStatus==='Pending'?'Submitted':task.taskStatus;
  const btn=document.getElementById('ceval-save-btn');
  btn.disabled=true;
  const {error}=await sb.from('tasks').update({
    candidate_check:window._cevalData,
    candidate_notes:notes,
    candidate_deduction:deduction,
    submission_time:subTime,
    is_late:isLate,
    task_status:newStatus,
  }).eq('id',taskId);
  btn.disabled=false;
  if (error) return toast('Error saving: '+error.message,'error');
  closeCandidateEvalModal();
  toast('Self-evaluation submitted! Manager can now review it.','success');
}

function closeCandidateEvalModal() {
  document.getElementById('ceval-modal').classList.add('hidden');
  window._cevalData=null;
}

// ── MANAGER EVAL MODAL ─────────────────────────
function openManagerEvalModal(taskId) {
  const task=_tasks.find(t=>t.id===taskId);
  if (!task) return;
  const existing=task.managerCheck||(task.candidateCheck?task.candidateCheck.map(c=>({...c})):task.checklist.map(item=>({item,status:'Completed'})));
  document.getElementById('meval-task-id').value=taskId;
  document.getElementById('meval-task-name').textContent=task.name+' — '+task.candidateName;
  document.getElementById('meval-notes').value=task.managerNotes||'';
  document.getElementById('meval-deduction').value=task.managerDeduction!==null?task.managerDeduction:0;
  const candSummaryEl=document.getElementById('meval-cand-summary');
  if (task.candidateCheck) {
    candSummaryEl.innerHTML=`<div class="info-box"><div style="font-weight:700;margin-bottom:.5rem">🧑‍💻 Candidate Self-Evaluation</div>
      ${task.candidateCheck.map(cs=>{const cls=cs.status==='Completed'?'check-done':cs.status==='Incorrect'?'check-wrong':'check-miss';return `<div class="checklist-item"><span class="check-dot ${cls}"></span><span>${esc(cs.item)}</span><small style="color:var(--text3)">${cs.status}</small></div>`;}).join('')}
      ${task.candidateDeduction!==null?`<div style="margin-top:.4rem"><span class="badge ${task.candidateDeduction===0?'badge-success':'badge-danger'}">${task.candidateDeduction} pts self-deducted</span></div>`:''}
      ${task.candidateNotes?`<div style="color:var(--text2);font-style:italic;margin-top:.35rem">"${esc(task.candidateNotes)}"</div>`:''}</div>`;
  } else {
    candSummaryEl.innerHTML=`<div class="info-box" style="color:var(--text3)">Candidate has not submitted a self-evaluation yet.</div>`;
  }
  document.getElementById('meval-checklist').innerHTML=existing.map((cs,i)=>`
    <div class="eval-check-row">
      <span class="eval-item-label">${esc(cs.item)}</span>
      <div class="eval-status-btns">
        <button type="button" class="eval-status-btn ${cs.status==='Completed'?'active-ok':''}" onclick="setMEvalStatus(${i},'Completed')">✓ Completed</button>
        <button type="button" class="eval-status-btn ${cs.status==='Incorrect'?'active-warn':''}" onclick="setMEvalStatus(${i},'Incorrect')">✗ Incorrect</button>
        <button type="button" class="eval-status-btn ${cs.status==='Missing'?'active-err':''}" onclick="setMEvalStatus(${i},'Missing')">○ Missing</button>
      </div>
    </div>`).join('');
  window._mevalData=existing.map(cs=>({...cs}));
  document.getElementById('meval-modal').classList.remove('hidden');
}

function setMEvalStatus(idx,status) {
  window._mevalData[idx].status=status;
  document.querySelectorAll('#meval-checklist .eval-check-row').forEach((row,i)=>{
    const btns=row.querySelectorAll('.eval-status-btn');
    btns[0].className=`eval-status-btn ${window._mevalData[i].status==='Completed'?'active-ok':''}`;
    btns[1].className=`eval-status-btn ${window._mevalData[i].status==='Incorrect'?'active-warn':''}`;
    btns[2].className=`eval-status-btn ${window._mevalData[i].status==='Missing'?'active-err':''}`;
  });
}

async function saveManagerEval() {
  const taskId=document.getElementById('meval-task-id').value;
  const notes=document.getElementById('meval-notes').value.trim();
  const deduction=parseInt(document.getElementById('meval-deduction').value)||0;
  const task=_tasks.find(t=>t.id===taskId);
  if (!task) return;
  const allOk=window._mevalData.every(c=>c.status==='Completed');
  let taskStatus='Incomplete';
  if (allOk&&deduction===0&&!task.isLate) taskStatus='Completed';
  else if (allOk&&task.isLate) taskStatus='Late';
  const btn=document.getElementById('meval-save-btn');
  btn.disabled=true;
  const {error}=await sb.from('tasks').update({
    manager_check:window._mevalData,
    manager_notes:notes,
    manager_deduction:deduction,
    task_status:taskStatus,
  }).eq('id',taskId);
  btn.disabled=false;
  if (error) return toast('Error saving: '+error.message,'error');
  closeManagerEvalModal();
  toast(`Evaluation saved for ${task.candidateName}!`,'success');
}

function closeManagerEvalModal() {
  document.getElementById('meval-modal').classList.add('hidden');
  window._mevalData=null;
}

// ── DELETE TASK ────────────────────────────────
async function deleteTask(taskId) {
  if (!confirm(`Delete task ${taskId}?`)) return;
  const {error}=await sb.from('tasks').delete().eq('id',taskId);
  if (error) return toast('Error deleting task','error');
  toast(`Task ${taskId} deleted`,'info');
}

// ── UTILS ──────────────────────────────────────
function uid(){return Math.random().toString(36).slice(2,10)+Date.now().toString(36);}
function esc(s){if(!s)return '';return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function fmtDate(iso){if(!iso)return '—';const d=new Date(iso);return d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})+' '+d.toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'});}
function fmtDeadline(iso){if(!iso)return '—';const d=new Date(iso);const now=new Date();const diff=d-now;const base=fmtDate(iso);if(diff<0)return `<span style="color:var(--danger);font-size:.78rem">${base}<br><small>⏰ Passed</small></span>`;if(diff<3600000)return `<span style="color:var(--warn);font-size:.78rem">${base}<br><small>⚡ &lt;1hr left</small></span>`;return `<span style="font-size:.78rem">${base}</span>`;}

// ── INIT ───────────────────────────────────────
(async function init() {
  const {data:{session}} = await sb.auth.getSession();
  if (session) {
    currentUser = session.user;
    await loadProfile();
    if (currentProfile) loadApp();
  }
  sb.auth.onAuthStateChange(async (event, session) => {
    if (event==='SIGNED_OUT') {
      currentUser=null; currentProfile=null; _tasks=[];
    }
  });
})();