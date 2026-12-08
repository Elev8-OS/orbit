-- Auszahlungsrechnung: Rechnungsabsender pro Verkaufsperson und Stand je Onboarding
CREATE TABLE IF NOT EXISTS payout_profiles (
  email TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  street TEXT NOT NULL DEFAULT '',
  zip TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  iban TEXT NOT NULL DEFAULT '',
  bank TEXT NOT NULL DEFAULT '',
  vat_registered BOOLEAN NOT NULL DEFAULT false,
  vat_id TEXT NOT NULL DEFAULT '',
  vat_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Laufende Rechnungsnummer je Absender (Format JJJJ-NNN)
CREATE TABLE IF NOT EXISTS payout_counters (
  email TEXT NOT NULL,
  year INTEGER NOT NULL,
  last INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (email, year)
);

ALTER TABLE onboardings
  ADD COLUMN IF NOT EXISTS payout_status TEXT,        -- NULL, sending, waiting_profile, sent
  ADD COLUMN IF NOT EXISTS payout_nr TEXT,
  ADD COLUMN IF NOT EXISTS payout_net NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS payout_currency TEXT,
  ADD COLUMN IF NOT EXISTS payout_sender TEXT,
  ADD COLUMN IF NOT EXISTS payout_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS payout_error TEXT,
  ADD COLUMN IF NOT EXISTS payout_notified_at TIMESTAMPTZ;

-- Bereits bezahlte Onboardings von früher bekommen keine Auszahlungsrechnung mehr automatisch
UPDATE onboardings SET payout_status = 'skipped' WHERE bexio_paid_at IS NOT NULL AND payout_status IS NULL;
