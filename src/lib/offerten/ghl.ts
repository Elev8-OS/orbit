/**
 * GoHighLevel (LeadConnector) API v2.
 * Benötigt GHL_API_TOKEN (Private Integration Token der Subaccount-Location) und GHL_LOCATION_ID.
 * Nötige Scopes: contacts.readonly, contacts.write, opportunities.readonly, opportunities.write,
 * locations.readonly, locations/customFields.readonly, medias.write, users.readonly,
 * conversations.readonly, conversations/message.readonly, calendars/events.write (Demo-Call-Vorbereitung).
 * Der Token muss im Sub-Account (Location) selbst erstellt werden, nicht auf Agenturebene.
 */

const BASE = "https://services.leadconnectorhq.com";
const VERSION = "2021-07-28";

export function ghlConfigured(): boolean {
  return Boolean(process.env.GHL_API_TOKEN && process.env.GHL_LOCATION_ID);
}

const locationId = () => process.env.GHL_LOCATION_ID ?? "";

async function ghl<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${process.env.GHL_API_TOKEN}`);
  if (!headers.has("Version")) headers.set("Version", VERSION);
  headers.set("Accept", "application/json");
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const res = await fetch(`${BASE}${path}`, { ...init, headers, cache: "no-store", signal: AbortSignal.timeout(30_000) });
  const text = await res.text();
  const json = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const message = (json as { message?: string | string[] } | null)?.message;
    throw new Error(`GHL ${res.status}: ${Array.isArray(message) ? message.join("; ") : message ?? text.slice(0, 200)}`);
  }
  return json as T;
}

type RawContact = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  contactName?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  companyName?: string | null;
  address1?: string | null;
  city?: string | null;
  postalCode?: string | null;
  state?: string | null;
  country?: string | null;
  assignedTo?: string | null;
  customFields?: { id: string; value?: unknown; field_value?: unknown }[];
};

export type GhlContact = {
  id: string;
  name: string;
  firstName: string;
  email: string;
  phone: string;
  company: string;
  addressLines: string[];
  /** ISO-Ländercode laut GHL, z.B. "CH" oder "DE" */
  country: string;
  /** GHL-User-ID des Owners */
  assignedTo: string | null;
  custom: Record<string, unknown>;
};

const COUNTRY_NAMES: Record<string, string> = {
  CH: "Schweiz",
  DE: "Deutschland",
  AT: "Österreich",
  LI: "Liechtenstein",
  IT: "Italien",
  FR: "Frankreich",
  ID: "Indonesia"
};

let countryLookup: Map<string, string> | null = null;

/** ISO-Ländercode aus einem Code oder einem Ländernamen (Deutsch oder Englisch), sonst leer. */
export function countryCode(value: string | null | undefined): string {
  const v = (value ?? "").trim();
  if (!v) return "";
  if (/^[A-Za-z]{2}$/.test(v)) return v.toUpperCase();
  if (!countryLookup) {
    countryLookup = new Map();
    const names = [new Intl.DisplayNames(["en"], { type: "region" }), new Intl.DisplayNames(["de"], { type: "region" })];
    for (const a of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
      for (const b of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
        const code = a + b;
        for (const n of names) {
          const name = n.of(code);
          if (name && name !== code) countryLookup.set(name.toLowerCase(), code);
        }
      }
    }
    for (const [alias, code] of [["schweiz", "CH"], ["suisse", "CH"], ["svizzera", "CH"], ["österreich", "AT"], ["deutschland", "DE"], ["uk", "GB"]]) {
      countryLookup.set(alias, code);
    }
  }
  return countryLookup.get(v.toLowerCase()) ?? "";
}

const titleCase = (s: string) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

function toContact(c: RawContact): GhlContact {
  const firstName = c.firstName?.trim() ?? "";
  const name = [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || c.contactName || c.name || "";
  const cityLine = [c.postalCode, c.city].filter(Boolean).join(" ");
  const country = countryCode(c.country);
  const countryLine = [c.state, COUNTRY_NAMES[country] ?? c.country].filter(Boolean).join(", ");
  return {
    id: c.id,
    name: titleCase(name),
    firstName: titleCase(firstName),
    email: c.email ?? "",
    phone: c.phone ?? "",
    company: c.companyName ?? "",
    addressLines: [c.address1 ?? "", cityLine, countryLine].map((s) => s.trim()).filter(Boolean),
    country: /^[A-Z]{2}$/.test(country) ? country : "",
    assignedTo: c.assignedTo ?? null,
    custom: Object.fromEntries((c.customFields ?? []).map((f) => [f.id, f.value ?? f.field_value]))
  };
}

export async function findContactByEmail(email: string): Promise<GhlContact | null> {
  const params = new URLSearchParams({ locationId: locationId(), email });
  const data = await ghl<{ contact?: RawContact | null }>(`/contacts/search/duplicate?${params}`);
  if (!data.contact?.id) return null;
  return getContact(data.contact.id); // Duplikat-Suche liefert nicht alle Felder
}

export async function getContact(id: string): Promise<GhlContact | null> {
  try {
    const data = await ghl<{ contact: RawContact }>(`/contacts/${encodeURIComponent(id)}`);
    return toContact(data.contact);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("GHL 404")) return null;
    throw err;
  }
}

export async function searchContacts(q: string): Promise<GhlContact[]> {
  const data = await ghl<{ contacts: RawContact[] }>(`/contacts/search`, {
    method: "POST",
    body: JSON.stringify({ locationId: locationId(), pageLimit: 10, query: q })
  });
  return (data.contacts ?? []).map(toContact);
}

// ── Benutzerdefinierte Felder (über den fieldKey aufgelöst, damit IDs nicht im Code stehen) ──

let fieldCache: { at: number; byKey: Map<string, { id: string; dataType: string; name: string; options: string[] }> } | null = null;

async function customFields() {
  if (fieldCache && Date.now() - fieldCache.at < 10 * 60_000) return fieldCache.byKey;
  const data = await ghl<{ customFields: { id: string; fieldKey: string; dataType: string; name?: string; picklistOptions?: string[] }[] }>(
    `/locations/${locationId()}/customFields?model=all`
  );
  const byKey = new Map(data.customFields.map((f) => [f.fieldKey, { id: f.id, dataType: f.dataType, name: f.name ?? f.fieldKey, options: f.picklistOptions ?? [] }]));
  fieldCache = { at: Date.now(), byKey };
  return byKey;
}

export async function customValue(contact: GhlContact, fieldKey: string): Promise<unknown> {
  const field = (await customFields()).get(fieldKey);
  return field ? contact.custom[field.id] : undefined;
}

// ── Opportunities ───────────────────────────────────────────

export type GhlOpportunity = {
  id: string;
  name: string;
  pipelineId: string;
  pipelineStageId: string;
  status: string;
  monetaryValue: number | null;
  updatedAt: string | null;
};

export async function opportunitiesForContact(contactId: string): Promise<GhlOpportunity[]> {
  const params = new URLSearchParams({ location_id: locationId(), contact_id: contactId, limit: "20" });
  const data = await ghl<{ opportunities: Record<string, unknown>[] }>(`/opportunities/search?${params}`);
  return (data.opportunities ?? []).map((o) => ({
    id: String(o.id),
    name: String(o.name ?? ""),
    pipelineId: String(o.pipelineId ?? ""),
    pipelineStageId: String(o.pipelineStageId ?? ""),
    status: String(o.status ?? ""),
    monetaryValue: typeof o.monetaryValue === "number" ? o.monetaryValue : null,
    updatedAt: (o.updatedAt as string) ?? null
  }));
}

/** Offene Opportunity bevorzugen, sonst die zuletzt geänderte. */
export function pickOpportunity(list: GhlOpportunity[]): GhlOpportunity | null {
  const open = list.filter((o) => o.status === "open");
  const pool = open.length ? open : list;
  return [...pool].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))[0] ?? null;
}

export type GhlPipeline = { id: string; name: string; stages: { id: string; name: string }[] };

let pipelineCache: { at: number; list: GhlPipeline[] } | null = null;

export async function pipelines(): Promise<GhlPipeline[]> {
  if (pipelineCache && Date.now() - pipelineCache.at < 10 * 60_000) return pipelineCache.list;
  const data = await ghl<{ pipelines: GhlPipeline[] }>(`/opportunities/pipelines?locationId=${locationId()}`);
  pipelineCache = { at: Date.now(), list: data.pipelines };
  return data.pipelines;
}

export async function updateOpportunity(id: string, body: { pipelineStageId?: string; monetaryValue?: number }) {
  await ghl(`/opportunities/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(body) });
}

