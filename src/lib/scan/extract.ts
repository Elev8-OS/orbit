import type { ExtractedContact } from "./types";
import { normalizeUrl } from "./url";
import { MULTI_TYPES, OPTION_TYPES, deriveCrm, parseUnits, type CrmField } from "./crm";
import { QUIZ_ANSWERS, UNIT_RANGES, isQuiz, isUnitRange, normalizeTicket, type ContestInfo } from "./contest";

/**
 * Liest eine Visitenkarte (Vorder- und optional Rückseite) oder ein LinkedIn-Profil-Foto mit Claude aus.
 * Prompt, Modell und Grössenlimits liegen hier auf dem Server; der Browser schickt nur die Bilder.
 * Benötigt ANTHROPIC_API_KEY (wie Offerten). Modell über SCAN_MODEL oder ANTHROPIC_MODEL überschreibbar.
 */

export function claudeConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

/** Maximale Bildgrösse pro Seite (Base64), der Browser verkleinert auf 1600 px → typischerweise 200–500 KB */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** Felder, die als unsicher markiert werden können */
export const UNCERTAIN_FIELDS = [
  "firstName", "lastName", "email", "phone", "mobile", "company", "title", "website", "street", "city", "postalCode", "linkedin",
  "units", "pms"
];

const TOOL_NAME = "contact_extracted";

/** Schema für die GHL-Auswahlfelder, die Claude direkt wählt (Art "ai") */
function crmSchema(fields: CrmField[]) {
  const properties: Record<string, unknown> = {};
  for (const f of fields.filter((x) => x.kind === "ai")) {
    const description = [f.name, f.hint].filter(Boolean).join(" – ");
    if (OPTION_TYPES.includes(f.type) && f.options.length) {
      properties[f.key] = MULTI_TYPES.includes(f.type)
        ? { type: "array", items: { type: "string", enum: f.options }, description }
        : { type: ["string", "null"], enum: [...f.options, null], description };
    } else {
      properties[f.key] = { type: ["string", "null"], description };
    }
  }
  return properties;
}

function buildTool(fields: CrmField[]) {
  const crm = crmSchema(fields);
  return {
    ...TOOL,
    input_schema: {
      ...TOOL.input_schema,
      properties: {
        ...TOOL.input_schema.properties,
        ...(Object.keys(crm).length
          ? { crm: { type: "object", properties: crm, description: "CRM fields; omit or leave empty what the card does not show" } }
          : {})
      }
    }
  };
}

