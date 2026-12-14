-- Schéma initial « Et si c'était vous ? »
CREATE TABLE IF NOT EXISTS sessions (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  code            TEXT NOT NULL UNIQUE,
  projection_key  TEXT NOT NULL,
  title           TEXT NOT NULL,
  city            TEXT NOT NULL DEFAULT '',
  client          TEXT NOT NULL DEFAULT '',
  date            TEXT NOT NULL DEFAULT '',
  logo            TEXT,
  accent          TEXT NOT NULL DEFAULT '#F5C400',
  report_contact  TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','ready','open','closed','archived')),
  rehearsal       INTEGER NOT NULL DEFAULT 0,
  rehearsal_of    INTEGER,
  content_json    TEXT NOT NULL,
  content_frozen  INTEGER NOT NULL DEFAULT 0,
  state_json      TEXT NOT NULL DEFAULT '{}',
  state_version   INTEGER NOT NULL DEFAULT 0,
  retention_days  INTEGER,
  created_at      INTEGER NOT NULL,
  opened_at       INTEGER,
  closed_at       INTEGER
);

-- Un navigateur = un jeton aléatoire limité à une séance (seul le hachage est stocké).
CREATE TABLE IF NOT EXISTS participants (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id  INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_participants_session ON participants(session_id);

-- Un tour de vote. Une relance crée un nouveau tour (attempt + 1).
CREATE TABLE IF NOT EXISTS rounds (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id   TEXT NOT NULL UNIQUE,
  session_id  INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  step_id     TEXT NOT NULL,
  item        TEXT NOT NULL,           -- « mail:04 », « poll:pwd_format »…
  kind        TEXT NOT NULL CHECK (kind IN ('quiz','trial','habit','rib')),
  attempt     INTEGER NOT NULL DEFAULT 1,
  status      TEXT NOT NULL CHECK (status IN ('open','closed','revealed','aggregated')),
  opened_at   INTEGER NOT NULL,
  closed_at   INTEGER,
  planned_sec INTEGER NOT NULL DEFAULT 45,
  extra_sec   INTEGER NOT NULL DEFAULT 0,
  UNIQUE (session_id, step_id, attempt)
);

-- Un vote par participant et par tour : la modification remplace le vote précédent.
CREATE TABLE IF NOT EXISTS votes (
  round_id        INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  participant_id  INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  choice          TEXT NOT NULL,
  updated_at      INTEGER NOT NULL,
  PRIMARY KEY (round_id, participant_id)
);

-- Agrégats conservés seuls après la clôture définitive d'un sondage d'habitudes.
CREATE TABLE IF NOT EXISTS round_aggregates (
  round_id  INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  choice    TEXT NOT NULL,
  count     INTEGER NOT NULL,
  PRIMARY KEY (round_id, choice)
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  id_hash     TEXT PRIMARY KEY,
  username    TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