/** Legt einen Kontakt an oder aktualisiert den vorhandenen mit derselben E-Mail (Upsert, keine Duplikate). */
export async function upsertContact(input: {
  firstName: string;
  lastName: string;
  email: string;
  companyName: string;
  phone: string;
  country: string;
}): Promise<GhlContact> {
  const body: Record<string, unknown> = { locationId: locationId(), email: input.email, source: "Orbit Offerte", tags: ["orbit-offerte"] };
  if (input.firstName) body.firstName = input.firstName;
  if (input.lastName) body.lastName = input.lastName;
  if (input.companyName) body.companyName = input.companyName;
  if (input.phone) body.phone = input.phone;
  if (/^[A-Z]{2}$/.test(input.country)) body.country = input.country;
  const data = await ghl<{ contact: RawContact }>(`/contacts/upsert`, { method: "POST", body: JSON.stringify(body) });
  return toContact(data.contact);
}

/** Pipeline und Stufe für neue Opportunities: Name per Umgebungsvariable, sonst nach Sprache (DACH/Bali), sonst die erste. */
export async function newOpportunityTarget(lang: "de" | "en"): Promise<{ pipelineId: string; stageId: string } | null> {
  const list = await pipelines();
  const wantedPipeline = (process.env.GHL_NEW_OPPORTUNITY_PIPELINE_NAME || "").toLowerCase();
  const pipeline =
    (wantedPipeline && list.find((p) => p.name.toLowerCase() === wantedPipeline)) ||
    list.find((p) => (lang === "de" ? /dach/i : /bali/i).test(p.name)) ||
    list[0];
  if (!pipeline?.stages.length) return null;
  // Neue Opportunities entstehen nach einem geführten Demo-Call: Stufe "Demo Completed", sonst die erste
  const wantedStage = (process.env.GHL_NEW_OPPORTUNITY_STAGE_NAME || "Demo Completed").toLowerCase();
  const stage = pipeline.stages.find((s) => s.name.toLowerCase() === wantedStage) || pipeline.stages[0];
  return { pipelineId: pipeline.id, stageId: stage.id };
}

