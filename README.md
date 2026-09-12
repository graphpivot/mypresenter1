# Folio — SVG-Präsentationsstudio

Ein selbst hostbarer MVP für Präsentationen im Beratungsstil mit Sparkassenfarben. React-Oberfläche, Node/Fastify-API, persistente Aufträge, KI-Agent mit Rules und Tools, PostgreSQL und Docker Compose für Dokploy.

## Dokumentation und Übergabe

| Anleitung | Inhalt |
|---|---|
| [ARCHITEKTUR.md](ARCHITEKTUR.md) | Codeaufbau, Datenmodell, KI-Ablauf, Komponenten und Kompilierung bis zum Docker-Image |
| [REPOSITORY.md](REPOSITORY.md) | Quellcode in ein eigenes Git-Repository übernehmen, prüfen, pushen und Releases vorbereiten |
| [DOKPLOY.md](DOKPLOY.md) | VPS vorbereiten, Repository verbinden, Konfiguration, Deployment, Updates und Backups |
| [VALIDATION.md](VALIDATION.md) | Durchgeführte Prüfungen und offene Prüfungen |

Der Ordner mit dieser README ist die vorgesehene Repository-Wurzel. Aus dem Lieferarchiv also den Inhalt von `svg-slides/` übernehmen. Der Ablauf lautet: **Quellcode → Git-Repository → Dokploy-Build → zwei Anwendungsimages → fünf Compose-Dienste → Domain mit HTTPS**. Datenbankinhalte und hochgeladene Fonts entstehen erst im Betrieb und werden separat gesichert.

## Lokal starten

Voraussetzungen: Node.js 24 und pnpm 11.19.0.

```bash
corepack enable
corepack prepare pnpm@11.19.0 --activate
pnpm install --frozen-lockfile
cp .env.example .env
pnpm build
pnpm start
```

Unter Windows statt `cp` den Befehl `Copy-Item .env.example .env` verwenden. Falls Corepack nicht verfügbar ist: `npm install --global pnpm@11.19.0`.

Anwendung: **http://127.0.0.1:3100**. Beim ersten Aufruf eigenes Administratorkonto anlegen. Es gibt keine eingebauten Anmeldedaten. Ohne `DATABASE_URL` wird lokal PostgreSQL über PGlite im Verzeichnis `data/pglite` verwendet. Der lokale Server bindet standardmäßig ausschließlich an Loopback.

Für Änderungen am Frontend: API mit `pnpm dev` und in einem zweiten Terminal `pnpm dev:web` starten. Der Vite-Entwicklungsserver läuft auf Port 5173 und leitet API-Anfragen an Port 3100 weiter. Bei Änderungen am Backend `pnpm dev` neu starten. `pnpm build` erzeugt die komplette auslieferbare Version.

`ALLOW_DEMO=true` aktiviert den ausdrücklich gekennzeichneten Demomodus. Er erzeugt deterministische Layoutbeispiele, **keine KI-Inhalte**. In Produktion ist er standardmäßig deaktiviert. Lokale Testdaten und `.env` werden weder ins Git-Repository noch ins Docker-Image übernommen.

## Funktionsumfang

- Ersteinrichtung, E-Mail-/Passwort-Anmeldung, Logout, zusätzliche Nutzer durch den Administrator.
- Präsentationen erstellen, öffnen, duplizieren, löschen und durchsuchen.
- Story-Modus mit freier oder exakter Folienanzahl; Vorgaben-Modus mit verbindlicher Anzahl und Inhalten je Folie.
- Folienübersicht und Rasteransicht, Folien hinzufügen, umsortieren, duplizieren und löschen.
- Text und Vektorformen bearbeiten; Elemente verschieben, skalieren, sperren, kopieren und in der Ebene verschieben; Rückgängig/Wiederholen.
- Schriftarten hochladen (TTF/OTF, max. 5 MB), tatsächliche Textmaße und gemeinsame Renderinglogik in Browser und Backend.
- Automatische Speicherung mit optimistischer Versionskontrolle, Historie und Wiederherstellung.
- KI-Änderung einer einzelnen Folie als separater Vorschlag; aktive Fassung wird erst bei Übernahme verändert.
- Hintergrundaufträge mit Fortschrittsabfrage, Toolprotokoll, Zeit-/Token-/Toolbudget, Lease und begrenztem Neustart nach Worker-Ausfall.
- Einzel-SVG, SVG-ZIP mit Text oder Schriftpfaden, JSON, PPTX mit SVG-Folien sowie experimenteller Export nativer PowerPoint-Texte und Formen.

