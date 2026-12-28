PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS totals (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  visits INTEGER NOT NULL DEFAULT 0,
  votes INTEGER NOT NULL DEFAULT 0,
  singles INTEGER NOT NULL DEFAULT 0,
  jpg INTEGER NOT NULL DEFAULT 0,
  png INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO totals (id) VALUES (1);

CREATE TABLE IF NOT EXISTS photo_stats (
  photo_id TEXT PRIMARY KEY,
  votes INTEGER NOT NULL DEFAULT 0 CHECK (votes >= 0),
  downloads INTEGER NOT NULL DEFAULT 0 CHECK (downloads >= 0)
);

CREATE TABLE IF NOT EXISTS votes (
  photo_id TEXT NOT NULL REFERENCES photo_stats(photo_id),
  voter_hash TEXT NOT NULL,
  PRIMARY KEY (photo_id, voter_hash)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS votes_by_voter ON votes (voter_hash);

CREATE TABLE IF NOT EXISTS events (
  event_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('visit', 'single', 'jpg', 'png')),
  photo_id TEXT REFERENCES photo_stats(photo_id),
  CHECK ((kind = 'single' AND photo_id IS NOT NULL) OR (kind != 'single' AND photo_id IS NULL))
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS rate_limits (
  window INTEGER NOT NULL,
  client_hash TEXT NOT NULL,
  requests INTEGER NOT NULL,
  PRIMARY KEY (window, client_hash)
) WITHOUT ROWID;

CREATE TRIGGER IF NOT EXISTS vote_added AFTER INSERT ON votes BEGIN
  UPDATE photo_stats SET votes = votes + 1 WHERE photo_id = NEW.photo_id;
  UPDATE totals SET votes = votes + 1 WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS vote_removed AFTER DELETE ON votes BEGIN
  UPDATE photo_stats SET votes = votes - 1 WHERE photo_id = OLD.photo_id;
  UPDATE totals SET votes = votes - 1 WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS event_added AFTER INSERT ON events BEGIN
  UPDATE totals SET
    visits = visits + (NEW.kind = 'visit'),
    singles = singles + (NEW.kind = 'single'),
    jpg = jpg + (NEW.kind = 'jpg'),
    png = png + (NEW.kind = 'png')
    WHERE id = 1;
  UPDATE photo_stats SET downloads = downloads + 1
    WHERE photo_id = NEW.photo_id AND NEW.kind = 'single';
END;
