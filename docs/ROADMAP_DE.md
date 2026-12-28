# Roadmap ab APEX 3.0

Ziel: die erste echte Spielsitzung. Grundlage ist das [Playtest-Feedback](PLAYTEST_FEEDBACK_DE.md). Reihenfolge = Empfehlung.

## AP 0 – Abnahme von 3.0 (vor allem anderen)
- Preview-Deployment mit GM und zwei Spielern auf echten Geräten: ein Kampf über drei Runden.
- Zeit pro Aktion in Vercel und im Browser messen. Ziel: Reaktion sofort, Bestätigung unter 300 ms.
- Restlicher Ruck beim Aufdecken neuer Felder in 3D (etwa 275 ms mit Software-Grafik): nur neue Felder bauen, Materialien vorab kompilieren (`compileAsync`).
- Handy und Tablet prüfen, sie wurden bisher nie gemessen.

## AP 1 – Aufräumen außerhalb des Kampfes
- Regel „jede Aktion genau einmal“ auf Charakterbogen, Inventar, Journal, Downtime und GM-Ansicht anwenden.
- GM-Ansicht: rechte Spalte und Kampf-Spalte zusammenlegen; „End turn“ und „Move“ stehen dort noch doppelt, wenn der GM für einen Charakter handelt.
- Selten genutzte Funktionen hinter „Mehr“. Kandidaten nennt der GM, nichts wird ungefragt entfernt.

## AP 2 – Regeltreue
- Prüfliste gegen das SRD: Waffeneigenschaften (Loading, Reach, Heavy, Two-Weapon Fighting), Deckung, Zustände, Konzentration, Reaktionen.
- Suchen und Verstecken: Suche mit sichtbarem Ergebnis auf der Karte, Hinweis „hier kannst du dich verstecken“ vor dem Klick, geteilte Bewegung im Verborgenen.
- Munition als Gegenstand mit Bestand und Einsammeln; das Aufheben aus 3.0 ist dafür die Grundlage.

## AP 3 – Ein Bestand für Inventar, Karte und Bogen
- Liste aller Werte, die an mehr als einer Stelle stehen (TP, RK, Tempo, Slots, Angriffe, Licht), mit einer Quelle je Wert.
- Test je Wert: Änderung an einer Stelle erscheint an allen anderen.
- Gegenstände ablegen und an andere Figuren geben, direkt auf der Karte.

## AP 4 – Grafik
- Nachbarschaftsregeln erweitern (`src/campaign/smartTiles.ts`): Ecken und Türme, Dächer über zusammenhängenden Böden, Treppen, Uferkanten, Fenster.
- 3D-Mauern: glatte Flucht statt Zickzack entlang der Felder.
- 2D: Lichtstimmung, Höhenschatten und Wetter wie in 3D.
- Budget: höchstens 5 % mehr Zeichenaufrufe je Paket, gemessen mit `dev/battle-lab.cjs`.

## AP 5 – Technik
- `HexScene3D.tsx` und `PlayerCombat.tsx` aufteilen; beide sind zu groß.
- `dev/e2e-campaign08.cjs` nutzt den entfernten Knopf „Move your character“ und muss angepasst oder ersetzt werden.
- Zuletzt gesehene Figuren leben nur im Browser und sind nach dem Neuladen weg.

## Werkzeuge
- `npm run dev:mock`, dann `node dev/battle-lab.cjs --measure` (Tempo) oder `--shots=<Ordner>` (Bilder), `--2d` für die 2D-Karte.
