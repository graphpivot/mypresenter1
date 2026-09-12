# Quellcode ins eigene Git-Repository übernehmen

## 1. Projektwurzel vorbereiten

Git, Node.js 24 und pnpm 11.19.0 installieren. Aus `folio-svg-studio.zip` den Ordner `svg-slides` entpacken und darin ein Terminal öffnen. Die Repository-Wurzel muss unmittelbar `package.json`, `compose.yaml`, `deploy/`, `server/`, `shared/` und `web/` enthalten.

Der umgebende Codex-Arbeitsordner, `work/`, das Liefer-ZIP und die Datei mit lokalen Testzugängen gehören nicht zum Anwendungsrepository. Alternativ den vorhandenen Ordner `outputs/svg-slides` verwenden; für ein eigenständiges Repository ist ein separat entpackter Ordner übersichtlicher.

## 2. Lokal prüfen

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm build
```

Für einen lokalen Start `.env.example` nach `.env` kopieren und `pnpm start` ausführen. Unter PowerShell lautet der Kopierbefehl `Copy-Item .env.example .env`, unter Linux/macOS `cp .env.example .env`. Die Anwendung läuft auf `http://127.0.0.1:3100`, solange der Serverprozess läuft.

## 3. Git initialisieren und Dateien prüfen

Auf GitHub, GitLab, Gitea oder einem anderen Git-Host ein leeres Repository anlegen, ohne automatisch README oder `.gitignore` hinzuzufügen. Beispielname: `folio-svg-studio`. Anschließend im Projektordner:

```bash
git init -b main
git add .
git status --short
git diff --cached --stat
git diff --cached
```

Vor dem Commit die vorgemerkten Dateien ansehen. `.gitignore` schließt `.env`, lokale Daten, Abhängigkeiten und Buildausgaben aus. `.dockerignore` verhindert zusätzlich deren Aufnahme in den Image-Buildkontext.

| Einchecken | Lokal bzw. im Betrieb behalten |
|---|---|
| `web/`, `server/`, `shared/`, `tests/`, `public/` | `node_modules/`, `dist/`, `data/` |
| `deploy/`, beide Compose-Dateien | PostgreSQL- und Fontvolumes, Datenbankbackups |
| `package.json`, Lockfile und Buildkonfiguration | `.env`, echte API-Schlüssel und Passwörter |
| `.env.example` mit Platzhaltern, Ignore-Dateien und Dokumentation | Persönliche Testzugänge und Logs |

Standardfonts samt Lizenz werden eingecheckt. Persönlich hochgeladene Fonts werden über die Anwendung verwaltet und separat gesichert.

## 4. Commit und Upload

`GIT_REMOTE_URL` im folgenden Befehl durch die SSH- oder HTTPS-Adresse des eigenen leeren Repositorys ersetzen. Für die Anmeldung SSH-Schlüssel oder den Credential Manager des Git-Hosts verwenden; keinen Zugangstoken in die URL schreiben.

```bash
git commit -m "Initial Folio SVG studio MVP"
git remote add origin GIT_REMOTE_URL
git push -u origin main
```

Wenn Git eine Identität verlangt, im Projekt `git config user.name "Dein Name"` und `git config user.email "deine-adresse@example.org"` setzen und den Commit erneut ausführen. Bei einem vorhandenen Repository dessen Branch- und Reviewablauf verwenden; kein erzwungenes Überschreiben der Historie ist nötig.

Im Git-Host prüfen, ob `compose.yaml` direkt in der Wurzel liegt und keine Secrets hochgeladen wurden. Dokploy bekommt Leserechte auf dieses Repository, bei einem privaten Repository über die Git-Anbindung bzw. einen geeigneten Deploy-Key.

## 5. Release und Deployment

Die vollständige Einrichtung steht in [DOKPLOY.md](DOKPLOY.md). Für die vorhandene Verzeichnisstruktur wird dort `compose.yaml` als Compose-Pfad gewählt. Lokal muss kein Docker-Image hochgeladen werden: Dokploy holt den Quellcode und baut die Images auf dem Buildhost.

Spätere Änderungen nach lokalen Prüfungen committen und pushen:

```bash
pnpm check
pnpm test
pnpm build
git add .
git diff --cached --stat
git commit -m "Describe the change"
git push
```

Danach in Dokploy `APP_VERSION` auf den neuen Releasewert setzen und neu deployen. Ein Push allein deployt nur bei eingerichteter automatischer Auslösung. Für den Einstieg manuell deployen und erst nach erfolgreichem Betrieb Auto-Deploy aktivieren. Es ist keine CI-Pipeline im Repository enthalten; die genannten Tests sind daher zunächst ein manueller Releaseschritt.

Optional den geprüften Commit markieren, zum Beispiel mit `git tag -a v0.1.0 -m "Folio MVP 0.1.0"` und `git push origin v0.1.0`. Der Git-Tag und `APP_VERSION` sind getrennte Einstellungen. Dokumentiere, welcher Commit unter welchem Image-Tag ausgerollt wurde.
