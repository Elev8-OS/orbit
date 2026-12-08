-- Erinnerung an die Sales-Person, wenn der Kunde nach der Annahme keinen Kick-off bucht
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS kickoff_reminded_at TIMESTAMPTZ;
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS kickoff_reminders INTEGER NOT NULL DEFAULT 0;
