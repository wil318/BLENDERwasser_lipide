# Protokoll – 3D-Modell „Wasser und Lipide“

## 03.12.2026

### Auftrag
Eine Animation als „Vorversion“ zum Modell „Die Biomembran“ für Biologie EF (Klasse 11): Aufbau des Wassermoleküls, Polarität, Wasserstoffbrücken, Ionen in Wasser (nicht das Lösen von Salz), Oberflächenspannung; Lipide und Phospholipide, die Begriffe hydrophil, hydrophob, lipophil, lipophob und amphiphil, Phospholipide auf einer Wasseroberfläche (Pfefferversuch), Micellen und Vesikel. Stil wie die anderen Modelle, lokal bauen.

### Entscheidungen im Planungsgespräch
| Frage | Entscheidung |
| --- | --- |
| Aufteilung | Eine App mit zwei Kapiteln (Wasser, Lipide) und einem durchgehenden Rundgang |
| Pfefferversuch | Makro (Schale, Pipette, Pfeffer) und Teilchenebene (Lupe) nebeneinander |
| Fassungen | Vollfassung und Aufgabenfassung (`?aufgabe`) wie bei der Biomembran |
| Arbeitsblatt | gleich mit erstellen (Schüler, Lehrer mit Erwartungshorizont) |

### Umsetzung
- **Acht Ansichten** in einer Szene (je 1000 Einheiten auseinander, eigene Layer). Teilchen in Å, Makro-Teile schematisch.
- **Wassermolekül:** Geometrie O–H 95,7 pm, 104,5°. Die Potentialfläche ist eine Isofläche der Elektronendichte (Gauß-Kugeln um O und H), gefärbt nach dem Potential der TIP3P-Teilladungen. CO₂ zum Vergleich mit Teilladungen C +0,7 / O −0,35 (nur für die Farben).
- **Simulation** (`web/src/sim.js`):
  - starre Wassermoleküle (TIP3P mit kleiner Abstoßung an H, CHARMM-Variante), Coulomb mit verschobener Kraft, Abschneideradius 8 Å
  - Ionen Na⁺/Cl⁻ nach Joung & Cheatham (2008), fest im Tropfenmittelpunkt
  - Bewegung: überdämpfte Langevin-Dynamik mit Diffusion 0,23 Å²/ps (Wasser bei 25 °C) und Rotationsdiffusion 0,16 rad²/ps; Anzeige ≈ 0,5 ps je Sekunde
  - Wasserstoffbrücke: O···O < 3,5 Å und Winkel H–O···O < 30°
  - Ergebnisse (stichprobenartig geprüft): ≈ 3,1 – 3,4 Brücken je Molekül im Inneren, ≈ 2,8 an der Oberfläche; Na⁺ 6 Wassermoleküle (O zum Ion), Cl⁻ 7 – 8 (H zum Ion); H···O ≈ 178 pm
- **Oberfläche:** Platte 18 × 18 Å, periodisch in x und z, 150 Moleküle. Zwei Moleküle (innen, Oberfläche) werden schwach festgehalten. Der dicke Pfeil ist die Summe der Brückenrichtungen, gemittelt über alle Moleküle der Schicht und über die Zeit: innen ≈ 0, an der Oberfläche senkrecht nach innen. Die vordere Lage ist ausgeblendet (Schnitt).
- **Büroklammer:** Gefäß und Wasser im Querschnitt, Mulde überhöht dargestellt.
- **Atommodelle** (`blender/molekuele.py`): Schweratome grob gesetzt, Federn für Bindungslängen und -winkel, Wasserstoff ideal ergänzt; Abweichung der Bindungslängen < 0,04 Å. Palmitinsäure (C16:0), Ölsäure (C18:1 cis-9), Triglycerid (Palmitoyl, Palmitoyl, Oleoyl), Phospholipid POPC (Phosphatidylcholin).
- **Symbol:** dasselbe Lipid-Symbol wie im Biomembran-Modell (×10, in Å). Beim Übergang wandern die Atome in Kopf bzw. Schwänze.
- **Öl/Wasser:** 260 Wassermoleküle, 12 Fette, 24 Phospholipide, 6 Glucose, 3 Na⁺, 3 Cl⁻; geskripteter Weg von „gemischt“ zu „getrennt“.
- **Pfeffer:** 300 Körnchen; Front des Films R(t) = R_end · (1 − e^(−t/0,55 s)). Die Lupe ist eine Zeitlupe (die Front braucht dort ≈ 8 s).
- **Micelle:** 64 Fettsäure-Anionen, Kopf auf r = 17 Å (Durchmesser ≈ 4 nm).
- **Vesikel:** 2994 Lipide außen, 1149 innen (64 Å² je Lipid), Mittelfläche r = 10 nm, Durchmesser ≈ 25 nm. Weg: einzeln → flacher Fleck (flächentreue Abbildung) → Krümmung → geschlossen.
- **Export:** GLB 0,9 MB, `meta.json` 0,14 MB.

