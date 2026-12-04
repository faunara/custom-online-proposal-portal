const $ = id => document.getElementById(id);
const money = n => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(n) || 0);
let proposals = [], editingId = null, activeShareToken = null;

function toast(msg) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3200);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function escapeHtml(v) {
  return String(v || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function dateLabel(v) {
  return new Date(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
function statusClass(s) {
  return s === 'Approved' ? 'approved' : s === 'Draft' ? 'draft' : s === 'In review' ? 'review' : 'sent';
}

/* ================= LANDING PAGE INTERACTIONS ================= */
function dismissSplash() {
  const splash = $('vajraSplash');
  const landing = $('vajraLanding');
  if (landing) landing.hidden = false;
  window.scrollTo(0, 0);
  if (!splash || splash.hidden) return;
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) {
    splash.hidden = true;
    return;
  }
  splash.classList.add('is-leaving');
  setTimeout(() => {
    splash.hidden = true;
    splash.classList.remove('is-leaving');
  }, 220);
}

if ($('splashGetSecured')) {
  $('splashGetSecured').addEventListener('click', () => enterWorkspace('dashboard'));
}

function enterWorkspace(page = 'dashboard') {
  const splash = $('vajraSplash');
  const landing = $('vajraLanding');
  const workspace = $('vajraWorkspace');
  if (splash) splash.hidden = true;
  if (landing) landing.hidden = true;
  if (workspace) workspace.hidden = false;
  syncPreview();
  loadAdmin();
  go(page);
}

function exitWorkspace() {
  const landing = $('vajraLanding');
  const workspace = $('vajraWorkspace');
  if (workspace) workspace.hidden = true;
  if (landing) landing.hidden = false;
  window.scrollTo(0, 0);
}

const mobileToggle = $('mobileNavToggle');
const mobileDrawer = $('mobileDrawer');
if (mobileToggle && mobileDrawer) {
  mobileToggle.addEventListener('click', () => {
    const open = mobileDrawer.classList.toggle('open');
    mobileToggle.setAttribute('aria-expanded', String(open));
  });
  mobileDrawer.querySelectorAll('a').forEach(link => {
    link.addEventListener('click', () => {
      mobileDrawer.classList.remove('open');
      mobileToggle.setAttribute('aria-expanded', 'false');
    });
  });
}

const landingNavLinks = Array.from(document.querySelectorAll('.landing-nav a'));
if (landingNavLinks.length) {
  const sectionIds = ['home', 'services', 'about', 'contact'];
  const updateActiveNav = () => {
    const scrollPos = window.scrollY + 120;
    let current = 'home';
    for (const id of sectionIds) {
      const el = $(id);
      if (el && el.offsetTop <= scrollPos) current = id;
    }
    landingNavLinks.forEach(a => {
      a.classList.toggle('active', a.getAttribute('href') === '#' + current);
    });
  };
  window.addEventListener('scroll', updateActiveNav, { passive: true });
}

document.querySelectorAll('[data-scope-service]').forEach(btn => {
  btn.addEventListener('click', () => {
    const svc = btn.getAttribute('data-scope-service');
    const select = $('cService');
    if (select && svc) select.value = svc;
    const contact = $('contact');
    if (contact) contact.scrollIntoView({ behavior: 'smooth' });
    setTimeout(() => $('cName') && $('cName').focus({ preventScroll: true }), 350);
  });
});

if ($('getSecuredBtn')) {
  $('getSecuredBtn').addEventListener('click', e => {
    e.preventDefault();
    const contact = $('contact');
    if (contact) contact.scrollIntoView({ behavior: 'smooth' });
    setTimeout(() => $('cName') && $('cName').focus({ preventScroll: true }), 350);
  });
}

if ($('openWorkspaceBtn')) $('openWorkspaceBtn').addEventListener('click', () => enterWorkspace('dashboard'));
if ($('footerPortalBtn')) $('footerPortalBtn').addEventListener('click', () => enterWorkspace('dashboard'));
if ($('backToLandingBtn')) $('backToLandingBtn').addEventListener('click', exitWorkspace);
if ($('viewInPortalBtn')) $('viewInPortalBtn').addEventListener('click', () => enterWorkspace('proposals'));

const contactForm = $('contactForm');
const contactError = $('contactError');
const contactSuccess = $('contactSuccess');
if (contactForm) {
  contactForm.addEventListener('submit', async e => {
    e.preventDefault();
    if (contactError) {
      contactError.textContent = '';
      contactError.classList.remove('show');
    }
    const name = ($('cName').value || '').trim();
    const email = ($('cEmail').value || '').trim();
    const company = ($('cCompany').value || '').trim();
    const service = ($('cService').value || 'VAPT').trim();
    const notes = ($('cNotes').value || '').trim();

    if (!name) {
      contactError.textContent = 'Please enter your full name.';
      contactError.classList.add('show');
      $('cName').focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      contactError.textContent = 'Please enter a valid work email address.';
      contactError.classList.add('show');
      $('cEmail').focus();
      return;
    }
    if (!company) {
      contactError.textContent = 'Please enter your company or organization name.';
      contactError.classList.add('show');
      $('cCompany').focus();
      return;
    }

    const submitBtn = contactForm.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    const overviewText = [
      'Inquiry from ' + name + ' (' + email + ')',
      'Requested service: ' + service,
      notes ? 'Objectives: ' + notes : ''
    ].filter(Boolean).join('\n');

    try {
      await api('/api/proposals', {
        method: 'POST',
        body: JSON.stringify({
          title: service + ' Engagement — ' + company,
          client_name: company,
          client_email: email,
          overview: overviewText,
          amount: 0,
          currency: 'INR',
          status: 'Draft',
          timeline: 'To be scoped',
          valid_until: defaultExpiry(),
          deliverables: [service + ' scoping & discovery', 'Assessment & deliverable roadmap']
        })
      });
      $('contactSuccessText').textContent = 'Thank you, ' + name + '. Your ' + service + ' inquiry for ' + company + ' has been logged and a draft scope is ready in the Proposal Portal.';
    } catch {
      $('contactSuccessText').textContent = 'Thank you, ' + name + '. Your ' + service + ' consultation request for ' + company + ' has been received.';
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }

    contactForm.hidden = true;
    contactSuccess.classList.add('show');
  });
}

if ($('resetContactBtn') && contactForm && contactSuccess) {
  $('resetContactBtn').addEventListener('click', () => {
    contactForm.reset();
    contactForm.hidden = false;
    contactSuccess.classList.remove('show');
  });
}

/* ================= PROPOSAL PORTAL LOGIC ================= */
function renderRows(target, query = '', status = '') {
  const rows = proposals.filter(p => (p.title + ' ' + p.client_name).toLowerCase().includes(query.toLowerCase()) && (!status || p.status === status));
  $(target).innerHTML = rows.length
    ? rows.map(p => '<tr><td><strong>' + escapeHtml(p.title) + '</strong><small>PR-' + String(p.id).padStart(4, '0') + '</small></td><td>' + escapeHtml(p.client_name) + '</td><td><strong>' + money(p.amount) + '</strong></td><td>' + dateLabel(p.updated_at) + '</td><td><span class="status ' + statusClass(p.status) + '">' + p.status + '</span></td><td><button class="row-actions" title="Open proposal" onclick="openProposal(' + p.id + ')">···</button></td></tr>').join('')
    : '<tr><td colspan="6" class="empty">No proposals yet. Create your first proposal to get started.</td></tr>';
}

function refreshDashboard() {
  renderRows('proposalRows', $('search').value, $('statusFilter').value);
  renderRows('proposalRows2', $('search2').value);
  $('totalCount').textContent = proposals.length;
  $('pendingCount').textContent = proposals.filter(p => p.status === 'Sent' || p.status === 'In review').length;
  const approved = proposals.filter(p => p.status === 'Approved');
  $('approvedValue').textContent = money(approved.reduce((n, p) => n + Number(p.amount), 0));
  $('approvalRate').textContent = proposals.length ? Math.round(approved.length / proposals.length * 100) + '%' : '0%';
}

function go(page) {
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === page));
  document.querySelectorAll('.nav button').forEach(b => b.classList.toggle('active', b.dataset.page === page));
  $('crumb').textContent = ({ dashboard: 'Overview', proposals: 'Proposals', builder: 'Proposal builder', client: 'Client preview', settings: 'Settings' })[page] || 'Overview';
  window.scrollTo(0, 0);
}

window.openProposal = function (id) {
  const p = proposals.find(x => String(x.id) === String(id));
  if (!p) return;
  editingId = p.id;
  $('templateSelect').value = '';
  $('titleInput').value = p.title;
  $('clientInput').value = p.client_name;
  $('emailInput').value = p.client_email || '';
  $('priceInput').value = p.amount;
  $('currencyInput').value = 'INR';
  $('statusInput').value = p.status || 'Sent';
  $('validUntilInput').value = p.valid_until ? String(p.valid_until).slice(0, 10) : '';
  $('versionNoteInput').value = '';
  $('deleteProposal').style.display = 'inline-flex';
  loadActivity(p.id);
  $('timelineInput').value = p.timeline || '';
  $('overviewInput').value = p.overview || '';
  $('deliverablesInput').value = (p.deliverables || []).join('\n');
  $('saveProposal').textContent = 'Update proposal';
  showShare(p);
  syncPreview();
  go('builder');
};

function showShare(p) {
  $('shareResult').style.display = 'block';
  $('shareResult').innerHTML = 'Saved permanently. Client link: <a target="_blank" rel="noopener" href="?share=' + encodeURIComponent(p.share_token) + '">Open share link</a> · <button class="row-actions" id="copyShare">Copy link</button>';
  $('copyShare').onclick = () => copyShare(p.share_token);
  loadActivity(p.id);
}

async function loadActivity(id) {
  try {
    const items = await api('/api/proposals/' + id + '/activity');
    $('activityPanel').style.display = 'block';
    $('activityPanel').innerHTML = '<strong>Client activity</strong>' + (items.length
      ? items.map(x => '<p><b>' + (x.action === 'approved' ? 'Approved' : 'Requested changes') + '</b> · ' + dateLabel(x.created_at) + (x.comment ? '<br>' + escapeHtml(x.comment) : '') + '</p>').join('')
      : '<p>No client responses yet.</p>');
  } catch (e) {
    $('activityPanel').textContent = e.message;
  }
}

async function copyShare(token) {
  const link = location.origin + location.pathname + '?share=' + token;
  try {
    await navigator.clipboard.writeText(link);
    toast('Client link copied to clipboard.');
  } catch {
    prompt('Copy this client link:', link);
  }
}

document.querySelectorAll('[data-page]').forEach(b => b.addEventListener('click', () => go(b.dataset.page)));

function newProposal() {
  editingId = null;
  $('templateSelect').value = '';
  $('titleInput').value = '';
  $('clientInput').value = '';
  $('emailInput').value = '';
  $('overviewInput').value = '';
  $('priceInput').value = '0';
  $('currencyInput').value = 'INR';
  $('statusInput').value = 'Draft';
  $('validUntilInput').value = defaultExpiry();
  $('versionNoteInput').value = '';
  $('timelineInput').value = '';
  $('deliverablesInput').value = '';
  $('saveProposal').textContent = 'Save proposal';
  $('deleteProposal').style.display = 'none';
  $('shareResult').style.display = 'none';
  $('activityPanel').style.display = 'none';
  syncPreview();
  go('builder');
}

const proposalTemplates = {
  cybersecurity: {
    title: 'Cybersecurity Assessment & Security Improvement Proposal',
    overview: 'Assess the organisation’s security posture, identify and prioritise risks, and provide a practical roadmap to improve protection across infrastructure, applications, cloud environments, and user access.',
    timeline: '3–5 weeks',
    deliverables: ['Discovery and scope confirmation', 'External attack-surface review', 'Vulnerability assessment and risk prioritisation', 'Cloud, identity, and access security review', 'Findings report with remediation guidance', 'Executive summary and security improvement roadmap']
  },
  'web-development': {
    title: 'Website Design & Development Proposal',
    overview: 'Plan, design, and develop a responsive, user-friendly website aligned with the client’s brand and business goals. The work includes agreed page layouts, core functionality, quality checks, and launch support.',
    timeline: '4–6 weeks',
    deliverables: ['Requirements gathering and project sitemap', 'Website wireframes and visual design', 'Responsive front-end development', 'Content and agreed functionality integration', 'Cross-device and browser testing', 'Deployment, handover, and launch support']
  }
};

$('templateSelect').addEventListener('change', e => {
  const template = proposalTemplates[e.target.value];
  if (!template) return;
  $('titleInput').value = template.title;
  $('overviewInput').value = template.overview;
  $('timelineInput').value = template.timeline;
  $('deliverablesInput').value = template.deliverables.join('\n');
  syncPreview();
});

document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => b.dataset.go === 'builder' ? newProposal() : go(b.dataset.go)));
$('search').addEventListener('input', e => renderRows('proposalRows', e.target.value, $('statusFilter').value));
$('statusFilter').addEventListener('change', e => renderRows('proposalRows', $('search').value, e.target.value));
$('search2').addEventListener('input', e => renderRows('proposalRows2', e.target.value));

