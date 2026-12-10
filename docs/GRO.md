# GRO Service (/gro)

Arbeitswerkzeug für Guest Relations Operations. Mandantenfähig, live mit Elev8 verknüpft.

## Aufbau
- **Heute**: Unverifizierte Check-ins und Anreisen der nächsten Tage, live aus Elev8, mit Hinweisen (Citytax, Zusatzperson, Kapazität). Schnellwahl vom Gastsatz zur Prozesskarte.
- **Prozesse**: Karten mit Schritten, Regeln, Eskalation und offenen Punkten. Versioniert, Status Entwurf oder Freigegeben. Werte stehen als `{{k:schluessel}}` und kommen aus **Regeln**. P-4.1 enthält den Rechner für die Zusatzperson.
- **Objekte**: Listings live aus Elev8, dazu eigene Felder (Citytax-Portal, Hinweise, verschlüsselte Zugangscodes). Codes sehen nur Personen mit Sichtrecht, jeder Abruf wird im Audit-Log festgehalten.
- **Vorlagen**: Gästenachrichten mit Platzhaltern zum Kopieren.
- **Fragen** (`/gro/fragen`): Chat für GRO. Claude beantwortet Fragen zu Gästen, Buchungen und Objekten live über lesende Elev8-Tools und kennt die freigegebenen Prozesse, Regeln und Objekthinweise des Mandanten. Details unten.
- **Regeln**, **Entscheide** (Tracker der offenen Punkte E1 bis E14), **Verwaltung**.

## Mandanten
Tabelle `gro_tenants`. Jeder Kunde hat eigene Inhalte, eigenen Elev8-Zugang (Schlüssel AES-256-GCM verschlüsselt), optional einen Tag-Filter auf Listings und eigene Mitglieder. Der Mandant `vorlage` ist die Bibliothek: Neue Kunden übernehmen daraus mit „Vorlage übernehmen“ (kopiert nur Fehlendes, überschreibt nie). Orbit-Admins legen Mandanten an und aktualisieren die Bibliothek.

## Zugriff
Entra-Rollen `App.GRO` (lesen), `App.GRO.Edit`, `App.GRO.Admin` gelten für den Standard-Mandanten (`GRO_DEFAULT_TENANT`, Standard `elevate`). Für andere Mandanten trägt man Mitglieder unter Verwaltung ein.

## Live mit Elev8
Elev8 ist Request/Response. „Live“ heisst: Abruf bei jedem Seitenaufruf mit 45 Sekunden Cache (`GRO_CACHE_SECONDS`), die Seite „Heute“ lädt alle 60 Sekunden selbst nach. Fällt Elev8 aus, zeigt das Modul den letzten Stand. Es gibt keinen Push von Elev8.

## Einrichten
1. Migration `030_gro.sql` ausführen (`npm run migrate`).
2. Entra-Rollen anlegen und zuweisen.
3. In Railway `ELEV8_MCP_URL` und `ELEV8_MCP_TOKEN` setzen (Mandant elevate). Weitere Mandanten: Schlüssel unter /gro/admin.
4. Als Orbit-Admin unter /gro/admin „Bibliothek aktualisieren“, danach im Mandanten „Vorlage übernehmen“.

## Fragen (Chat)
- Code: `src/lib/gro/ask/tools.ts` (Tool-Whitelist, Mandantenfilter), `src/lib/gro/ask/chat.ts` (Claude-Schleife, Wissen, Systemprompt), `src/app/api/gro/fragen/route.ts` (API), `src/components/gro/AskChat.tsx` (Oberfläche).
- Nur lesende Tools. Der Elev8-Zugang gilt für den ganzen Mandanten, deshalb filtert `scope()` jedes Ergebnis nach dem Tag-Filter des Mandanten. Zeilen ohne erkennbares Listing fallen mit Tag-Filter weg. Einzel-Listing-Tools (Fragebogen, Dokumente) lösen den Namen auf ein erlaubtes Listing auf.
- Zugangscodes werden nie geladen. Prozesse mit Status „Entwurf“ gehen nicht an Claude.
- Zugriff wie das übrige Modul (`groContext()`, mindestens Rolle viewer). Limit 40 Fragen pro Person und Stunde. Jede Frage steht im Audit-Log (`gro.ask`, Frage auf 300 Zeichen gekürzt, plus Liste der genutzten Tools).
- Benötigt `ANTHROPIC_API_KEY`, optional `ANTHROPIC_MODEL`.

## Bewusst nicht enthalten
Keine Passwörter und keine Türcodes im Start-Inhalt. Sie gehören in die geschützten Objektfelder oder den Passwortmanager.

## Bilder und Dateien je Prozessschritt

Admins sehen unter jedem Schritt auf der Prozesskarte den Knopf „Bild oder Datei hochladen“. Erlaubt sind Bilder (PNG, JPG, WebP, GIF), PDF, Word, Excel, PowerPoint, Text und CSV, bis 8 MB je Datei. Alle GRO-Rollen sehen die Bilder und können Dateien abrufen, löschen dürfen nur Admins. Hochladen und Löschen stehen im Audit-Log (`gro.file.add`, `gro.file.delete`).

- Ablage: Tabelle `gro_step_files` (Migration 042), der Schritt wird über seine Nummer (0-basiert) zugeordnet. Wird die Reihenfolge der Schritte geändert, müssen die Bilder entsprechend neu zugeordnet werden.
- Abruf nur über `/api/gro/dateien/:id`, immer auf den eigenen Mandanten beschränkt. SVG und HTML sind nicht erlaubt.
- Handbuch-Bilder: `data/gro-handbuch/` (14 Screenshots aus dem Prozesshandbuch, Zuordnung in `manifest.json`). „Bibliothek laden“ (Orbit-Admin) legt sie in der Vorlagen-Bibliothek ab, „Vorlage übernehmen“ ergänzt sie beim Mandanten. Eigene Uploads bleiben unberührt.
- Wichtig: In Bilder gehören keine Codes, Passwörter oder Portal-Logins. Diese bleiben in den geschützten Objektfeldern.
