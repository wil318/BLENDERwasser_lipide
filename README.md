# Wasser und Lipide – interaktives 3D-Modell

Vorstufe zum Modell **„Die Biomembran“** (`../BLENDERbiomembran`) für Biologie, Klasse 11 (EF, Sek. II). Gleicher Stil und gleiche Technik: Blender → Three.js, Rundgang mit Stationen, Vollfassung und Aufgabenfassung.

**Online:** https://wil318.github.io/BLENDERwasser_lipide/ · Aufgabenfassung: https://wil318.github.io/BLENDERwasser_lipide/?aufgabe
(GitHub Pages; jeder Push auf `main`, der `web/` ändert, veröffentlicht neu. Der Ordner `lokal/` mit den Arbeitsblättern wird nicht hochgeladen.)

**Kapitel Wasser**
- **Molekül:** Kugel-Stab-Modell → Elektronenpaare (tetraedrisch, gewinkelt 104,5°) → Elektronegativität und Teilladungen (Potentialfläche rot/blau) → Dipol mit Ladungsschwerpunkten, Vergleich mit CO₂.
- **H-Brücken:** zwei Moleküle mit einer Wasserstoffbrücke; Wassertropfen mit Netzwerk, das sich ständig umbaut.
- **Ionen:** Na⁺ und Cl⁻ mit Hydrathülle (O bzw. H zeigt zum Ion). Kein Lösen eines Kristalls.
- **Oberfläche:** Wasser-Ausschnitt mit Luft darüber; ein Molekül innen und eines an der Oberfläche mit Pfeilen zu den Brückenpartnern und der Summe der Kräfte. „Zählen“ färbt nach Zahl der Brücken. Dazu eine schwimmende Büroklammer im Querschnitt.

Die drei Teilchen-Ansichten zu den Brücken, Ionen und der Oberfläche sind eine **echte Simulation** (`web/src/sim.js`): starre Wassermoleküle mit Teilladungen (TIP3P), Ionen nach Joung & Cheatham, Brownsche Bewegung. Brücken, Hydrathüllen und die Zahlen im Messfeld entstehen von selbst.

**Kapitel Lipide**
- **Lipide:** Palmitinsäure und Ölsäure, Fett (Triglycerid), Phospholipid (POPC) als Atommodelle; Übergang zum Symbol „Kopf und zwei Schwänze“ wie im Biomembran-Modell. „Polarität“ färbt polare und unpolare Teile.
- **Öl/Wasser:** Nach dem Schütteln trennen sich die Phasen; Glucose und Ionen (hydrophil = lipophob) bleiben im Wasser, Fett (hydrophob = lipophil) geht ins Öl, Phospholipide (amphiphil) an die Grenzfläche.
- **Pfeffer:** Pfefferversuch in der Petrischale, daneben eine Lupe (Zeitlupe, Teilchenebene): Monoschicht breitet sich aus, Brücken an der Oberfläche reißen, der Pfeffer wird mitgezogen.
- **Micelle:** einschwänzige Amphiphile lagern sich zur Micelle zusammen; Phospholipide bilden einen Doppelschicht-Fleck, der sich krümmt und zum Vesikel schließt. „Schnitt“ blendet die vordere Hälfte aus.

**Rundgang** mit 20 Stationen. `index.html` ist die Vollfassung, `index.html?aufgabe` die Aufgabenfassung (nur Beobachtungsaufträge und Fragen).

## Bedienung

- Ziehen dreht, Pinch oder Mausrad zoomt.
- Rechts oben: Ansicht wählen (Kapitel Wasser und Lipide), darunter die Stufen; Abläufe mit ▶ starten. Tasten **1–4** wählen die Stufe.
- Bausteine anklicken oder links aus der Liste wählen → Infotext.
- **▶** unten startet den Rundgang, **‹ ›** bzw. Pfeiltasten springen, Leertaste pausiert. **B** Bewegung, **H** Brücken.

## Lokal ansehen

```bash
python3 serve.py
```

Dann http://127.0.0.1:5177 öffnen (Aufgabenfassung: http://127.0.0.1:5177/?aufgabe). Three.js kommt per Import-Map von jsDelivr, beim ersten Aufruf ist also Internet nötig.

## Bauen

```bash
./build.sh              # Modell, Vorschaubild, Icons (≈ 8 s)
./build.sh --no-render  # nur Modell
```

- `blender/build_wasser.py` (getestet mit Blender 4.0.2) erzeugt Prototypen (Wassermolekül, Atome, Lipid-Symbole, Pfeffer …), Potentialflächen, Gefäße, Pipette, Lupe und schreibt `web/models/wasser.glb`, `web/models/meta.json`, `web/img/render.jpg`, Icons und `blender/wasser.blend`.
- `blender/molekuele.py` baut die Atommodelle (ohne Blender testbar: `python3 blender/molekuele.py`).

## Arbeitsblatt

`lokal/` enthält das Arbeitsblatt (Schüler- und Lehrerfassung mit Erwartungshorizont) als .docx (Word), .odt (LibreOffice), .pdf und .md, mit QR-Codes zur Online-Fassung. Neu erzeugen (braucht python-docx und qrcode):

```bash
cd lokal && python3 baue_arbeitsblatt.py   # braucht python-docx
soffice --headless --convert-to pdf Arbeitsblatt_Wasser_Lipide_*.docx
soffice --headless --convert-to odt Arbeitsblatt_Wasser_Lipide_*.docx
```

## Aufbau

- `web/src/main.js`: Viewer, acht Ansichten, Abläufe, Rundgang
- `web/src/sim.js`: Wasser-Simulation
- `web/src/content.js`: alle Texte (Bausteine, Ansichten, Rundgang in beiden Fassungen)
- `web/src/style.css`: Stil (wie bei den anderen Modellen)
- `web/manifest.webmanifest`, `web/sw.js`: PWA (installierbar, offline)
- `docs/PROTOKOLL.md`: Entscheidungen und bewusste Vereinfachungen