### Hinweise für die Lehrkraft: bewusste Vereinfachungen
1. **Elektronegativität:** Werte wie in vielen Schulbüchern (H 2,1 · C 2,5 · O 3,5); neuere Tabellen: 2,20 · 2,55 · 3,44.
2. **Elektronenpaare:** Die Keulen sind ein Bild des EPA-Modells, keine berechneten Orbitale. Die Verschiebung der bindenden Paare zum O ist übertrieben.
3. **Simulation:** Wassermodell und Ionenparameter sind echte Forschungsparameter, aber vereinfacht (Abschneideradius, keine Trägheit, kleine Systeme). Die Bewegung ist um etwa 10¹² verlangsamt. Die Zahl der Brücken liegt im Tropfen wegen der vielen Randmoleküle unter dem Wert für flüssiges Wasser (≈ 3,5).
4. **Ionen** sind festgehalten, damit sie im Bild bleiben; jedes Ion hat seinen eigenen Tropfen.
5. **Oberflächenspannung:** Pfeile sind gemittelte Brückenrichtungen, keine Kräfte in Newton. Die Mulde der Büroklammer ist überhöht.
6. **Öl/Wasser:** Die Entmischung ist geskriptet. In Wirklichkeit entstehen zuerst Tröpfchen (Emulsion). Größenverhältnis Fett : Wasser stimmt etwa.
7. **Pfefferversuch:** Spülmittel enthält Tenside, keine Phospholipide; in der Lupe stehen Phospholipid-Symbole stellvertretend für amphiphile Moleküle. Mit gelöstem Lecithin funktioniert der Versuch ebenso. Das Pfefferkorn ist in der Lupe stark verkleinert (echt ≈ 0,5 mm). Die Wasserstoffbrücken in der Lupe sind schematisch (O zu O).
8. **Micelle und Vesikel:** Der Zusammenbau ist geskriptet (keine Simulation). In Wirklichkeit entstehen viele kleine Flecken, die verschmelzen. Im flachen Fleck ist die äußere Lage dichter als die innere (Folge der Abbildung).
9. **Größen:** Atome im Kugel-Stab-Modell verkleinert; Wassermoleküle als „Kalotten“ mit etwas kleineren Radien.

### Veröffentlichung
- Repository https://github.com/wil318/BLENDERwasser_lipide (öffentlich), GitHub Pages über Workflow `.github/workflows/pages.yml` (Ordner `web/`).
- Adresse: https://wil318.github.io/BLENDERwasser_lipide/ (Aufgabenfassung mit `?aufgabe`). QR-Codes und Adressen im Arbeitsblatt (Schüler: Aufgabenfassung; Lehrer: beide).
- `lokal/` (Arbeitsblätter) wird nicht hochgeladen.
- Arbeitsblätter zusätzlich als .odt.

### Offen
- Texte mit Natura Oberstufe EF NRW (Klett 2022) abgleichen (`web/src/content.js`, `lokal/arbeitsblatt_inhalt.py`).
- iPad-Test (Leistung bei 4000 Lipiden im Vesikel).
- Optional: Video wie bei Verkupfern/Akku; Eis (Gitter mit Hohlräumen, Dichteanomalie); Wasserläufer.