const TOOL = {
  name: TOOL_NAME,
  description: "Die aus dem Bild gelesenen Kontaktdaten.",
  input_schema: {
    type: "object",
    properties: {
      firstName: { type: ["string", "null"] },
      lastName: { type: ["string", "null"] },
      email: { type: ["string", "null"] },
      phone: { type: ["string", "null"], description: "Festnetz, E.164" },
      mobile: { type: ["string", "null"], description: "Mobil, E.164" },
      company: { type: ["string", "null"] },
      title: { type: ["string", "null"], description: "Position / Funktion" },
      website: { type: ["string", "null"] },
      street: { type: ["string", "null"] },
      city: { type: ["string", "null"] },
      state: { type: ["string", "null"] },
      postalCode: { type: ["string", "null"] },
      country: { type: ["string", "null"], description: "Ausgeschriebener Ländername auf Englisch" },
      timezone: { type: ["string", "null"], description: "IANA, z. B. Europe/Zurich" },
      linkedin: { type: ["string", "null"], description: "Vollständige LinkedIn-URL, nur wenn sichtbar" },
      industry: { type: ["string", "null"] },
      language: { type: ["string", "null"], description: "ISO 639-1, z. B. de" },
      roleTags: { type: "array", items: { type: "string" } },
      notes: { type: ["string", "null"] },
      sourceType: { type: "string", enum: ["business_card", "linkedin_profile", "contest_form", "other"] },
      contest: {
        type: "object",
        description: "Only for a raffle / prize-draw entry (printed entry card or a note clearly meant as an entry); omit otherwise",
        properties: {
          isEntry: { type: "boolean" },
          quizAnswer: { type: ["string", "null"], enum: [...QUIZ_ANSWERS.map((q) => q.value), null], description: "Ticked answer to 'What is the Elev8 Suite?'" },
          unitRange: { type: ["string", "null"], enum: [...UNIT_RANGES.map((u) => u.value), null], description: "Ticked range of rental units" },
          consentMarketing: { type: ["boolean", "null"], description: "Marketing/updates box ticked (true), visibly not ticked (false), not on the card (null)" },
          consentTerms: { type: ["boolean", "null"], description: "Terms box ticked or signed (true), visibly empty (false), not on the card (null)" },
          preferredChannel: { type: ["string", "null"], enum: ["whatsapp", "email", null] },
          ticket: { type: ["string", "null"], description: "Ticket number printed or written on the card, e.g. E8-123 456" }
        },
        required: ["isEntry"]
      },
      handwritten: { type: "boolean", description: "true, wenn Kontaktdaten ganz oder teilweise von Hand geschrieben sind" },
      units: {
        type: ["integer", "null"],
        description: "Number of rental units / properties / villas / rooms the person or company manages, only when stated (\"25 villas\", \"120+ units\" → 120)"
      },
      pms: {
        type: ["string", "null"],
        description: "Property management system / channel manager they use, product name as seen (e.g. Guesty, Hostaway, Smoobu); \"none\" if they use none or only Excel"
      },
      uncertain: {
        type: "array",
        items: { type: "string", enum: UNCERTAIN_FIELDS },
        description: "Felder, deren Lesung unsicher ist"
      }
    },
    required: ["firstName", "lastName", "sourceType"]
  }
};

const ROLE_VOCAB = [
  "c-level", "founder", "co-founder", "owner", "executive", "vp", "director", "manager", "lead", "senior", "junior",
  "sales", "marketing", "engineering", "product", "operations", "finance", "hr", "legal", "design", "consulting",
  "assistant", "intern"
];

