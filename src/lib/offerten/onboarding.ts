import { sql } from "@/lib/db";
import * as ghl from "./ghl";
import type { Lang } from "./quote";
import type { OnboardingTemplateItem, QuoteSettings } from "./settings-shared";
import type { Quote } from "./store";

/**
 * Onboarding-Checkliste nach der Annahme einer Offerte. Sie entsteht aus der Vorlage in den Einstellungen und
 * wird an den Kunden angepasst: Punkte mit Bedingung (Smart Locks, Channel Manager, Datenübernahme) kommen nur
 * dazu, wenn Paket oder Gespräch dafür sprechen. Kunde (über den Link) und Team (in Orbit) arbeiten dieselbe Liste ab.
 */

export type OnboardingPhase = "start" | "setup" | "golive";
export type OnboardingOwner = "customer" | "elev8" | "both";

export type OnboardingItem = {
  id: string;
  phase: OnboardingPhase;
  title: string;
  detail: string;
  owner: OnboardingOwner;
  link: string | null;
  done: boolean;
  doneAt: string | null;
  doneBy: string | null;
};

export type OnboardingProtocol = { summary: string; decisions: string[]; openPoints: string[] };

/** Ein Schritt des Onboardings: Checkliste einer Phase, danach folgt ein Call. locked = noch nicht erzeugt. */
export type OnboardingStep = {
  phase: OnboardingPhase;
  status: "open" | "locked" | "done";
  /** Protokoll des Calls, der diesen Schritt abgeschlossen hat */
  protocol: OnboardingProtocol | null;
  meetingId: string | null;
  generatedAt: string | null;
  sentAt: string | null;
  completedAt: string | null;
};

export const PHASES: OnboardingPhase[] = ["start", "setup", "golive"];

export type Onboarding = {
  id: string;
  quoteId: string;
  token: string;
  language: Lang;
  addressForm: "du" | "sie";
  company: string;
  contactName: string;
  contactEmail: string;
  ghlContactId: string | null;
  ownerName: string;
  ownerEmail: string;
  items: OnboardingItem[];
  /** Leer bei Onboardings aus der Zeit vor den drei Schritten */
  steps: OnboardingStep[];
  status: "open" | "live";
  liveAt: string | null;
  /** Rechnung über die Onboarding Fee in bexio */
  invoice: { id: string; number: string; url: string; at: string | null; sentAt: string | null; sentTo: string | null; payment: "open" | "partial" | "paid" | "canceled" | null; paidAt: string | null; openedAt: string | null; openCount: number } | null;
  invoiceError: string | null;
  createdAt: string;
  updatedAt: string;
};

type Row = Record<string, unknown>;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));

function toOnboarding(r: Row): Onboarding {
  return {
    id: r.id as string,
    quoteId: r.quote_id as string,
    token: r.token as string,
    language: (r.language as Lang) ?? "de",
    addressForm: (r.address_form as "du" | "sie") ?? "sie",
    company: (r.company as string) ?? "",
    contactName: (r.contact_name as string) ?? "",
    contactEmail: (r.contact_email as string) ?? "",
    ghlContactId: (r.ghl_contact_id as string) ?? null,
    ownerName: (r.owner_name as string) ?? "",
    ownerEmail: (r.owner_email as string) ?? "",
    items: (r.items as OnboardingItem[]) ?? [],
    steps: (r.steps as OnboardingStep[]) ?? [],
    status: (r.status as Onboarding["status"]) ?? "open",
    liveAt: iso(r.live_at),
    invoice: r.bexio_invoice_id ? { id: r.bexio_invoice_id as string, number: (r.bexio_invoice_nr as string) ?? "", url: (r.bexio_invoice_url as string) ?? "", at: iso(r.bexio_invoiced_at), sentAt: iso(r.bexio_sent_at), sentTo: (r.bexio_sent_to as string) ?? null, payment: (r.bexio_status as "open" | "partial" | "paid" | "canceled") ?? null, paidAt: iso(r.bexio_paid_at), openedAt: iso(r.bexio_opened_at), openCount: Number(r.bexio_open_count ?? 0) } : null,
    invoiceError: r.bexio_error && r.bexio_error !== "in Arbeit" ? (r.bexio_error as string) : null,
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!
  };
}

// ── Checkliste aus der Vorlage ───────────────────────────────────────

