# Codeaufbau und technische Komponenten

Diese Beschreibung bezieht sich auf den enthaltenen MVP. Einstieg: [README](README.md). Veröffentlichung des Codes: [Repository-Anleitung](REPOSITORY.md). Betrieb: [Dokploy-Anleitung](DOKPLOY.md).

## Gesamtsystem

```mermaid
flowchart TD
    Browser[Browser: React-Editor] -->|HTTPS| Proxy[Dokploy / Traefik]
    Proxy -->|HTTP Port 80| Web[web: Nginx und gebaute Oberfläche]
    Web -->|/api/* Port 3100| API[api: Fastify]
    API --> DB[(postgres: PostgreSQL)]
    Worker[worker: KI-Agent] --> DB
    Migrate[migrate: Schema initialisieren] --> DB
    API --> Files[(slide_files: hochgeladene Fonts)]
    Worker --> Files
    Worker -->|HTTPS: Rules und Tool-Aufrufe| LLM[Externe Modell-API]
    API -->|Tool-Verbindungstest| LLM
    DB --> PGFiles[(postgres_data)]
```

Traefik und Dokploy werden auf dem VPS separat installiert; sie gehören nicht zu den fünf Diensten dieser Anwendung. Das Modell läuft beim gewählten API-Anbieter. Es werden kein Redis, keine zusätzliche Queue, kein Python, kein LibreOffice und kein PowerPoint-Server benötigt. Ein eigener Modellserver ist optional und nicht in Compose enthalten.

## Verzeichnisse und wichtige Dateien

| Pfad | Aufgabe und typische Änderung |
|---|---|
| `web/main.tsx`, `web/App.tsx` | React-Einstieg, Navigation und Präsentationsübersicht |
| `web/Auth.tsx`, `web/Settings.tsx` | Anmeldung, Einrichtung, Nutzerverwaltung und Modelltest |
| `web/CreateDialog.tsx` | Story oder feste Folienvorgaben erfassen |
| `web/Editor.tsx` | Folien bearbeiten, speichern, KI-Vorschläge übernehmen und exportieren |
| `web/styles.css`, `web/ui.tsx` | Erscheinungsbild und gemeinsame UI-Bausteine |
| `web/api.ts`, `web/browser-tools.ts` | API-Zugriff und optionale WebMCP-Browserintegration |
| `shared/model.ts` | Verbindliches Präsentationsmodell und Zod-Schemas |
| `shared/render.ts` | SVG-Erzeugung, Schriftmaße, Textumbruch und Layoutprüfung in Browser und Server |
| `shared/demo.ts` | Deterministische Beispielgenerierung ohne Modellaufruf |
| `server/main.ts`, `server/app.ts` | Serverstart, HTTP-Endpunkte, Zugriffsschutz und lokale statische Auslieferung |
| `server/auth.ts`, `server/config.ts` | Passwörter, Sessions und Umgebungsvariablen |
| `server/db.ts`, `server/migrate.ts` | Datenbankzugriff und initiales SQL-Schema |
| `server/rules.ts` | Versionierte Gestaltungsregeln und Agentenanweisungen |
| `server/tools.ts` | Tool-Schemas, kontrollierte Änderungen und Validierung |
| `server/providers.ts` | Adapter für Responses, Chat Completions, Anthropic und Gemini |
| `server/worker.ts`, `server/worker-main.ts` | Persistente Aufträge, Agentenschleife und separater Workerprozess |
| `server/fonts.ts`, `server/export.ts` | Schriftdateien sowie SVG-, ZIP-, JSON- und PPTX-Downloads |
| `public/fonts/` | Mitgelieferte Carlito-Schriften einschließlich Lizenz |
| `tests/` | API-, Anbieterprotokoll-, Tool-, Layout- und Exportprüfungen |
| `package.json`, `pnpm-lock.yaml` | Befehle und festgelegte Abhängigkeitsauflösung |
| `tsconfig*.json`, `vite.config.ts` | TypeScript-Kompilierung und Frontend-Build |
| `deploy/Dockerfile`, `deploy/nginx.conf` | Image-Build und Routing im Webcontainer |
| `compose.yaml`, `compose.local.yaml` | Produktionsdienste und lokaler Docker-Test |

## Datenmodell und Speicherung

