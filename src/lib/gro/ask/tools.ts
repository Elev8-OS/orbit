import { call, type Creds, type LiveListing } from "../elev8";
import { keep, liveListings } from "../live";
import type { Tenant } from "../types";

/**
 * Nur lesende Elev8-Tools, die der GRO-Chat Claude anbieten darf. Der Elev8-Zugang gilt für den ganzen Mandanten,
 * deshalb wird jedes Ergebnis hier gefiltert: Listings ausserhalb des Tag-Filters des Mandanten verlassen diese Datei nie.
 */

type Schema = { type: "object"; properties: Record<string, unknown>; required?: string[] };
export type AskTool = { name: string; description: string; input_schema: Schema };

const date = (d: string) => ({ type: "string", description: d });
const range = { from_date: date("Von-Datum YYYY-MM-DD, inklusive"), to_date: date("Bis-Datum YYYY-MM-DD, inklusive") };
const days = { days_ahead: { type: "integer", minimum: 1, maximum: 60, description: "Wie viele Tage ab heute (1 bis 60)" } };
const listingRef = { listing: { type: "string", description: "Name des Listings, auch Teilname oder interner Name" } };

export const ASK_TOOLS: AskTool[] = [
  { name: "get_current_bookings", description: "Alle Gäste, die heute im Haus sind (aktive Reservierungen).", input_schema: { type: "object", properties: {} } },
  {
    name: "get_reservations_by_period",
    description: "Reservierungen in einem Zeitraum. date_field: check_in (Anreisen, Standard), check_out (Abreisen) oder booked_at (wann gebucht wurde).",
    input_schema: { type: "object", properties: { ...range, date_field: { type: "string", enum: ["check_in", "check_out", "booked_at"] } }, required: ["from_date", "to_date"] }
  },
  { name: "get_guest_arrival_details", description: "Gästeliste mit Anreisedaten (Name, Herkunft, Kanal, Flug, Anzahl Gäste, Nächte) für Anreisen im Zeitraum, einschliesslich heute.", input_schema: { type: "object", properties: range, required: ["from_date", "to_date"] } },
  { name: "get_upcoming_checkins", description: "Anreisen in den nächsten N Tagen (beginnt morgen; für heute get_guest_arrival_details).", input_schema: { type: "object", properties: days, required: ["days_ahead"] } },
  { name: "get_upcoming_checkouts", description: "Abreisen in den nächsten N Tagen.", input_schema: { type: "object", properties: days, required: ["days_ahead"] } },
  { name: "get_unverified_guests", description: "Kommende Reservierungen, bei denen die Gästeverifizierung (Online-Check-in) noch nicht abgeschlossen ist.", input_schema: { type: "object", properties: days, required: ["days_ahead"] } },
  { name: "get_listings_overview", description: "Alle aktiven Listings mit Titel, Ort, maximaler Kapazität, Ausstattung, Schlosstyp und Kontaktdaten.", input_schema: { type: "object", properties: {} } },
  { name: "get_listing_tags", description: "Tags je Listing (z. B. Villa, Pool).", input_schema: { type: "object", properties: {} } },
  { name: "get_listing_questionnaire", description: "Wissensbasis zu EINEM Listing: Check-in und Check-out, Hausregeln, Ausstattung, Abläufe. Zeigt auch, welche Fragen noch unbeantwortet sind.", input_schema: { type: "object", properties: listingRef, required: ["listing"] } },
  { name: "get_listing_documents", description: "Dokumente und Quellen zu EINEM Listing (Hausanleitung, Mietvertrag, Willkommensbrief).", input_schema: { type: "object", properties: listingRef, required: ["listing"] } },
  { name: "get_guest_feedback", description: "Bewertungen und Gästefeedback im Zeitraum.", input_schema: { type: "object", properties: range, required: ["from_date", "to_date"] } },
  { name: "get_blocked_dates", description: "Nicht buchbare Nächte je Listing im Zeitraum (belegt, gesperrt). Maximal 365 Tage.", input_schema: { type: "object", properties: range, required: ["from_date", "to_date"] } },
  { name: "get_upcoming_gaps", description: "Listings mit freien Nächten in den nächsten N Tagen.", input_schema: { type: "object", properties: days, required: ["days_ahead"] } },
  { name: "get_pending_tasks", description: "Offene Aufgaben (nicht gestartet oder in Arbeit), nach Priorität sortiert.", input_schema: { type: "object", properties: range, required: ["from_date", "to_date"] } }
];

