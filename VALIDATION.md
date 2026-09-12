# Prüfprotokoll · 11. September 2026

## Erfolgreich geprüft

- TypeScript-Prüfung für Frontend und Backend.
- Produktionsbuild der React-Oberfläche und kompilierter Node-Backendcode.
- 19 automatisierte Tests: Authentifizierung, CSRF, Einrichtungsschutz, Eigentümerprüfung, stale revisions, Versionen, Wiederherstellung, Fontupload, Zugriffsschutz auf Fonts, exakte Folienzahl, Abbruch, explizite Entwurfsübernahme und Konflikte mit manuellen Änderungen.
- Native Nachrichten-Roundtrips für OpenAI Responses, OpenAI-kompatible Chat Completions, Anthropic Messages und Gemini Generate Content mit simulierten HTTP-Antworten. Provider-spezifischer Kontext bleibt erhalten.
- Vollständige Agentenschleife über einen lokalen HTTP-Modelltestserver: get_context → put_slide → finish, inklusive persistiertem Ergebnis und Tokenzählung.
- Referenzfolien ohne blockierende Layoutfehler, Überlauferkennung, Elementsperren, Toolumfang, XML-Escaping und SVG-Textpfade.
- SVG-ZIP und PPTX-Dateistruktur für SVG-Folien sowie native Texte/Formen.
- Im Browser: Login, Übersicht, Editor, Elementauswahl, Größenänderung, Speicherung, Layouthinweis, KI-Einzeländerung im Demomodus, Vorschau und Übernahme, Erstellung mit exakt zwei vorgegebenen Folien, Exportdialog.
- SVG-ZIP-Download über den regulären HTTP-Downloadpfad im Browser bestätigt. Nach dem Backendneustart blieben Anmeldung und Entwürfe verfügbar.
- Optionale WebMCP-Browserwerkzeuge für Präsentationsliste und Öffnen im Editor erfolgreich aufgerufen.

## Noch auf dem Zielsystem prüfen

- Live-Generierung mit echten API-Schlüsseln und den konkret gewählten Modell-IDs. Der Verbindungstest in der Oberfläche prüft Toolaufruf und Rückgabe.
- Docker-Build, echter PostgreSQL-Container, Dokploy-Routing, HTTPS, Neustart und Backup/Restore. In der Entwicklungsumgebung war keine Docker-Engine verfügbar.
- Visuelle Darstellung und „In Form konvertieren“ in der eingesetzten PowerPoint-Version. Die PPTX-Dateien wurden strukturell geprüft, nicht mit Microsoft PowerPoint gerendert.
- Hohe Parallelität, sehr umfangreiche Präsentationen und komplexe/variable Schriftarten.

Der Demomodus verwendet keine KI und darf nicht als Nachweis der Qualität eines konkreten Sprachmodells interpretiert werden. Die Testbenutzer sind lokale Testdaten; die Source-Auslieferung enthält keine vorkonfigurierten Konten oder API-Schlüssel.

## Budgetpause (Erweiterung)

Automatisierter HTTP-Integrationstest: Budgetüberschreitung, persistenter Zwischenstand, keine weiteren Modellaufrufe ohne Freigabe, Eigentümerprüfung, doppelte Freigabe, Serverobergrenze, Fortsetzung mit unverändertem Verbrauchszähler, gespeicherter Tool-Kontext, Wiederaufnahme ausstehender Tool-Aufrufe nach Worker-Unterbrechung und Abbruch pausierter Aufträge. Anbieterantworten werden kontrolliert simuliert; ein Live-Test der Budgetüberschreitung würde absichtlich zusätzliche API-Kosten erzeugen und wurde nicht durchgeführt.

Budget-Vorabprüfung: zusätzlicher Regressionstest stoppt bei 140.000 von 150.000 Tokens vor einem abschließenden Modellaufruf. Dieser wird erst nach Freigabe ausgeführt; ohne Freigabe bleibt die Zahl der HTTP-Aufrufe unverändert.

## Bootstrap-Fill-Icons

Prüfungen: genau 705 lokale Fill-SVGs, Lizenz, Suche bis zehn, ungültige IDs abweisen, Geometrie beim Austausch erhalten, eingebettete SVG-Pfade und PPTX-Grafik, Agententools und Elementsperren, modellbasierte Kandidatenauswahl mit kontrollierten HTTP-Antworten sowie persistentes Speichern und Besitzerprüfung.

Live-Test: GPT-5.6 Terra lieferte zehn gültige Alternativen (2.011 Tokens) für Zusammenarbeit/Beratung. Der gespeicherte Testentwurf und SVG-Download wurden über die Anwendungsschnittstelle geprüft. Browser-Klickabläufe und PowerPoint-Darstellung wurden für diese Erweiterung nicht visuell automatisiert geprüft.