function syncPreview() {
  const title = $('titleInput').value || 'Untitled proposal';
  const client = $('clientInput').value || 'Your client';
  const price = money($('priceInput').value);
  const timeline = $('timelineInput').value || 'To be confirmed';
  $('prevTitle').textContent = title;
  $('prevClient').textContent = client;
  $('prevPrice').textContent = price;
  $('prevTimeline').textContent = timeline;
  $('clientTitle').textContent = title;
  $('clientName').textContent = client;
  $('clientPrice').textContent = price;
  $('clientTimeline').textContent = timeline;
  $('clientOverview').textContent = $('overviewInput').value;
  $('clientDeliverables').innerHTML = $('deliverablesInput').value.split('\n').filter(Boolean).map(x => '<li>' + escapeHtml(x) + '</li>').join('');
}

['titleInput', 'clientInput', 'priceInput', 'timelineInput', 'overviewInput', 'deliverablesInput'].forEach(id => $(id).addEventListener('input', syncPreview));

function defaultExpiry() {
  const d = new Date();
  d.setDate(d.getDate() + 14);
  return d.toISOString().slice(0, 10);
}

function proposalPayload() {
  return {
    valid_until: $('validUntilInput').value || (editingId ? null : defaultExpiry()),
    change_note: $('versionNoteInput').value.trim() || (editingId ? 'Proposal revised' : 'Initial proposal'),
    title: $('titleInput').value.trim(),
    client_name: $('clientInput').value.trim(),
    client_email: $('emailInput').value.trim(),
    overview: $('overviewInput').value,
    amount: Number($('priceInput').value) || 0,
    currency: 'INR',
    status: $('statusInput').value,
    timeline: $('timelineInput').value,
    deliverables: $('deliverablesInput').value.split('\n').map(x => x.trim()).filter(Boolean)
  };
}