Die maßgebliche Präsentation ist ein strukturiertes JSON-Dokument mit 1920 × 1080 Koordinaten (16:9). SVG und PPTX werden daraus erzeugt. Das Modell enthält Folien und Elemente wie Text, Rechteck, Ellipse, Linie und Pfad; dazu Position, Größe, Farben und Schriftreferenzen. Benutzer bearbeiten dieses Modell über den Editor; das LLM verändert es über dieselben validierten Strukturen.

| Tabelle | Gespeicherte Daten |
|---|---|
| `users` | Nutzer, Rolle und Passwort-Hash |
| `sessions` | Gehashte Sitzungstoken, Nutzerbezug und Ablauf |
| `decks` | Aktuelles Präsentations-JSON, Besitzer und Revision |
| `versions` | Gesicherte Fassungen zur Wiederherstellung |
| `fonts` | Besitzer, Name und Dateiname einer hochgeladenen Schrift |
| `jobs` | Generierungsauftrag, Arbeitskopie, Rules-Snapshot, Status, Protokoll, Ergebnis, Worker-Lease, Tokenbudget und Fortsetzungs-Checkpoint |

In Produktion liegen diese Tabellen im PostgreSQL-Dienst. Das Volume `postgres_data` enthält dessen Daten unter `/var/lib/postgresql/data`. Die tatsächlichen hochgeladenen Schriftdateien liegen unter `/data/fonts` im Volume `slide_files`, das API und Worker gemeinsam nutzen. Standardfonts liegen bereits im Image. Downloads werden bei Bedarf erzeugt; ein dauerhaftes Exportarchiv ist nicht implementiert.

Lokal ohne `DATABASE_URL` läuft PGlite eingebettet im Node-Prozess und speichert unter `data/pglite`. Dann arbeitet der Worker standardmäßig im API-Prozess. Dies ist für lokale Einzelprozessnutzung gedacht. Das lokale PGlite-Verzeichnis wird nicht als PostgreSQL-Datenvolume auf den VPS kopiert. Ein frisches Produktionsdeployment beginnt ohne lokale Testkonten oder Entwürfe; eine vollständige Datenübernahme benötigt einen gesonderten Migrationsschritt.

## Ablauf einer KI-Generierung

1. Der Browser sendet Story bzw. Folienvorgaben und das ausgewählte Modellprofil an die API.
2. Die API prüft den Nutzerzugriff und speichert einen Auftrag mit Ausgangsrevision und isolierter Arbeitskopie in `jobs`.
3. Der Worker übernimmt den Auftrag mit Datenbanksperre und erneuerbarer Lease. Ein Worker bearbeitet jeweils einen Auftrag.
4. Der Provideradapter sendet Regeln, Kontext und Tooldefinitionen an die konfigurierte Modell-API.
5. Das Modell fordert Werkzeuge wie `get_context`, `put_slide`, `measure_text` oder `validate_slide` an. Der Server validiert und führt sie aus; das Ergebnis geht zurück an das Modell. Das wiederholt sich innerhalb der Budgets bis `finish` oder einem Fehler.
6. Der Browser fragt den Fortschritt regelmäßig ab. Ein fertiger Vorschlag wird erst durch Übernahme zur aktiven Präsentation; eine zwischenzeitlich geänderte Ausgangsrevision verhindert das Überschreiben.

Neue Anbieterprotokolle werden in `server/providers.ts` ergänzt. Ein anderes Modell mit bereits unterstütztem Protokoll wird über `LLM_PROFILES` konfiguriert. Neue Gestaltungsvorgaben gehören in `server/rules.ts`; ihre Version wird erhöht. Neue Elementtypen benötigen Änderungen an Modell, Renderer, Tools, Editor und gegebenenfalls Export.

## Kompilierung und Build-Ergebnisse