/** Alles, was wir über den Kunden wissen, als ein Text – Grundlage für die Bedingungen der Vorlage. */
function customerText(q: Quote): string {
  const a = q.analysis;
  return [a?.summary, ...(a?.needs ?? []), a?.pricingDiscussed, a?.onboardingNote, q.texts.intro, q.texts.notes, q.texts.closing]
    .filter(Boolean)
    .join("\n");
}

const MATCHES: Record<Exclude<OnboardingTemplateItem["condition"], "always">, (q: Quote, text: string) => boolean> = {
  smart_lock: (_q, text) => /smart ?lock|schloss|schlösser|seam|nuki|igloo|türcode|zutrittscode|keyless/i.test(text),
  // Per Unit enthält die Kanalanbindung; bei Per Booking nur mit Channel Manager. Sonst, wenn OTAs Thema waren.
  channel_manager: (q, text) =>
    q.config.model === "per_unit" ||
    (q.config.model === "per_booking" && q.config.channelManager) ||
    /airbnb|booking\.com|channel ?manager|kanäle|ota/i.test(text),
  migration: (_q, text) =>
    /migration|migrier|übernehm|übernahme|import|bestehende buchungen|bisherig|smoobu|guesty|hostaway|lodgify|moonbook|beds24|hostify|pms/i.test(text)
};

export function applies(item: OnboardingTemplateItem, q: Quote): boolean {
  if (item.condition === "always") return true;
  return MATCHES[item.condition](q, customerText(q));
}

export function toItem(item: OnboardingTemplateItem, lang: Lang, bookingUrl: string | null): OnboardingItem {
  return {
    id: item.id,
    phase: item.phase,
    title: item.title[lang] || item.title.de,
    detail: item.detail[lang] || item.detail.de,
    owner: item.owner,
    link: item.link === "booking" ? bookingUrl : null,
    done: false,
    doneAt: null,
    doneBy: null
  };
}

const NOW_BY = "Orbit";

/**
 * Was aus dem Demo-Call schon feststeht, als abgehakte Punkte; was fehlt, als offene Frage an den Kunden.
 * Nur Angaben, die im Gespräch wirklich fielen. Der Kunde sieht so, dass wir zugehört haben, und korrigiert im Kick-off.
 */
export function knownFacts(q: Quote): OnboardingItem[] {
  const a = q.analysis;
  const lang = q.language;
  const t = (de: string, en: string) => (lang === "en" ? en : de);
  const fix = t("Stimmt etwas nicht? Sag es uns im Kick-off.", "Something wrong? Tell us in the kick-off.");
  const stamp = new Date().toISOString();
  const known = (id: string, title: string): OnboardingItem => ({ id, phase: "start", title, detail: fix, owner: "elev8", link: null, done: true, doneAt: stamp, doneBy: NOW_BY });
  const open = (id: string, title: string, detail: string): OnboardingItem => ({ id, phase: "start", title, detail, owner: "customer", link: null, done: false, doneAt: null, doneBy: null });
  const items: OnboardingItem[] = [];
  const units = a?.units ?? null;
  items.push(
    units
      ? known("fact-units", t(`Unterkünfte: ${units} ${units === 1 ? "Unit" : "Units"} laufen über Elev8`, `Properties: ${units} ${units === 1 ? "unit" : "units"} will run on Elev8`))
      : open("fact-units", t("Anzahl deiner Unterkünfte nennen", "Tell us how many units you have"), t("Wie viele buchbare Einheiten sollen über Elev8 laufen? Bitte bis zum Kick-off.", "How many bookable units should run on Elev8? Please by the kick-off."))
  );
  const channels = a?.channels ?? [];
  items.push(
    channels.length
      ? known("fact-channels", t(`Kanäle: ${channels.join(", ")}`, `Channels: ${channels.join(", ")}`))
      : open("fact-channels", t("Kanäle nennen, auf denen du vermietest", "Name the channels you rent on"), t("Zum Beispiel Airbnb, Booking.com oder direkt. Bitte bis zum Kick-off.", "For example Airbnb, Booking.com or direct. Please by the kick-off."))
  );
  items.push(
    a?.currentSystem
      ? known("fact-system", t(`Bisheriges System: ${a.currentSystem}`, `Current system: ${a.currentSystem}`))
      : open("fact-system", t("Bisheriges System nennen", "Tell us which system you use today"), t("Womit verwaltest du heute Buchungen? Das entscheidet über die Datenübernahme. Bitte bis zum Kick-off.", "What do you manage bookings with today? It decides how we migrate your data. Please by the kick-off."))
  );
  if (a?.smartLocks === true) items.push(known("fact-locks", t("Smart Locks: ja, werden angebunden", "Smart locks: yes, will be connected")));
  return items;
}

