import { currentScanUser } from "@/lib/scan/access";
import { PdfImport } from "@/components/scan/PdfImport";

export const dynamic = "force-dynamic";

export default async function ScanPdfPage() {
  const user = await currentScanUser();
  if (!user) return null; // Layout zeigt den Hinweis
  return <PdfImport />;
}
