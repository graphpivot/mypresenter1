# VPS-Deployment mit Dokploy

Die Anleitung setzt die Repository-Struktur aus [REPOSITORY.md](REPOSITORY.md) voraus. Eine Erklärung aller Quellcodedateien, Images, Dienste und Speicherorte steht in [ARCHITEKTUR.md](ARCHITEKTUR.md).

## Was wird wo installiert?

| Ort | Komponenten |
|---|---|
| Entwicklungsrechner | Git, Node 24, pnpm 11.19.0; optional Docker für den Containertest |
| Git-Host | Quellcode, Lockfile, Dockerfile, Compose und Dokumentation |
| VPS / Buildhost | Dokploy mit Docker und Reverse Proxy; Build benötigt Zugriff auf Git, Paket- und Imagequellen |
| Anwendungscontainer | Nginx/Frontend, Node/API, Node/Worker, einmalige Node/Migration, PostgreSQL |
| Persistente VPS-Volumes | Datenbank und hochgeladene Schriftdateien |
| Externer Dienst | Modell-API; ausgehender HTTPS-Zugriff aus API und Worker |

Node und pnpm müssen für den normalen Containerbetrieb nicht zusätzlich auf dem VPS-Host installiert werden. Der Dockerfile installiert sie in den Build- bzw. Backendstufen. Eine separate Dokploy-Datenbank für Folio ist nicht anzulegen: `compose.yaml` enthält bereits den Dienst `postgres`. Die interne Datenbank der Dokploy-Verwaltung ist davon unabhängig.

## Voraussetzungen

Für einen kleinen MVP als Startdimensionierung: 4 vCPU, 8 GB RAM, 80 GB SSD, beispielsweise Ubuntu 24.04 LTS. Kein lokales GPU-Modell erforderlich, sofern eine externe API genutzt wird. Tatsächlichen Ressourcenbedarf unter Last messen.

