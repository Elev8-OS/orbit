"use client";

import { useState } from "react";
import { Save } from "lucide-react";

export type PayoutProfileData = {
  name: string;
  company: string;
  street: string;
  zip: string;
  city: string;
  country: string;
  iban: string;
  bank: string;
  vatRegistered: boolean;
  vatId: string;
  vatRate: number;
};

export function PayoutProfileEditor({ initial, email, financeEmail }: { initial: PayoutProfileData; email: string; financeEmail: string }) {
  const [p, setP] = useState<PayoutProfileData>(initial);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<PayoutProfileData>) => {
    setP((c) => ({ ...c, ...patch }));
    setState("idle");
  };
  async function save() {
    setState("saving");
    setError(null);
    const res = await fetch("/api/offerten/payout-profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...p, vatRate: Number(p.vatRate) || 0 }) });
    if (!res.ok) {
      setState("idle");
      setError("Speichern fehlgeschlagen. Bitte die Angaben prüfen.");
      return;
    }
    setState("saved");
  }
  const field = (label: string, key: keyof PayoutProfileData, extra?: { hint?: string; width?: number }) => (
    <label className="of-field" style={extra?.width ? { maxWidth: extra.width } : undefined}>
      <span className="field-label">{label}</span>
      <input className="input" value={String(p[key] ?? "")} onChange={(e) => set({ [key]: e.target.value } as Partial<PayoutProfileData>)} />
      {extra?.hint ? <span className="of-hint">{extra.hint}</span> : null}
    </label>
  );
  return (
    <section className="of-card" style={{ marginBottom: 20 }}>
      <h2 className="of-h2">Meine Rechnungsadresse (Auszahlung Onboarding Fee)</h2>
      <p className="of-hint" style={{ marginBottom: 12 }}>
        Die Onboarding Fee gehört dir zu 100 %. Sobald der Kunde bezahlt hat, erstellt Orbit mit diesen Angaben automatisch deine Rechnung an Elev8 Software AG (Betrag netto, in der Währung der Kundenrechnung)
        und sendet sie an {financeEmail}. Du erhältst eine Kopie an {email}.
      </p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="of-grid-4">
        {field("Name", "name")}
        {field("Firma (optional)", "company")}
        {field("Strasse und Nr.", "street")}
        {field("PLZ", "zip")}
        {field("Ort", "city")}
        {field("Land (Code, z. B. CH, DE, ID)", "country")}
        {field("IBAN", "iban")}
        {field("Bank / BIC (optional)", "bank")}
      </div>
      <label className="of-field" style={{ flexDirection: "row", gap: 8, alignItems: "center", marginTop: 12 }}>
        <input type="checkbox" checked={p.vatRegistered} onChange={(e) => set({ vatRegistered: e.target.checked })} />
        <span>Ich bin MWST- bzw. USt-pflichtig (MWST wird auf der Rechnung ausgewiesen)</span>
      </label>
      {p.vatRegistered && (
        <div className="of-grid-4">
          {field("UID / USt-IdNr.", "vatId")}
          <label className="of-field">
            <span className="field-label">MWST-Satz in %</span>
            <input className="input" type="number" step="0.1" value={p.vatRate} onChange={(e) => set({ vatRate: Number(e.target.value) })} />
          </label>
        </div>
      )}
      <div style={{ marginTop: 14, display: "flex", gap: 12, alignItems: "center" }}>
        <button type="button" className="button-yellow" onClick={save} disabled={state === "saving"}>
          <Save size={16} /> {state === "saving" ? "Speichert…" : "Speichern"}
        </button>
        {state === "saved" && <span className="of-hint">Gespeichert.</span>}
      </div>
    </section>
  );
}
