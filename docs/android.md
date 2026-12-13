# Android: Erst PWA testen, dann Play Store

Der Browser ist für die Einladung absichtlich der Standard: Niemand muss vor dem Spieleabend etwas installieren. Manifest, eigenständige Ansicht, Startbildschirm-Icons und Service Worker sind vorhanden. Einen installierten Android-Build oder Store-Eintrag gibt es noch nicht.

## Erster Test auf echten Geräten

1. V2 auf einer eigenen stabilen **HTTPS-Domain** betreiben. In Chrome für Android aufrufen und über das Browsermenü installieren. Auch bei einer Installation muss ein eingeladener Gast weiterhin im Browser spielen können.
2. Auf zwei Geräten testen: Raum anlegen und über das Android-Teilen-Menü verschicken, beitreten, Runde spielen, aus dem Hintergrund zurückkommen, Netz kurz trennen, wieder einsteigen. Lesbarkeit, Bedienung per Tastatur/TalkBack und die Displayaussparungen prüfen.
3. Gäste ohne Installation, Gast mit Installation und Gastgeber mit Installation kombinieren. Teste ausdrücklich, dass der eingeladene Link mit dem Fragment unverändert in der App ankommt. Anmeldestatus hängt vom Browserprofil ab.

## Wenn genug Leute wiederkommen: Trusted Web Activity

Für eine Play-Store-Fassung würde ich dieselbe Web-App als [Trusted Web Activity](https://developer.android.com/develop/ui/views/layout/webapps/guide-trusted-web-activities-version2) bündeln. Keine zweite Spiellogik, kein separates Backend. Mit Bubblewrap aus dem **bereitgestellten** Manifest initialisieren, dauerhafte Paket-ID festlegen, anschließend einen signierten AAB bauen. Die Schlüssel gehören nicht ins Repo.

- Die Produktionsdomain mit [Digital Asset Links](https://developer.android.com/training/app-links/configure-assetlinks) verbinden. Das Manifest enthält keinen Fingerabdruck; `/.well-known/assetlinks.json` muss der Betreiber auf der Produktionsdomain bereitstellen. Für den Play-Build den Fingerabdruck des **Play-App-Signaturschlüssels** verwenden, nicht nur den des Upload-Schlüssels. Installierte interne Testversion und Einladungslinks danach verifizieren.
- Vor Einreichung geltendes [Ziel-API-Level](https://developer.android.com/google/play/requirements/target-sdk) prüfen. Store-Texte, Screenshots, Daten­sicherheitsangaben, Datenschutzerklärung mit Betreiber/Kontakt, Inhaltsbewertung für die Fragenstapel, Umgang mit raumbeschränkten eigenen Fragen sowie etwaige Testanforderungen des konkreten Entwicklerkontos vervollständigen. Die mitgelieferten Datenhinweise ersetzen keine Betreiberangaben.
- Zuerst über einen internen Testtrack verteilen. Kein Store-Upload und keine Veröffentlichung ohne gesonderte Entscheidung.
