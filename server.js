const express = require('express');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');
require('dotenv').config();

const app = express();
const port = Number(process.env.PORT || 3000);
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
  max: 1,
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: 10000
});

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const statuses = ['Draft', 'Sent', 'In review', 'Approved'];
function adminProposal(row) {
  return { id: row.id, title: row.title, client_name: row.client_name, client_email: row.client_email,
    overview: row.overview, amount: Number(row.amount), currency: row.currency, timeline: row.timeline,
    deliverables: row.deliverables || [], status: row.status, share_token: row.share_token,
    valid_until: row.valid_until, version_number: row.version_number || 1, created_at: row.created_at, updated_at: row.updated_at };
}
function clientProposal(row) {
  return { title: row.title, client_name: row.client_name, overview: row.overview,
    amount: Number(row.amount), currency: row.currency, timeline: row.timeline,
    deliverables: row.deliverables || [], status: row.status, updated_at: row.updated_at,
    valid_until: row.valid_until, version_number: row.version_number || 1, is_expired: row.valid_until ? new Date(row.valid_until).toISOString().slice(0,10) < new Date().toISOString().slice(0,10) : false,
    latest_action: row.latest_action || null, latest_comment: row.latest_comment || '',
    latest_response_at: row.latest_response_at || null };
}
function validateProposal(b) {
  if (!b || typeof b.title !== 'string' || !b.title.trim()) return 'A proposal title is required.';
  if (typeof b.client_name !== 'string' || !b.client_name.trim()) return 'A client name is required.';
  if (b.client_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.client_email)) return 'Enter a valid client email address.';
  const amount = Number(b.amount ?? 0);
  if (!Number.isFinite(amount) || amount < 0 || amount > 9999999999) return 'Enter a valid non-negative amount.';
  if (b.currency && !/^[A-Z]{3}$/.test(b.currency)) return 'Currency must be a three-letter code.';
  if (b.deliverables !== undefined && (!Array.isArray(b.deliverables) || b.deliverables.length > 100)) return 'Deliverables must be a list of up to 100 items.';
  if (b.valid_until && !/^\\d{4}-\\d{2}-\\d{2}$/.test(b.valid_until)) return 'Enter a valid proposal expiry date.';
  return null;
}
function proposalValues(b) {
  return [b.title.trim(), b.client_name.trim(), (b.client_email || '').trim() || null,
    String(b.overview || '').slice(0, 20000), Number(b.amount ?? 0), b.currency || 'USD',
    String(b.timeline || '').slice(0, 300), (b.deliverables || []).map(x => String(x).slice(0, 500))];
}

app.get('/api/health', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ok: true, database: 'connected' }); }
  catch { res.status(503).json({ ok: false, database: 'unavailable', message: 'Configure DATABASE_URL and run schema.sql in Supabase.' }); }
});

app.get('/api/proposals', async (_req, res) => {
  try { const q = await pool.query('SELECT * FROM proposals ORDER BY updated_at DESC'); res.json(q.rows.map(adminProposal)); }
  catch (e) { console.error('List proposals:', e); res.status(503).json({ error: 'Could not load proposals. Check the Supabase connection and database schema.' }); }
});

app.post('/api/proposals', async (req, res) => {
  const b = req.body || {}; const invalid = validateProposal(b);
  if (invalid) return res.status(400).json({ error: invalid });
  const token = crypto.randomBytes(32).toString('base64url');
  try {
    const client = await pool.connect();
    let created;
    try {
      await client.query('BEGIN');
      const q = await client.query(`INSERT INTO proposals
        (title, client_name, client_email, overview, amount, currency, timeline, deliverables, status, share_token, valid_until, version_number)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,COALESCE($11::date, CURRENT_DATE + 14),1) RETURNING *`,
        [...proposalValues(b), statuses.includes(b.status) ? b.status : 'Sent', token, b.valid_until || null]);
      created = q.rows[0];
      await client.query('INSERT INTO proposal_versions (proposal_id, version_number, snapshot, change_note) VALUES ($1,1,$2::jsonb,$3)', [created.id, JSON.stringify(created), 'Initial proposal']);
      await client.query('COMMIT');
    } catch (err) { await client.query('ROLLBACK'); throw err; } finally { client.release(); }
    res.status(201).json(adminProposal(created));
  } catch (e) { console.error('Create proposal:', e); res.status(503).json({ error: 'Could not save proposal. Check that the Supabase schema has been installed.' }); }
});

