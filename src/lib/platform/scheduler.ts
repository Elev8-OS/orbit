import { sql } from "@/lib/db";

/**
 * Hintergrundaufgaben von Orbit, gestartet in instrumentation.ts:
 * - Statusprüfung aller Dienste (ORBIT_STATUS_INTERVAL_MIN, Standard 5 Minuten)
 * - E-Mail-Assistent für alle verbundenen Postfächer (ASSISTENT_INTERVAL_MIN, Standard 15 Minuten)
 * - Radar: Quellen (Slack, später mehr) einmal täglich zur eingestellten Uhrzeit auswerten (alle 10 Minuten wird geprüft, wer fällig ist)
 * - Push-Mitteilungen: Mein Tag am Morgen, dringende App-Meldungen, geplante Mitteilungen (alle 5 Minuten)
 * - bexio: Zugang alle 6 Stunden prüfen und spätestens nach 6 Tagen erneuern
 * - bexio: Zahlstand der versendeten Onboarding-Rechnungen stündlich abfragen
 * - Onboarding: Erinnerung an die Sales-Person, wenn nach der Annahme drei Werktage lang kein Kick-off gebucht wird (stündlich geprüft)
 * Bei mehreren Orbit-Instanzen läuft jede Aufgabe dank Postgres-Sperre nur einmal.
 * Ausschalten mit ORBIT_BACKGROUND=false. Der E-Mail-Assistent läuft nur mit ASSISTENT_ENABLED=true, das Radar nur mit RADAR_ENABLED=true.
 */
const g = globalThis as unknown as { orbitScheduler?: boolean };

/** Führt eine Aufgabe nur aus, wenn keine andere Instanz sie gerade ausführt (Postgres-Sperre auf einer festen Verbindung). */
export async function exclusive(name: string, task: () => Promise<unknown>): Promise<boolean> {
  const key = `orbit:${name}`;
  const conn = await sql.reserve();
  try {
    const [{ locked }] = await conn<{ locked: boolean }[]>`SELECT pg_try_advisory_lock(hashtext(${key})) AS locked`;
    if (!locked) return false;
    try {
      await task();
    } catch (err) {
      console.error(`Hintergrundaufgabe ${name} fehlgeschlagen:`, err);
      void import("./alerts").then((m) => m.reportProblem("Hintergrundaufgabe", `${name} fehlgeschlagen`, { detail: err instanceof Error ? err.message : String(err) }));
    } finally {
      await conn`SELECT pg_advisory_unlock(hashtext(${key}))`.catch(() => {});
    }
    return true;
  } finally {
    conn.release();
  }
}

function every(minutes: number, name: string, task: () => Promise<unknown>, firstDelayMs: number) {
  const run = () => exclusive(name, task).catch((err) => console.error(`Hintergrundaufgabe ${name}:`, err));
  setTimeout(() => {
    void run();
    setInterval(run, minutes * 60_000).unref?.();
  }, firstDelayMs).unref?.();
}

export function startScheduler() {
  if (g.orbitScheduler || process.env.ORBIT_BACKGROUND === "false" || !process.env.DATABASE_URL) return;
  g.orbitScheduler = true;

  const statusMin = Math.max(1, Number(process.env.ORBIT_STATUS_INTERVAL_MIN) || 5);
  every(statusMin, "status", async () => (await import("./status")).runStatusChecks(), Number(process.env.ORBIT_STATUS_FIRST_DELAY_MS) || 30_000);

  if (process.env.ASSISTENT_ENABLED === "true") {
    const assistMin = Math.max(5, Number(process.env.ASSISTENT_INTERVAL_MIN) || 15);
    every(assistMin, "assistant", async () => (await import("@/lib/assistant/worker")).runAll(), 90_000);
  }
  if (process.env.RADAR_ENABLED === "true") {
    every(10, "radar", async () => (await import("@/lib/radar/worker")).runDue(), 120_000);
  }
  if (process.env.ORBIT_PUSH !== "false") {
    every(5, "push", async () => (await import("@/lib/push/jobs")).runPushJobs(), 60_000);
  }
  every(360, "bexio-keepalive", async () => (await import("@/lib/offerten/bexio")).keepBexioAlive(), 150_000);
  every(60, "bexio-payments", async () => (await import("@/lib/offerten/onboarding-invoice")).checkInvoicePayments(), 200_000);
  every(60, "kickoff-reminder", async () => (await import("@/lib/offerten/onboarding-reminder")).runKickoffReminders(), 240_000);
  console.log(`Orbit-Hintergrundaufgaben gestartet (Status alle ${statusMin} Min.)`);
}