export async function createOpportunity(input: { contactId: string; name: string; pipelineId: string; stageId: string }): Promise<{ id: string }> {
  const data = await ghl<{ opportunity: { id: string } }>(`/opportunities/`, {
    method: "POST",
    body: JSON.stringify({
      locationId: locationId(),
      pipelineId: input.pipelineId,
      pipelineStageId: input.stageId,
      contactId: input.contactId,
      name: input.name,
      status: "open"
    })
  });
  return { id: data.opportunity.id };
}

// ── Ablage ──────────────────────────────────────────────────

export async function addNote(contactId: string, body: string): Promise<void> {
  await ghl(`/contacts/${encodeURIComponent(contactId)}/notes`, { method: "POST", body: JSON.stringify({ body }) });
}

/** Lädt eine Datei in die Mediathek der Location. Die zurückgegebene URL ist nicht erratbar, aber ohne Login abrufbar. */
export async function uploadToMedia(file: { name: string; data: Buffer; type: string }): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(file.data)], { type: file.type }), file.name);
  form.append("hosted", "false");
  form.append("name", file.name);
  const data = await ghl<{ fileId: string; url: string }>(`/medias/upload-file`, { method: "POST", body: form });
  return data.url;
}

/**
 * Lädt eine Datei direkt in ein Datei-Feld (FILE_UPLOAD) des Kontakts. Die Datei erscheint dann im Kontakt
 * unter diesem Feld. Gibt null zurück, wenn das Feld nicht existiert.
 */
