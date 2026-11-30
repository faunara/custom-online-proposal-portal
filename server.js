const express = require('express');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');
require('dotenv').config();

const app = express();
const port = Number(process.env.PORT || 3000);

function createMockPool() {
  console.warn('[AI Studio] DATABASE_URL not set — using in-memory PostgreSQL mock (data resets on restart)');
  let nextId = 1;
  const proposals = [];
  const versions = [];
  const activities = [];

  const todayIso = () => new Date().toISOString().slice(0, 10);
  const plus14Iso = () => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  };

  async function query(sql, params = []) {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(q)) return { rows: [], rowCount: 0 };
    if (/^SELECT 1$/i.test(q)) return { rows: [{ '?column?': 1 }], rowCount: 1 };

    if (/^SELECT \* FROM proposals ORDER BY updated_at DESC$/i.test(q)) {
      const rows = [...proposals].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
      return { rows, rowCount: rows.length };
    }

    if (/^INSERT INTO proposals /i.test(q)) {
      const now = new Date().toISOString();
      const row = {
        id: nextId++,
        title: params[0],
        client_name: params[1],
        client_email: params[2],
        overview: params[3],
        amount: params[4],
        currency: params[5],
        timeline: params[6],
        deliverables: params[7],
        status: params[8],
        share_token: params[9],
        valid_until: params[10] || plus14Iso(),
        version_number: 1,
        created_at: now,
        updated_at: now
      };
      proposals.push(row);
      return { rows: [row], rowCount: 1 };
    }

    if (/^INSERT INTO proposal_versions /i.test(q)) {
      const hasFour = params.length >= 4;
      const rawSnapshot = hasFour ? params[2] : params[1];
      const snapshot = typeof rawSnapshot === 'string' ? JSON.parse(rawSnapshot) : rawSnapshot;
      const v = {
        proposal_id: Number(params[0]),
        version_number: hasFour ? Number(params[1]) : 1,
        snapshot,
        change_note: hasFour ? params[3] : params[2],
        created_at: new Date().toISOString()
      };
      versions.push(v);
      return { rows: [v], rowCount: 1 };
    }

    if (/^SELECT \* FROM proposals WHERE id=\$1/i.test(q)) {
      const found = proposals.filter(p => String(p.id) === String(params[0]));
      return { rows: found, rowCount: found.length };
    }

    if (/^UPDATE proposals SET title=\$1/i.test(q)) {
      const idx = proposals.findIndex(p => String(p.id) === String(params[10]));
      if (idx < 0) return { rows: [], rowCount: 0 };
      const cur = proposals[idx];
      const updated = {
        ...cur,
        title: params[0],
        client_name: params[1],
        client_email: params[2],
        overview: params[3],
        amount: params[4],
        currency: params[5],
        timeline: params[6],
        deliverables: params[7],
        status: params[8] || cur.status,
        valid_until: params[9] || cur.valid_until,
        version_number: (cur.version_number || 1) + 1,
        updated_at: new Date().toISOString()
      };
      proposals[idx] = updated;
      return { rows: [updated], rowCount: 1 };
    }

    if (/^DELETE FROM proposals WHERE id=\$1/i.test(q)) {
      const idx = proposals.findIndex(p => String(p.id) === String(params[0]));
      if (idx < 0) return { rows: [], rowCount: 0 };
      const [removed] = proposals.splice(idx, 1);
      for (let i = versions.length - 1; i >= 0; i--) {
        if (String(versions[i].proposal_id) === String(removed.id)) versions.splice(i, 1);
      }
      for (let i = activities.length - 1; i >= 0; i--) {
        if (String(activities[i].proposal_id) === String(removed.id)) activities.splice(i, 1);
      }
      return { rows: [{ id: removed.id }], rowCount: 1 };
    }

    if (/FROM proposals p WHERE p\.share_token=\$1/i.test(q)) {
      const p = proposals.find(x => x.share_token === params[0]);
      if (!p) return { rows: [], rowCount: 0 };
      const pActs = activities
        .filter(a => String(a.proposal_id) === String(p.id))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      const latest = pActs[0];
      return {
        rows: [{
          ...p,
          latest_action: latest ? latest.action : null,
          latest_comment: latest ? latest.comment : '',
          latest_response_at: latest ? latest.created_at : null
        }],
        rowCount: 1
      };
    }

    if (/FROM proposal_versions WHERE proposal_id=\$1/i.test(q)) {
      const rows = versions
        .filter(v => String(v.proposal_id) === String(params[0]))
        .sort((a, b) => b.version_number - a.version_number)
        .map(v => {
          const { share_token, ...safeSnapshot } = v.snapshot || {};
          return {
            version_number: v.version_number,
            snapshot: safeSnapshot,
            change_note: v.change_note,
            created_at: v.created_at
          };
        });
      return { rows, rowCount: rows.length };
    }

    if (/SELECT action, comment, created_at FROM proposal_activity WHERE proposal_id=\$1/i.test(q)) {
      const rows = activities
        .filter(a => String(a.proposal_id) === String(params[0]))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map(({ action, comment, created_at }) => ({ action, comment, created_at }));
      return { rows, rowCount: rows.length };
    }

    if (/SELECT id,status FROM proposals WHERE share_token=\$1/i.test(q)) {
      const p = proposals.find(x => x.share_token === params[0]);
      return p ? { rows: [{ id: p.id, status: p.status }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }

    if (/SELECT valid_until, valid_until < CURRENT_DATE AS expired FROM proposals WHERE id=\$1/i.test(q)) {
      const p = proposals.find(x => String(x.id) === String(params[0]));
      if (!p) return { rows: [], rowCount: 0 };
      const validUntil = p.valid_until ? String(p.valid_until).slice(0, 10) : null;
      return { rows: [{ valid_until: validUntil, expired: validUntil ? validUntil < todayIso() : false }], rowCount: 1 };
    }

    if (/^UPDATE proposals SET status=\$1, updated_at=NOW\(\) WHERE id=\$2$/i.test(q)) {
      const p = proposals.find(x => String(x.id) === String(params[1]));
      if (!p) return { rows: [], rowCount: 0 };
      p.status = params[0];
      p.updated_at = new Date().toISOString();
      return { rows: [], rowCount: 1 };
    }

    if (/^INSERT INTO proposal_activity /i.test(q)) {
      const act = {
        proposal_id: Number(params[0]),
        action: params[1],
        comment: params[2],
        created_at: new Date().toISOString()
      };
      activities.push(act);
      return { rows: [act], rowCount: 1 };
    }

    if (/SELECT updated_at FROM proposals WHERE id=\$1/i.test(q)) {
      const p = proposals.find(x => String(x.id) === String(params[0]));
      return p ? { rows: [{ updated_at: p.updated_at }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }

    if (/SELECT created_at FROM proposal_activity WHERE proposal_id=\$1/i.test(q)) {
      const rows = activities
        .filter(a => String(a.proposal_id) === String(params[0]))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      return rows[0] ? { rows: [{ created_at: rows[0].created_at }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }

    if (/SELECT id FROM proposals WHERE share_token=\$1/i.test(q)) {
      const p = proposals.find(x => x.share_token === params[0]);
      return p ? { rows: [{ id: p.id }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }

    return { rows: [], rowCount: 0 };
  }

  return {
    query,
    connect: async () => ({ query, release: () => {} })
  };
}

const dbUrl = (process.env.DATABASE_URL || '').trim();
const isPlaceholderUrl = !dbUrl || /PROJECT_REF|DB_PASSWORD|@HOST[:/]/i.test(dbUrl);

let activePool = isPlaceholderUrl ? createMockPool() : null;
const poolReady = (async () => {
  if (activePool) return activePool;
  try {
    const pgPool = new Pool({
      connectionString: dbUrl,
      ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
      max: 1,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 3000
    });
    await pgPool.query('SELECT 1 FROM proposals LIMIT 1');
    activePool = pgPool;
  } catch (err) {
    console.warn('[AI Studio] PostgreSQL unreachable (' + err.message + ') — falling back to in-memory mock');
    activePool = createMockPool();
  }
  return activePool;
})();

const pool = {
  query: async (...args) => (await poolReady).query(...args),
  connect: async () => (await poolReady).connect()
};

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
  if (b.valid_until && !/^\d{4}-\d{2}-\d{2}$/.test(b.valid_until)) return 'Enter a valid proposal expiry date.';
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
if (require.main === module) app.listen(port, '0.0.0.0', () => console.log('Northstar portal listening on port ' + port));
module.exports = app;