function prompt(hasBack: boolean, fields: CrmField[]): string {
  const ai = fields.filter((f) => f.kind === "ai");
  const crmRules = ai.length
    ? `\n- crm: fill only the CRM fields the card clearly supports, choosing from the given options (${ai.map((f) => f.name).join(", ")}). Leave the rest out.`
    : "";
  return `You extract contact data from images for a CRM. The image is either
(A) a business card${hasBack ? " – image 1 is the FRONT, image 2 the BACK; merge both sides into one contact, preferring the more complete value when both sides differ" : ""}, or
(B) a photo or screenshot of a LinkedIn profile (circular photo, large name, headline below), or
(C) a RAFFLE ENTRY: Elev8's printed entry card (prize draw / Gewinnspiel / Verlosung / lucky draw, quiz "Was ist die Elev8-Suite?" /
"What is the Elev8 Suite?" with tick boxes, unit ranges, consent boxes) or a handwritten slip clearly meant as an entry
("für die Verlosung", "raffle", "lucky draw", a ticket number). Use sourceType contest_form for printed entry cards.
Cards may be partly or fully HANDWRITTEN (a blank card, a napkin, a note with name, email and phone). Read handwriting as carefully as print.

Decide which, then extract what is visible. Rules:
- A field that is not visible is null. Invent nothing factual.
- phone = landline, mobile = cellular; a single unclear number goes to phone. Normalise both to E.164 with country code (infer the prefix from country or city when it is missing; if unsure keep as printed).
- street holds only the street line; city only the city; postalCode as a string; state = state/province/canton; country = full English name.
- timezone = best IANA guess from city/country.
- linkedin only when the URL is visible (address bar, QR label, printed). Never derive it from the name.
- For LinkedIn headlines like "Head of Sales at Elev8" split into title and company; without "at" the whole headline is the title.
- industry = one short English label inferred from company, title and slogan (e.g. Hospitality, Real Estate, SaaS). null if unclear.
- language = best guess of the person's primary language (ISO 639-1) from country, script and visible hints.
- roleTags = 1–3 lowercase labels for seniority/function from this list only: ${ROLE_VOCAB.join(", ")}. Empty array if unclear.
- notes = slogans, About text, anything useful that fits nowhere else.
- Handwriting: set handwritten=true. For ambiguous characters (0/o, 1/l/I, rn/m, u/v, 5/s, 7/1) choose the most plausible reading
  in context – emails usually end in a real domain (gmail.com, outlook.com, the company website), phone numbers have the usual length for the country.
- If a reading is still doubtful, put the field name into uncertain (only these names: ${UNCERTAIN_FIELDS.join(", ")}). Do not list fields you read clearly.
- units: only when a portfolio size is stated – on the card ("Managing 40 villas", "120+ units", "12 Apartments") or in a handwritten
  note ("12 units", "30 Villen"). Use the number (\"120+\" → 120, a range \"20–30\" → the upper value). Never guess from company size.
- pms: only when visible – a software logo or "powered by …" / partner badge for the PMS they use, or a handwritten note ("Guesty",
  "uses Smoobu", "nur Excel" → none). If the card belongs to an employee of a software vendor, their own product is NOT their PMS: pms = null.${crmRules}
- contest: only for (C) or a business card that clearly says it is an entry (e.g. "Gewinnspiel" written on it). Set isEntry=true and
  read the ticked boxes: quizAnswer (${QUIZ_ANSWERS.map((q) => `${q.value} = "${q.label}"`).join(", ")}), unitRange
  (${UNIT_RANGES.map((u) => u.value).join(", ")}), consentMarketing, consentTerms, preferredChannel (WhatsApp or e-mail box),
  ticket. An ordinary business card without such a hint gets no contest object.
- Handwritten remarks on a printed card (e.g. "demo in March", "12 units", "call back Tuesday") are NOT contact data: put them into notes,
  prefixed with "Handnotiz: ". Only treat handwritten text as contact data when it clearly is (an added mobile number, a corrected email).
  Units and PMS from such a note go into units/pms as well (keep the note too).
Answer by calling the tool contact_extracted exactly once.`;
}

type Block = { type: string; name?: string; input?: unknown; text?: string };

const str = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t : null;
};

function normalise(raw: unknown, fields: CrmField[] = []): ExtractedContact {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const roleTags = Array.isArray(o.roleTags)
    ? o.roleTags.map((t) => String(t).toLowerCase().trim()).filter((t) => ROLE_VOCAB.includes(t))
    : [];
  const units = parseUnits(o.units);
  const pms = str(o.pms);
  const crm = deriveCrm(fields, units, pms, o.crm && typeof o.crm === "object" ? (o.crm as Record<string, unknown>) : {});
  const sourceType =
    o.sourceType === "linkedin_profile" ? "linkedin_profile" : o.sourceType === "contest_form" ? "contest_form" : o.sourceType === "other" ? "other" : "business_card";
  const c = o.contest && typeof o.contest === "object" ? (o.contest as Record<string, unknown>) : null;
  const bool = (v: unknown) => (v === true ? true : v === false ? false : null);
  const contest: ContestInfo | null =
    (c && c.isEntry === true) || sourceType === "contest_form"
      ? {
          isEntry: true,
          quizAnswer: isQuiz(c?.quizAnswer) ? (c?.quizAnswer as ContestInfo["quizAnswer"]) : null,
          unitRange: isUnitRange(c?.unitRange) ? (c?.unitRange as ContestInfo["unitRange"]) : null,
          consentMarketing: bool(c?.consentMarketing),
          consentTerms: bool(c?.consentTerms),
          preferredChannel: c?.preferredChannel === "whatsapp" ? "whatsapp" : c?.preferredChannel === "email" ? "email" : null,
          ticket: normalizeTicket(c?.ticket)
        }
      : null;
  return {
    firstName: str(o.firstName),
    lastName: str(o.lastName),
    email: str(o.email)?.toLowerCase() ?? null,
    phone: str(o.phone),
    mobile: str(o.mobile),
    company: str(o.company),
    title: str(o.title),
    website: normalizeUrl(str(o.website)),
    street: str(o.street),
    city: str(o.city),
    state: str(o.state),
    postalCode: str(o.postalCode),
    country: str(o.country),
    timezone: str(o.timezone),
    linkedin: normalizeUrl(str(o.linkedin)),
    industry: str(o.industry),
    language: str(o.language)?.toLowerCase().slice(0, 2) ?? null,
    roleTags: [...new Set(roleTags)].slice(0, 3),
    notes: str(o.notes),
    sourceType,
    handwritten: o.handwritten === true,
    uncertain: Array.isArray(o.uncertain)
      ? [...new Set(o.uncertain.map((f) => String(f)).filter((f) => UNCERTAIN_FIELDS.includes(f)))]
      : [],
    units,
    pms,
    crm,
    contest
  };
}

