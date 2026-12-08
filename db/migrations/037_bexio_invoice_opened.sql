-- Wann der Kunde den Download-Link der Rechnung geöffnet hat
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS bexio_opened_at TIMESTAMPTZ;
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS bexio_open_count INTEGER NOT NULL DEFAULT 0;
