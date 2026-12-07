import { z } from "zod";
import { renderEmail } from "@/lib/mail/layout";
import { mailConfigured, sendMail } from "@/lib/mail/send";
import { sql } from "@/lib/db";
import { callClaudeTool, claudeConfigured } from "./claude";
import * as ghl from "./ghl";

/**
 * Vorbereitung für Demo-Calls. GHL meldet einen gebuchten Termin (Workflow-Webhook). Orbit erzeugt daraus
 *  - eine interne Vorbereitung (Fakten, Fragen, Risiken) für die zuständige Sales-Person: per Mail und als GHL-Notiz
 *  - eine kurze Zusammenfassung für den Interessenten: ins GHL-Feld (für die Terminbestätigung) und in die Termin-Beschreibung
 * Grundlage sind nur Angaben, die der Interessent selbst gemacht hat (Kontaktfelder und Formular).
 * Notizen, Nachrichten und interne Einschätzungen fliessen nie in den Text für den Interessenten.
 */

export type AppointmentHook = {
  appointmentId: string;
  contactId: string;
  startTime: string | null;
  calendarName: string | null;
  assignedEmail: string | null;
};

const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** Liest die Nutzlast des GHL-Workflows. GHL liefert Standard-Felder (contact_id, calendar.*) oder frei benannte. */
export function parseAppointmentHook(body: unknown): AppointmentHook | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const cal = (b.calendar ?? {}) as Record<string, unknown>;
  const user = (b.user ?? {}) as Record<string, unknown>;
  const contactId = str(b.contact_id) || str(b.contactId) || str((b.contact as Record<string, unknown> | undefined)?.id);
  const appointmentId = str(cal.appointmentId) || str(b.appointmentId) || str(b.appointment_id) || str(cal.id);
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(contactId) || !/^[A-Za-z0-9_-]{6,64}$/.test(appointmentId)) return null;
  return {
    appointmentId,
    contactId,
    startTime: str(cal.startTime) || str(b.startTime) || null,
    calendarName: str(cal.calendarName) || str(b.calendarName) || null,
    assignedEmail: str(user.email) || str(b.assignedUserEmail) || null
  };
}

const prepSchema = z.object({
  language: z.enum(["de", "en"]),
  headline: z.string().default(""),
  facts: z.array(z.string()).default([]),
  questions: z.array(z.string()).default([]),
  risks: z.array(z.string()).default([]),
  prospectIntro: z.string().default(""),
  prospectAgenda: z.array(z.string()).default([])
});
type Prep = z.infer<typeof prepSchema>;

const prepTool = {
  name: "write_demo_prep",
  description: "Vorbereitung für den Demo-Call: intern fürs Team und kurz für den Interessenten.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      language: { type: "string", enum: ["de", "en"], description: "Sprache für den Interessenten: de bei Deutschland, Österreich, Schweiz, sonst en." },
      headline: { type: "string", description: "Ein Satz: wer ist der Interessent und was will er." },
      facts: { type: "array", items: { type: "string" }, description: "Bekannte Fakten aus den Angaben, je ein kurzer Satz. Nur was dasteht." },
      questions: { type: "array", items: { type: "string" }, description: "Fragen, die im Call zu klären sind, weil Angaben fehlen. Höchstens 6." },
      risks: { type: "array", items: { type: "string" }, description: "Worauf das Team achten sollte, nur wenn aus den Angaben erkennbar. Sonst leer." },
      prospectIntro: { type: "string", description: "Ein bis zwei Sätze an den Interessenten: worum es im Call geht, in seiner Sprache, ohne Preise." },
      prospectAgenda: { type: "array", items: { type: "string" }, description: "Drei bis fünf kurze Punkte, was wir im Call anschauen, abgeleitet aus seinen eigenen Angaben." }
    },
    required: ["language", "headline", "facts", "questions", "risks", "prospectIntro", "prospectAgenda"]
  }
} as const;

const NOT_FORM = /notiz|note|intern|kommentar|comment|score|bewertung|owner|qualif/i;

async function writePrep(contact: ghl.GhlContact, fields: { label: string; value: string }[], startTime: string | null): Promise<Prep> {
  const known = [
    `Name: ${contact.name || "unbekannt"}`,
    contact.company ? `Firma: ${contact.company}` : "",
    contact.country ? `Land: ${contact.country}` : "",
    contact.phone ? `Telefon: ${contact.phone}` : "",
    ...fields.map((f) => `${f.label}: ${f.value}`)
  ]
    .filter(Boolean)
    .join("\n");
  const system = `Du bereitest für Elev8 (Software für Ferienunterkünfte: Buchungen, Kanäle, Reinigung, Gästekommunikation) einen Demo-Call vor.
Regeln:
- Nur Angaben verwenden, die unten stehen. Nichts dazuerfinden, nichts schätzen, keine Preise nennen.
- Der Text für den Interessenten (prospectIntro, prospectAgenda) nennt nur, was der Interessent selbst angegeben hat, und beschreibt, was wir im Call zeigen. Keine internen Einschätzungen, keine Wertungen, keine Annahmen über Probleme.
- Sachlich, freundlich, kurz. Keine Floskeln, keine Gedankenstriche als Stilmittel.
- Fehlen Angaben, kommen sie als Fragen in questions, nicht in den Text für den Interessenten.`;
  const user = `Termin: ${startTime ?? "unbekannt"}\n\nAngaben des Interessenten:\n${known}`;
  return prepSchema.parse(await callClaudeTool({ system, user, tool: prepTool as never, maxTokens: 1800 }));
}

