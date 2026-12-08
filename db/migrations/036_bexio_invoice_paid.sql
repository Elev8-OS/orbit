-- Zahlstand der Onboarding-Rechnung (aus bexio abgefragt)
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS bexio_status TEXT;
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS bexio_paid_at TIMESTAMPTZ;
