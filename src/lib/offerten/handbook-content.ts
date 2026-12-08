/**
 * Handbuch für die Sales-Mitarbeitenden: eine Quelle für die Seite in Orbit und für die beiden PDFs (DE/EN).
 * Wer den Prozess ändert, ändert den Text hier; danach `npm run handbook:pdf` erzeugt die PDFs neu.
 */
export type HbLang = "de" | "en";

export type HbBlock =
  | { t: "p"; text: string }
  | { t: "ul"; items: string[] }
  | { t: "ol"; items: string[] }
  | { t: "table"; head: string[]; rows: string[][] }
  | { t: "tip"; text: string }
  | { t: "warn"; text: string };

export type HbSection = { id: string; title: string; summary: string; blocks: HbBlock[] };

export type Handbook = {
  title: string;
  subtitle: string;
  version: string;
  intro: string;
  tocTitle: string;
  searchPlaceholder: string;
  noResults: string;
  downloadPdf: string;
  sections: HbSection[];
};

export const HANDBOOK_VERSION = "2026-12b";

const de: Handbook = {
  title: "Sales-Handbuch",
  subtitle: "Vom Demo-Call bis zum Onboarding mit Elev8 Orbit",
  version: "Stand Dezember 2026",
  intro:
    "Dieses Handbuch zeigt, wie jede Verkaufsperson bei Elev8 vorgeht: von der Demo-Buchung über die Offerte und die Annahme bis zu den drei Onboarding-Calls und der Rechnung. Alle arbeiten gleich, damit Kunden dieselbe Qualität erleben und niemand etwas übersehen kann. Orbit übernimmt die Fleissarbeit. Entscheiden und Freigeben bleibt bei dir.",
  tocTitle: "Inhalt",
  searchPlaceholder: "Handbuch durchsuchen …",
  noResults: "Keine Treffer.",
  downloadPdf: "PDF herunterladen",
  sections: [
    {
      id: "ueberblick",
      title: "Der Prozess im Überblick",
      summary: "Zehn Stufen vom Demo-Call bis Live und wer was macht.",
      blocks: [
        { t: "p", text: "Der Weg eines Kunden hat zehn Stufen. Die Spalte «Wer» zeigt, ob Orbit die Stufe selbst erledigt oder ob du etwas tun musst." },
        {
          t: "table",
          head: ["Nr.", "Stufe", "Wer", "Ergebnis"],
          rows: [
            ["1", "Demo-Call wird gebucht (GHL-Kalender)", "Kunde", "Termin, Kontakt und Formularangaben liegen vor"],
            ["2", "Vorbereitung im Termin", "Orbit", "Interne Vorbereitung und Einladungstext, 24 Stunden vorher"],
            ["3", "Demo-Call", "Du", "Aufnahme und Transkript über Fireflies"],
            ["4", "Protokoll", "Orbit", "Einheitliches Protokoll in GHL und in Orbit"],
            ["5", "Offerten-Entwurf", "Orbit", "Entwurf mit Paket, Preisen und Onboarding-Gebühr"],
            ["6", "Prüfen und versenden", "Du", "Offerte als PDF oder Excel per Mail"],
            ["7", "Follow-up", "Du", "Aufgabe nach 4 Tagen ohne Antwort"],
            ["8", "Annahme", "Du", "Offerte als angenommen markieren, Onboarding startet"],
            ["9", "Onboarding-Calls 1 bis 3", "Kunde und du", "Drei Calls mit je eigener Checkliste"],
            ["10", "Rechnung und Live", "Du", "Onboarding-Gebühr in bexio, Kunde auf Live setzen"]
          ]
        },
        { t: "tip", text: "Orbit schreibt nie etwas an einen Kunden, ohne dass du es gesehen und freigegeben hast. Ausnahme sind die Buchungslinks und Checklisten, die du in den Einstellungen auf automatisch gestellt hast." }
      ]
    },
    {
      id: "zugang",
      title: "Zugang und Rollen",
      summary: "Wer Orbit sieht, wer Preise ändern darf und wie neue Mitarbeitende starten.",
      blocks: [
        { t: "p", text: "Die Offerten-App ist über https://myorbit.elev8-suite.com erreichbar. Du meldest dich mit deinem Microsoft-Konto an." },
        {
          t: "table",
          head: ["Rolle", "Darf"],
          rows: [
            ["Offerten (App.Offerten)", "Offerten und Onboardings sehen, bearbeiten und versenden, Rechnungen erstellen und versenden"],
            ["Offerten-Admin (App.Offerten.Admin)", "Zusätzlich Preise, Absender, Standardtexte, Vorlagen und bexio-Verbindung pflegen"],
            ["Orbit-Admin", "Alles"]
          ]
        },
        { t: "p", text: "Neue Mitarbeitende werden durch die Aufnahme in die Entra-Gruppe «Sales» eingerichtet. Danach erhalten sie ihren GHL-Benutzer, den Zugang zu Orbit und die Einladung zu Fireflies. Drei Schritte musst du selbst erledigen: den Outlook-Kalender in GHL verbinden, die Fireflies-Einladung annehmen und die Mail-Berechtigung in Orbit erteilen." },
        { t: "tip", text: "Du hast kein Konto bei bexio und brauchst keines. Rechnungen erstellst, öffnest und versendest du direkt in Orbit." }
      ]
    },
    {
      id: "demo-vorbereitung",
      title: "Demo-Call buchen und vorbereiten",
      summary: "Was nach der Buchung automatisch im Termin steht und wie der Interessent-Text geschützt ist.",
      blocks: [
        { t: "p", text: "Sobald ein Interessent einen Termin in einem Demo-Kalender bucht, ruft GHL Orbit auf. Orbit erstellt 24 Stunden vor dem Call zwei Kurztexte aus den Angaben der Buchung." },
        { t: "p", text: "Interne Vorbereitung (im Kalendertermin und in Orbit):" },
        {
          t: "ul",
          items: [
            "Wer: Name, Firma, Rolle, Anzahl Einheiten, Standort, soweit im Formular angegeben",
            "Herkunft: Kampagne oder Quelle der Buchung",
            "Bisheriger Kontakt: frühere Calls und Protokolle derselben Person",
            "Gesprächsziel und drei Leitfragen",
            "Fehlende Angaben, die du im Call klären solltest"
          ]
        },
        { t: "p", text: "Zusammenfassung für den Interessenten (in der Einladung):" },
        {
          t: "ul",
          items: [
            "Ablauf und Dauer des Calls",
            "Was gemeinsam geklärt wird, mit seinen eigenen Zielen und Fragen",
            "Was er mitbringen sollte, zum Beispiel Einheitenliste und aktuelle Systeme",
            "Name und Rolle der Gesprächspartner bei Elev8"
          ]
        },
        { t: "warn", text: "Schutzmassnahmen, weil der Text ohne Freigabe an den Kunden geht: Es fliessen nur Angaben ein, die der Interessent selbst im Formular gemacht hat, keine internen Notizen, Einschätzungen oder Preise. Fehlen Angaben, steht ein neutraler Standardtext in der Einladung. Du siehst den Text bis zum Versand und kannst ihn ändern oder die Funktion für diesen Termin ausschalten. Jeder versendete Text wird gespeichert." },
        { t: "p", text: "Bei Folgeterminen enthält die interne Vorbereitung zusätzlich das letzte Protokoll und die offenen Punkte." }
      ]
    },
    {
      id: "demo-call",
      title: "Demo-Call und Protokoll",
      summary: "Aufnahme mit Fireflies, automatisches Protokoll, was du im Call sagen musst.",
      blocks: [
        { t: "p", text: "Fireflies nimmt den Call auf und schreibt das Transkript. Sobald der Call endet, meldet Fireflies es an Orbit, und Orbit erstellt ein Protokoll in fester Struktur." },
        {
          t: "ul",
          items: [
            "Ausgangslage und Bedarf des Kunden",
            "Einwände und Bedenken",
            "Vereinbarte nächste Schritte",
            "Entscheidungsprozess und Budgetrahmen",
            "Preis- und Gebührenthemen, die besprochen wurden"
          ]
        },
        { t: "p", text: "Das Protokoll wird im GHL-Kontakt und auf der Seite des Kunden in Orbit gespeichert. Orbit erfindet nichts: Was im Gespräch nicht vorkam, erscheint nicht." },
        { t: "tip", text: "Sag Zusagen laut und klar, zum Beispiel «Wir verzichten auf die Onboarding-Gebühr» oder «Wir bieten 10 Prozent Rabatt». Orbit übernimmt Preisabweichungen nur, wenn sie im Transkript stehen, und nennt die Stelle." },
        { t: "p", text: "Prüfe nach dem Call kurz, ob das Protokoll vollständig ist und Fireflies bei dir verbunden ist. Fehlt ein Protokoll, meldet Orbit es an das Support-Postfach." }
      ]
    },
    {
      id: "terminstatus",
      title: "Terminstatus und No-Shows",
      summary: "Wie Orbit erkennt, ob der Kunde erschienen ist, und was bei No-Shows passiert.",
      blocks: [
        { t: "p", text: "Nach jedem Demo-Termin muss der Status in GHL stimmen: showed (erschienen), noshow oder cancelled (abgesagt). Alle Follow-ups in GHL lesen diesen Terminstatus, nicht die Pipeline-Spalte. Bleibt ein vergangener Termin auf «confirmed», erhält der Kunde fälschlich die Nachricht «Danke fürs Kommen» oder fällt aus dem Nurturing." },
        { t: "p", text: "Orbit wertet das Transkript des Calls aus:" },
        {
          t: "table",
          head: ["Situation im Transkript", "Orbit setzt", "Folge"],
          rows: [
            ["Nur ein Hinweis «No-Show», kurzes Transkript", "noshow", "Opportunity wechselt in «Demo No-Show»"],
            ["Echtes Gespräch mit dem Lead, kein No-Show-Hinweis", "showed", "Opportunity wechselt in «Demo Completed», danach läuft der Prozess normal"],
            ["Alles andere, unklar", "nichts", "Tag «[ai] - status check needed» und Meldung an dich: du entscheidest innert 24 Stunden"]
          ]
        },
        { t: "p", text: "Jede Änderung hinterlässt eine Notiz im Kontakt («Status set by AI: …» mit Begründung). Die Statusautomatik gilt nur für Termine in den Demo-Kalendern, nie für Onboarding-Calls. «cancelled» setzt Orbit nie selbst: Das bleibt bei der Buchungsseite oder bei dir." },
        { t: "warn", text: "Sage bei einem No-Show im Call laut «No-Show», damit es immer eine Aufnahme mit diesem Hinweis gibt. Das ist die Grundlage für die Erkennung." },
        { t: "p", text: "Ziel: Jeder vergangene Termin hat innerhalb von 60 Minuten nach Ende einen Status, und kein Lead steht länger als 48 Stunden nach dem Call in «Demo Booked»." }
      ]
    },
    {
      id: "offerte",
      title: "Offerte erstellen und versenden",
      summary: "Entwurf prüfen, Preise anpassen, Bausteine, Onboarding-Gebühr, Versand und Follow-up.",
      blocks: [
        { t: "p", text: "Aus dem Protokoll baut Orbit automatisch einen Offerten-Entwurf. Du findest ihn in der Übersicht unter «Entwürfe»." },
        {
          t: "ol",
          items: [
            "Öffne den Entwurf und prüfe Empfänger, Anrede (du oder Sie), Paket und Anzahl Einheiten.",
            "Prüfe die Preise. Jede Position hat den Standardpreis aus «Preise & Einstellungen». Du kannst ihn pro Offerte überschreiben, der Entwurf zeigt den Standardpreis daneben, damit die Abweichung sichtbar bleibt.",
            "Prüfe die Onboarding-Gebühr. Sie ist in jeder Offerte enthalten und beträgt standardmässig 590 USD. Sie entfällt oder wird angepasst, wenn im Call ausdrücklich ein Verzicht oder ein anderer Preis zugesagt wurde. Orbit schlägt das nur vor, wenn es im Transkript steht, und nennt die Stelle. Ohne ausdrückliche Aussage bleibt die Gebühr.",
            "Füge bei Bedarf Bausteine für Elev8 Desk oder Elev8 360 als Position ein.",
            "Versende die Offerte über den Dialog: Empfänger, Cc, Bcc, Betreff und Text, wie du es kennst. Sie geht als PDF oder Excel per Mail (Microsoft 365)."
          ]
        },
        { t: "warn", text: "Entfernt oder ändert Orbit eine Gebühr, wird das im Entwurf mit der Begründung vermerkt. Bestätige die Änderung bewusst." },
        { t: "p", text: "Mit dem Versand wechselt die Opportunity in GHL in die Stufe «Proposal Sent». Die Offerte hat einen Link: Orbit zeigt dir, ob der Kunde ihn geöffnet hat, und die Opportunity wechselt auf «Closed Lost», wenn er sie ablehnt." },
        { t: "p", text: "Follow-up: Kommt vier Tage nach dem Versand keine Antwort, erscheint eine Aufgabe in der Sales-Kachel von Orbit. Die Frist ist in den Einstellungen änderbar." }
      ]
    },
    {
      id: "annahme",
      title: "Annahme und Onboarding-Start",
      summary: "Was beim Markieren als angenommen passiert und wie die drei Checklisten entstehen.",
      blocks: [
        { t: "p", text: "Sagt der Kunde zu, markierst du die Offerte in Orbit als angenommen. Damit entsteht für den Kunden eine Onboarding-Übersicht mit drei Schritten, die er auf einer eigenen Seite sieht. Du siehst dieselbe Übersicht im Reiter «Onboarding»." },
        { t: "p", text: "Checklisten entstehen aus den Gesprächen, nicht aus einer starren Vorlage. Sagt ein Kunde, er habe keine Smartlocks, steht das Thema nicht auf der Liste." },
        {
          t: "table",
          head: ["Schritt", "Thema", "Checkliste entsteht aus", "Buchungslink zum nächsten Call"],
          rows: [
            ["1", "Start und Zugänge", "Protokollen von Demo-Call und Folgegesprächen sowie der angenommenen Offerte", "Call 1 mit der Annahmebestätigung"],
            ["2", "Betrieb einrichten", "Protokoll von Call 1 und Stand der ersten Checkliste", "Call 2 mit der ersten Checkliste"],
            ["3", "Feinschliff, Fragen, Übergabe", "Protokoll von Call 2 und Stand der zweiten Checkliste", "Call 3 mit der zweiten Checkliste"]
          ]
        },
        { t: "p", text: "Orbit erstellt jede Checkliste als Entwurf. Du siehst sie vor dem Versand und kannst Punkte anpassen. Offene Punkte wandern in die nächste Liste mit, Erledigtes fällt weg. Ob die Checklisten automatisch oder erst nach deiner Freigabe an den Kunden gehen, steht in den Einstellungen." },
        { t: "tip", text: "Die Start-Checkliste zeigt Punkte, die im Demo-Call schon feststanden (Einheiten, Kanäle, bisheriges System), als erledigt. Fehlendes steht als offene Frage an den Kunden." }
      ]
    },
    {
      id: "kalender",
      title: "Onboarding-Calls und Kalender",
      summary: "Drei GHL-Kalender, Abstände zwischen den Calls und was in welchem Call passiert.",
      blocks: [
        { t: "p", text: "Es gibt keinen eigenen Link pro Person. Die drei Onboarding-Calls (Kick-off, Einrichtung, Feinschliff) sind drei Kalender vom Typ Round Robin in GHL. Alle, die Onboardings machen, gehören zu allen drei Kalendern. Der Kunde bucht so automatisch bei seiner Verkaufsperson." },
        {
          t: "ul",
          items: [
            "Einstellung in jedem Kalender: neue Termine immer mit dem zugewiesenen Benutzer des Kontakts buchen, beim Umbuchen denselben Terminverantwortlichen behalten.",
            "Die drei Links stehen in den Orbit-Einstellungen.",
            "Neue Mitarbeitende müssen deshalb beim Anlegen in alle drei Kalender aufgenommen werden."
          ]
        },
        {
          t: "table",
          head: ["Call", "Zweck"],
          rows: [
            ["Call 1 (Kick-off)", "Ziele klären, Zugänge sammeln, Start-Checkliste besprechen"],
            ["Call 2 (Einrichtung)", "Einheiten und Kanäle auf der Plattform, danach sind die Einheiten live"],
            ["Call 3 (Feinschliff)", "Offene Fragen aus Call 2 beantworten, Übergabe, Abschluss des Onboardings"]
          ]
        },
        { t: "tip", text: "Wir empfehlen 2 bis 3 Tage zwischen Call 2 und Call 3. Der Kunde sieht die Einrichtung im Alltag und sammelt seine Fragen. Bis zum nächsten Call sollte alles auf seiner Checkliste erledigt sein." }
      ]
    },
    {
      id: "kickoff",
      title: "Kick-off, Stufenführung und Erinnerung",
      summary: "Wie die Opportunity-Stufe mitläuft, was bei Absage oder Verschiebung passiert und die 3-Tage-Erinnerung.",
      blocks: [
        { t: "p", text: "Orbit führt die Opportunity in GHL mit, damit das Nurturing richtig läuft:" },
        {
          t: "ul",
          items: [
            "Der Kunde bucht den Kick-off: Orbit setzt das Häkchen «Kick-off-Call buchen» auf der Checkliste, speichert den Termin und verschiebt die Opportunity in «Onboarding». Das Datum erscheint in der Opportunity im Feld «Kick-off Call» und als Notiz im Kontakt.",
            "Die Stufe geht nie rückwärts: Wer schon weiter ist, bleibt dort.",
            "Der Kunde sagt den Kick-off ab: Orbit nimmt den Termin zurück, entfernt das Häkchen, setzt das Datum in der Opportunity auf «abgesagt», schreibt eine Notiz und schickt dir die Mail «Kick-off abgesagt».",
            "Der Kunde verschiebt den Termin: Orbit ersetzt das Datum, die Notiz sagt «verschoben auf …», im Verlauf steht ein eigener Eintrag."
          ]
        },
        { t: "p", text: "Erinnerung: Bucht der Kunde drei Werktage nach der Annahme keinen Kick-off, erhältst du eine Mail und eine Notiz im Kontakt. Orbit erinnert höchstens zweimal, werktags zwischen 8 und 18 Uhr. Nach einer Absage läuft die Frist neu an." },
        { t: "warn", text: "Damit Absagen ankommen, braucht GHL einen Workflow mit dem Trigger «Appointment Status = Cancelled» für den Kick-off-Kalender, der denselben Webhook wie bei der Buchung aufruft. Der Kalendername muss «Kick-off» enthalten. Das richtet die Administration ein." }
      ]
    },
    {
      id: "onboarding-noshow",
      title: "No-Show bei Onboarding-Calls",
      summary: "Wann ein Onboarding-Call als gehalten gilt und wann Orbit nicht weiterschaltet.",
      blocks: [
        { t: "p", text: "Bevor Orbit nach einem Onboarding-Call die nächste Checkliste erstellt, prüft es, ob der Call wirklich stattfand." },
        {
          t: "table",
          head: ["Transkript", "Entscheid"],
          rows: [
            ["Mindestens 30 Sätze, mindestens 2 Sprechende, kein No-Show-Hinweis", "Call gilt als gehalten, die nächste Checkliste wird erstellt"],
            ["No-Show erwähnt und weniger als 30 Sätze, oder weniger als 10 Sätze insgesamt", "No-Show: Orbit schaltet nicht weiter, der Schritt bleibt offen"],
            ["Alles dazwischen", "Unklar: Meldung an dich und an das Support-Postfach, du entscheidest"]
          ]
        },
        { t: "p", text: "So geht keine Checkliste an den Kunden, wenn er gar nicht im Call war." }
      ]
    },
    {
      id: "rechnung",
      title: "Rechnung der Onboarding-Gebühr (bexio)",
      summary: "Entwurf prüfen, Positionen anpassen, versenden, Zahlung sehen, zurücksetzen.",
      blocks: [
        { t: "p", text: "Nach dem letzten Onboarding-Call erstellt Orbit die Rechnung über die Onboarding-Gebühr als Entwurf in bexio. Alles Weitere machst du in Orbit auf der Onboarding-Seite des Kunden." },
        {
          t: "ol",
          items: [
            "Positionen prüfen: Öffne den Rechnungsdialog. Er zeigt Menge, Text und Betrag. Du kannst alles anpassen, etwa wenn du einen Rabatt oder Zusatzkosten zugesagt hast. Erst danach wird der Entwurf in bexio angelegt.",
            "Versenden: Der Versanddialog ist wie bei der Offerte (An, Cc, Bcc, Betreff, Text). Die Rechnung hängt als PDF an, und im Text steht der Link «Rechnung hier herunterladen».",
            "Orbit setzt beim Versand das Rechnungsdatum und gibt die Rechnung in bexio aus. Sie ist 10 Tage zahlbar. Danach markiert Orbit sie in bexio als versendet.",
            "PDF ansehen: Der Button «Rechnung in bexio» öffnet das PDF. Du brauchst dafür keinen bexio-Zugang.",
            "Zahlung: Orbit prüft stündlich den Zahlstand und zeigt «bezahlt» oder «teilweise bezahlt» auf der Seite.",
            "Download: Orbit zeigt, ob und wie oft der Kunde den Link angeklickt hat."
          ]
        },
        {
          t: "table",
          head: ["Thema", "Regel"],
          rows: [
            ["Währung", "Orbit nimmt die Währung der Offerte, bei USD das USD-Konto in bexio"],
            ["Sprache", "Rechnungssprache richtet sich nach dem Land des Kunden"],
            ["Verkäufer", "Der Name der Verkaufsperson steht als Text in der Fusszeile (es gibt nur einen bexio-Benutzer)"],
            ["Reverse Charge", "Bei Kunden im Ausland mit Reverse-Charge-Verfahren steht der Hinweis auf der Rechnung. Fehlt die USt-IdNr., warnt Orbit"],
            ["Zahlungsfrist", "10 Tage ab Versand"],
            ["Kreditkarte", "Zahlt der Kunde per Kreditkarte, läuft die Abbuchung über bexio. In Orbit ist nichts zusätzlich zu tun"]
          ]
        },
        { t: "warn", text: "Rechnung zurücksetzen: Solange die Rechnung nicht versendet ist, löscht der Button «Rechnung zurücksetzen» den Entwurf auch in bexio. Nach dem Versand lässt bexio kein Löschen zu: Storniere die Rechnung in bexio und setze sie danach in Orbit zurück. Der öffentliche Download-Link liefert bis zum Zurücksetzen weiterhin die alte Rechnung." }
      ]
    },
    {
      id: "auszahlung",
      title: "Meine Auszahlung der Onboarding-Gebühr",
      summary: "Rechnungsadresse hinterlegen, Orbit erstellt und sendet deine Rechnung an Elev8.",
      blocks: [
        { t: "p", text: "Die Onboarding-Gebühr gehört zu 100 % der Verkaufsperson. Ausbezahlt wird sie gegen Rechnung, sobald der Kunde Elev8 bezahlt hat. Diese Rechnung erstellt Orbit für dich automatisch." },
        {
          t: "ol",
          items: [
            "Einmalig: Öffne Einstellungen und fülle «Meine Rechnungsadresse» aus (Name, Adresse, IBAN). Bist du MWST- bzw. USt-pflichtig, kreuze das an und gib UID/USt-IdNr. und Satz an. Sonst wird keine MWST ausgewiesen.",
            "Sobald bexio die Kundenrechnung als vollständig bezahlt meldet (Orbit prüft stündlich), erstellt Orbit deine Rechnung an Elev8 Software AG als PDF.",
            "Betrag: Nettobetrag der Kundenrechnung (ohne MWST) in derselben Währung. Teilzahlungen lösen nichts aus, erst die volle Zahlung.",
            "Die Rechnung geht per Mail an die Finanzabteilung von Elev8, du bekommst eine Kopie. Die Nummer hat das Format JJJJ-NNN und zählt pro Person hoch."
          ]
        },
        { t: "warn", text: "Fehlen Angaben in deiner Rechnungsadresse, wartet Orbit, schreibt dir eine Mail und versucht es stündlich neu. Sobald du alles ergänzt hast, geht die Rechnung automatisch raus." }
      ]
    },
    {
      id: "live",
      title: "Kunde auf Live setzen",
      summary: "Was passiert, wenn das Onboarding abgeschlossen ist.",
      blocks: [
        { t: "p", text: "Ist das Onboarding abgeschlossen, setzt du den Kunden in Orbit auf «Live». Orbit setzt das GHL-Feld «Live» und verschiebt die Opportunity in die Stufe «Onboarded». Öffnest du das Onboarding später wieder, geht sie zurück in «Onboarding»." },
        { t: "tip", text: "Setze Live erst, wenn die Rechnung versendet ist und alle drei Checklisten abgeschlossen sind. So ist der Stand im Nurturing überall derselbe." }
      ]
    },
    {
      id: "pipeline",
      title: "Pipeline-Stufen in GHL",
      summary: "Wann Orbit welche Stufe setzt.",
      blocks: [
        { t: "p", text: "Es gibt zwei Pipelines, «BALI - Sales Pipeline» und «DACH - Sales Pipeline», mit denselben Stufen. Orbit verschiebt Opportunities nie rückwärts." },
        {
          t: "table",
          head: ["Stufe", "Wann"],
          rows: [
            ["Demo Booked", "Der Kunde hat einen Demo-Termin gebucht"],
            ["Demo No-Show", "Orbit hat beim Demo-Termin einen No-Show erkannt"],
            ["Demo Completed", "Der Demo-Call fand statt (erkannt durch Orbit)"],
            ["Proposal Sent", "Die Offerte wurde versendet"],
            ["Onboarding", "Der Kunde hat den Kick-off gebucht"],
            ["Onboarded", "Du hast den Kunden auf Live gesetzt"],
            ["Closed Lost", "Der Kunde hat die Offerte abgelehnt"]
          ]
        },
        { t: "p", text: "Die Stufen davor (DND / Not Qualified, New Lead, Not Replied, Replied, High Intent) werden in GHL gepflegt." }
      ]
    },
    {
      id: "fehler",
      title: "Wenn etwas nicht klappt",
      summary: "Welche Meldungen es gibt und was du tun kannst.",
      blocks: [
        { t: "p", text: "Orbit meldet Fehler und Warnungen per Mail an das Support-Postfach. Dieselbe Meldung kommt höchstens alle 6 Stunden, damit sich nichts anhäuft. Kunden erhalten dazu nie eine Mail." },
        {
          t: "table",
          head: ["Bereich", "Was gemeldet wird"],
          rows: [
            ["bexio", "Rechnung nicht erstellt oder nicht versendet, Datum nicht gesetzt, nicht als versendet markiert, Zahlstand nicht abrufbar, Anmeldung unterbrochen"],
            ["GHL", "Opportunity nicht verschoben, Ablage der Offerte unvollständig, Nachbearbeitung nach der Annahme nicht durchgelaufen"],
            ["Fireflies / Vorbereitung", "Call nicht verarbeitet, Vorbereitung oder Terminnotiz fehlgeschlagen"],
            ["Onboarding", "Onboarding-Call mit unklarem Status"],
            ["Hintergrundaufgaben", "Jede Aufgabe, die fehlschlägt"]
          ]
        },
        {
          t: "ul",
          items: [
            "Kein Protokoll nach dem Call: Prüfe, ob Fireflies bei dir verbunden ist und die Aufnahme lief.",
            "Rechnung lässt sich nicht erstellen: Prüfe, ob Land und Adresse des Kunden vollständig sind. Bei Reverse Charge braucht es die USt-IdNr.",
            "bexio meldet Anmeldung unterbrochen: Ein Admin verbindet bexio in den Einstellungen neu. Orbit erneuert die Verbindung sonst selbständig.",
            "Opportunity steht in der falschen Stufe: Setze sie in GHL von Hand und melde es dem Support."
          ]
        }
      ]
    },
    {
      id: "checkliste",
      title: "Kurz-Checkliste pro Kunde",
      summary: "Eine Seite zum Abhaken von Demo bis Live.",
      blocks: [
        {
          t: "ol",
          items: [
            "Demo gebucht: Termin und Vorbereitung vorhanden, Text für den Interessenten geprüft.",
            "Nach dem Call: Protokoll da, Terminstatus stimmt (erschienen oder No-Show).",
            "Offerte: Preise und Onboarding-Gebühr geprüft, Zusagen aus dem Call enthalten, versendet.",
            "Follow-up nach 4 Tagen erledigt.",
            "Annahme markiert, Kunde hat den Kick-off gebucht (sonst Erinnerung nach 3 Werktagen).",
            "Call 1, 2 und 3 gehalten, jede Checkliste geprüft und abgehakt.",
            "Rechnung: Positionen geprüft, versendet, bezahlt.",
            "Kunde auf Live gesetzt, Opportunity in «Onboarded»."
          ]
        }
      ]
    },
    {
      id: "begriffe",
      title: "Begriffe",
      summary: "Die wichtigsten Wörter kurz erklärt.",
      blocks: [
        {
          t: "table",
          head: ["Begriff", "Bedeutung"],
          rows: [
            ["Orbit", "Die interne Plattform von Elev8, in der Offerten, Onboardings und Rechnungen laufen"],
            ["GHL", "GoHighLevel: CRM mit Kontakten, Kalendern, Pipelines und Nurturing"],
            ["Fireflies", "Nimmt Calls auf und liefert das Transkript"],
            ["Noah", "Der Assistent in Orbit, der Texte und Protokolle aus den Daten erstellt (Claude)"],
            ["Opportunity", "Der Verkaufsfall in GHL mit Pipeline-Stufe"],
            ["Onboarding-Gebühr", "Einmalige Gebühr für die Einrichtung, standardmässig 590 USD"],
            ["Reverse Charge", "Verfahren, bei dem die Steuer beim ausländischen Empfänger liegt"],
            ["Nurturing", "Automatische Nachfass-Nachrichten in GHL, gesteuert über Terminstatus und Pipeline-Stufe"],
            ["No-Show", "Der Kunde erscheint nicht zum Termin"]
          ]
        }
      ]
    }
  ]
};