const MAX_ROWS = 150;
const MAX_CHARS = 28_000;
const iso = /^\d{4}-\d{2}-\d{2}$/;
const lc = (s: unknown) => String(s ?? "").toLowerCase();

export type ToolOutcome = { text: string; isError: boolean };
const fail = (text: string): ToolOutcome => ({ text, isError: true });

/** Löst einen Listing-Namen auf genau ein erlaubtes Listing auf */
async function resolveListing(t: Tenant, creds: Creds | null, allowed: Set<string> | null, query: string): Promise<LiveListing | string> {
  const q = lc(query).trim();
  if (!q) return "Listing fehlt";
  const all = await liveListings(t, creds);
  if (!all.ok) return all.error;
  const hits = keep(all.rows, allowed).filter((l) => lc(l.listing_name).includes(q) || lc(l.internal_name).includes(q));
  if (hits.length === 1) return hits[0];
  if (!hits.length) return `Kein Listing zu „${query}“ gefunden`;
  const exact = hits.filter((l) => lc(l.listing_name) === q || lc(l.internal_name) === q);
  if (exact.length === 1) return exact[0];
  return `„${query}“ passt auf mehrere Listings: ${hits.slice(0, 8).map((l) => l.listing_name).join(", ")}. Bitte genauer angeben.`;
}

/** Entfernt Zeilen fremder Listings. Mit Tag-Filter fliegen auch Zeilen ohne erkennbares Listing raus (fail closed). */
function scope(rows: Record<string, unknown>[], allowed: Set<string> | null): Record<string, unknown>[] {
  if (!allowed) return rows;
  return rows.filter((r) => typeof r.listing_name === "string" && allowed.has(r.listing_name as string));
}

function pack(rows: unknown[]): ToolOutcome {
  const shown = rows.slice(0, MAX_ROWS);
  let text = JSON.stringify({ count: rows.length, rows: shown });
  let note = rows.length > shown.length ? `Nur die ersten ${shown.length} von ${rows.length} Zeilen.` : "";
  if (text.length > MAX_CHARS) {
    let n = shown.length;
    while (n > 1 && JSON.stringify({ count: rows.length, rows: shown.slice(0, n) }).length > MAX_CHARS) n = Math.floor(n / 2);
    text = JSON.stringify({ count: rows.length, rows: shown.slice(0, n) });
    note = `Nur die ersten ${n} von ${rows.length} Zeilen (zu gross). Zeitraum oder Frage eingrenzen.`;
  }
  return { text: note ? `${text}\n${note}` : text, isError: false };
}

export async function runTool(t: Tenant, creds: Creds | null, allowed: Set<string> | null, name: string, input: Record<string, unknown>): Promise<ToolOutcome> {
  const def = ASK_TOOLS.find((x) => x.name === name);
  if (!def) return fail(`Unbekanntes Tool ${name}`);
  const args: Record<string, unknown> = {};

  for (const k of ["from_date", "to_date"]) {
    if (k in def.input_schema.properties) {
      const v = String(input[k] ?? "");
      if (!iso.test(v)) return fail(`${k} muss YYYY-MM-DD sein`);
      args[k] = v;
    }
  }
  if ("days_ahead" in def.input_schema.properties) {
    const n = Math.round(Number(input.days_ahead));
    if (!Number.isFinite(n) || n < 1 || n > 60) return fail("days_ahead muss zwischen 1 und 60 liegen");
    args.days_ahead = n;
  }
  // Elev8 verlangt diese Felder; ein leerer String heisst "kein Filter" (gegen den MCP-Server geprüft)
  if (name === "get_blocked_dates" || name === "get_pending_tasks") {
    args.listing_tag = "";
    args.listing_name = "";
  }
  if (name === "get_reservations_by_period") {
    const f = String(input.date_field ?? "check_in");
    if (!["check_in", "check_out", "booked_at"].includes(f)) return fail("date_field ungültig");
    args.date_field = f;
  }

  try {
    if (name === "get_listing_questionnaire" || name === "get_listing_documents") {
      const l = await resolveListing(t, creds, allowed, String(input.listing ?? ""));
      if (typeof l === "string") return fail(l);
      const r = await call(t, creds, name, { listing_id: l.listing_id, listing_name: l.listing_name });
      return r.ok ? pack(r.rows) : fail(r.error);
    }
    const r = await call(t, creds, name, args);
    if (!r.ok) return fail(r.error);
    return pack(scope(r.rows, allowed));
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}
