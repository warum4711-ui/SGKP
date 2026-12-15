# SGKP – SSV Kellerberg

Auswertung für das SGKP-/FFWGK-Schießen: Compsign-Import, Teilnehmerlisten (Alphabet / Startzeit),
Einteilung Halle 3/4 (max. 6 Stände), Eingabe Halbprogramm / Vollprogramm / Wende,
Klassen A, F, S1 (50–59), S2 (60–69), S3 (70–76), S4 (ab 77) nach ÖSB-Regelwerk SGKP/FFWGK Rev. 15 (Alter im Kalenderjahr; Ringgleichheit: letzte zwei 20"-Serien), Ergebnislisten, Urkunden (Platz 1–6), Jahreswertung SSVK.

## Fertige Programme (Ordner `dist`)
- `SGKP.exe` – Windows-PC: App + Abgleich im WLAN (Port 8160). Daten in `SGKP-Daten` neben der exe.
- `SGKP.apk` – Android / Fire-Tablet. Unter „Abgleich & Einstellungen“ die Adresse des PCs eintragen.
- `SGKP.html` – die App als einzelne Datei (ohne Abgleich).

## Bauen
- `python3 build.py` → `station/index.html`
- Windows: `cd station && GOOS=windows GOARCH=amd64 go build -ldflags "-s -w" -o ../dist/SGKP.exe .`
- Android: `bash android/build.sh` (aapt, dalvik-exchange, apksigner, zipalign, android-23 android.jar).
  Der Signierschlüssel `sgkp.keystore` liegt nicht im Repository – für Updates immer denselben verwenden.