export async function uploadToContactField(
  contactId: string,
  fieldKey: string,
  file: { name: string; data: Buffer; type: string }
): Promise<string | null> {
  const field = (await customFields()).get(fieldKey);
  if (!field) return null;
  const form = new FormData();
  form.append(`${field.id}_${crypto.randomUUID()}`, new Blob([new Uint8Array(file.data)], { type: file.type }), file.name);
  const params = new URLSearchParams({ contactId, locationId: locationId() });
  const data = await ghl<{ uploadedFiles?: Record<string, string> }>(`/forms/upload-custom-files?${params}`, {
    method: "POST",
    body: form
  });
  return Object.values(data.uploadedFiles ?? {})[0] ?? "";
}

/** Benutzerdefinierte Felder eines Kontakts mit Name und Wert, leere ausgelassen. */
export async function contactFieldList(contact: GhlContact): Promise<{ label: string; value: string }[]> {
  const byId = new Map([...(await customFields()).values()].map((f) => [f.id, f.name]));
  return Object.entries(contact.custom)
    .map(([id, v]) => ({ label: byId.get(id) ?? "", value: Array.isArray(v) ? v.join(", ") : typeof v === "object" || v == null ? "" : String(v).trim() }))
    .filter((f) => f.label && f.value);
}

/** Setzt ein Textfeld am Kontakt über seinen fieldKey. Gibt false zurück, wenn das Feld nicht existiert. */
export async function setContactField(contactId: string, fieldKey: string, value: string): Promise<boolean> {
  const field = (await customFields()).get(fieldKey);
  if (!field) return false;
  await ghl(`/contacts/${encodeURIComponent(contactId)}`, { method: "PUT", body: JSON.stringify({ customFields: [{ id: field.id, field_value: value }] }) });
  return true;
}

/**
 * Setzt Felder am Kontakt (Text, Großer Text, Einzelauswahl mit bekanntem Wert). Standard: nur leere Felder,
 * damit Angaben aus Formularen oder von Hand bleiben. Mit overwrite gewinnt der neue Wert (genauere Angaben
 * aus dem Call). Fehlende oder andersartige Felder werden übersprungen. Gibt die gesetzten Keys zurück.
 */
export async function setContactFields(
  contactId: string,
  values: Record<string, string | null | undefined>,
  opts: { overwrite?: boolean } = {}
): Promise<string[]> {
  const contact = await getContact(contactId);
  if (!contact) return [];
  const fields = await customFields();
  const updates: { id: string; field_value: string }[] = [];
  const set: string[] = [];
  for (const [key, raw] of Object.entries(values)) {
    const value = raw?.trim();
    const field = fields.get(key);
    if (!value || !field) continue;
    if (field.dataType === "SINGLE_OPTIONS" ? !field.options.includes(value) : !["TEXT", "LARGE_TEXT"].includes(field.dataType)) continue;
    const current = contact.custom[field.id];
    const has = current != null && String(Array.isArray(current) ? current.join("") : current).trim() !== "";
    if (has && (!opts.overwrite || String(current).trim() === value)) continue;
    updates.push({ id: field.id, field_value: value });
    set.push(key);
  }
  if (updates.length) await ghl(`/contacts/${encodeURIComponent(contactId)}`, { method: "PUT", body: JSON.stringify({ customFields: updates }) });
  return set;
}

/** Schreibt einen Text in die Beschreibung eines Termins (erscheint, wo GHL die Beschreibung in Einladungen übernimmt). */
export async function updateAppointmentDescription(appointmentId: string, description: string): Promise<void> {
  await ghl(`/calendars/events/appointments/${encodeURIComponent(appointmentId)}`, {
    method: "PUT",
    headers: { Version: APPOINTMENT_VERSION },
    body: JSON.stringify({ description, toNotify: false })
  });
}