## Flexible Modelle

In `.env` bzw. Dokploy **Environment** wird `LLM_PROFILES` als einzeiliges JSON hinterlegt. Profile enthalten keine vom Browser editierbaren Endpoints. Modell-IDs sind pro Auftrag frei wählbar; es findet keine automatische Modellsubstitution statt.

```dotenv
LLM_PROFILES='[{"id":"openai","name":"OpenAI","adapter":"responses","model":"YOUR_MODEL_ID","apiKeyEnv":"OPENAI_API_KEY"},{"id":"claude","name":"Anthropic","adapter":"anthropic","model":"YOUR_MODEL_ID","apiKeyEnv":"ANTHROPIC_API_KEY"},{"id":"google","name":"Google Gemini","adapter":"gemini","model":"YOUR_MODEL_ID","apiKeyEnv":"GEMINI_API_KEY"}]'
OPENAI_API_KEY=...
ANTHROPIC_API_KEY=...
GEMINI_API_KEY=...
```

| Adapter | API | Standard-Endpoint |
|---|---|---|
| `responses` | OpenAI Responses | `https://api.openai.com/v1` |
| `openai-compatible` | Chat Completions mit Function Calling | konfigurierbar mit `baseUrl` |
| `anthropic` | Anthropic Messages | `https://api.anthropic.com/v1` |
| `gemini` | Gemini Generate Content | `https://generativelanguage.googleapis.com/v1beta` |

Für Ollama, LM Studio, vLLM oder einen Gateway den Adapter `openai-compatible` mit einer tatsächlich kompatiblen `/v1`-Basisadresse und einem Modell mit Tool-Unterstützung nutzen. Der Adapter hängt `/chat/completions` an. Ein reines Textmodell reicht nicht aus. Abweichende Anbieterprotokolle wie Azure-spezifische API-Routen oder AWS Bedrock sind nicht direkt implementiert und benötigen einen passenden Gateway/weiteren Adapter.

```json
{
  "id": "local",
  "name": "Lokales Modell",
  "adapter": "openai-compatible",
  "model": "YOUR_MODEL_ID",
  "baseUrl": "http://model-server:11434/v1",
  "maxOutputTokens": 8192,
  "modelParameter": "max_tokens"
}
```

Weitere Optionen: `temperature` (standardmäßig nicht gesendet), `headers`, `apiKeyEnv` und `modelParameter: "max_completion_tokens"` für kompatible APIs, die diesen Parameter verlangen. `baseUrl` darf keine Query, Fragmente oder Zugangsdaten enthalten. Benutzerdefinierte Secrets müssen explizit in API- und Worker-Container übergeben werden. Beispiel-Compose enthält die vier Standardvariablen `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `LLM_API_KEY`.

Im Einstellungsbereich prüft **Tool-Verbindung testen** einen echten Function-Call samt Rückgabe. Das kann geringe API-Kosten verursachen. Ein fehlgeschlagener Tool-Aufruf wird als Fehler angezeigt; es gibt keinen stillen Rückfall auf erfundene KI-Ergebnisse. Anbieterantworten werden nativ fortgeführt, insbesondere OpenAI-Reasoning-Items, Anthropic-Content-Blöcke und Gemini-Thought-Signatures.

## Rules und Tools

`server/rules.ts` enthält das versionierte Designprofil und die Agentenanweisungen. Jede Generierung speichert einen Snapshot der Rules. Für Änderungen an Regeln deren Version erhöhen und neu deployen.

`server/tools.ts` definiert die Werkzeuge und erzeugt deren JSON-Schemas aus Zod-Schemas:

`get_context`, `set_outline`, `put_slide`, `update_elements`, `measure_text`, `validate_slide`, `render_slide`, `finish`.

Schreibwerkzeuge arbeiten auf einer isolierten Arbeitskopie. Folienumfang, Elementsperren, bekannte Fonts und Grenzen werden im Code geprüft. Das LLM kann keine Nutzeridentität bestimmen, keine Shell ausführen, keine beliebigen Dateien lesen und keine freien HTML-/SVG-Skripte ausführen. Eingaben werden als Daten innerhalb des Auftrags behandelt.

Die Gestaltung ist frei innerhalb der unterstützten Elemente (`text`, `rect`, `ellipse`, `line`, `path`, `icon`). Tabellen und Diagramme können daraus zusammengesetzt werden. Ein eigener Datenchart- oder Tabelleneditor ist noch nicht enthalten.

## Architektur

```text
Browser → Dokploy/Traefik → Nginx + React → Fastify API
                                             ↓
                                         PostgreSQL
                                             ↑
                                      Agenten-Worker → LLM-API
                                             ↓
                                    SVG / PPTX / Schriftdateien
