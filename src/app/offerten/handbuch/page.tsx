import { getLocale } from "next-intl/server";
import { HANDBOOK } from "@/lib/offerten/handbook-content";
import { HandbookViewer } from "@/components/offerten/HandbookViewer";

export const dynamic = "force-dynamic";

/** Durchsuchbares Sales-Handbuch (gleiche Quelle wie die PDFs). Sprache folgt Orbit, umschaltbar. */
export default async function HandbookPage() {
  const locale = (await getLocale()) === "en" ? "en" : "de";
  return <HandbookViewer data={HANDBOOK} initialLang={locale} />;
}
