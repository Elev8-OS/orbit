import { sql } from "@/lib/db";
import { renderEmail } from "@/lib/mail/layout";
import { mailConfigured, sendMail } from "@/lib/mail/send";

/**
 * Meldet Fehler und Warnungen der Prozesse (Offerten, Onboarding, GHL, bexio) per Mail an ORBIT_SUPPORT_EMAIL.
 * Dieselbe Meldung geht höchstens alle 6 Stunden raus, damit ein Dauerfehler das Postfach nicht füllt.
 * Wirft nie: Eine fehlgeschlagene Meldung darf den Prozess nicht stören.
 */
export async function reportProblem(
  area: string,
  message: string,
  opts: { level?: "error" | "warning"; detail?: unknown; key?: string; path?: string } = {}
): Promise<void> {
  const level = opts.level ?? "error";
  try {
    console[level === "error" ? "error" : "warn"](`[${area}] ${message}`, opts.detail ?? "");
    const to = process.env.ORBIT_SUPPORT_EMAIL?.trim();
    if (!to || !mailConfigured() || !process.env.DATABASE_URL) return;
    const key = `${area}:${opts.key ?? message}`.slice(0, 200);
    const [row] = await sql<{ send: boolean }[]>`
      INSERT INTO alert_log (key) VALUES (${key})
      ON CONFLICT (key) DO UPDATE SET
        count = alert_log.count + 1,
        last_sent_at = CASE WHEN alert_log.last_sent_at < now() - interval '6 hours' THEN now() ELSE alert_log.last_sent_at END
      RETURNING (last_sent_at >= now() - interval '5 seconds') AS send`;
    if (!row?.send) return;
    const detail = opts.detail === undefined ? "" : typeof opts.detail === "string" ? opts.detail : opts.detail instanceof Error ? opts.detail.message : JSON.stringify(opts.detail);
    const base = (process.env.AUTH_URL || "https://myorbit.elev8-suite.com").replace(/\/+$/, "");
    const { html, text } = renderEmail({
      lang: "de",
      preheader: message,
      heading: `${level === "error" ? "Fehler" : "Warnung"}: ${area}`,
      blocks: [{ type: "paragraph", text: message }, ...(detail ? [{ type: "paragraph" as const, text: detail.slice(0, 1500) }] : [])],
      ...(opts.path ? { cta: { label: "In Orbit öffnen", url: `${base}${opts.path}` } } : {}),
      footer: "Automatische Meldung von Orbit. Dieselbe Meldung kommt höchstens alle 6 Stunden."
    });
    await sendMail({ to, subject: `Orbit ${level === "error" ? "Fehler" : "Warnung"} (${area}): ${message.slice(0, 90)}`, html, text, tags: [{ name: "type", value: "orbit_alert" }] });
  } catch (err) {
    console.error("Meldung an Support fehlgeschlagen:", err);
  }
}