export const APPOINTMENT_MARKER = "Call-Vorbereitung:";
/** GHL kürzt das Notizfeld eines Termins bei etwa 255 Zeichen. */
const APPOINTMENT_NOTES_MAX = 250;

/**
 * Hängt einen Text an das Notizfeld des Termins (in GHL die Beschreibung des Termins). Das Feld fasst nur rund 255
 * Zeichen, deshalb bekommt `build` das freie Budget und liefert einen passenden Text. Was schon im Feld steht, etwa
 * Angaben aus dem Buchungsformular, bleibt erhalten (bei Bedarf gekürzt). Ein zweiter Aufruf ergänzt nichts doppelt.
 */
export async function appendToAppointmentNotes(appointmentId: string, build: (budget: number) => string): Promise<void> {
  const path = `/calendars/events/appointments/${encodeURIComponent(appointmentId)}`;
  const data = await ghl<{ appointment?: Record<string, unknown>; event?: Record<string, unknown> } & Record<string, unknown>>(path, { headers: { Version: APPOINTMENT_VERSION } });
  const current = (data.appointment ?? data.event ?? data) as Record<string, unknown>;
  let existing = String(current.description ?? current.notes ?? "").replace(/\s+/g, " ").trim();
  if (existing.includes(APPOINTMENT_MARKER)) return;
  if (existing.length > 70) existing = `${existing.slice(0, 67).trimEnd()}…`;
  const sep = existing ? "\n" : "";
  const text = build(APPOINTMENT_NOTES_MAX - existing.length - sep.length);
  const description = `${text}${sep}${existing}`.slice(0, APPOINTMENT_NOTES_MAX + 5);
  // Ort und Meeting-Link des Termins mitgeben, damit GHL sie beim Speichern nicht neu setzt oder leert
  const address = String(current.address ?? "").trim();
  const locationType = String(current.meetingLocationType ?? "").trim();
  await ghl(path, {
    method: "PUT",
    headers: { Version: APPOINTMENT_VERSION },
    body: JSON.stringify({ description, toNotify: false, ...(address ? { address } : {}), ...(locationType ? { meetingLocationType: locationType } : {}) })
  });
}

const APPOINTMENT_VERSION = "2021-04-15";

export type GhlAppointment = { id: string; title: string; calendarId: string; startTime: string; endTime: string; status: string; assignedUserId: string | null };

export async function contactAppointments(contactId: string): Promise<GhlAppointment[]> {
  const data = await ghl<{ events?: Record<string, unknown>[] }>(`/contacts/${encodeURIComponent(contactId)}/appointments`, { headers: { Version: APPOINTMENT_VERSION } });
  return (data.events ?? []).map((e) => ({
    id: String(e.id ?? ""),
    title: String(e.title ?? ""),
    calendarId: String(e.calendarId ?? ""),
    startTime: String(e.startTime ?? ""),
    endTime: String(e.endTime ?? ""),
    status: String(e.appointmentStatus ?? e.status ?? ""),
    assignedUserId: e.assignedUserId ? String(e.assignedUserId) : null
  }));
}

/** Setzt den Terminstatus. toNotify true lässt die Follow-up-Automationen in GHL laufen. */
export async function setAppointmentStatus(appointmentId: string, status: "showed" | "noshow" | "cancelled"): Promise<void> {
  await ghl(`/calendars/events/appointments/${encodeURIComponent(appointmentId)}`, {
    method: "PUT",
    headers: { Version: APPOINTMENT_VERSION },
    body: JSON.stringify({ appointmentStatus: status, toNotify: true })
  });
}

export function contactUrl(contactId: string): string {
  return `https://app.gohighlevel.com/v2/location/${locationId()}/contacts/detail/${contactId}`;
}

/** Setzt Tags am Kontakt (bestehende bleiben). Damit lassen sich GHL-Workflows auslösen, z.B. "onboarding-start". */
export async function addTags(contactId: string, tags: string[]): Promise<void> {
  await ghl(`/contacts/${encodeURIComponent(contactId)}/tags`, { method: "POST", body: JSON.stringify({ tags }) });
}

