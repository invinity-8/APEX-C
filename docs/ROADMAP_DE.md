# Roadmap ab APEX 4.10

Ziel: die erste echte Spielsitzung. Grundlage ist das [Playtest-Feedback](PLAYTEST_FEEDBACK_DE.md). Reihenfolge = Empfehlung.

## AP 0 – Abnahme von 3.0 bis 4.8 (vor allem anderen)

- 4.8 am Tisch prüfen: Obelisk ab Stufe 4, Bildrate im Group Hideout auf den schwachen Rechnern, Infusionen und Cannon im Kampf, dunkle Karten.
- Offen aus 4.8: Reittiere als Gegenstände; ob Essen stärkere Belohnungen geben soll (Entscheidung steht aus).

- 4.7 am Tisch prüfen: Schwierigkeit des Obelisken Stufe für Stufe mit den echten Helden (`wantedPressure` und `answered` in `src/game/muster.ts`), Divine Smite und Sentinel im echten Kampf, Schlafen mit mehreren Geräten.
- Noch offen aus 4.7: Tiere als Begleiter mit eigenen Werten (heute kann man sie streicheln, sie laufen kurz mit).

- 4.6 am Tisch prüfen: Dauer von Zügen und Aktionen mit allen Geräten (auch Firefox), Stärke des Obelisken für jeden Helden (`wantedPressure` in `src/game/muster.ts` ist die eine Zahl zum Drehen), Handel nach Gruppen-Runs, eine Nacht mit allen (Tempo ×6/×12/×60), Klänge für Treffer und Fehlschlag, die mitlaufende Kamera.
- Noch offen aus 4.6: den Spielstand in Zeilen aufteilen (heute ein Dokument, das bei jeder Aktion als Ganzes in der Datenbank liegt), falls die Datenbank mit mehr Leuten wieder stockt; wer nur den Tab schließt, geht nicht zu Bett (nur „Sign out“ und das Bett tun das).

- 4.5 am Tisch prüfen: Dauer einer Aktion mit allen Spielern (vorher rund 500 ms), Feuer mit mehreren Leuten, Fragen nach Shield und Silvery Barbs auf den echten Geräten, Handel zwischen zwei Geräten, neues Group Hideout.
- Noch offen aus 4.5: Verbrauch bei Supabase ansehen (Usage, Egress) und über den Pro-Plan entscheiden; Shield gegen Magic Missile und Absorb Elements als Reaktion; Silvery Barbs einmal frei durch Fey Touched (kostet immer einen Platz); Reaktionen, wenn ein Spieler nicht auf der Game-Seite ist (der GM kann antworten).

- 4.4 am Tisch prüfen: Bildrate mit den neuen Köpfen auf dem schwachen Rechner, Merkmale der Völker im echten Kampf, Feats aus dem Player’s Handbook gegen das Buch (`featList.ts`), Beute und Schwierigkeit der neuen Goodies (`src/campaign/goodies.ts`), das bestehende Group Hideout nach dem ersten Betreten.
- Noch offen aus 4.4: Im Import fehlen Monsterwerte aus Volo’s und Wildemount, einige Völker (Aarakocra, Genasi, Tortle, Sea Elf, Orc of Exandria), Hintergrund-Varianten aus Wildemount und die Texte zu Mastermind, Swashbuckler und Storm Sorcery. Fortune’s Favor und Gift of Alacrity haben im Import eine Aktion, die App bleibt bei einer Minute.

- 4.3 am Tisch prüfen: Anmelden mit Vornamen, Heldenwahl nach dem ersten Start (alle vier sehen genau ihren Helden), Häufigkeit der Federn (`QUILL_CHANCE` in `src/game/heroes.ts`), ein echter Tod bis zur Kiste im Group Hideout, ein Level-Up mit zweiter Klasse, neue Szenarien mit euren Gegnergruppen, Tempo der Gesichter auf dem schwachen Rechner.
- Noch offen aus 4.3: Hexenmeister mit zweiter Klasse teilen sich die Liste der Zauberplätze (Hinweis steht im Fenster); die Halle zeigt die Gestalt zum Zeitpunkt des Todes, sie lässt sich nicht nachträglich ändern.

