CREATE TABLE IF NOT EXISTS proposals (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  client_name TEXT NOT NULL,
  client_email TEXT,
  overview TEXT NOT NULL DEFAULT '',
  amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  timeline TEXT NOT NULL DEFAULT '',
  deliverables TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Sent','In review','Approved')),
  share_token TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS proposal_activity (
  id BIGSERIAL PRIMARY KEY,
  proposal_id BIGINT NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('approved','changes_requested')),
  comment TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS proposals_updated_at_idx ON proposals(updated_at DESC);
CREATE INDEX IF NOT EXISTS proposal_activity_proposal_id_idx ON proposal_activity(proposal_id, created_at DESC);

-- Proposal expiry and immutable version history.
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS valid_until DATE;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS version_number INTEGER NOT NULL DEFAULT 1;
UPDATE proposals SET valid_until = CURRENT_DATE + 14 WHERE valid_until IS NULL;
CREATE TABLE IF NOT EXISTS proposal_versions (
  id BIGSERIAL PRIMARY KEY,
  proposal_id BIGINT NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  snapshot JSONB NOT NULL,
  change_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (proposal_id, version_number)
);
CREATE INDEX IF NOT EXISTS proposal_versions_proposal_idx ON proposal_versions(proposal_id, version_number DESC);
-- Backfill a baseline version for proposals created before versioning was added.
INSERT INTO proposal_versions (proposal_id, version_number, snapshot, change_note)
SELECT p.id, 1, to_jsonb(p), 'Original proposal (migration baseline)'
FROM proposals p
WHERE NOT EXISTS (SELECT 1 FROM proposal_versions v WHERE v.proposal_id=p.id);
