import { NextResponse } from "next/server";
import { atLeast, groContext } from "@/lib/gro/access";
import { addStepFile, MAX_FILE_BYTES, mimeFor, sniffOk } from "@/lib/gro/files";
import { getProcess } from "@/lib/gro/store";
import { audit } from "@/lib/platform/audit";

export const dynamic = "force-dynamic";

/** Upload zu einem Prozessschritt. Nur Admins des Mandanten. */
export async function POST(req: Request) {
  const ctx = await groContext();
  if (!ctx) return NextResponse.json({ error: "Kein Zugriff" }, { status: 401 });
  if (!atLeast(ctx.role, "admin")) return NextResponse.json({ error: "Nur Admins dürfen Dateien hochladen" }, { status: 403 });

  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Ungültige Anfrage" }, { status: 400 });
  const key = String(form.get("key") ?? "");
  const step = Number(form.get("step"));
  const caption = String(form.get("caption") ?? "").slice(0, 200);
  const p = await getProcess(ctx.tenant.id, key);
  if (!p) return NextResponse.json({ error: "Prozess nicht gefunden" }, { status: 404 });
  if (!Number.isInteger(step) || step < 0 || step >= p.steps.length) return NextResponse.json({ error: "Schritt nicht gefunden" }, { status: 400 });

  const files = form.getAll("file").filter((f): f is File => typeof f !== "string");
  if (files.length === 0 || files.length > 10) return NextResponse.json({ error: "1 bis 10 Dateien wählen" }, { status: 400 });

  const saved: string[] = [];
  for (const f of files) {
    const mime = mimeFor(f.name);
    if (!mime) return NextResponse.json({ error: `${f.name}: Dateityp nicht erlaubt (Bilder, PDF, Word, Excel, PowerPoint, Text)` }, { status: 400 });
    if (f.size > MAX_FILE_BYTES) return NextResponse.json({ error: `${f.name}: grösser als 8 MB` }, { status: 400 });
    const data = Buffer.from(await f.arrayBuffer());
    if (!sniffOk(mime, data)) return NextResponse.json({ error: `${f.name}: Inhalt passt nicht zur Endung` }, { status: 400 });
    await addStepFile({ tenantId: ctx.tenant.id, key, step, name: f.name, caption, mime, data, by: ctx.user.email });
    saved.push(f.name);
  }
  await audit({ id: ctx.user.id, email: ctx.user.email }, "gro.file.add", `${ctx.tenant.slug}/${key}`, { step: step + 1, files: saved });
  return NextResponse.json({ ok: true, count: saved.length });
}
