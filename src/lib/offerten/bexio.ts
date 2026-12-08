/**
 * bexio (Konto der Elev8 Software AG) über die REST-API. Der Token kommt aus BEXIO_API_TOKEN.
 * Orbit legt Kontakte und Rechnungen als Entwurf an. Versand und Freigabe bleiben in bexio.
 */

const BASE = "https://api.bexio.com";

export const bexioConfigured = () => Boolean(process.env.BEXIO_API_TOKEN?.trim());

async function bexio<T>(path: string, init: { method?: "GET" | "POST"; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${process.env.BEXIO_API_TOKEN}`, Accept: "application/json", "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(20_000)
  });
  if (!res.ok) throw new Error(`bexio ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

export const invoiceUrl = (id: string | number) => `https://office.bexio.com/index.php/kb_invoice/show/id/${id}`;

export type BillingParty = {
  company: string;
  name: string;
  email: string;
  addressLines: string[];
  country: string;
};

async function me(): Promise<number> {
  return (await bexio<{ id: number }>("/3.0/users/me")).id;
}

async function countryId(iso: string): Promise<number | null> {
  if (!iso) return null;
  try {
    const found = await bexio<{ id: number }[]>("/2.0/country/search", { method: "POST", body: [{ field: "iso3166_alpha2", value: iso.toUpperCase(), criteria: "=" }] });
    return found[0]?.id ?? null;
  } catch {
    return null;
  }
}

/** Sucht den Kontakt über die E-Mail-Adresse und legt ihn an, wenn es ihn noch nicht gibt. */
export async function findOrCreateContact(p: BillingParty): Promise<{ id: number; created: boolean }> {
  if (p.email) {
    const found = await bexio<{ id: number }[]>("/2.0/contact/search", { method: "POST", body: [{ field: "mail", value: p.email, criteria: "=" }] }).catch(() => []);
    if (found[0]) return { id: found[0].id, created: false };
  }
  const user = await me();
  const lines = p.addressLines.map((l) => l.trim()).filter(Boolean);
  const cityLine = lines.length > 1 ? lines[lines.length - 1] : "";
  const m = cityLine.match(/^([A-Za-z]{0,3}-?\d{3,6})\s+(.+)$/);
  const parts = p.name.trim().split(/\s+/);
  const isCompany = Boolean(p.company);
  const body: Record<string, unknown> = {
    contact_type_id: isCompany ? 1 : 2,
    name_1: isCompany ? p.company : parts.slice(-1)[0] || p.name,
    ...(isCompany ? {} : { name_2: parts.slice(0, -1).join(" ") }),
    mail: p.email || undefined,
    user_id: user,
    owner_id: user,
    ...(lines[0] ? { street_name: lines[0] } : {}),
    ...(m ? { postcode: m[1], city: m[2] } : {})
  };
  const cid = await countryId(p.country);
  if (cid) body.country_id = cid;
  const created = await bexio<{ id: number }>("/2.0/contact", { method: "POST", body });
  return { id: created.id, created: true };
}

async function currencyId(code: string): Promise<number | null> {
  const list = await bexio<{ id: number; name: string }[]>("/3.0/currencies").catch(() => []);
  return list.find((c) => c.name.toUpperCase() === code.toUpperCase())?.id ?? null;
}

/** Schweizer Normalsatz (8.1 %) aus den aktiven Steuern des Kontos. */
async function swissVatId(): Promise<number | null> {
  const taxes = await bexio<{ id: number; value: number | string; type?: string }[]>("/3.0/taxes?scope=active&types=sales_tax").catch(() => []);
  return taxes.find((t) => Math.abs(Number(t.value) - 8.1) < 0.01)?.id ?? null;
}

export type InvoiceInput = {
  contactId: number;
  currency: string;
  title: string;
  positions: { text: string; amount: number; unitPrice: number }[];
  /** CH: Normalsatz auf netto. Sonst von der Steuer befreit (Ausland, Reverse Charge). */
  swiss: boolean;
  reference: string;
};

/** Legt die Rechnung als Entwurf an. */
export async function createInvoice(i: InvoiceInput): Promise<{ id: number; number: string; total: string }> {
  const [user, currency, tax] = await Promise.all([me(), currencyId(i.currency), i.swiss ? swissVatId() : Promise.resolve(null)]);
  if (i.swiss && !tax) throw new Error("bexio: Steuersatz 8.1 % im Konto nicht gefunden");
  const res = await bexio<{ id: number; document_nr: string; total: string }>("/2.0/kb_invoice", {
    method: "POST",
    body: {
      user_id: user,
      contact_id: i.contactId,
      title: i.title,
      mwst_type: i.swiss ? 1 : 2,
      mwst_is_net: true,
      ...(currency ? { currency_id: currency } : {}),
      api_reference: i.reference,
      positions: i.positions.map((p) => ({
        type: "KbPositionCustom",
        text: p.text,
        amount: String(p.amount),
        unit_price: String(p.unitPrice),
        ...(tax ? { tax_id: tax } : {})
      }))
    }
  });
  return { id: res.id, number: res.document_nr, total: res.total };
}
