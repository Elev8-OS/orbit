import { groContext } from "@/lib/gro/access";
import { askConfigured } from "@/lib/gro/ask/chat";
import { AskChat } from "@/components/gro/AskChat";

export const dynamic = "force-dynamic";

export default async function Fragen() {
  const ctx = await groContext();
  if (!ctx) return null;
  return (
    <div className="gr-page">
      <header className="gr-head">
        <div>
          <h1>Fragen</h1>
          <p className="gr-sub">Frag nach Gästen, Buchungen und Objekten von {ctx.tenant.name}. Die Antworten kommen live aus Elev8, nur lesend.</p>
        </div>
      </header>
      {askConfigured() ? <AskChat tenant={ctx.tenant.slug} /> : <p className="gr-banner">Der Chat ist noch nicht eingerichtet (ANTHROPIC_API_KEY fehlt).</p>}
    </div>
  );
}
