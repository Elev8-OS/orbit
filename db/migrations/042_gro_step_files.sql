-- Bilder und Dateien zu einzelnen Prozessschritten (GRO). Ablage direkt in der Datenbank (bytea, max. 8 MB je Datei).
-- step ist der 0-basierte Index des Schritts. source = 'handbuch' für aus dem Prozesshandbuch importierte Bilder.
CREATE TABLE IF NOT EXISTS gro_step_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES gro_tenants(id) ON DELETE CASCADE,
  process_key text NOT NULL,
  step integer NOT NULL CHECK (step >= 0),
  name text NOT NULL,
  caption text NOT NULL DEFAULT '',
  mime text NOT NULL,
  size integer NOT NULL,
  data bytea NOT NULL,
  source text NOT NULL DEFAULT 'upload',
  uploaded_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gro_step_files_idx ON gro_step_files (tenant_id, process_key, step);