- 4.2 am Tisch prüfen: Tempo der Zauber (`spellStyle.ts`: Ausholen, Flug), Preise und Gold der Händler (`traders.ts`: `purseFor`, `ART_PRICE`), Werte der Subklassen-Kräfte (`subclassPowers.ts`) und der Buchzauber (`bookSpells.ts`, `bookEffects.ts`) gegen eure Bücher.
- Noch offen aus 4.2: **die Bücher selbst.** In der Datenbank liegen nur die Namen von 61 Subklassen. Zeilen in `dnd_spells` und `dnd_magic_items` mit `data.source` (`XGtE`, `TCoE`, `VGtM`, `EGtW`) werden sofort gelesen und gehen den eingebauten Zahlen vor. Magische Items der Bücher stehen nur im Nachschlagewerk, noch ohne Wirkung. Beschworene Wesen führt der GM. Völker der Bücher bringen Werte, aber ihre Merkmale noch nicht als Regeln.

- 4.1 am Tisch prüfen: Preise am Runentisch und Zufluss der Materialien (`crafting.ts`), Stärke und Häufigkeit der Artefakte (`ARTIFACT_CHANCE`), Attack Speed und Mana mit vollen Sets, 55 % Pfeile zurück (`FOUND`), Kampfleiste auf kleinen Bildschirmen, Speicher auf dem schwachen Rechner.
- Noch offen aus 4.1: weitere Gäste im Group Hideout (Questgeber; Plätze liefert `guestSpots`), eigene Bilder für die neuen Items auf dem Sprite-Blatt (sie werden gezeichnet), Pier, Tor, Turm und Leiter als neue Modelle.

- 4.0 am Tisch prüfen: Gruppen-Run mit mehreren echten Geräten, Stärke der Gegner für Gruppen, Vorrat an Wurfwaffen, angedockte Leiste auf kleinen Bildschirmen.

- 3.9 am Tisch prüfen: Abstimmung über Rasten mit allen Spielern, Alt-Taste unter Windows und macOS, Reichweite des roten Nebels (60 ft, `SENSE_FT`), Schwierigkeit und Beute der Verstecke, geteilte Sicht der Gruppe.

- 3.8 am Tisch prüfen: Stärke der Gegner mit Klasse (`src/game/npcClasses.ts`), Tempo der angekündigten Gegnerzüge, Death Saves mit mehreren Gefallenen, +1 Rüstung durch Schultern, Group Hideout mit allen gleichzeitig.
- Noch offen aus 3.8: Fähigkeiten hoher Klassenstufen der Gegner (nur die im Kampf wichtigsten sind gebaut).

- 3.7 am Tisch prüfen: Preise der Uniques (`src/game/items/uniques.ts`), Zauberangebot beim Aufstieg, Kampf über zwei Etagen, Bildrate auf Karten mit Radius 22.
- Noch offen aus 3.7: eigene Drehung je Etage (bisher gilt sie für das Feld), Brände in oberen Etagen, 136 SRD-Zauber ohne eigene Wirkung.

- 3.6 am Spieltisch einstellen: Stärke und Bruchchance der Gegnerausrüstung (`src/game/items/enemyGear.ts`), Fundchancen und Haltbarkeit (`src/game/things.ts`), Spannen der Modifikatoren (`src/game/items/modifiers.ts`).
- Lebendige Karte, nächster Schritt: NPCs zünden und werfen selbst um, Brände in 2D animieren.

- 3.4 am Spieltisch einstellen: Stärke der Wächter (`src/game/obeliskBosses.ts`), Gegnerstärke „Hardy“ (GM-Auswahl unter Enemies & allies), Chance auf Uniques (`UNIQUE_CHANCE`), Rüstwerte (`src/game/items/armour.ts`).
- Zauber ohne feste Wirkung (Illusionen, Wahrsagen, Wünsche …) zeigen nur ihre Wirkung an; die Auslegung bleibt beim GM.
- **Bildrate der neuen 3D-Grafik auf euren Geräten prüfen**, besonders Laptops ohne Grafikkarte und Handys. Ohne eigene Wahl senkt die Karte die Qualität selbst, wenn es ruckelt.
- Musik anhören und sagen, welche Stücke bleiben.
- Preview-Deployment mit GM und zwei Spielern auf echten Geräten: ein Kampf über drei Runden.
- Zeit pro Aktion in Vercel und im Browser messen. Ziel: Reaktion sofort, Bestätigung unter 300 ms.
- Ruck beim Aufdecken neuer Felder in 3D: seit 3.1 bleiben die Grafikprogramme erhalten (längste Blockade in je einem Lauf 302 → 181 ms, Software-Grafik). Nächster Schritt, falls auf echten Geräten noch spürbar: nur neue Felder bauen.
- Ready auf der echten Datenbank prüfen, besonders die Bewegung mit Bestätigung durch den GM.
- Handy und Tablet prüfen, sie wurden bisher nie gemessen.

