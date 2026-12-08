-- Versand der Onboarding-Rechnung aus Orbit
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS bexio_sent_at TIMESTAMPTZ;
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS bexio_sent_to TEXT;
