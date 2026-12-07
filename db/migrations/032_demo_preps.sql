-- Vorbereitung für Demo-Calls: pro gebuchtem Termin (GHL) einmal erzeugt, damit Wiederholungen des Webhooks nichts doppelt senden.
CREATE TABLE IF NOT EXISTS demo_preps (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id TEXT NOT NULL UNIQUE,
  contact_id     TEXT NOT NULL,
  start_at       TIMESTAMPTZ,
  owner_email    TEXT,
  language       TEXT NOT NULL DEFAULT 'de',
  internal       JSONB,
  prospect       TEXT,
  delivery       JSONB NOT NULL DEFAULT '{}'::jsonb,
  status         TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'done', 'error')),
  error          TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS demo_preps_contact_idx ON demo_preps (contact_id, created_at DESC);