function jsonFromText(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** Zerlegt eine Data-URL in Medientyp und Base64. Wirft bei fremden Typen oder zu grossen Bildern. */
export function parseImage(dataUrl: string, label: string): { mediaType: string; data: string } {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || "");
  if (!m) throw new Error(`${label}: Bild muss als JPEG, PNG oder WebP (Data-URL) kommen`);
  if (m[2].length > MAX_IMAGE_BYTES) throw new Error(`${label}: Bild ist zu gross (max. 4 MB)`);
  return { mediaType: m[1], data: m[2] };
}

export async function extractContact(front: string, back: string | null, crmFields: CrmField[] = []): Promise<ExtractedContact> {
  if (!claudeConfigured()) throw new Error("ANTHROPIC_API_KEY fehlt");
  const model = process.env.SCAN_MODEL || process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
  const images = [parseImage(front, "Vorderseite")];
  if (back) images.push(parseImage(back, "Rückseite"));

  const content: unknown[] = images.map((img) => ({
    type: "image",
    source: { type: "base64", media_type: img.mediaType, data: img.data }
  }));
  content.push({ type: "text", text: prompt(Boolean(back), crmFields) });

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model,
      max_tokens: 2000,
      tools: [buildTool(crmFields)],
      tool_choice: { type: "auto" },
      messages: [{ role: "user", content }]
    }),
    signal: AbortSignal.timeout(60_000)
  });
  const json = (await res.json().catch(() => null)) as { content?: Block[]; error?: { message?: string } } | null;
  if (!res.ok || !json?.content) throw new Error(`Claude-API: ${json?.error?.message ?? res.status}`);

  const block = json.content.find((c) => c.type === "tool_use" && c.name === TOOL_NAME);
  if (block?.input) return normalise(block.input, crmFields);
  const fromText = jsonFromText(json.content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n"));
  if (fromText) return normalise(fromText, crmFields);
  throw new Error("Claude-API: keine strukturierte Antwort");
}

// ── PDF mit mehreren Kontakten ──────────────────────────────

/** Maximale PDF-Grösse (Base64). Claude nimmt bis 32 MB und 100 Seiten pro Anfrage. */
export const MAX_PDF_BYTES = 24 * 1024 * 1024;

const PDF_TOOL_NAME = "contacts_extracted";

function buildPdfTool(fields: CrmField[]) {
  const item = buildTool(fields).input_schema;
  return {
    name: PDF_TOOL_NAME,
    description: "Alle Kontakte (Adressen, Visitenkarten, Listeneinträge) aus dem PDF, ein Eintrag pro Person oder Firma.",
    input_schema: {
      type: "object",
      properties: { contacts: { type: "array", items: item } },
      required: ["contacts"]
    }
  };
}