/** Erste Checkliste (Phase Start) direkt nach der Annahme; Einrichtung und Go-live entstehen nach den Calls. */
export function buildChecklist(q: Quote, settings: QuoteSettings): OnboardingItem[] {
  const lang = q.language;
  const bookingUrl = settings.onboarding?.bookingUrl?.trim() || null;
  const base = (settings.onboarding?.items ?? [])
    .filter((item) => item.phase === "start" && applies(item, q))
    .map((item) => ({
      id: item.id,
      phase: item.phase,
      title: item.title[lang] || item.title.de,
      detail: item.detail[lang] || item.detail.de,
      owner: item.owner,
      link: item.link === "booking" ? bookingUrl : null,
      done: false,
      doneAt: null,
      doneBy: null
    }));
  // Nach dem Kick-off-Termin: was aus dem Demo-Call feststeht, dann der Rest
  return [...base.slice(0, 1), ...knownFacts(q), ...base.slice(1)];
}

export function progress(items: OnboardingItem[]): { done: number; total: number; percent: number } {
  const total = items.length;
  const done = items.filter((i) => i.done).length;
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 };
}

// ── Datenbank ────────────────────────────────────────────────────────

export async function createOnboarding(q: Quote, settings: QuoteSettings): Promise<Onboarding> {
  const acc = q.acceptance;
  const items = buildChecklist(q, settings);
  const steps: OnboardingStep[] = PHASES.map((phase, i) => ({
    phase,
    status: i === 0 ? "open" : "locked",
    protocol: null,
    meetingId: null,
    generatedAt: i === 0 ? new Date().toISOString() : null,
    sentAt: i === 0 ? new Date().toISOString() : null,
    completedAt: null
  }));
  const [row] = await sql<Row[]>`
    INSERT INTO onboardings (quote_id, language, address_form, company, contact_name, contact_email, ghl_contact_id,
      owner_name, owner_email, items, steps)
    VALUES (${q.id}, ${q.language}, ${q.texts.addressForm}, ${acc?.company || q.recipient.company || null},
      ${acc?.name || q.recipient.name || null}, ${acc?.email || q.recipient.email || null}, ${q.ghlContactId},
      ${q.contactPerson?.name || q.sentByName || q.ownerName || null}, ${q.contactPerson?.email || q.sentByEmail || q.ownerEmail || null},
      ${sql.json(items as never)}, ${sql.json(steps as never)})
    ON CONFLICT (quote_id) DO UPDATE SET updated_at = now()
    RETURNING *`;
  return toOnboarding(row);
}

export async function getOnboarding(id: string): Promise<Onboarding | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const rows = await sql<Row[]>`SELECT * FROM onboardings WHERE id = ${id}`;
  return rows.length ? toOnboarding(rows[0]) : null;
}

export async function getOnboardingByToken(token: string): Promise<Onboarding | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const rows = await sql<Row[]>`SELECT * FROM onboardings WHERE token = ${token}`;
  return rows.length ? toOnboarding(rows[0]) : null;
}

export async function getOnboardingByQuote(quoteId: string): Promise<Onboarding | null> {
  const rows = await sql<Row[]>`SELECT * FROM onboardings WHERE quote_id = ${quoteId}`;
  return rows.length ? toOnboarding(rows[0]) : null;
}

export async function listOnboardings(limit = 200): Promise<Onboarding[]> {
  const rows = await sql<Row[]>`
    SELECT * FROM onboardings ORDER BY (status = 'open') DESC, created_at DESC LIMIT ${limit}`;
  return rows.map(toOnboarding);
}

/**
 * Hakt einen Punkt ab oder öffnet ihn wieder. Kunden dürfen nur ihre eigenen und gemeinsame Punkte ändern;
 * das Team alle. Gibt die aktualisierte Checkliste zurück oder null, wenn der Punkt nicht geändert werden darf.
 */
