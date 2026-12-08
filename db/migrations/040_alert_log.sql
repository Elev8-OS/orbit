-- Meldungen an die Orbit-Support-Adresse: gleiche Meldung höchstens alle 6 Stunden
CREATE TABLE IF NOT EXISTS alert_log (
  key TEXT PRIMARY KEY,
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  count INTEGER NOT NULL DEFAULT 1
);
