-- Kick-off-Call: Termin, den der Kunde gebucht hat
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS kickoff_at TIMESTAMPTZ;
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS kickoff_appointment_id TEXT;
