import { NextResponse } from "next/server";
import { atLeast, groContext } from "@/lib/gro/access";
import { deleteStepFile, getStepFile } from "@/lib/gro/files";
import { audit } from "@/lib/platform/audit";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;

/** Abruf für alle GRO-Rollen, immer auf den eigenen Mandanten beschränkt. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await groContext();
  if (!ctx) return new NextResponse("Kein Zugriff", { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return new NextResponse("Nicht gefunden", { status: 404 });
  const f = await getStepFile(ctx.tenant.id, id);
  if (!f) return new NextResponse("Nicht gefunden", { status: 404 });
  const inline = f.mime.startsWith("image/") || f.mime === "application/pdf";
  return new NextResponse(new Uint8Array(f.data), {
    headers: {
      "content-type": f.mime,
      "content-length": String(f.data.length),
      "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
      "cache-control": "private, max-age=300"
    }
  });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await groContext();
  if (!ctx) return NextResponse.json({ error: "Kein Zugriff" }, { status: 401 });
  if (!atLeast(ctx.role, "admin")) return NextResponse.json({ error: "Nur Admins dürfen Dateien löschen" }, { status: 403 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Nicht gefunden" }, { status: 404 });
  const gone = await deleteStepFile(ctx.tenant.id, id);
  if (!gone) return NextResponse.json({ error: "Nicht gefunden" }, { status: 404 });
  await audit({ id: ctx.user.id, email: ctx.user.email }, "gro.file.delete", `${ctx.tenant.slug}/${gone.key}`, { step: gone.step + 1, file: gone.name });
  return NextResponse.json({ ok: true });
}