export async function updateOpportunityStatus(id: string, status: "won" | "lost" | "open"): Promise<void> {
  await ghl(`/opportunities/${encodeURIComponent(id)}/status`, { method: "PUT", body: JSON.stringify({ status }) });
}

// ── Owner des Kontakts ──────────────────────────────────────

export type GhlUser = { id: string; name: string; email: string; phone: string };

const userCache = new Map<string, { at: number; user: GhlUser }>();

export async function getUser(id: string): Promise<GhlUser | null> {
  const cached = userCache.get(id);
  if (cached && Date.now() - cached.at < 30 * 60_000) return cached.user;
  try {
    const u = await ghl<Record<string, unknown>>(`/users/${encodeURIComponent(id)}`);
    const user: GhlUser = {
      id,
      name: String(u.name ?? [u.firstName, u.lastName].filter(Boolean).join(" ") ?? "").trim(),
      email: String(u.email ?? ""),
      phone: String(u.phone ?? "")
    };
    userCache.set(id, { at: Date.now(), user });
    return user;
  } catch (err) {
    console.error(`GHL-User ${id}:`, err);
    return null;
  }
}

// ── Bisherige Kommunikation (Kontext für persönliche Texte) ──

export type HistoryItem = { at: string; kind: "note" | "message"; channel?: string; direction?: string; text: string };

const clean = (s: string) =>
  s
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export async function contactNotes(contactId: string): Promise<HistoryItem[]> {
  const data = await ghl<{ notes?: { body?: string; dateAdded?: string }[] }>(
    `/contacts/${encodeURIComponent(contactId)}/notes`
  );
  return (data.notes ?? [])
    .filter((n) => n.body && !n.body.startsWith("Offerte OF-"))
    .map((n) => ({ at: n.dateAdded ?? "", kind: "note" as const, text: clean(n.body ?? "").slice(0, 1500) }));
}

/** Letzte Nachrichten (E-Mail, SMS, WhatsApp …) mit dem Kontakt, neueste zuerst. */
export async function contactMessages(contactId: string, max = 30): Promise<HistoryItem[]> {
  const params = new URLSearchParams({ locationId: locationId(), contactId, limit: "5" });
  const convs = await ghl<{ conversations?: { id: string }[] }>(`/conversations/search?${params}`);
  const items: HistoryItem[] = [];
  for (const conv of (convs.conversations ?? []).slice(0, 3)) {
    const data = await ghl<{
      messages?: { messages?: { body?: string; dateAdded?: string; direction?: string; messageType?: string }[] };
    }>(`/conversations/${encodeURIComponent(conv.id)}/messages?limit=20`);
    for (const m of data.messages?.messages ?? []) {
      const text = clean(m.body ?? "");
      if (!text) continue;
      items.push({
        at: m.dateAdded ?? "",
        kind: "message",
        channel: (m.messageType ?? "").replace(/^TYPE_/, "").toLowerCase(),
        direction: m.direction,
        text: text.slice(0, 1200)
      });
    }
  }
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, max);
}

// ── Verbindung prüfen ───────────────────────────────────────

export async function checkConnection(): Promise<{ ok: boolean; detail: string }> {
  if (!ghlConfigured()) return { ok: false, detail: "GHL_API_TOKEN oder GHL_LOCATION_ID fehlt" };
  try {
    const data = await ghl<{ location?: { name?: string } }>(`/locations/${locationId()}`);
    return { ok: true, detail: data.location?.name ?? locationId() };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/does not have access to this location/i.test(msg)) {
      return {
        ok: false,
        detail:
          "Der Token gehört nicht zu dieser Location. Den Private Integration Token im Elev8-Sub-Account erstellen (nicht auf Agenturebene) und GHL_LOCATION_ID prüfen."
      };
    }
    if (/GHL 401/.test(msg)) return { ok: false, detail: "Token ungültig oder abgelaufen" };
    return { ok: false, detail: msg };
  }
}