function prospectText(p: Prep): string {
  const bullets = p.prospectAgenda.map((a) => `• ${a}`).join("\n");
  return [p.prospectIntro.trim(), bullets].filter(Boolean).join("\n\n");
}

export type PrepResult = { ok: true; skipped?: "duplicate" } | { ok: false; error: string };

export async function prepareDemoCall(hook: AppointmentHook): Promise<PrepResult> {
  if (!ghl.ghlConfigured()) return { ok: false, error: "GHL nicht konfiguriert" };
  if (!claudeConfigured()) return { ok: false, error: "ANTHROPIC_API_KEY fehlt" };
  // Nur für Termine, die noch bevorstehen (Playbook: vergangene oder abgesagte Termine nie anfassen)
  if (hook.startTime && new Date(hook.startTime).getTime() < Date.now()) return { ok: true, skipped: "duplicate" };
  const inserted = await sql`
    INSERT INTO demo_preps (appointment_id, contact_id, start_at) VALUES (${hook.appointmentId}, ${hook.contactId}, ${hook.startTime ? new Date(hook.startTime) : null})
    ON CONFLICT (appointment_id) DO NOTHING RETURNING id`;
  if (!inserted.length) return { ok: true, skipped: "duplicate" };
  const id = inserted[0].id as string;
  const delivery: Record<string, unknown> = {};
  try {
    const contact = await ghl.getContact(hook.contactId);
    if (!contact) throw new Error("Kontakt nicht gefunden");
    const fields = (await ghl.contactFieldList(contact)).filter((f) => !NOT_FORM.test(f.label));
    const prep = await writePrep(contact, fields, hook.startTime);
    const forProspect = prospectText(prep);
    const ownerEmail = hook.assignedEmail || (contact.assignedTo ? (await ghl.getUser(contact.assignedTo))?.email : "") || "";

    // Interne Vorbereitung: GHL-Notiz und Mail an die Sales-Person
    const internal = [
      prep.headline,
      prep.facts.length ? `Bekannt:\n${prep.facts.map((f) => `• ${f}`).join("\n")}` : "",
      prep.questions.length ? `Im Call klären:\n${prep.questions.map((f) => `• ${f}`).join("\n")}` : "",
      prep.risks.length ? `Beachten:\n${prep.risks.map((f) => `• ${f}`).join("\n")}` : ""
    ]
      .filter(Boolean)
      .join("\n\n");
    await ghl.addNote(contact.id, `Call-Vorbereitung (Orbit)\n\n${internal}`).then(() => (delivery.note = true), (e) => (delivery.note = String(e)));
    if (ownerEmail && mailConfigured()) {
      const { html, text } = renderEmail({
        lang: "de",
        preheader: prep.headline,
        heading: `Demo-Call mit ${contact.company || contact.name}`,
        blocks: [
          { type: "paragraph", text: prep.headline },
          ...(prep.facts.length ? ([{ type: "paragraph", text: "Bekannt" }, { type: "list", items: prep.facts }] as const) : []),
          ...(prep.questions.length ? ([{ type: "paragraph", text: "Im Call klären" }, { type: "list", items: prep.questions }] as const) : []),
          ...(prep.risks.length ? ([{ type: "paragraph", text: "Beachten" }, { type: "list", items: prep.risks }] as const) : []),
          ...(forProspect ? ([{ type: "paragraph", text: "Das sieht der Interessent in der Einladung:" }, { type: "quote", text: forProspect }] as const) : [])
        ],
        cta: { label: "Kontakt in GHL öffnen", url: ghl.contactUrl(contact.id) },
        footer: "Diese E-Mail wurde von der Offerten-App in Orbit gesendet."
      });
      const res = await sendMail({ to: ownerEmail, subject: `Demo-Call vorbereitet: ${contact.company || contact.name}`, html, text, tags: [{ name: "type", value: "demo_prep" }] });
      delivery.mail = res.ok ? true : res.reason;
    } else delivery.mail = "keine Sales-Person bekannt oder Mail nicht konfiguriert";

    // Zusammenfassung für den Interessenten: Feld für die Terminbestätigung und Beschreibung des Termins
    const fieldKey = process.env.GHL_PREP_FIELD_KEY?.trim();
    if (forProspect && fieldKey) {
      await ghl.setContactField(contact.id, fieldKey, forProspect).then((ok) => (delivery.field = ok ? true : `Feld ${fieldKey} nicht gefunden`), (e) => (delivery.field = String(e)));
    }
    if (forProspect) {
      await ghl.updateAppointmentDescription(hook.appointmentId, forProspect).then(() => (delivery.appointment = true), (e) => (delivery.appointment = String(e)));
    }
    await sql`UPDATE demo_preps SET status = 'done', language = ${prep.language}, owner_email = ${ownerEmail || null}, internal = ${sql.json(prep as never)},
      prospect = ${forProspect}, delivery = ${sql.json(delivery as never)} WHERE id = ${id}`;
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 400) : String(err);
    console.error(`Demo-Call-Vorbereitung ${hook.appointmentId}:`, err);
    await sql`UPDATE demo_preps SET status = 'error', error = ${message}, delivery = ${sql.json(delivery as never)} WHERE id = ${id}`.catch(() => {});
    return { ok: false, error: message };
  }
}