export async function setItemDone(
  onboarding: Onboarding,
  itemId: string,
  done: boolean,
  by: { name: string; asCustomer: boolean }
): Promise<Onboarding | null> {
  const item = onboarding.items.find((i) => i.id === itemId);
  if (!item) return null;
  if (by.asCustomer && item.owner === "elev8") return null;
  const items = onboarding.items.map((i) =>
    i.id === itemId ? { ...i, done, doneAt: done ? new Date().toISOString() : null, doneBy: done ? by.name : null } : i
  );
  const [row] = await sql<Row[]>`
    UPDATE onboardings SET items = ${sql.json(items as never)}, updated_at = now()
    WHERE id = ${onboarding.id} RETURNING *`;
  return row ? toOnboarding(row) : null;
}

export async function setOnboardingStatus(id: string, status: Onboarding["status"]): Promise<Onboarding | null> {
  const [row] = await sql<Row[]>`
    UPDATE onboardings SET status = ${status}, live_at = ${status === "live" ? new Date().toISOString() : null}, updated_at = now()
    WHERE id = ${id} RETURNING *`;
  const result = row ? toOnboarding(row) : null;
  if (result?.ghlContactId) {
    const live = status === "live";
    if (live) await ghl.setContactFields(result.ghlContactId, { "contact.onboarding_status": "Live" }, { overwrite: true }).catch((e) => console.error("GHL onboarding_status:", e));
    // Opportunity in die passende Stufe: live = "Onboarded", wieder geöffnet = "Onboarding"
    const [q] = await sql<{ ghl_opportunity_id: string | null }[]>`SELECT ghl_opportunity_id FROM quotes WHERE id = ${result.quoteId}`.catch(() => []);
    if (q?.ghl_opportunity_id && ghl.ghlConfigured()) {
      const stage = live ? process.env.GHL_LIVE_STAGE_NAME || "Onboarded" : process.env.GHL_ONBOARDING_STAGE_NAME || "Onboarding";
      await ghl.moveOpportunityToStage(q.ghl_opportunity_id, result.ghlContactId, stage).then((r) => {
        if (!r.ok) void import("@/lib/platform/alerts").then((m) => m.reportProblem("GHL", `Opportunity nicht nach «${stage}» verschoben (${result.company})`, { level: "warning", detail: r.note, key: "stage-live", path: `/offerten/onboarding/${result.id}` }));
      }).catch((e) => console.error("GHL Opportunity-Stufe:", e));
    }
  }
  return result;
}

export async function saveChecklist(id: string, items: OnboardingItem[], steps: OnboardingStep[]): Promise<Onboarding | null> {
  const [row] = await sql<Row[]>`
    UPDATE onboardings SET items = ${sql.json(items as never)}, steps = ${sql.json(steps as never)}, updated_at = now()
    WHERE id = ${id} RETURNING *`;
  return row ? toOnboarding(row) : null;
}

/** Offenes Onboarding, zu dem eine der E-Mail-Adressen gehört (Kontakt der Annahme). */
export async function findOpenOnboardingByEmails(emails: string[]): Promise<Onboarding | null> {
  const list = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (!list.length) return null;
  const rows = await sql<Row[]>`
    SELECT * FROM onboardings
    WHERE status = 'open' AND lower(contact_email) IN ${sql(list)} AND steps @> '[{"status":"open"}]'::jsonb
    ORDER BY created_at DESC LIMIT 1`;
  return rows.length ? toOnboarding(rows[0]) : null;
}

/**
 * Terminlinks werden beim Anzeigen aus den aktuellen Einstellungen gesetzt, nicht beim Anlegen festgeschrieben:
 * Wer den Link später einträgt oder ändert, ändert ihn damit auch in laufenden Onboardings.
 */
export function withLinks(o: Onboarding, settings: QuoteSettings): Onboarding {
  const urls: Record<string, string | undefined> = {
    kickoff: settings.onboarding?.bookingUrl,
    "book-setup": settings.onboarding?.setupBookingUrl,
    "book-golive": settings.onboarding?.goliveBookingUrl
  };
  return { ...o, items: o.items.map((i) => (urls[i.id]?.trim() ? { ...i, link: urls[i.id]!.trim() } : i)) };
}