const en: Handbook = {
  title: "Sales Handbook",
  subtitle: "From demo call to onboarding with Elev8 Orbit",
  version: "As of December 2026",
  intro:
    "This handbook shows how every salesperson at Elev8 works: from the demo booking through the offer and acceptance to the three onboarding calls and the invoice. Everyone follows the same steps so customers get the same quality and nothing is missed. Orbit does the legwork. Decisions and approvals stay with you.",
  tocTitle: "Contents",
  searchPlaceholder: "Search the handbook …",
  noResults: "No results.",
  downloadPdf: "Download PDF",
  sections: [
    {
      id: "ueberblick",
      title: "The process at a glance",
      summary: "Ten stages from demo call to live, and who does what.",
      blocks: [
        { t: "p", text: "A customer's journey has ten stages. The «Who» column shows whether Orbit handles the stage itself or whether you need to act." },
        {
          t: "table",
          head: ["No.", "Stage", "Who", "Result"],
          rows: [
            ["1", "Demo call is booked (GHL calendar)", "Customer", "Appointment, contact and form details are available"],
            ["2", "Preparation in the appointment", "Orbit", "Internal prep and invitation text, 24 hours before"],
            ["3", "Demo call", "You", "Recording and transcript via Fireflies"],
            ["4", "Protocol", "Orbit", "Uniform protocol in GHL and in Orbit"],
            ["5", "Offer draft", "Orbit", "Draft with package, prices and onboarding fee"],
            ["6", "Review and send", "You", "Offer sent by email as PDF or Excel"],
            ["7", "Follow-up", "You", "Task after 4 days without a reply"],
            ["8", "Acceptance", "You", "Mark the offer as accepted, onboarding starts"],
            ["9", "Onboarding calls 1 to 3", "Customer and you", "Three calls, each with its own checklist"],
            ["10", "Invoice and live", "You", "Onboarding fee in bexio, set customer to live"]
          ]
        },
        { t: "tip", text: "Orbit never writes to a customer without you having seen and approved it. The exceptions are the booking links and checklists you have set to automatic in the settings." }
      ]
    },
    {
      id: "zugang",
      title: "Access and roles",
      summary: "Who can see Orbit, who may change prices, and how new colleagues get started.",
      blocks: [
        { t: "p", text: "The offers app is available at https://myorbit.elev8-suite.com. You sign in with your Microsoft account." },
        {
          t: "table",
          head: ["Role", "Can"],
          rows: [
            ["Offers (App.Offerten)", "View, edit and send offers and onboardings, create and send invoices"],
            ["Offers admin (App.Offerten.Admin)", "Additionally maintain prices, senders, default texts, templates and the bexio connection"],
            ["Orbit admin", "Everything"]
          ]
        },
        { t: "p", text: "New colleagues are set up by adding them to the Entra group «Sales». After that they get their GHL user, access to Orbit and the Fireflies invitation. Three steps you do yourself: connect your Outlook calendar in GHL, accept the Fireflies invitation and grant the mail permission in Orbit." },
        { t: "tip", text: "You do not have a bexio account and do not need one. You create, open and send invoices directly in Orbit." }
      ]
    },
    {
      id: "demo-vorbereitung",
      title: "Booking and preparing the demo call",
      summary: "What appears in the appointment automatically after booking and how the prospect text is protected.",
      blocks: [
        { t: "p", text: "As soon as a prospect books a slot in a demo calendar, GHL calls Orbit. 24 hours before the call, Orbit creates two short texts from the booking details." },
        { t: "p", text: "Internal preparation (in the calendar appointment and in Orbit):" },
        {
          t: "ul",
          items: [
            "Who: name, company, role, number of units, location, as far as given in the GHL form",
            "Origin: campaign or source of the booking",
            "Previous contact: earlier calls and protocols with the same person",
            "Goal of the conversation and three guiding questions",
            "Missing details you should clarify in the call"
          ]
        },
        { t: "p", text: "Summary for the prospect (in the invitation):" },
        {
          t: "ul",
          items: [
            "Agenda and length of the call",
            "What we clarify together, using their own goals and questions",
            "What they should bring, for example a list of units and current systems",
            "Name and role of the Elev8 participants"
          ]
        },
        { t: "warn", text: "Safeguards, because this text goes to the customer without approval: only details the prospect gave in the GHL form are used, no internal notes, assessments or prices. If details are missing, a neutral default text goes into the invitation. You see the text until it is sent and can change it or switch the feature off for this appointment. Every sent text is stored." },
        { t: "p", text: "For follow-up appointments, the internal preparation also contains the latest protocol and the open points." }
      ]
    },
    {
      id: "demo-call",
      title: "Demo call and protocol",
      summary: "Recording with Fireflies, the automatic protocol, and what to say in the call.",
      blocks: [
        { t: "p", text: "Fireflies records the call and writes the transcript. When the call ends, Fireflies notifies Orbit and Orbit creates a protocol in a fixed structure." },
        {
          t: "ul",
          items: [
            "Starting point and needs of the customer",
            "Objections and concerns",
            "Agreed next steps",
            "Decision process and budget range",
            "Pricing and fee topics that were discussed"
          ]
        },
        { t: "p", text: "The protocol is saved in the GHL contact and on the customer's page in Orbit. Orbit invents nothing: what was not said in the conversation does not appear." },
        { t: "tip", text: "State commitments out loud and clearly, for example «We waive the onboarding fee» or «We offer 10 percent off». Orbit only adopts price deviations if they are in the transcript, and names the passage." },
        { t: "p", text: "After the call, quickly check that the protocol is complete and that Fireflies is connected for you. If a protocol is missing, Orbit reports it to the support mailbox." }
      ]
    },
    {
      id: "terminstatus",
      title: "Appointment status and no-shows",
      summary: "How Orbit detects whether the customer showed up, and what happens on a no-show.",
      blocks: [
        { t: "p", text: "After every demo appointment the status in GHL must be correct: showed, noshow or cancelled. All follow-ups in GHL read this appointment status, not the pipeline column. If a past appointment stays on «confirmed», the customer wrongly receives a «Thanks for coming» message or drops out of nurturing." },
        { t: "p", text: "Orbit evaluates the call transcript:" },
        {
          t: "table",
          head: ["Situation in the transcript", "Orbit sets", "Result"],
          rows: [
            ["Only a «no-show» remark, short transcript", "noshow", "Opportunity moves to «Demo No-Show»"],
            ["Real conversation with the lead, no no-show remark", "showed", "Opportunity moves to «Demo Completed», then the process continues as normal"],
            ["Anything else, unclear", "nothing", "Tag «[ai] - status check needed» and a message to you: you decide within 24 hours"]
          ]
        },
        { t: "p", text: "Every change leaves a note in the contact («Status set by AI: …» with a reason). The status automation only applies to appointments in the demo calendars, never to onboarding calls. Orbit never sets «cancelled» itself: that stays with the booking page or with you." },
        { t: "warn", text: "On a no-show, say «no-show» out loud in the call so there is always a recording with that remark. It is the basis for detection." },
        { t: "p", text: "Goal: every past appointment has a status within 60 minutes of its end, and no lead stays in «Demo Booked» for more than 48 hours after the call." }
      ]
    },
    {
      id: "offerte",
      title: "Creating and sending the offer",
      summary: "Review the draft, adjust prices, building blocks, onboarding fee, sending and follow-up.",
      blocks: [
        { t: "p", text: "Orbit builds an offer draft from the protocol automatically. You find it in the overview under «Drafts»." },
        {
          t: "ol",
          items: [
            "Open the draft and check recipient, form of address (du or Sie), package and number of units.",
            "Check the prices. Each position carries the default price from «Prices & settings». You can override it per offer; the draft shows the default price next to it so the deviation stays visible.",
            "Check the onboarding fee. It is included in every offer and is 590 USD by default. It is dropped or adjusted if a waiver or another price was explicitly promised in the call. Orbit only suggests this if it is in the transcript, and names the passage. Without an explicit statement the fee stays.",
            "Add building blocks for Elev8 Desk or Elev8 360 as a position if needed.",
            "Send the offer through the dialog: recipient, Cc, Bcc, subject and text, as you know it. It goes by email (Microsoft 365) as PDF or Excel."
          ]
        },
        { t: "warn", text: "If Orbit removes or changes a fee, this is noted in the draft with the reason. Confirm the change consciously." },
        { t: "p", text: "When you send, the opportunity in GHL moves to «Proposal Sent». The offer has a link: Orbit shows you whether the customer opened it, and the opportunity moves to «Closed Lost» if they decline." },
        { t: "p", text: "Follow-up: if there is no reply four days after sending, a task appears in Orbit's Sales tile. The period can be changed in the settings." }
      ]
    },
    {
      id: "annahme",
      title: "Acceptance and onboarding start",
      summary: "What happens when you mark an offer as accepted and how the three checklists come about.",
      blocks: [
        { t: "p", text: "When the customer agrees, you mark the offer as accepted in Orbit. This creates an onboarding overview with three steps for the customer, shown on their own page. You see the same overview in the «Onboarding» tab." },
        { t: "p", text: "Checklists come from the conversations, not from a rigid template. If a customer says they have no smart locks, the topic is not on the list." },
        {
          t: "table",
          head: ["Step", "Topic", "Checklist is built from", "Booking link to the next call"],
          rows: [
            ["1", "Start and access", "Protocols of the demo call and follow-up conversations and the accepted offer", "Call 1 with the acceptance confirmation"],
            ["2", "Set up operations", "Protocol of call 1 and status of the first checklist", "Call 2 with the first checklist"],
            ["3", "Fine-tuning, questions, handover", "Protocol of call 2 and status of the second checklist", "Call 3 with the second checklist"]
          ]
        },
        { t: "p", text: "Orbit creates each checklist as a draft. You see it before it is sent and can adjust points. Open points carry over to the next list, completed ones drop out. Whether checklists go to the customer automatically or only after your approval is set in the settings." },
        { t: "tip", text: "The start checklist shows points already settled in the demo call (units, channels, current system) as done. Anything missing appears as an open question to the customer." }
      ]
    },
    {
      id: "kalender",
      title: "Onboarding calls and calendars",
      summary: "Three GHL calendars, spacing between calls and what happens in each call.",
      blocks: [
        { t: "p", text: "There is no personal link per person. The three onboarding calls (kick-off, setup, fine-tuning) are three Round Robin calendars in GHL. Everyone who does onboardings belongs to all three calendars. This way the customer books with their own salesperson automatically." },
        {
          t: "ul",
          items: [
            "Setting in each calendar: always book new appointments with the user assigned to the contact, and keep the same appointment owner when rescheduling.",
            "The three links are in the Orbit settings.",
            "New colleagues must therefore be added to all three calendars when they are set up."
          ]
        },
        {
          t: "table",
          head: ["Call", "Purpose"],
          rows: [
            ["Call 1 (kick-off)", "Clarify goals, collect access, discuss the start checklist"],
            ["Call 2 (setup)", "Units and channels on the platform; after this the units are live"],
            ["Call 3 (fine-tuning)", "Answer open questions from call 2, handover, close the onboarding"]
          ]
        },
        { t: "tip", text: "We recommend 2 to 3 days between call 2 and call 3. The customer sees the setup in daily use and collects questions. Everything on their checklist should be done before the next call." }
      ]
    },
    {
      id: "kickoff",
      title: "Kick-off, stage tracking and reminder",
      summary: "How the opportunity stage follows along, what happens on cancellation or rescheduling, and the 3-day reminder.",
      blocks: [
        { t: "p", text: "Orbit keeps the opportunity in GHL up to date so nurturing runs correctly:" },
        {
          t: "ul",
          items: [
            "The customer books the kick-off: Orbit ticks «Book kick-off call» on the checklist, saves the appointment and moves the opportunity to «Onboarding». The date appears in the opportunity in the «Kick-off Call» field and as a note on the contact.",
            "The stage never moves backwards: if someone is already further along, they stay there.",
            "The customer cancels the kick-off: Orbit withdraws the appointment, removes the tick, sets the date in the opportunity to «cancelled», writes a note and sends you the email «Kick-off cancelled».",
            "The customer reschedules: Orbit replaces the date, the note says «rescheduled to …», and the history gets its own entry."
          ]
        },
        { t: "p", text: "Reminder: if the customer has not booked a kick-off three working days after acceptance, you receive an email and a note on the contact. Orbit reminds at most twice, on working days between 8 am and 6 pm. After a cancellation the period starts over." },
        { t: "warn", text: "For cancellations to arrive, GHL needs a workflow with the trigger «Appointment Status = Cancelled» for the kick-off calendar that calls the same webhook as for the booking. The calendar name must contain «Kick-off». Administration sets this up." }
      ]
    },
    {
      id: "onboarding-noshow",
      title: "No-show on onboarding calls",
      summary: "When an onboarding call counts as held and when Orbit does not advance.",
      blocks: [
        { t: "p", text: "Before Orbit creates the next checklist after an onboarding call, it checks whether the call really took place." },
        {
          t: "table",
          head: ["Transcript", "Decision"],
          rows: [
            ["At least 30 sentences, at least 2 speakers, no no-show remark", "Call counts as held, the next checklist is created"],
            ["No-show mentioned and fewer than 30 sentences, or fewer than 10 sentences overall", "No-show: Orbit does not advance, the step stays open"],
            ["Anything in between", "Unclear: message to you and to the support mailbox, you decide"]
          ]
        },
        { t: "p", text: "This way no checklist goes to the customer if they were not in the call." }
      ]
    },
    {
      id: "rechnung",
      title: "Invoice for the onboarding fee (bexio)",
      summary: "Review the draft, adjust positions, send, see payment, reset.",
      blocks: [
        { t: "p", text: "After the last onboarding call, Orbit creates the invoice for the onboarding fee as a draft in bexio. You do everything else in Orbit on the customer's onboarding page." },
        {
          t: "ol",
          items: [
            "Review positions: open the invoice dialog. It shows quantity, text and amount. You can change anything, for example if you promised a discount or extra costs. Only afterwards is the draft created in bexio.",
            "Send: the send dialog works like the offer dialog (To, Cc, Bcc, subject, text). The invoice is attached as a PDF, and the text contains the link «Download invoice here».",
            "On sending, Orbit sets the invoice date and issues the invoice in bexio. It is payable within 10 days. Then Orbit marks it as sent in bexio.",
            "View the PDF: the button «Invoice in bexio» opens the PDF. You do not need bexio access for this.",
            "Payment: Orbit checks the payment status hourly and shows «paid» or «partially paid» on the page.",
            "Download: Orbit shows whether and how often the customer clicked the link."
          ]
        },
        {
          t: "table",
          head: ["Topic", "Rule"],
          rows: [
            ["Currency", "Orbit uses the currency of the offer; for USD, the USD account in bexio"],
            ["Language", "The invoice language follows the customer's country"],
            ["Seller", "The salesperson's name appears as text in the footer (there is only one bexio user)"],
            ["Reverse charge", "For customers abroad under the reverse-charge procedure, the notice appears on the invoice. If the VAT ID is missing, Orbit warns"],
            ["Payment term", "10 days from sending"],
            ["Credit card", "If the customer pays by credit card, the charge runs through bexio. Nothing extra to do in Orbit"]
          ]
        },
        { t: "warn", text: "Resetting an invoice: as long as the invoice has not been sent, the «Reset invoice» button also deletes the draft in bexio. After sending, bexio does not allow deletion: cancel the invoice in bexio and then reset it in Orbit. Until reset, the public download link still serves the old invoice." }
      ]
    },
    {
      id: "auszahlung",
      title: "My payout of the onboarding fee",
      summary: "Enter your invoice address, Orbit creates and sends your invoice to Elev8.",
      blocks: [
        { t: "p", text: "The onboarding fee belongs 100% to the salesperson. It is paid out against an invoice once the customer has paid Elev8. Orbit creates this invoice for you automatically." },
        {
          t: "ol",
          items: [
            "One time: open Settings and fill in \"My invoice address\" (name, address, IBAN). If you are VAT registered, tick the box and enter your VAT ID and rate. Otherwise no VAT is shown.",
            "As soon as bexio reports the customer invoice as fully paid (Orbit checks hourly), Orbit creates your invoice to Elev8 Software AG as a PDF.",
            "Amount: the net amount of the customer invoice (excluding VAT) in the same currency. Partial payments trigger nothing, only full payment does.",
            "The invoice is emailed to Elev8 finance and you get a copy. The number has the format YYYY-NNN and counts up per person."
          ]
        },
        { t: "warn", text: "If details are missing in your invoice address, Orbit waits, emails you and retries every hour. Once you have completed them, the invoice goes out automatically." }
      ]
    },
    {
      id: "live",
      title: "Setting the customer to live",
      summary: "What happens when the onboarding is complete.",
      blocks: [
        { t: "p", text: "When the onboarding is complete, you set the customer to «Live» in Orbit. Orbit sets the GHL field «Live» and moves the opportunity to the stage «Onboarded». If you reopen the onboarding later, it goes back to «Onboarding»." },
        { t: "tip", text: "Only set live once the invoice has been sent and all three checklists are complete. That keeps the status in nurturing consistent everywhere." }
      ]
    },
    {
      id: "pipeline",
      title: "Pipeline stages in GHL",
      summary: "When Orbit sets which stage.",
      blocks: [
        { t: "p", text: "There are two pipelines, «BALI - Sales Pipeline» and «DACH - Sales Pipeline», with the same stages. Orbit never moves opportunities backwards." },
        {
          t: "table",
          head: ["Stage", "When"],
          rows: [
            ["Demo Booked", "The customer has booked a demo appointment"],
            ["Demo No-Show", "Orbit detected a no-show at the demo appointment"],
            ["Demo Completed", "The demo call took place (detected by Orbit)"],
            ["Proposal Sent", "The offer was sent"],
            ["Onboarding", "The customer booked the kick-off"],
            ["Onboarded", "You set the customer to live"],
            ["Closed Lost", "The customer declined the offer"]
          ]
        },
        { t: "p", text: "The earlier stages (DND / Not Qualified, New Lead, Not Replied, Replied, High Intent) are maintained in GHL." }
      ]
    },
    {
      id: "fehler",
      title: "When something does not work",
      summary: "Which alerts exist and what you can do.",
      blocks: [
        { t: "p", text: "Orbit reports errors and warnings by email to the support mailbox. The same message arrives at most every 6 hours so nothing piles up. Customers never receive an email about this." },
        {
          t: "table",
          head: ["Area", "What is reported"],
          rows: [
            ["bexio", "Invoice not created or not sent, date not set, not marked as sent, payment status unavailable, sign-in interrupted"],
            ["GHL", "Opportunity not moved, offer filing incomplete, post-acceptance processing did not complete"],
            ["Fireflies / preparation", "Call not processed, preparation or appointment note failed"],
            ["Onboarding", "Onboarding call with unclear status"],
            ["Background jobs", "Every job that fails"]
          ]
        },
        {
          t: "ul",
          items: [
            "No protocol after the call: check that Fireflies is connected for you and that the recording ran.",
            "Invoice cannot be created: check that the customer's country and address are complete. Reverse charge needs the VAT ID.",
            "bexio reports sign-in interrupted: an admin reconnects bexio in the settings. Otherwise Orbit renews the connection on its own.",
            "Opportunity is in the wrong stage: set it manually in GHL and tell support."
          ]
        }
      ]
    },
    {
      id: "checkliste",
      title: "Quick checklist per customer",
      summary: "One page to tick off from demo to live.",
      blocks: [
        {
          t: "ol",
          items: [
            "Demo booked: appointment and preparation present, text for the prospect checked.",
            "After the call: protocol there, appointment status correct (showed or no-show).",
            "Offer: prices and onboarding fee checked, commitments from the call included, sent.",
            "Follow-up after 4 days done.",
            "Acceptance marked, customer has booked the kick-off (otherwise reminder after 3 working days).",
            "Calls 1, 2 and 3 held, each checklist reviewed and ticked off.",
            "Invoice: positions checked, sent, paid.",
            "Customer set to live, opportunity in «Onboarded»."
          ]
        }
      ]
    },
    {
      id: "begriffe",
      title: "Glossary",
      summary: "The most important terms explained briefly.",
      blocks: [
        {
          t: "table",
          head: ["Term", "Meaning"],
          rows: [
            ["Orbit", "Elev8's internal platform where offers, onboardings and invoices run"],
            ["GHL", "GoHighLevel: CRM with contacts, calendars, pipelines and nurturing"],
            ["Fireflies", "Records calls and provides the transcript"],
            ["Noah", "The assistant in Orbit that creates texts and protocols from the data (Claude)"],
            ["Opportunity", "The sales case in GHL with a pipeline stage"],
            ["Onboarding fee", "One-time setup fee, 590 USD by default"],
            ["Reverse charge", "Procedure where the tax is owed by the foreign recipient"],
            ["Nurturing", "Automatic follow-up messages in GHL, driven by appointment status and pipeline stage"],
            ["No-show", "The customer does not turn up to the appointment"]
          ]
        }
      ]
    }
  ]
};

export const HANDBOOK: Record<HbLang, Handbook> = { de, en };
