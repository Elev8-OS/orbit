import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "@/lib/db";

export type StepFile = { id: string; key: string; step: number; name: string; caption: string; mime: string; size: number; image: boolean };

export const MAX_FILE_BYTES = 8 * 1024 * 1024;

/** Erlaubte Typen nach Endung. SVG und HTML sind bewusst ausgeschlossen (Skripte). */
const TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
  pdf: "application/pdf", txt: "text/plain", csv: "text/csv",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation"
};

const isImage = (mime: string) => mime.startsWith("image/");

export function mimeFor(fileName: string): string | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  return TYPES[ext] ?? null;
}

/** Prüft bei Bildern und PDF die Dateikennung, damit die Endung nicht lügt. */
export function sniffOk(mime: string, b: Buffer): boolean {
  const starts = (...bytes: number[]) => bytes.every((v, i) => b[i] === v);
  if (mime === "image/png") return starts(0x89, 0x50, 0x4e, 0x47);
  if (mime === "image/jpeg") return starts(0xff, 0xd8, 0xff);
  if (mime === "image/gif") return starts(0x47, 0x49, 0x46, 0x38);
  if (mime === "image/webp") return b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP";
  if (mime === "application/pdf") return b.subarray(0, 5).toString() === "%PDF-";
  if (mime.includes("officedocument")) return starts(0x50, 0x4b);
  return true;
}

const clean = (n: string) => n.replace(/[\\/\u0000-\u001f]/g, "_").trim().slice(-120) || "datei";

const toFile = (r: Record<string, unknown>): StepFile => ({
  id: String(r.id), key: String(r.process_key), step: Number(r.step), name: String(r.name), caption: String(r.caption ?? ""),
  mime: String(r.mime), size: Number(r.size), image: isImage(String(r.mime))
});

export async function listStepFiles(tenantId: string, key: string): Promise<StepFile[]> {
  const rows = await sql`SELECT id, process_key, step, name, caption, mime, size FROM gro_step_files
                         WHERE tenant_id = ${tenantId} AND process_key = ${key} ORDER BY step, created_at, name`;
  return rows.map(toFile);
}

export async function fileCounts(tenantId: string): Promise<Record<string, number>> {
  const rows = await sql`SELECT process_key, count(*)::int AS n FROM gro_step_files WHERE tenant_id = ${tenantId} GROUP BY process_key`;
  return Object.fromEntries(rows.map((r) => [String(r.process_key), Number(r.n)]));
}

export async function getStepFile(tenantId: string, id: string) {
  const [r] = await sql`SELECT id, process_key, step, name, mime, size, data FROM gro_step_files WHERE id = ${id} AND tenant_id = ${tenantId}`;
  if (!r) return null;
  return { name: String(r.name), mime: String(r.mime), key: String(r.process_key), step: Number(r.step), data: Buffer.from(r.data as Uint8Array) };
}

export async function addStepFile(o: { tenantId: string; key: string; step: number; name: string; caption?: string; mime: string; data: Buffer; by: string; source?: string }) {
  const [r] = await sql`INSERT INTO gro_step_files (tenant_id, process_key, step, name, caption, mime, size, data, source, uploaded_by)
                        VALUES (${o.tenantId}, ${o.key}, ${o.step}, ${clean(o.name)}, ${o.caption ?? ""}, ${o.mime}, ${o.data.length}, ${o.data}, ${o.source ?? "upload"}, ${o.by})
                        RETURNING id`;
  return String(r.id);
}

export async function deleteStepFile(tenantId: string, id: string) {
  const r = await sql`DELETE FROM gro_step_files WHERE id = ${id} AND tenant_id = ${tenantId} RETURNING name, process_key, step`;
  return r[0] ? { name: String(r[0].name), key: String(r[0].process_key), step: Number(r[0].step) } : null;
}

/** Liest die Bilder aus dem Prozesshandbuch (data/gro-handbuch) und legt sie bei der Vorlagen-Bibliothek ab. */
export async function importHandbookImages(tenantId: string): Promise<number> {
  const dir = path.join(process.cwd(), "data", "gro-handbuch");
  const manifest = JSON.parse(await readFile(path.join(dir, "manifest.json"), "utf8")) as { key: string; step: number; file: string; caption: string }[];
  const loaded = await Promise.all(manifest.map(async (m) => ({ ...m, data: await readFile(path.join(dir, m.file)) })));
  await sql.begin(async (tx) => {
    await tx`DELETE FROM gro_step_files WHERE tenant_id = ${tenantId} AND source = 'handbuch'`;
    for (const m of loaded) {
      await tx`INSERT INTO gro_step_files (tenant_id, process_key, step, name, caption, mime, size, data, source, uploaded_by)
               VALUES (${tenantId}, ${m.key}, ${m.step}, ${m.file}, ${m.caption}, 'image/jpeg', ${m.data.length}, ${m.data}, 'handbuch', 'Prozesshandbuch')`;
    }
  });
  return loaded.length;
}