Dokploy gemäß [offizieller Installationsanleitung](https://docs.dokploy.com/docs/core/installation) installieren. Eine Domain mit DNS-A-Eintrag auf die VPS-Adresse vorbereiten, zum Beispiel `slides.example.org`. HTTP/HTTPS müssen für den Reverse Proxy erreichbar sein. Dokploy-Verwaltung per HTTPS einrichten und Zugriff auf die Administration begrenzen.

## Deployment aus diesem Repository

1. Quellcode in ein eigenes Git-Repository übernehmen. `.env`, `data/` und `node_modules/` nicht einchecken.
2. In Dokploy ein Projekt und einen Dienst vom Typ **Docker Compose** anlegen. Git-Repository und Branch verbinden; Compose-Pfad `compose.yaml` auswählen. Kein Docker Stack: dieses Beispiel baut Images über `build`.
3. **Isolated Deployments** aktivieren. Keine Datenbankports auf dem VPS veröffentlichen.
4. Unter **Environment** die folgenden Werte setzen. Zufallswerte getrennt generieren, z. B. jeweils mit `openssl rand -hex 32`. Hex-Passwörter vermeiden URL-Escaping-Probleme in `DATABASE_URL`.

```dotenv
APP_VERSION=0.1.0
APP_ORIGIN=https://slides.example.org
DB_PASSWORD=YOUR_RANDOM_HEX_PASSWORD
SETUP_TOKEN=YOUR_SEPARATE_RANDOM_HEX_SETUP_TOKEN
ALLOW_DEMO=false
LLM_PROFILES=[{"id":"primary","name":"Mein Modell","adapter":"responses","model":"YOUR_MODEL_ID","apiKeyEnv":"OPENAI_API_KEY"}]
OPENAI_API_KEY=YOUR_API_KEY
```

5. Unter **Domains** die Domain hinzufügen: Dienst `web`, Containerport `80`, HTTPS/Let's Encrypt aktivieren. Dokploy ergänzt das Routing. Mit **Preview Compose** Netzwerke und Dienste prüfen.
6. Deployen. Der `migrate`-Dienst läuft einmalig; `api` wartet auf seinen Erfolg, `worker` und `web` warten auf die API. Der API-Start führt das initiale, idempotente Schema zusätzlich aus. Der Worker muss Zugriff auf dasselbe Dateivolume und denselben PostgreSQL-Dienst haben.
7. Seite öffnen. Mit dem `SETUP_TOKEN` ein eigenes Administratorkonto anlegen. Danach ist die Ersteinrichtung geschlossen. Der Token wird nach der Einrichtung für neue Konten nicht verwendet, bleibt aber als erforderliche Produktionskonfiguration gesetzt.
8. Unter **Modelle & Regeln** den Tool-Verbindungstest ausführen und anschließend eine kurze Präsentation mit dem gewünschten Modell erzeugen.

Für die erste Verbindung des VPS: SSH-Zugang mit eigenem Schlüssel vorbereiten, Dokploy nach der verlinkten Anleitung installieren und dessen Administratorkonto einrichten. Die genaue Installation und erforderlichen Verwaltungsports der eingesetzten Dokploy-Version der offiziellen Anleitung entnehmen. Die Anwendungsdomain zeigt auf den VPS; der Dienst `web` ist das einzige öffentliche Ziel dieses Compose-Projekts. Die internen Ports 3100 und 5432 werden nicht als Hostports freigegeben.

### Konfiguration richtig zuordnen

| Variable | Bedeutung |
|---|---|
| `APP_VERSION` | Tag beider selbst gebauter Images; je Release eindeutig vergeben |
| `APP_ORIGIN` | Tatsächliche HTTPS-Adresse ohne abschließenden Schrägstrich, z. B. `https://slides.example.org` |
| `DB_PASSWORD` | Passwort für den PostgreSQL-Nutzer `folio`; Compose erzeugt daraus die interne `DATABASE_URL` |
| `SETUP_TOKEN` | Separates Geheimnis für die erstmalige Administratoranlage |
| `ALLOW_DEMO` | `false` für Modellbetrieb, `true` zum zusätzlichen Testen ohne Modell |
| `LLM_PROFILES` | Einzeiliges JSON mit tatsächlicher Modell-ID, Adapter und Name der Schlüsselvariable |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `LLM_API_KEY` | Nur die zum gewählten Profil passenden Schlüssel befüllen |

`NODE_ENV`, `HOST`, `PORT`, `STORAGE_PATH` und `DATABASE_URL` sind bereits in Compose verdrahtet. Die Produktionskonfiguration verwendet `/data` und `postgres:5432`. Die lokale `.env.example` nicht unverändert als Produktionskonfiguration übernehmen. Umgebungsvariablen der Dokploy-Oberfläche werden nur dann an einen Container weitergegeben, wenn Compose sie referenziert; eigene Schlüsselvariablen deshalb zusätzlich unter `api.environment` und `worker.environment` eintragen. Siehe [Dokploy Compose-Konfiguration](https://docs.dokploy.com/docs/core/docker-compose).

`POSTGRES_PASSWORD` initialisiert das Passwort bei einem neuen Datenvolume. Bei einer bestehenden Datenbank ändert ein neuer Wert von `DB_PASSWORD` allein das Datenbankpasswort nicht. Eine spätere Rotation muss Datenbankrolle und Containerkonfiguration koordiniert aktualisieren.

### Was passiert beim Deploy?

Dokploy holt den gewählten Git-Stand. Docker installiert anhand des Lockfiles die Abhängigkeiten, kompiliert TypeScript und bündelt das Frontend. Anschließend entstehen `folio-backend:<APP_VERSION>` und `folio-web:<APP_VERSION>`; das PostgreSQL-Image wird bezogen. Eine eigene Registry ist für diesen Ablauf nicht nötig.

Compose erstellt das interne Netzwerk und die benannten Volumes, startet PostgreSQL, wartet auf dessen Healthcheck und führt `migrate` aus. Anschließend starten API, Worker und Webdienst entsprechend ihren Abhängigkeiten. Ein erfolgreich beendeter `migrate`-Container ist normal. Die Domain leitet über Traefik an Nginx weiter; Nginx liefert die Oberfläche und leitet API-Aufrufe an Fastify.

Image-Builds führen die Typprüfung aus, aber nicht die Testsuite. Vor einem Release daher die Prüfungen aus [REPOSITORY.md](REPOSITORY.md) ausführen. Ein Build oder Neustart importiert keine lokalen Nutzer und Präsentationen.

### Abnahme nach dem ersten Start

1. Buildlog auf erfolgreichen Abschluss prüfen. `postgres` und `api` müssen gesund sein, `migrate` muss mit Code 0 beendet sein; `web` und `worker` müssen laufen.
2. `https://slides.example.org/api/health` öffnen: erwartet wird `{"status":"ok"}`. Das prüft noch keine echte Modellgenerierung.
3. Über die Anwendungsdomain den ersten Administrator mit dem Setup-Token anlegen, abmelden und wieder anmelden.
4. Modellverbindung testen, zwei Folien erzeugen und den Vorschlag übernehmen. Eine Folie manuell ändern und die Seite neu laden.
5. Eigene Schrift hochladen und einen SVG- sowie PPTX-Download prüfen. Office-Darstellung auf dem Zielrechner kontrollieren.
6. Anwendung neu starten bzw. redeployen und prüfen, ob Konto, Entwurf und Schrift erhalten sind. Danach Backup und Wiederherstellung auf einem Testsystem prüfen.

### Fehler finden

| Symptom | Zuerst prüfen |
|---|---|
| Webseite nicht erreichbar | DNS, VPS-Erreichbarkeit, HTTPS-Routing und laufender `web`-Dienst |
| 502 vom Proxy | `web`-Logs, API-Healthcheck, Dienstname `api` und interne Netzwerke |
| Migration schlägt fehl | `migrate`- und `postgres`-Logs, Datenbankpasswort und vorhandenes Volume |
| Speicherung wird abgelehnt | `APP_ORIGIN` muss exakt zur im Browser verwendeten HTTPS-Origin passen |
| Auftrag bleibt liegen | Workerlogs, gleiche Datenbankkonfiguration und Zugriff auf `/data` |
| Modelltest schlägt fehl | Adapter, tatsächliche Modell-ID, API-Schlüssel und ausgehender Netzwerkzugriff |
| Nach Deployment scheinbar keine Daten | Gleicher Compose-Projektbezug und dieselben Volumes wie zuvor |

Logs der einzelnen Dienste lassen sich in Dokploy einsehen. Für manuelles Compose im richtigen Checkout samt Environment sind `docker compose ps -a` und `docker compose logs --tail=100 api worker migrate web postgres` hilfreich. Bei Dokploy den tatsächlich verwendeten Compose-Projektnamen berücksichtigen; ein anderer Projektname erzeugt unter Umständen andere Volumes. Ausgaben mit Secrets nicht veröffentlichen; zur bloßen Konfigurationsprüfung `docker compose config --quiet` verwenden.

Bei lokalem Ollama auf einem Linux-Dockerhost ist `host.docker.internal` nicht automatisch garantiert. Vorzugsweise den Modelldienst in ein erreichbares privates Netzwerk setzen. Alternativ bewusst `extra_hosts: ["host.docker.internal:host-gateway"]` für API und Worker ergänzen und den Modelldienst nur für dieses Netz freigeben. `localhost` in einem Container bezeichnet den Container selbst.

## Lokal mit Docker prüfen

Eine `.env` mit `DB_PASSWORD`, `SETUP_TOKEN` und `APP_ORIGIN` anlegen. Für den reinen Loopback-Test `ALLOW_DEMO=true` setzen.

```bash
docker compose -f compose.yaml -f compose.local.yaml config --quiet
docker compose -f compose.yaml -f compose.local.yaml up --build -d
```

Die Anwendung ist dann auf `http://127.0.0.1:8080` erreichbar. Die lokale Override-Datei deaktiviert die HTTPS-Pflicht und den eingebetteten Worker für die API; der separate Worker bleibt zuständig. Diese Override-Datei nicht im öffentlichen Produktionsdeployment verwenden.

## Betrieb, Updates und Sicherung

Ein Update besteht aus geprüftem Commit und Push, neuem `APP_VERSION`-Wert und erneutem Deployment in Dokploy. Bei geändertem Dockerfile oder Anwendungscode müssen die Images neu gebaut werden. Reine Änderungen an Modellprofilen bzw. Schlüsseln benötigen neu erstellte API- und Workercontainer mit der neuen Umgebung. Das Repository und die bestehenden benannten Volumes beibehalten; `docker compose down -v` würde die Nutzerdatenvolumes löschen.

Für einen Rollback den vorherigen geprüften Git-Stand oder aufbewahrte Images ausrollen und dessen Konfiguration verwenden. Schemaänderungen müssen dazu kompatibel sein. Eine Wiederherstellung aus Backup ersetzt Daten und ist ein eigener, gezielter Betriebsschritt. Der aktuelle Initialisierer mit `CREATE TABLE IF NOT EXISTS` ist kein allgemeines Werkzeug für spätere Schema-Upgrades.

- PostgreSQL-Daten liegen im Volume `postgres_data`, Fonts im gemeinsamen Volume `slide_files`.
- Ein einzelner Worker verarbeitet Aufträge nacheinander. Weitere Worker erst nach Lasttest skalieren. Aufträge werden mit PostgreSQL-Zeilensperren und erneuerbaren Leases zugeteilt.
- API-Schlüssel stehen nur in Container-Umgebungsvariablen. Modelle und öffentliche Profilinformationen werden an den Browser gegeben; Schlüssel, Header und interne Basisadressen nicht.
- Admin legt Nutzer unter **Modelle & Regeln** an. Jeder Nutzer sieht ausschließlich seine Entwürfe und Schriftdateien.
- Bei jeder Release-Version `APP_VERSION` ändern. Für reproduzierbare Releases die getesteten Basisimages zusätzlich über Digest fixieren und die gebauten Anwendungsimages in einer Registry aufbewahren.
- Datenbankänderungen zunächst in einer Testumgebung prüfen. Das aktuelle Schema ist die initiale MVP-Migration; weitere Schemaänderungen als explizite kompatible Migrationen hinzufügen. Ein Image-Rollback rollt keine Datenbank zurück.

PostgreSQL täglich konsistent per `pg_dump` sichern, zum Beispiel über einen Dokploy-Schedule oder einen externen Backupdienst. Das Dateivolume ebenfalls sichern. Für einen einfachen konsistenten Gesamtsnapshot kurz die Schreibdienste `api` und `worker` stoppen, die Datenbank logisch sichern und das Dateivolume sichern, dann beide Dienste starten. Datenbank muss für `pg_dump` laufen. Bei größeren Installationen auf koordinierte Online-Backups wechseln.

Dokploy unterstützt [Backups benannter Volumes auf S3](https://docs.dokploy.com/docs/core/volume-backups). Ein Backup des Dateivolumes über nur einen Dienst stoppt **nicht automatisch den zweiten Schreiber**. Daher beide Schreibdienste koordinieren. Ein Rohbackup des laufenden PostgreSQL-Datenverzeichnisses ersetzt kein konsistentes Datenbankbackup.

Backups außerhalb des VPS aufbewahren. Vor Freigabe Wiederherstellung auf einem separaten Testsystem prüfen. Deployment-Testfälle: Login, Fontupload, Generierung, Einzeländerung, SVG/PPTX-Download, Serverneustart und gespeicherte Entwürfe.

## Bekannte Prüflücken dieser Auslieferung

Docker-Engine und Dokploy stehen in der lokalen Entwicklungsumgebung nicht zur Verfügung. Containerbuild, realer PostgreSQL-Dienst unter Docker, TLS-Routing und ein VPS-Neustart müssen auf dem Zielsystem geprüft werden. Die Anwendung wurde lokal mit PGlite sowie mit API-/Tool-/Exporttests entwickelt. Externe Modellaufrufe benötigen eigene Zugangsdaten. Es wurde kein VPS verändert oder öffentlich deployt.

## Tokenbudget und Fortsetzung

Neue KI-Aufträge starten mit 150.000 Tokens. Ab 80 % zeigt der Editor einen Hinweis. Vor jedem Modellaufruf wird der Bedarf vorsichtig geschätzt: UTF-8-Bytezahl des vollständigen Requests plus 2.048 Tokens Protokollreserve plus konfiguriertes Ausgabemaximum. Reicht das Restbudget dafür nicht, pausiert der Auftrag mit Status `paused_budget`, auch unterhalb von 100 % Verbrauch. Bereits erhaltene Tool-Aufrufe werden verarbeitet und gespeichert. Diese Prüfung gilt auch vor der Antwort, die `finish` liefert. Die Schätzung ist anbieterunabhängig und bewusst großzügig, aber keine exakte Tokenzählung oder garantierte Abrechnungsgrenze. Bereits entstandene Kosten lassen sich durch nachträgliche Freigaben nicht verhindern.

Der Besitzer kann den Zwischenstand schreibgeschützt prüfen, beenden oder jeweils bis zu 100.000 zusätzliche Tokens freigeben. Die Standardobergrenze beträgt 1.000.000 Tokens pro Auftrag; der Betreiber kann sie mit `MAX_JOB_TOKENS` (150.000 bis 10.000.000) in der Serverumgebung ändern. API und Worker benötigen denselben Wert. Das ist eine Grenze für weitere Aufrufe, kein exakt garantiertes Kostenlimit für eine bereits laufende Antwort. Es wird keine Kostenschätzung angezeigt.

Die Datenbank speichert `token_budget` und einen serverinternen `checkpoint` mit Modellverlauf, ausstehenden Tool-Aufrufen, Tool-Ergebnissen und Fortschritt. Budgetfreigaben setzen den Verbrauch nicht zurück. Bereits gespeicherte Tool-Ergebnisse werden nach einer Worker-Unterbrechung nicht erneut ausgeführt. Geht die Verbindung nach Verarbeitung beim Anbieter, aber vor Empfang/Speicherung der Antwort verloren, ist deren unbekannter Verbrauch lokal nicht rekonstruierbar; die Abrechnung des Anbieters bleibt maßgeblich.

Die idempotente Migration ergänzt bestehende Datenbanken um diese Spalten. Bereits vor diesem Update wegen Tokenbudget fehlgeschlagene Aufträge haben keinen vollständigen Checkpoint und können nicht nachträglich fortgesetzt werden; hierfür einen neuen Auftrag erstellen. Tool- und Schrittlimits gelten weiterhin über Fortsetzungen hinweg; das Laufzeitlimit gilt pro Worker-Ausführung.