```

- `web/`: Oberfläche und Editor.
- `shared/`: Folienmodell, SVG-Renderer, Textlayout und Layoutvalidierung.
- `server/`: API, Sessionauthentifizierung, Datenbank, Tools, Provideradapter, Worker und Exporte.
- `tests/`: API-/Zugriffsschutz-, Adapter-, Layout-, Tool- und Exporttests.
- `deploy/`, `compose.yaml`: Container und Deployment.

MVP-Entscheidungen: Fortschritt wird alle 1,5 Sekunden abgefragt; Exporte werden bei Bedarf erstellt; ein Worker verarbeitet jeweils einen Auftrag. PGlite ist nur für die lokale Einzelprozessentwicklung bestimmt. In Docker läuft ein externer PostgreSQL-Dienst, API und Worker sind getrennt.

In Browsern mit WebMCP-Unterstützung werden zusätzlich Werkzeuge zum Auflisten/Öffnen von Präsentationen und zum Lesen der aktuellen Folie registriert. Diese optionale Browserintegration ist unabhängig von den serverseitigen LLM-Tools; alle Kernfunktionen arbeiten auch ohne WebMCP.

## Qualität und Grenzen

```bash
pnpm check
pnpm test
pnpm build
```

Die Tests prüfen unter anderem Zugriffstrennung, CSRF, veraltete Revisionen, Übernahme von KI-Vorschlägen, exakte Folienanzahl, Font-/Bounds-/Lock-Regeln, native Tool-Nachrichten aller vier Anbieter sowie SVG- und PPTX-Dateistruktur. Provider werden mit kontrollierten HTTP-Antworten getestet. Ein Live-Test benötigt eigene API-Schlüssel.

- Der MVP prüft SVG-Struktur, Schriftmaße, Überläufe und Textfeldüberschneidungen. Eine automatische visuelle LLM-Prüfung gerenderter Bilder ist **noch nicht enthalten**. `render_slide` liefert Renderstatus und Prüfergebnisse, keine Bildbeurteilung.
- Zahlen, Quellen und semantische Inhaltsvollständigkeit werden per Rules angeleitet, aber nicht zuverlässig automatisch verifiziert.
- Textpfade bewahren das Schriftbild, lassen sich in PowerPoint jedoch nicht als normaler Text bearbeiten. SVG-Text benötigt Fonts auf dem Zielsystem.
- Nativer PPTX-Export ist experimentell: Textumbruch und Darstellung in der Zielversion von PowerPoint prüfen. Schriftdateien werden nicht in PPTX eingebettet; freie Pfade bleiben SVG-Grafiken. Keine Garantie auf identische Office-Konvertierung beliebiger SVGs.
- Die Schriftverarbeitung ist auf einfache lateinische Präsentationen ausgelegt. Komplexe Schriften, variable Fonts, Farbfonts, RTL und komplexes Shaping sind nicht zugesichert.
- Kein SSO, Self-Service-Passwortreset, Echtzeit-Collaboration oder PPTX-Import. Nach Worker-Unterbrechungen wird ab dem gespeicherten Checkpoint fortgesetzt; begrenzte Wiederholungen bei Ausfällen.

Deployment und Backup: siehe [DOKPLOY.md](DOKPLOY.md).

## Quellen der Adapter und des Deployments

- [OpenAI Function Calling](https://developers.openai.com/api/docs/guides/function-calling)
- [Anthropic Tool Handling](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls)
- [Gemini Function Calling](https://ai.google.dev/gemini-api/docs/function-calling)
- [Gemini Thought Signatures](https://ai.google.dev/gemini-api/docs/thought-signatures)
- [Dokploy Compose](https://docs.dokploy.com/docs/core/docker-compose)
- [PptxGenJS](https://gitbrent.github.io/PptxGenJS/)

Carlito-Schriften: Google Fonts, SIL Open Font License. Lizenz liegt in `public/fonts/OFL.txt`.

## Tokenbudget und Fortsetzung

Neue KI-Aufträge starten mit 150.000 Tokens. Ab 80 % zeigt der Editor einen Hinweis. Vor jedem Modellaufruf wird der Bedarf vorsichtig geschätzt: UTF-8-Bytezahl des vollständigen Requests plus 2.048 Tokens Protokollreserve plus konfiguriertes Ausgabemaximum. Reicht das Restbudget dafür nicht, pausiert der Auftrag mit Status `paused_budget`, auch unterhalb von 100 % Verbrauch. Bereits erhaltene Tool-Aufrufe werden verarbeitet und gespeichert. Diese Prüfung gilt auch vor der Antwort, die `finish` liefert. Die Schätzung ist anbieterunabhängig und bewusst großzügig, aber keine exakte Tokenzählung oder garantierte Abrechnungsgrenze. Bereits entstandene Kosten lassen sich durch nachträgliche Freigaben nicht verhindern.

Der Besitzer kann den Zwischenstand schreibgeschützt prüfen, beenden oder jeweils bis zu 100.000 zusätzliche Tokens freigeben. Die Standardobergrenze beträgt 1.000.000 Tokens pro Auftrag; der Betreiber kann sie mit `MAX_JOB_TOKENS` (150.000 bis 10.000.000) in der Serverumgebung ändern. API und Worker benötigen denselben Wert. Das ist eine Grenze für weitere Aufrufe, kein exakt garantiertes Kostenlimit für eine bereits laufende Antwort. Es wird keine Kostenschätzung angezeigt.

Die Datenbank speichert `token_budget` und einen serverinternen `checkpoint` mit Modellverlauf, ausstehenden Tool-Aufrufen, Tool-Ergebnissen und Fortschritt. Budgetfreigaben setzen den Verbrauch nicht zurück. Bereits gespeicherte Tool-Ergebnisse werden nach einer Worker-Unterbrechung nicht erneut ausgeführt. Geht die Verbindung nach Verarbeitung beim Anbieter, aber vor Empfang/Speicherung der Antwort verloren, ist deren unbekannter Verbrauch lokal nicht rekonstruierbar; die Abrechnung des Anbieters bleibt maßgeblich.

Die idempotente Migration ergänzt bestehende Datenbanken um diese Spalten. Bereits vor diesem Update wegen Tokenbudget fehlgeschlagene Aufträge haben keinen vollständigen Checkpoint und können nicht nachträglich fortgesetzt werden; hierfür einen neuen Auftrag erstellen. Tool- und Schrittlimits gelten weiterhin über Fortsetzungen hinweg; das Laufzeitlimit gilt pro Worker-Ausführung.

## Bootstrap-Fill-Icons

705 SVGs aus Bootstrap Icons 1.13.1 liegen in public/icons/bootstrap/, ausschließlich Dateinamen mit fill. Lizenz und Herkunft liegen daneben. Der geprüfte Pfadkatalog in shared/icons-data.ts wird von scripts/import-icons.mjs aus dem entpackten offiziellen npm-Paket erzeugt. Deutsche Suchbegriffe und Kategorien stehen in shared/icons.ts. SVG-Exporte betten Pfade und Lizenzhinweis direkt ein; auch im nativen PPTX-Modus bleiben Icons SVG-Grafiken.

Im Editor: **Icon** in der Werkzeugleiste → auswählen. Ein vorhandenes Icon anklicken → **Bearbeiten → Icon austauschen / Alternativen**. Die Suche zeigt höchstens zehn Alternativen; **Alle Icons** bietet Kategorien, Suche und Seiten mit 60 Icons. Position, Größe, Farbe und Element-ID bleiben beim Austausch erhalten. Rückgängig und automatische Speicherung gelten wie bei Formen. Gesperrte Icons können nicht ausgetauscht werden.

Unter **KI-Alternativen vorschlagen** Modell und optional Wunsch auswählen. Ein separater, begrenzter Modellaufruf bewertet bis zu 50 lokal gefundene Kandidaten und liefert höchstens zehn gültige IDs. Dieser Aufruf verursacht eigene API-Kosten und gehört nicht zum Tokenbudget eines Folienauftrags. Es wird erst durch Anklicken eines Vorschlags etwas geändert. Demo ist keine KI-Suche. Die normale Icon-Suche funktioniert ohne API.

Für die Foliengenerierung stehen search_icons (höchstens zehn Ergebnisse) und get_icon_details bereit. Rules Version 3 empfiehlt passende Icons. Die vollständigen SVG-Daten werden nicht an das Modell übertragen. Die manuellen Kategorien und Schlagwörter sind Suchhilfen und nicht für jedes Icon individuell übersetzt.

Quelle: [Bootstrap Icons](https://github.com/twbs/icons/tree/v1.13.1), MIT-Lizenz.