app.patch('/api/proposals/:id', async (req, res) => {
  const b = req.body || {}; const invalid = validateProposal(b);
  if (invalid) return res.status(400).json({ error: invalid });
  if (b.status !== undefined && !statuses.includes(b.status)) return res.status(400).json({ error: 'Invalid proposal status.' });
  try {
    const client = await pool.connect();
    let updated;
    try {
      await client.query('BEGIN');
      const current = await client.query('SELECT * FROM proposals WHERE id=$1 FOR UPDATE', [req.params.id]);
      if (!current.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Proposal not found.' }); }
      const q = await client.query(`UPDATE proposals SET title=$1, client_name=$2, client_email=$3, overview=$4,
        amount=$5, currency=$6, timeline=$7, deliverables=$8, status=COALESCE($9,status),
        valid_until=COALESCE($10::date,valid_until), version_number=version_number+1, updated_at=NOW()
        WHERE id=$11 RETURNING *`, [...proposalValues(b), b.status || null, b.valid_until || null, req.params.id]);
      updated = q.rows[0];
      await client.query('INSERT INTO proposal_versions (proposal_id, version_number, snapshot, change_note) VALUES ($1,$2,$3::jsonb,$4)',
        [updated.id, updated.version_number, JSON.stringify(updated), String(b.change_note || 'Proposal revised').slice(0,500)]);
      await client.query('COMMIT');
    } catch (err) { await client.query('ROLLBACK').catch(() => {}); throw err; } finally { client.release(); }
    res.json(adminProposal(updated));
  } catch (e) { console.error('Update proposal:', e); res.status(503).json({ error: 'Could not update proposal.' }); }
});

app.delete('/api/proposals/:id', async (req, res) => {
  try {
    const q = await pool.query('DELETE FROM proposals WHERE id=$1 RETURNING id', [req.params.id]);
    if (!q.rowCount) return res.status(404).json({ error: 'Proposal not found.' });
    res.json({ ok: true, id: q.rows[0].id });
  } catch (e) { console.error('Delete proposal:', e); res.status(503).json({ error: 'Could not delete proposal.' }); }
});

app.get('/api/public/:token', async (req, res) => {
  try {
    const q = await pool.query(`SELECT p.*,
      (SELECT action FROM proposal_activity WHERE proposal_id=p.id ORDER BY created_at DESC LIMIT 1) AS latest_action,
      (SELECT comment FROM proposal_activity WHERE proposal_id=p.id ORDER BY created_at DESC LIMIT 1) AS latest_comment,
      (SELECT created_at FROM proposal_activity WHERE proposal_id=p.id ORDER BY created_at DESC LIMIT 1) AS latest_response_at
      FROM proposals p WHERE p.share_token=$1`, [req.params.token]);
    if (!q.rowCount) return res.status(404).json({ error: 'Proposal link not found.' });
    const history = await pool.query(`SELECT version_number, snapshot - 'share_token' AS snapshot, change_note, created_at
      FROM proposal_versions WHERE proposal_id=$1 ORDER BY version_number DESC`, [q.rows[0].id]);
    const activity = await pool.query('SELECT action, comment, created_at FROM proposal_activity WHERE proposal_id=$1 ORDER BY created_at DESC', [q.rows[0].id]);
    res.json({ ...clientProposal(q.rows[0]), versions: history.rows, activity: activity.rows });
  } catch (e) { console.error('Load shared proposal:', e); res.status(503).json({ error: 'Could not load proposal.' }); }
});

app.post('/api/public/:token/decision', async (req, res) => {
  const action = req.body && req.body.action;
  const comment = String((req.body && req.body.comment) || '').slice(0, 5000);
  if (!['approved', 'changes_requested'].includes(action)) return res.status(400).json({ error: 'Choose approve or request changes.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const q = await client.query('SELECT id,status FROM proposals WHERE share_token=$1 FOR UPDATE', [req.params.token]);
    if (!q.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Proposal link not found.' }); }
    if (q.rows[0].status === 'Approved') { await client.query('ROLLBACK'); return res.status(409).json({ error: 'This proposal has already been approved.' }); }
    const expiry = await client.query('SELECT valid_until, valid_until < CURRENT_DATE AS expired FROM proposals WHERE id=$1', [q.rows[0].id]);
    if (expiry.rows[0].expired) { await client.query('ROLLBACK'); return res.status(410).json({ error: 'This proposal has expired. Please contact the Vajra team for an updated version.' }); }
    const nextStatus = action === 'approved' ? 'Approved' : 'In review';
    await client.query('UPDATE proposals SET status=$1, updated_at=NOW() WHERE id=$2', [nextStatus, q.rows[0].id]);
    await client.query('INSERT INTO proposal_activity (proposal_id, action, comment) VALUES ($1,$2,$3)', [q.rows[0].id, action, comment]);
    await client.query('COMMIT');
    const response = await client.query('SELECT updated_at FROM proposals WHERE id=$1', [q.rows[0].id]);
    const activity = await client.query('SELECT created_at FROM proposal_activity WHERE proposal_id=$1 ORDER BY created_at DESC LIMIT 1', [q.rows[0].id]);
    res.json({ ok: true, status: nextStatus, updated_at: response.rows[0].updated_at, response_at: activity.rows[0].created_at });
  } catch (e) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('Save client decision:', e);
    res.status(503).json({ error: 'Could not save your response. Please try again.' });
  } finally { if (client) client.release(); }
});

app.get('/api/public/:token/versions', async (req, res) => {
  try {
    const proposal = await pool.query('SELECT id FROM proposals WHERE share_token=$1', [req.params.token]);
    if (!proposal.rowCount) return res.status(404).json({ error: 'Proposal link not found.' });
    const q = await pool.query(`SELECT version_number, snapshot - 'share_token' AS snapshot, change_note, created_at
      FROM proposal_versions WHERE proposal_id=$1 ORDER BY version_number DESC`, [proposal.rows[0].id]);
    res.json(q.rows);
  } catch (e) { console.error('Load public versions:', e); res.status(503).json({ error: 'Could not load proposal versions.' }); }
});

app.get('/api/proposals/:id/activity', async (req, res) => {
  try {
    const q = await pool.query('SELECT action, comment, created_at FROM proposal_activity WHERE proposal_id=$1 ORDER BY created_at DESC', [req.params.id]);
    res.json(q.rows);
  } catch (e) { console.error('Load proposal activity:', e); res.status(503).json({ error: 'Could not load proposal activity.' }); }
});

app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
if (require.main === module) app.listen(port, () => console.log('Northstar portal listening on port ' + port));
module.exports = app;