function pdfPrompt(fields: CrmField[]): string {
  // Die Feldregeln sind für Bilder und PDFs gleich: aus dem Bild-Prompt übernehmen, nur Einleitung und Schluss ersetzen
  const base = prompt(false, fields);
  const rules = base
    .slice(base.indexOf("Decide which"))
    .replace("Decide which, then extract what is visible. Rules:", "Rules for each contact:")
    .replace("Answer by calling the tool contact_extracted exactly once.", "");
  return `You extract contact data from a PDF for a CRM. The PDF comes from a trade fair. It can hold SEVERAL contacts: scanned
business cards (several per page, possibly rotated), printed or handwritten address lists, entry forms, exhibitor lists or
sheets with many addresses. Go through EVERY page.

Return ONE entry per distinct person (or per company when no person is named). Rules for the list:
- Do not merge different people, and do not repeat the same person: the same e-mail or the same name + company is one entry.
- Skip page headers, footers, logos, advertising and entries that carry no name, no e-mail and no phone number.
- A company address without a named person is one entry with company set (firstName and lastName null) – only when it has an e-mail or phone number.
- Several people at one company are separate entries that share the company and address.
- If a page is unreadable, skip it; do not invent entries.
- Put the page number into notes as "PDF Seite <n>" (add to other notes).
${rules}
Answer by calling the tool contacts_extracted exactly once with all contacts.`;
}

/** Zerlegt eine PDF-Data-URL in Base64. Wirft bei fremden Typen oder zu grossen Dateien. */
export function parsePdf(dataUrl: string): string {
  const m = /^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || "");
  if (!m) throw new Error("PDF: Datei muss als PDF (Data-URL) kommen");
  if (m[1].length > MAX_PDF_BYTES) throw new Error("PDF ist zu gross (max. 18 MB)");
  return m[1];
}

/** Liest alle Kontakte aus einem PDF. Einträge ohne Name, E-Mail und Telefon fallen weg, Doppel (gleiche E-Mail) auch. */
export async function extractContactsFromPdf(pdfDataUrl: string, crmFields: CrmField[] = []): Promise<ExtractedContact[]> {
  if (!claudeConfigured()) throw new Error("ANTHROPIC_API_KEY fehlt");
  const data = parsePdf(pdfDataUrl);
  const model = process.env.SCAN_MODEL || process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model,
      max_tokens: 16000,
      tools: [buildPdfTool(crmFields)],
      tool_choice: { type: "auto" }, // "tool"/"any" lehnt das Modell ab; der Prompt verlangt den Tool-Aufruf
      messages: [
        {
          role: "user",
          content: [
            { type: "document", source: { type: "base64", media_type: "application/pdf", data } },
            { type: "text", text: pdfPrompt(crmFields) }
          ]
        }
      ]
    }),
    signal: AbortSignal.timeout(240_000)
  });
  const json = (await res.json().catch(() => null)) as { content?: Block[]; stop_reason?: string; error?: { message?: string } } | null;
  if (!res.ok || !json?.content) throw new Error(`Claude-API: ${json?.error?.message ?? res.status}`);
  if (json.stop_reason === "max_tokens") throw new Error("PDF hat zu viele Kontakte für einen Durchgang – bitte in kleinere PDFs teilen");

  const block = json.content.find((c) => c.type === "tool_use" && c.name === PDF_TOOL_NAME);
  let raw = (block?.input as { contacts?: unknown } | undefined)?.contacts;
  if (!Array.isArray(raw)) {
    // Antwortete das Modell als Text statt per Tool, den JSON-Block daraus lesen
    const fromText = jsonFromText(json.content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n")) as { contacts?: unknown } | null;
    raw = fromText?.contacts;
  }
  if (!Array.isArray(raw)) throw new Error("Claude-API: keine strukturierte Antwort");

  const seen = new Set<string>();
  const out: ExtractedContact[] = [];
  for (const r of raw) {
    const c = normalise(r, crmFields);
    if (!c.firstName && !c.lastName && !c.email && !c.phone && !c.mobile) continue;
    if (c.email) {
      if (seen.has(c.email)) continue;
      seen.add(c.email);
    }
    // Teilnahmekarten gibt es hier nicht: kein Gewinnspiel-Eintrag aus einem PDF-Import
    out.push({ ...c, contest: null, sourceType: c.sourceType === "contest_form" ? "other" : c.sourceType });
  }
  return out;
}
