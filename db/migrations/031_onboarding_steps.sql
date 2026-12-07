-- Onboarding in drei Schritten (Start, Einrichtung, Go-live), je ein Call dazwischen.
-- steps: [{ phase, status: open|locked|done, protocol, meetingId, generatedAt, sentAt, completedAt }]
-- Leer bei bestehenden Onboardings: dort bleibt die Checkliste komplett sichtbar.
ALTER TABLE onboardings ADD COLUMN IF NOT EXISTS steps JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Calls mit Kunden im laufenden Onboarding erzeugen die nächste Checkliste statt einer Offerte.
ALTER TABLE quote_meetings DROP CONSTRAINT IF EXISTS quote_meetings_status_check;
ALTER TABLE quote_meetings ADD CONSTRAINT quote_meetings_status_check
  CHECK (status IN ('processing', 'no_offer', 'uncertain', 'quote_created', 'internal', 'error', 'dismissed', 'onboarding_call'));
