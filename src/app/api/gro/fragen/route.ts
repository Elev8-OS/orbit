import { z } from "zod";
import { groContext } from "@/lib/gro/access";
import { ask, askConfigured } from "@/lib/gro/ask/chat";
import { audit } from "@/lib/platform/audit";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const bodySchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(6000) }))
    .min(1)
    .max(20)
});

const recent = new Map<string, number[]>();

export async function POST(req: Request) {
  const ctx = await groContext();
  if (!ctx) return Response.json({ error: "forbidden" }, { status: 403 });
  if (!askConfigured()) return Response.json({ error: "not_configured" }, { status: 503 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || parsed.data.messages[parsed.data.messages.length - 1].role !== "user") return Response.json({ error: "invalid_body" }, { status: 400 });

  // Höchstens 40 Fragen pro Person und Stunde
  const now = Date.now();
  const list = (recent.get(ctx.user.id) ?? []).filter((t) => now - t < 3_600_000);
  if (list.length >= 40) return Response.json({ error: "rate_limited" }, { status: 429 });
  recent.set(ctx.user.id, [...list, now]);

  const question = parsed.data.messages[parsed.data.messages.length - 1].content;
  try {
    const result = await ask(ctx.tenant, parsed.data.messages);
    await audit({ id: ctx.user.id, email: ctx.user.email }, "gro.ask", ctx.tenant.slug, { question: question.slice(0, 300), tools: result.tools });
    return Response.json(result);
  } catch (err) {
    console.error("GRO-Chat:", err);
    await audit({ id: ctx.user.id, email: ctx.user.email }, "gro.ask.failed", ctx.tenant.slug, { question: question.slice(0, 300) });
    return Response.json({ error: "failed", message: err instanceof Error && err.message.startsWith("Für diesen Mandanten") ? err.message : "Die Anfrage ist fehlgeschlagen. Bitte später erneut versuchen." }, { status: 502 });
  }
}
