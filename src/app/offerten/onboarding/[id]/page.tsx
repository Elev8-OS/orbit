import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { currentOffertenUser } from "@/lib/offerten/access";
import { getSettings } from "@/lib/offerten/settings";
import { getOnboarding, withLinks } from "@/lib/offerten/onboarding";
import { publicTexts } from "@/lib/offerten/public-texts";
import { formatDate } from "@/lib/offerten/quote";
import { getQuote } from "@/lib/offerten/store";
import { mailProvider } from "@/lib/offerten/mailer";
import { bexioConfigured } from "@/lib/offerten/bexio";
import { onboardingFee } from "@/lib/offerten/onboarding-invoice";
import { OnboardingTeamActions } from "@/components/offerten/OnboardingTeamActions";
import { OnboardingChecklist } from "@/components/offerten/public/OnboardingChecklist";
import "@/components/offerten/public/public.css";

export const dynamic = "force-dynamic";

/** Onboarding eines Kunden im Team: dieselbe Checkliste wie beim Kunden, hier sind alle Punkte änderbar. */
export default async function OnboardingTeamPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentOffertenUser();
  if (!user) return null;
  const found = await getOnboarding((await params).id);
  if (!found) notFound();
  const onboarding = withLinks(found, await getSettings());
  const [quote, locale, t] = await Promise.all([getQuote(onboarding.quoteId), getLocale(), getTranslations("offerten.onboarding")]);
  const lang = locale === "en" ? "en" : "de";
  // Texte der Checkliste in der Orbit-Sprache; "Sie" heisst hier "Kunde"
  const tx = {
    ...publicTexts(lang, "sie"),
    owner: { customer: t("owner.customer"), elev8: t("owner.elev8"), both: t("owner.both") }
  };

  return (
    <div className="of-page">
      <div className="of-page-head">
        <div>
          <a href="/offerten?tab=onboarding" className="of-crumb">
            ← {t("back")}
          </a>
          <h1 className="of-h1">{onboarding.company || onboarding.contactName}</h1>
          <p className="of-lead">
            {[onboarding.contactName, onboarding.contactEmail].filter(Boolean).join(" · ")}
            {quote && (
              <>
                {" · "}
                <a className="of-link" href={`/offerten/${quote.id}`}>
                  {t("offer", { number: quote.number })}
                </a>
              </>
            )}
          </p>
          {quote?.acceptedAt && (
            <p className="of-muted of-small">
              {t("acceptedOn", { date: formatDate(quote.acceptedAt, lang), name: quote.acceptance?.name ?? "" })}
            </p>
          )}
        </div>
        <OnboardingTeamActions
          user={{ email: user.email }}
          provider={mailProvider()}
          id={onboarding.id}
          customerPath={`/onboarding/${onboarding.token}`}
          status={onboarding.status}
          legacy={onboarding.steps.length === 0}
          invoice={{
            enabled: (await bexioConfigured()) && Boolean(quote && onboardingFee(quote)),
            number: onboarding.invoice?.number ?? null,
            url: onboarding.invoice?.url ?? null,
            error: onboarding.invoiceError,
            sentTo: onboarding.invoice?.sentTo ?? null,
            recipient: quote?.acceptance?.email || onboarding.contactEmail,
            openedLabel: onboarding.invoice?.openedAt
              ? t("invoiceOpened", { date: new Date(onboarding.invoice.openedAt).toLocaleString(locale === "de" ? "de-CH" : "en-GB", { dateStyle: "short", timeStyle: "short" }), count: onboarding.invoice.openCount })
              : onboarding.invoice?.sentAt
                ? t("invoiceNotOpened")
                : null,
            paidLabel: (() => {
              const inv = onboarding.invoice;
              if (!inv?.sentAt) return null;
              if (inv.payment === "paid") return t("invoicePaid", { date: new Date(inv.paidAt ?? inv.sentAt).toLocaleDateString(locale === "de" ? "de-CH" : "en-GB") });
              if (inv.payment === "partial") return t("invoicePartial");
              if (inv.payment === "canceled") return t("invoiceCanceled");
              return t("invoiceOpenState");
            })()
          }}
          step={(() => {
            const idx = onboarding.steps.findIndex((s) => s.status === "open");
            const open = idx >= 0 ? onboarding.steps[idx] : null;
            if (open) return { phase: open.phase, isLast: idx === onboarding.steps.length - 1, sent: Boolean(open.sentAt), first: idx === 0, final: false };
            const last = onboarding.steps[onboarding.steps.length - 1];
            return last && last.status === "done" && last.protocol ? { phase: last.phase, isLast: true, sent: Boolean(last.sentAt), first: false, final: true } : null;
          })()}
          labels={{
            convert: t("convert"),
            convertHint: t("convertHint"),
            advance: t("advance"),
            advanceLast: t("advanceLast"),
            advanceHint: t("advanceHint"),
            notes: t("notes"),
            send: t("send"),
            sendFinal: t("sendFinal"),
            invoiceCreate: t("invoiceCreate"),
            invoiceOpen: t("invoiceOpen"),
            invoiceReset: t("invoiceReset"),
            invoiceResetConfirm: t("invoiceResetConfirm"),
            invoiceSend: t("invoiceSend"),
            invoiceSentTo: t("invoiceSentTo"),
            sent: t("sent"),
            generated: t("generated"),
            copyLink: t("copyLink"),
            copied: t("copied"),
            customerView: t("customerView"),
            markLive: t("markLive"),
            reopen: t("reopen"),
            failed: t("failed")
          }}
        />
      </div>
      <p className="of-muted" style={{ marginBottom: "1rem" }}>
        {t("lead")}
      </p>
      <div className="pub pub-embedded">
        <OnboardingChecklist items={onboarding.items} steps={onboarding.steps} endpoint={`/api/offerten/onboarding/${onboarding.id}`} mode="team" tx={tx} lang={lang} />
      </div>
    </div>
  );
}