$('saveProposal').addEventListener('click', async () => {
  try {
    const payload = proposalPayload();
    if (!payload.title || !payload.client_name) return toast('Add a proposal title and client name first.');
    const p = editingId
      ? await api('/api/proposals/' + editingId, { method: 'PATCH', body: JSON.stringify(payload) })
      : await api('/api/proposals', { method: 'POST', body: JSON.stringify(payload) });
    const i = proposals.findIndex(x => String(x.id) === String(p.id));
    if (i >= 0) proposals[i] = p;
    else proposals.unshift(p);
    editingId = p.id;
    $('saveProposal').textContent = 'Update proposal';
    refreshDashboard();
    showShare(p);
    toast('Proposal saved.');
  } catch (e) {
    toast(e.message);
  }
});

$('previewProposal').addEventListener('click', () => { syncPreview(); go('client'); });

async function submitDecision(action) {
  if (!activeShareToken) return;
  try {
    const result = await api('/api/public/' + encodeURIComponent(activeShareToken) + '/decision', {
      method: 'POST',
      body: JSON.stringify({ action, comment: $('feedbackText').value })
    });
    const at = result.response_at || result.updated_at;
    $('clientStatus').textContent = result.status === 'Approved' ? 'Approved' : 'Changes requested — in review';
    $('clientResponseAt').textContent = 'Your response was recorded ' + (at ? new Date(at).toLocaleString() : 'successfully') + '.';
    $('clientResponseNote').textContent = $('feedbackText').value.trim();
    $('clientFeedback').style.display = 'none';
    $('approve').disabled = result.status === 'Approved';
    $('requestChanges').disabled = result.status === 'Approved';
    toast(action === 'approved' ? 'Approval saved. Thank you!' : 'Your change request was sent.');
  } catch (e) {
    toast(e.message);
  }
}

