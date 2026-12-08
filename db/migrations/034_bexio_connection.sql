-- bexio: Anmeldung per OpenID Connect. Eine Verbindung für ganz Orbit, Token verschlüsselt.
CREATE TABLE IF NOT EXISTS bexio_connection (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  refresh_token TEXT NOT NULL,
  access_token TEXT,
  access_expires_at TIMESTAMPTZ,
  scope TEXT,
  connected_by TEXT,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  refreshed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT
);
