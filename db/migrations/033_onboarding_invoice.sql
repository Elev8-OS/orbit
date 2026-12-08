-- Rechnung über die Onboarding Fee in bexio (entsteht nach dem letzten Onboarding-Call)
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS bexio_invoice_id TEXT;
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS bexio_invoice_nr TEXT;
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS bexio_invoice_url TEXT;
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS bexio_invoiced_at TIMESTAMPTZ;
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS bexio_error TEXT;