/**
 * Verschiebt die Opportunity der Offerte in eine Stufe ihrer Pipeline (nach Name, z.B. "Onboarded").
 * Mit forwardOnly nie rückwärts: Steht sie schon in dieser oder einer späteren Stufe, bleibt sie dort.
 */
export async function moveOpportunityToStage(opportunityId: string, contactId: string, stageName: string, forwardOnly = false): Promise<{ ok: boolean; note: string }> {
  const opp = (await opportunitiesForContact(contactId)).find((o) => o.id === opportunityId);
  if (!opp) return { ok: false, note: "Opportunity nicht gefunden" };
  const pipeline = (await pipelines()).find((p) => p.id === opp.pipelineId);
  const stages = pipeline?.stages ?? [];
  const stage = stages.find((st) => st.name.toLowerCase() === stageName.toLowerCase());
  if (!stage) return { ok: false, note: `Stufe „${stageName}“ nicht in der Pipeline „${pipeline?.name ?? opp.pipelineId}“` };
  if (opp.pipelineStageId === stage.id) return { ok: true, note: "schon in dieser Stufe" };
  if (forwardOnly && stages.findIndex((st) => st.id === opp.pipelineStageId) > stages.findIndex((st) => st.id === stage.id)) return { ok: true, note: "steht schon weiter hinten" };
  await updateOpportunity(opportunityId, { pipelineStageId: stage.id });
  return { ok: true, note: `verschoben nach ${stage.name}` };
}

/** Schreibt ein benutzerdefiniertes Feld der Opportunity (über den fieldKey, z.B. "opportunity.kickoff_call"). */
export async function setOpportunityField(opportunityId: string, fieldKey: string, value: string): Promise<{ ok: boolean; note: string }> {
  const field = (await customFields()).get(fieldKey);
  if (!field) return { ok: false, note: `Feld „${fieldKey}“ nicht gefunden` };
  await ghl(`/opportunities/${encodeURIComponent(opportunityId)}`, { method: "PUT", body: JSON.stringify({ customFields: [{ id: field.id, field_value: value }] }) });
  return { ok: true, note: "gesetzt" };
}

let calendarCache: { at: number; byId: Map<string, string> } | null = null;

/** Kalender des Kontos: ID → Name (10 Minuten gemerkt) */
export async function calendarNames(): Promise<Map<string, string>> {
  if (calendarCache && Date.now() - calendarCache.at < 10 * 60_000) return calendarCache.byId;
  const data = await ghl<{ calendars?: { id: string; name?: string }[] }>(`/calendars/?locationId=${locationId()}`, { headers: { Version: APPOINTMENT_VERSION } });
  const byId = new Map((data.calendars ?? []).map((c) => [c.id, c.name ?? ""]));
  calendarCache = { at: Date.now(), byId };
  return byId;
}

/** Stufennamen der Pipeline, überschreibbar per Variable */
export const STAGE = {
  demoCompleted: () => process.env.GHL_STAGE_DEMO_COMPLETED || "Demo Completed",
  noShow: () => process.env.GHL_STAGE_NOSHOW || "Demo No-Show",
  lost: () => process.env.GHL_STAGE_LOST || "Closed Lost"
};

/**
 * Führt die offene Opportunity des Kontakts in eine Stufe (nie rückwärts), damit die Workflows in GHL (Nurturing) richtig auslösen.
 * Wirft nie: Wer die Stufe nicht findet oder keine Opportunity hat, bekommt ok=false mit Grund.
 */
export async function moveContactOpportunity(contactId: string, stageName: string): Promise<{ ok: boolean; note: string }> {
  try {
    const opp = pickOpportunity(await opportunitiesForContact(contactId));
    if (!opp) return { ok: false, note: "keine Opportunity" };
    if (opp.status !== "open") return { ok: true, note: `Opportunity ist ${opp.status}, nicht verschoben` };
    return await moveOpportunityToStage(opp.id, contactId, stageName, true);
  } catch (err) {
    return { ok: false, note: err instanceof Error ? err.message : String(err) };
  }
}