$('approve').addEventListener('click', () => submitDecision('approved'));
$('requestChanges').addEventListener('click', () => { $('clientFeedback').style.display = 'block'; $('feedbackText').focus(); });
$('sendFeedback').addEventListener('click', () => submitDecision('changes_requested'));
$('saveSettings').addEventListener('click', () => toast('Workspace preferences saved.'));

async function loadAdmin() {
  try {
    proposals = await api('/api/proposals');
    refreshDashboard();
  } catch (e) {
    toast(e.message);
  }
}

function downloadCsv(p, versions) {
  const rows = [['Type', 'Version', 'Date', 'Title', 'Client', 'Status', 'Amount', 'Currency', 'Approval deadline', 'Change note'],
    ['Current', p.version_number || 1, new Date().toISOString(), p.title, p.client_name, p.status, p.amount, p.currency, p.valid_until || '', 'Current proposal']];
  (versions || []).forEach(v => {
    const x = v.snapshot || {};
    rows.push(['Version', v.version_number, v.created_at, x.title || '', x.client_name || '', x.status || '', x.amount || '', x.currency || '', x.valid_until || '', v.change_note || '']);
  });
  const csv = rows.map(r => r.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'vajra-proposal-' + (p.version_number || 1) + '-history.csv';
  a.click();
  URL.revokeObjectURL(url);
}

async function loadPublic(token) {
  activeShareToken = token;
  const splash = $('vajraSplash');
  if (splash) splash.hidden = true;
  const landing = $('vajraLanding');
  if (landing) landing.hidden = true;
  const workspace = $('vajraWorkspace');
  if (workspace) workspace.hidden = false;
  const sb = document.querySelector('.sidebar');
  if (sb) sb.style.display = 'none';
  const tb = document.querySelector('.topbar');
  if (tb) tb.style.display = 'none';
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  $('client').classList.add('active');
  $('client').querySelector('.welcome').style.display = 'none';
  try {
    const p = await api('/api/public/' + encodeURIComponent(token));
    $('clientTitle').textContent = p.title;
    $('clientName').textContent = p.client_name;
    $('clientOverview').textContent = p.overview;
    $('clientPrice').textContent = money(p.amount);
    $('clientTimeline').textContent = p.timeline;
    $('clientDeliverables').innerHTML = (p.deliverables || []).map(x => '<li>' + escapeHtml(x) + '</li>').join('');
    const approved = p.status === 'Approved';
    const expired = !!p.is_expired;
    $('clientExpiry').textContent = p.valid_until ? new Date(p.valid_until + 'T00:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) + (expired ? ' · EXPIRED' : '') : 'No expiry set';
    $('clientVersion').textContent = 'V' + (p.version_number || 1);
    $('clientStatus').textContent = expired ? 'Expired — contact the Vajra team' : approved ? 'Approved' : p.status === 'In review' ? 'Changes requested — in review' : p.status === 'Draft' ? 'Draft — not yet sent' : 'Awaiting your review';
    $('clientResponseAt').textContent = p.latest_response_at ? 'Last response: ' + new Date(p.latest_response_at).toLocaleString() : '';
    $('clientResponseNote').textContent = p.latest_comment || '';
    $('approve').disabled = approved || expired;
    $('requestChanges').disabled = approved || expired;
    if (approved || expired) $('clientFeedback').style.display = 'none';
    const versions = p.versions || [];
    $('clientVersions').innerHTML = versions.length ? versions.map(v => {
      const x = v.snapshot || {};
      return '<div class="version-item"><strong>V' + v.version_number + (Number(v.version_number) === (p.version_number || 1) ? ' · Current' : '') + '</strong><p>' + escapeHtml(v.change_note || 'Proposal version') + ' · ' + dateLabel(v.created_at) + '</p><p>' + escapeHtml(x.title || p.title) + ' · ' + money(x.amount || 0) + '</p></div>';
    }).join('') : '<p>No version history available yet.</p>';
    const activity = p.activity || [];
    $('clientActivity').innerHTML = activity.length ? activity.map(a => '<div class="version-item"><strong>' + (a.action === 'approved' ? 'Approved proposal' : 'Requested changes') + '</strong><p>' + dateLabel(a.created_at) + '</p><p>' + escapeHtml(a.comment || 'No additional comment provided.') + '</p></div>').join('') : '<p>No client feedback or change requests yet.</p>';
    $('downloadPdf').onclick = () => window.print();
    $('downloadCsv').onclick = () => downloadCsv(p, versions);
    document.title = p.title + ' — Vajra Cybertech';
  } catch (e) {
    $('clientTitle').textContent = 'Proposal unavailable';
    $('clientOverview').textContent = e.message;
    $('clientStatus').textContent = 'This proposal link is unavailable';
    $('approve').disabled = true;
    $('requestChanges').disabled = true;
  }
}

async function start() {
  const share = new URLSearchParams(location.search).get('share');
  if (share) {
    await loadPublic(share);
    return;
  }
  syncPreview();
}
start();

$('currencyInput').addEventListener('change', syncPreview);
$('statusInput').addEventListener('change', syncPreview);
$('deleteProposal').addEventListener('click', async () => {
  if (!editingId) return;
  if (!confirm('Delete this proposal permanently? Its client link and activity history will also be removed.')) return;
  try {
    await api('/api/proposals/' + editingId, { method: 'DELETE' });
    proposals = proposals.filter(p => String(p.id) !== String(editingId));
    editingId = null;
    $('deleteProposal').style.display = 'none';
    $('saveProposal').textContent = 'Save proposal';
    $('shareResult').style.display = 'none';
    $('activityPanel').style.display = 'none';
    refreshDashboard();
    go('proposals');
    toast('Proposal deleted.');
  } catch (e) {
    toast(e.message);
  }
});
