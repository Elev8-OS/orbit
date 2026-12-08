import { z } from "zod";
import { requireOffertenUser } from "@/lib/offerten/access";
import { getPayoutProfile, missingFields, savePayoutProfile } from "@/lib/offerten/payout";

export const dynamic = "force-dynamic";

const schema = z.object({
  name: z.string().trim().max(120),
  company: z.string().trim().max(120),
  street: z.string().trim().max(120),
  zip: z.string().trim().max(20),
  city: z.string().trim().max(80),
  country: z.string().trim().max(2),
  iban: z.string().trim().max(40),
  bank: z.string().trim().max(120),
  vatRegistered: z.boolean(),
  vatId: z.string().trim().max(40),
  vatRate: z.number().min(0).max(30)
});

export async function GET() {
  const access = await requireOffertenUser();
  if ("response" in access) return access.response;
  const profile = await getPayoutProfile(access.user.email);
  return Response.json({ profile, missing: missingFields(profile) });
}

/** Jede Person pflegt nur ihr eigenes Profil (E-Mail aus der Anmeldung). */
export async function PUT(request: Request) {
  const access = await requireOffertenUser();
  if ("response" in access) return access.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_body", issues: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`) }, { status: 400 });
  const profile = { ...parsed.data, country: parsed.data.country.toUpperCase(), email: access.user.email, iban: parsed.data.iban.replace(/\s+/g, "").toUpperCase() };
  await savePayoutProfile(profile);
  return Response.json({ profile, missing: missingFields(profile) });
}