## AP 1 – Aufräumen außerhalb des Kampfes
- Regel „jede Aktion genau einmal“ auf Charakterbogen, Inventar, Journal, Downtime und GM-Ansicht anwenden.
- GM-Ansicht: rechte Spalte und Kampf-Spalte zusammenlegen. Doppelte Aktionen im Kampf sind seit 3.1 entfernt.
- Selten genutzte Funktionen hinter „Mehr“. Kandidaten nennt der GM, nichts wird ungefragt entfernt.

## AP 2 – Regeltreue
- Erledigt in 3.1: Loading, Reach, Heavy, Two-Weapon Fighting, Deckung, Ready.
- Offen gegen das SRD: Zustände, Konzentration, übrige Reaktionen. Der Zweiwaffenkampf-Stil zählt den Attributsbonus mit.
- Suchen und Verstecken: Suche mit sichtbarem Ergebnis auf der Karte, geteilte Bewegung im Verborgenen. Der Hinweis, wer zusieht, steht seit 3.1 am Hide-Knopf.
- Vorbereitete Bewegung ohne Bestätigung durch den GM: braucht eine Migration, weil die Datenbank Figuren außerhalb des eigenen Zuges nur vom GM setzen lässt.

- Wahrnehmung vor dem Kampf (3.3) am Spieltisch einstellen: Schwellen und Hörweiten in `src/game/alertness.ts`.
- Völker, Klassen, Gegenstände, Zauber und Talente mit den 5e-Listen abgleichen.

## AP 3 – Ein Bestand für Inventar, Karte und Bogen
- Liste aller Werte, die an mehr als einer Stelle stehen (TP, RK, Tempo, Slots, Angriffe, Licht), mit einer Quelle je Wert.
- Test je Wert: Änderung an einer Stelle erscheint an allen anderen.
- Ablegen und Weitergeben geht seit 3.1 im Inventar. Offen: dasselbe direkt auf der Karte und für den GM.

## AP 4 – Grafik
- Erledigt in 3.3: Tiere mit Skelett, Gesichter, Möbel und Kleinteile, Dächer.
- Monster ohne eigenes Modell (Sphinx, Drider, Axtschnabel) ersetzen.
- Stadtmauern und Höhlenwände so glätten wie Häuser und dünne Mauern.
- Dächer ausblenden, wenn eine Figur dahinter steht, wie jetzt schon beim Laub.
- Nachbarschaftsregeln erweitern (`src/campaign/smartTiles.ts`): Ecken und Türme, Dächer über zusammenhängenden Böden, Treppen, Uferkanten, Fenster.
- 3D-Mauern sind seit 3.1 durchgehend, wo sie ein Feld dick sind. Offen: massive Blöcke, Höhlenwände, Stadtmauern.
- 2D: Lichtstimmung, Höhenschatten und Wetter wie in 3D.
- Budget: höchstens 5 % mehr Zeichenaufrufe je Paket, gemessen mit `dev/battle-lab.cjs`.

## AP 5 – Technik
- `HexScene3D.tsx` und `PlayerCombat.tsx` aufteilen; beide sind zu groß.
- `dev/e2e-campaign08.cjs` nutzt den entfernten Knopf „Move your character“ und muss angepasst oder ersetzt werden.
- Zuletzt gesehene Figuren leben nur im Browser und sind nach dem Neuladen weg.

## Werkzeuge
- `npm run dev:mock`, dann `node dev/battle-lab.cjs --measure` (Tempo) oder `--shots=<Ordner>` (Bilder), `--2d` für die 2D-Karte.