Im Projektverzeichnis ausführen:

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm build
```

`pnpm check` prüft Typen ohne Ausgabedateien. `pnpm test` kompiliert Server, gemeinsame Module und Tests und führt die Tests mit Node aus. `pnpm build` prüft zunächst die Typen, führt `pnpm build:server` aus und baut danach das Frontend mit Vite.

| Ergebnis | Verwendung |
|---|---|
| `dist/server/*.js` | Ausführbares Backend einschließlich API, Worker und Migration |
| `dist/shared/*.js` | Gemeinsame Module für das Backend |
| `dist/tests/*.js` | Kompilierte Tests; nicht ins Laufzeitimage kopiert |
| `dist/web/index.html`, `dist/web/assets/` und öffentliche Dateien | Statische Browseranwendung; enthält die benötigten gemeinsamen Module als Bundle |

TypeScript wird zu JavaScript kompiliert. React/TSX, CSS und Browserabhängigkeiten werden von Vite gebündelt. Im Produktionsbrowser laufen keine TypeScript-Quelldateien. `dist/` und `node_modules/` werden nicht eingecheckt; Build und Installation erzeugen sie erneut. API-Schlüssel werden zur Laufzeit nur an Backendprozesse übergeben, nicht in Vite-Variablen oder Browsercode eingebaut.

## Docker-Images und Dienste

Die Datei `deploy/Dockerfile` hat drei Stufen:

1. **`build`**: Node 24, pnpm 11.19.0, alle Entwicklungsabhängigkeiten und `pnpm build`. Das ist eine Zwischenstufe, kein laufender Dienst. Tests laufen nicht automatisch im Dockerfile; sie sind vor dem Release separat auszuführen.
2. **`backend`**: Node 24, nur Produktionsabhängigkeiten, kompiliertes Backend und Standardfonts. Startet als Benutzer `node`. Compose verwendet dieses Image für API, Worker und Migration mit unterschiedlichen Startbefehlen.
3. **`web`**: Nginx mit gebauten Frontenddateien und `nginx.conf`. Kein Node-Prozess im Webcontainer. `/api/` wird intern an `api:3100` weitergeleitet.

| Compose-Dienst | Image | Start / Zweck | Persistenz |
|---|---|---|---|
| `postgres` | `postgres:17-bookworm` | PostgreSQL auf internem Port 5432 | `postgres_data` |
| `migrate` | `folio-backend:<APP_VERSION>` | `node dist/server/migrate.js`; beendet sich nach Schemaanlage | Schreibt in PostgreSQL |
| `api` | `folio-backend:<APP_VERSION>` | `node dist/server/main.js`; HTTP auf internem Port 3100 | PostgreSQL und `slide_files` |
| `worker` | `folio-backend:<APP_VERSION>` | `node dist/server/worker-main.js`; kein HTTP-Port | PostgreSQL und `slide_files` |
| `web` | `folio-web:<APP_VERSION>` | Nginx auf internem Port 80 | Keine Nutzerdaten |

Es gibt somit zwei selbst gebaute Laufzeitimages und ein bezogenes PostgreSQL-Image. Nach der Initialisierung laufen vier Anwendungsdienste dauerhaft; `migrate` soll mit Exit-Code 0 beendet sein. Die Startreihenfolge lautet: PostgreSQL bereit → Migration erfolgreich → API gesund → Web und Worker.

Der normale Dokploy-Weg baut aus dem Git-Checkout auf dem Buildhost. Eine eigene Container-Registry ist hierfür nicht erforderlich. Die Image-Tags werden lokal erzeugt; `APP_VERSION` lädt kein Release aus Git und ersetzt keinen Build. Git-Revision, Versionswert und verwendete Images sollten pro Release festgehalten werden. Für unveränderliche Releases können CI und Registry später ergänzt werden; sie sind nicht mitgeliefert.

## Grenzen der Portabilität

Docker Compose enthält die Anwendung und ihre Datenbank unabhängig von einem bestimmten VPS-Anbieter. Dokploy übernimmt Build, Start und Domainrouting. Bei einem Anbieterwechsel werden Quellcode bzw. Images, Laufzeitkonfiguration, Datenbanksicherung und Fontvolume benötigt. Allein das Git-Repository enthält keine Nutzerdaten. Bei Updates bleiben Volumes erhalten, solange sie nicht gelöscht oder unter anderen Projektnamen neu angelegt werden.

## Icon-Katalog

`public/icons/bootstrap/`: 705 Original-Fill-SVGs und Lizenz. `scripts/import-icons.mjs`: kontrollierter Import (1.13.1). `shared/icons-data.ts`: generierte Vektorpfade, `shared/icons.ts`: Suche und Kategorien. `web/IconPicker.tsx`: Auswahl und KI-Alternativen. `server/icon-suggestions.ts` und `POST /api/icons/suggest`: besitzergeprüfte KI-Auswahl aus begrenzten Kandidaten. Keine neue Datenbanktabelle; `iconId` wird im Präsentations-JSON gespeichert. Neue Docker-Images enthalten den Katalog; kein Runtime-Download nötig.
