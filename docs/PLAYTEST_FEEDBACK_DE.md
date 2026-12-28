# Playtest-Feedback

Dieses Dokument sammelt Rückmeldungen aus echten Tests, je Version ein Abschnitt. **Vor jeder neuen Iteration lesen.** Neue Tests kommen oben dazu; der Status wird nachgetragen, alte Punkte werden nicht gelöscht. Offene Arbeit steht in [ROADMAP_DE.md](ROADMAP_DE.md).

## Offizieller Playtest zu APEX 2.13 (Dezember 2026)

Tests mit professionellen Testern, zusammengefasst vom GM. Die Tester sind hier anonym.

### Kern der Rückmeldung

> Der Funktionsumfang stimmt. Das Spiel fühlt sich zäh an, und Spieler wissen nicht, was gerade passiert.

| # | Quelle | Beobachtung | Priorität | Stand in 3.0 |
|---|---|---|---|---|
| 1 | GM, alle | Jede Bestätigung kostet 500–1000 ms und ruckelt | 1 | Umgesetzt, Messung unten; auf echten Geräten noch prüfen |
| 2 | GM, alle | Unklar: Was habe ich getan? Ist es bestätigt? Muss ich warten? | 1–2 | Umgesetzt: Statuszeile, Aktionsmeldung, Lade-Anzeige |
| 3 | GM | Undo in allen Editoren ohne Ressourcenverbrauch | 2 | Umgesetzt: Karten, Hideout, Figur, Gegner, Persönlichkeit |
| 4 | GM | Undo im Kampf als Anfrage an den GM | 2 | Umgesetzt |
| 5 | Reviewer 1 (eher positiv) | Speer: beidhändig falscher Würfel, geworfen kommt er von selbst zurück, nicht aufhebbar | 2 | Umgesetzt für alle vielseitigen und Wurfwaffen |
| 6 | Reviewer 1 | Symbole für Nah- und Fernkampf ohne Funktion oder verwirrend | 2 | Umgesetzt: vier Symbole und Reichweite auf jeder Kachel |
| 7 | Reviewer 1 | Weitere Funktionen müssen regelkonform werden | 2 | Offen, AP 2 |
| 8 | Reviewer 1 | Figuren verschwinden beim Verlust der Sichtlinie | 2 | Umgesetzt: graue Figur am letzten bekannten Ort, drei Runden |
| 9 | Reviewer 1 | Suchen und Verstecken ist groß, aber kaum funktional | 2 | Teilweise: Verstecken braucht Deckung, Wirkung wird erklärt; Rest in AP 2 |
| 10 | Reviewer 2 (sehr kritisch) | Oberfläche unbenutzbar: unklare Knöpfe, vieles doppelt | 1 | Im Kampf umgesetzt; übrige Bereiche in AP 1 |
| 11 | Reviewer 2 | Inventar, Live-Karte und Charakterbogen laufen auseinander | 2 | Teilweise: Waffen, Würfe, Aufheben; Rest in AP 3 |
| 12 | GM | 2D-Karte hängt hinter der 3D-Karte zurück | 3 | Teilweise, AP 4 |
| 13 | GM | Stil wie Tiny Glade: Nachbarn passen sich an | 3 | Erster Schritt, AP 4 |
| 14 | GM | Zu viele Funktionen, frischer Blick nötig | 2 | Vorschlag in AP 1 |

### Regeln, die daraus folgen

1. **Jede Aktion gibt es genau einmal.** Neue Funktionen bekommen keinen zweiten Knopf.
2. **Jeder Klick zeigt sofort eine Reaktion**, auch wenn der Server noch rechnet.
3. **Eine Aktion ist eine Anfrage.** Nachladen nach einer Aktion ist ein Fehler.
4. **Ein Editor ohne Ressourcenverbrauch hat Undo und Redo.** Zufallswürfe und Crafting nicht.
5. **Vor neuen Funktionen kommt Regeltreue** der vorhandenen.
