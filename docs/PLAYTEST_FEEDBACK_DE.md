# Playtest-Feedback

Dieses Dokument sammelt Rückmeldungen aus echten Tests, je Version ein Abschnitt. **Vor jeder neuen Iteration lesen.** Neue Tests kommen oben dazu; der Status wird nachgetragen, alte Punkte werden nicht gelöscht. Offene Arbeit steht in [ROADMAP_DE.md](ROADMAP_DE.md).

## Rückmeldung zu 4.10 (Stand in 4.11)

| Beobachtung | Stand |
|---|---|
| Login-Musik zu aufdringlich | neues, ruhiges Stück „A Light in the Window“, danach „Lanterns in the Rain“ und „Embers and Tea“; das Rockstück läuft nur noch bei Wächtern |
| Schritt auf Gras klingt wie Metall („Tss“) | echte Aufnahmen für zehn Untergründe; der Anteil über 5 kHz auf Gras ist gering, nie zweimal derselbe Schritt hintereinander |
| Obelisk nur am Fuß anklickbar | der ganze Körper zählt, auch bei Truhen, Ständen, Portalen, Runentisch, Sitzen (`BODY` in `HexScene3D.tsx`) |
| Neuer Klick bricht das Laufen ab oder teleportiert | der neue Weg hängt sich an den laufenden an (`planWalk`); alte Serverwege setzen die Figur nicht mehr zurück |
| Fenster öffnen sich, bevor man da ist | sie öffnen nach der Ankunft und schließen beim Weggehen; wer unterwegs woanders hinklickt, öffnet nichts. Händler, Truhe und Obelisk gehen im Hideout nicht mehr über Menüs auf, die Knöpfe schicken die Figur hin |
| Wächter ohne Stimme | fünf sprechen, drei geben Laute von sich (Regler „Voices“) |
| Modelle aus Bibliotheken | Obelisk, Steinlöwe und dunkler Altar neu, siehe [ASSETS_DE.md](ASSETS_DE.md) |

## Rückmeldung zu 4.9 (Stand in 4.10)

| Beobachtung | Stand |
|---|---|
| Tiere flüchten, wenn man nahe kommt | passives Animal Handling (10 + Bonus) gegen die Scheu der Art: wer es schafft, dem vertrauen sie, sie schauen auf und kommen näher; wer nicht, würfelt beim Streicheln |
| Zwei Brücken nebeneinander verschachteln sich, schräge Brücken scheitern | breite Brücken sind ein durchgehender Boden mit Geländer nur dort, wo es hinuntergeht; einzelne bleiben eine geschwungene Spur (`deckOf` in `campaign/ways.ts`) |
| Gold Pieces als Schriftrolle | eigenes Bild: Stapel aus Goldmünzen |
| Gegner auf einem Feld mit Fundstück: sah nach Untersuchen aus, griff an; danach ging nichts mehr | der Mauszeiger zeigt den Angriff; liegt der Gegner am Boden, öffnet ein Klick auf ihn auch das Fundstück |
| Flucht ohne Ankommen beendet den Dungeon, Figur bleibt angreifbar | der Gegner hatte sich ergeben, sobald ihm die Bewegung ausging; er läuft jetzt in der nächsten Runde weiter und ist erst am Obelisken weg |
| LP und Plätze nach Verlassen und Rasten wieder alt | wer „zurückgerufen“ wurde, bekam die Werte vom Betreten; gilt nicht mehr, auf keinem Weg. Die Anzeige wird auch nach reinen Bogenänderungen neu geschickt |
| Wetter im Obelisk und auf Zufallskarten | je Land und Tag (`game/landWeather.ts`), nur Optik und Klang; die Regeln (Sicht im Nebel) ändern sich nur, wenn der GM Nebel einstellt |
| Wegvorschlag durch zu breites Wasser | die Sprungweite gehört zur Wegsuche; was nicht geht, wird nicht vorgeschlagen |
| LP-Kugel sinkt vor dem Treffer | folgt dem Bild: erst der Treffer, dann die Kugel |
| Musik und Atmosphäre | sieben Stücke (Suno), Überblenden, live gespielte Melodien je Land, Naturgeräusche, Schritte je Untergrund, Bodennebel, Fußspuren, Staub, Funken |
| Bosskämpfe brauchen Liebe | Auftritt, Lebensbalken mit Marken, Zeichen unter den Füßen, gesprochene Tricks, er singt selbst (Text läuft mit) |
| Einstellungen, F1, Tasten, Screen Shake | ⚙ oben und am Tor; F1 zeigt Bilder je Sekunde, Ping, Speicher; „End turn“ ist frei belegbar |

Offen: die Suno-Stücke stammen aus dem kostenlosen Tarif und dürfen nur nicht-kommerziell genutzt werden (`public/audio/music/README.txt`). Der Regler „Voices“ steuert bis zu den Dialogen nur Kreaturen.

## Rückmeldung zu 4.8.1 (Stand in 4.9)

| Beobachtung | Stand |
|---|---|
| Alles wirkt abgelegt, nichts lässt sich anlegen | der Schalter „Take armour off“ war an und nahm auch die Waffen weg; er betrifft jetzt nur Rüstung, meldet sich groß über der Ausrüstung und endet beim Anlegen und am Obelisken |
| Reihe „At hand“: Bilder verzerrt, Fenster überlagert | entfernt; der Trankknopf zeigt alle Tränke und hat ein sichtbares Ausklappmenü |
| Tote werden nach Gelegenheitsangriffen gefragt und halten die Runde auf | werden übergangen, offene Fragen verfallen |
| Nach dem Tod im Obelisken wieder 10 HP | 1 HP, der Rest kommt mit der Rast |
| Ausrüstung der anderen ansehen | Rechtsklick auf die Figur, „Inspect“ |
| Hideouts mit Klarnamen, Beschriftung zu lang | Name der Figur, nur beim Darüberfahren |
| Portale wirken hingestellt | kleine Alkove aus altem Stein mit Moos und Lichtern |
| Dekotiere laufen in Bäume | gehen von freiem Feld zu freiem Feld, verlassen das Bild und kommen wieder |
| Hinsetzen | Bänke, Stühle, Sessel, Sofa, Thron |
| Schlafen: legt sich unterwegs hin und rutscht, liegt quer | geht erst hin, legt sich dann in Richtung des Bettes |
| Löcher beim Anheben des Bodens | auch feste Felder heben sich mit |
| Rune Table als Ding | steht im Group Hideout und zu Hause, anklickbar |

## Rückmeldung zu 4.8 (Stand in 4.8.1)

Getestet wird ab jetzt direkt auf www.4pex.online, Staging ist aus.

| Beobachtung | Stand |
|---|---|
| Group Hideout sieht aus wie vorher | der Umbau hing an der Ansicht der Spieler, der GM sah die alte Karte; jetzt baut der Server beim Start um, die alte Karte liegt archiviert unter „Group hideout – before 4.8“ |
| Meldungen mit Haken sind unnötig | weg: was geklappt hat, zeigt die Karte |
| Pop-ups oben nur, wenn nötig, sonst sichtbare Zeichen | Kreuz am Mauszeiger, Ring für Gespeichertes, es leuchtet auf, was fehlt (Aktion, Bewegung, wer dran ist); oben stehen nur noch Verbindungsprobleme, lange Antworten und Ergebnisse, nach denen man gefragt hat (`src/state/actionFeed.ts`) |

## Rückmeldung zu 4.7 (Stand in 4.8)

| Beobachtung | Stand |
|---|---|
| „Back to the Living“ tut nichts | behoben (ein leerer Hinweis lag über dem Knopf) |
| Attack Speed und Mana als steigende Chance | Chance zu Beginn des Zuges auf einen weiteren Angriff oder Zauberplatz; Mana heißt Spellslinging |
| Hideout ruckelt | Ursache war die Menge an Geometrie im Group Hideout; Dreiecke etwa halbiert. Die Grafik rechnet der eigene Rechner, nicht der Server |
| Group Hideout neu denken | eine gemeinsame Vorlage ohne Plots: Platz mit Obelisk und Truhe, Händlerplätze, Straße, Portale mit Namen, Landschaften zum Durchklicken |
| Spieler sehen Szenen, Kampfsets und Rules | entfernt, auch auf dem Server gesperrt |
| Händler, Truhe, Obelisk, Portal nur aus der Nähe | Rechtsklick, die Figur läuft hin, dann öffnet sich das Fenster; eigene Mauszeiger |
| Laufen durch Wände, Gelegenheitsangriffe, Vorschau | Figur und Vorschau nutzen den echten Weg; rotes Schwert und Rückfrage vor einem Gelegenheitsangriff |
| Obelisk ab Stufe 4 zu leicht, wenig Zauberer | steilere Kurve ab 4, Stufen 1 bis 3 unverändert; mehr Zauberer und Zauber |
| Betreten des Obelisken heilt | nein, LP und Plätze bleiben; der GM kann zum Testen „fresh“ einschalten |
| Händlerzelte wirken flach, Stil uneinheitlich | Händler in Material und Zelten der übrigen Kacheln; Licht im Freien rauer, Laub dunkler |
| Lanze, Mounts | Lanze hat zu Fuß Nachteil, ebenso auf 5 ft vom Reittier aus; Mounts nicht mehr bei der Erstellung wählbar |
| Artificer | Infusionen in eigene Gegenstände, Eldritch Cannon als Figur, Tinkering |
| Mehr Orbs, flachere Preise, Uniques wertvoll | umgesetzt |
| Gezeichnete Gegenstände | alle Basen mit 3D-Bild |
| Trankplätze | drei Plätze neben der Ausrüstung, wählbar für die Leiste |
| Lange Rast braucht Schlafsack und Essen | umgesetzt, mit Qualitäten und Auswahl vor der Nacht |
| Schwebende Fackeln, Darkvision | magische Lichter, Light und Dancing Lights, dunkle Kämpfe im Obelisken ab Stufe 4 |

## Rückmeldung zu 4.6 (Stand in 4.7)

| Beobachtung | Stand |
|---|---|
| Action Surge gibt keine zweite Aktion, wenn man noch eine hat | zwei Aktionen, angezeigt und nutzbar |
| Letztes Loot-Stück im Obelisk erscheint doppelt | behoben |
| Ideen für Item-Mods | Trefferbonus Nahkampf und Fernkampf, Retort; Attributsboni gibt es häufiger |
| Tiere streicheln | „Pet the …“ auf der Karte |
| Bestätigter Weg wird intern geändert, Gelegenheitsangriff | die Figur geht genau den gezeigten Weg, er führt um Gegner herum, sonst wird gewarnt |
| Wild Shape setzt die Lebenspunkte zurück | eine verwundete Gestalt bleibt bis zur Rast verwundet |
| Paladin: kein Smite, keine Reaktion | Frage nach jedem Nahkampftreffer; Sentinel vollständig |
| Schlafen und Warten dauert zu lange | rund 20 Sekunden, allein oder gemeinsam, zu jeder Uhrzeit |
| Obelisk schon auf Stufe 1 viel zu schwer | neue Kurve ab Stufe 1 |
| Charaktere loswerden | „Say goodbye“: Void oder Hall of Heroes, für Spieler und GM |

## Rückmeldung zu 4.5 (Stand in 4.6)

| Beobachtung | Stand |
|---|---|
| Der GM sieht nicht, wer welches Rezept kennt; Rezepte teilen | Übersicht je Held; teilen mit einem Helden oder der Gruppe |
| „Figur Tracing“ | als mitlaufende Kamera verstanden und gebaut (Schalter „follow“); Bedeutung offen |
| Nach dem HP-Wurf noch Durchschnitt wählbar | gesperrt, auch nach dem Schließen des Fensters |
| Rückspringen bei Fernangriffen und Zaubern ohne Sichtlinie | wird vor dem Senden geprüft und gesagt |
| Altes Amulett greift mit −1 an | Schmuck und Kleidung sind keine Waffen mehr |
| Gegenstände verwandeln sich, verschwinden, erscheinen doppelt | Ursache: gleiche Kennung nach Gruppen-Runs; behoben, der Bestand repariert sich beim Laden |
| Gleicher Klang für Treffer und Fehlschlag | eigene Klänge für Treffer, Fehlschlag und bestandene Rettung |
| Schlafen und Ausloggen im Hideout, Nacht im Zeitraffer | gebaut, mit langer Rast am Morgen |
| Jeder Abgleich überträgt alles (~11 kB) | nur noch Unterschiede; ein Weg zur Datenbank statt drei |
| Firefox läuft in Zeitüberschreitungen | Anfragen warten nicht mehr aufeinander, zweiter Versuch nach 5 s; im echten Firefox prüfen |
| Obelisk zu leicht | misst sich an den Helden: Gruppen, Leute mit Namen und Klasse, Schützen, Druiden, Ausrüstung, größere Karten |
| 3D zuerst | Standard |
| Revelation zu teuer am Runentisch | 3 Fragmente und 1 Harz |

## Rückmeldung zu 4.4 (Stand in 4.5)

| Beobachtung | Stand |
|---|---|
| Prüfung der Migrationen schlägt fehl | repariert |
| Lag bei mehreren Aktionen, Feuer hängt, 500 ms je Aktion | nur Änderungen wandern, Feuer in einem Schritt; am Tisch messen |
| Reaktionsmenü zu weit weg, keine Frage nach Shield und Silvery Barbs | Karte in der Mitte, Einstellungen mit Haken |
| Group Hideout neu erzeugen | ein Klick je Biom, das alte erneuert sich einmal selbst |
| 10 Fragmente → Orb, 5 → Revelation | umgestellt |
| Artefakt als Waffe belegt keinen Platz | belegt sichtbar einen |
| Neue Charaktere fehlen beim GM | stehen unter „Not in play now“ |
| Mage Armor | Knopf in der Übersicht, bis zur langen Rast, auch mit Rüstung |
| Handel und Senden verloren | beides im Rucksack |
| Temporäre Trefferpunkte und Energy Shield | addieren sich nicht; der Schild zuerst; Aufladung auf Ausrüstung |
| Zauberstab sieht aus wie ein Dolch | behoben, auch für Kugel und Buch |
| Händler als Grafikfehler auf anderen Karten | behoben |

## Rückmeldung zu 4.3 (Stand in 4.4)

| Beobachtung | Stand |
|---|---|
| Funde stehen nur klein oben | Bilder steigen über dem Helden auf |
| Item-Beschreibung zu weit weg, Tier und Affixe unsichtbar | direkt neben dem Item, Alt erklärt alles |
| Endurance bei den Resistenzen, Ampullen | gebaut |
| Brutal Critical, Relentless Endurance, Racial Feats | wirken, alle Völker durchgesehen |
| Custom Background, Custom Lineage, Variant Human, Feats | wählbar und umgesetzt |
| Tieflinge zu menschlich, Drachenblütige verkrüppelt, Atem unklar | neue Köpfe, zehn Ahnen mit Farbe und Atem |
| Haare und Gesichter | beide neu gebaut |
| Tränke kommen nach dem Tod im Obelisk zurück | sie bleiben verbraucht |
| Händler baut bei jedem Beitritt neu auf; mehrere zugleich | sitzt; bis zu vier zugleich |
| Accounts anlegen, archivieren, reaktivieren | gebaut |
| Group Hideout: Straße, Zäune, Portale, Klassendeko | gebaut |
| Mehr Abwechslung bei Goodies, Dietriche, Rezeptübersicht | zehn neue Arten, Rezept und Übersicht |
| Bücher vollständig? öffentlich sichtbar? | eingebunden; Lücken in der Roadmap; öffentliches Lesen wird mit der Migration geschlossen |

## Rückmeldung zu 4.2 (Stand in 4.3)

| Beobachtung | Stand |
|---|---|
| Level-Up-Editor fehlt | gebaut, Schritt für Schritt, auch zweite Klasse |
| Gesichter, Münder verschwinden | Lippen modelliert, Gesichter bemalt, mehr Züge |
| Gefallene archivieren | „Revive“ oder „Send to the Hall of Heroes“; Halle mit Nischen, Taten und Grabspruch |
| Ausrüstung der Gefallenen | Kiste im Group Hideout |
| Login zeigt fremden Besuchern Namen | nur Benutzername (Vorname) und Kennwort |
| Helden wählen, neue anlegen | Heldenwahl, neue Helden auf Stufe 1, 4d6 ohne Neuwurf |
| Schwarze Feder | kostet einen neuen Helden; extrem seltener Fund in der Überwelt, zuteilbar, weitergebbar |
| Weiße Feder | streicht einen Tod; der GM kann sie vergeben |
| „Rome meets magic“ | entfernt, nur „APEX“ |
| Hühnchenadler beim Laden | neuer zweiköpfiger Adler |
| Mehr Übergänge, blaues Portal | fünf Übergänge, Portal mit Wirbel am Eingang |
| Mehr Objekte, Biome, Szenarien | 16 Objekte, zehn Biome, zehn Szenarien |

## Rückmeldung zu 4.1 (Stand in 4.2)

| Beobachtung | Stand |
|---|---|
| Händler sieht aus wie Minecraft | abgerundet, sechs verschiedene Gestalten |
| Feuer | neu: Flammen, Rauch, Glut, Lichtschein |
| Kiesel sind gemalte Ellipsen | echte Steine und gewachsenes Pflaster (3D; die 2D-Ansicht malt weiter) |
| Händler nicht einzeln befüllen | ein Knopf je Art, Ware, Preise und Gold passen zur Gruppe |
| Bücher in Regeln und Zaubern | 131 Zauber mit Werten, Subklassen, Völker, Items; Texte fehlen in der Datenbank, daher „See book“ |
| Zauber: vorbereiten, halten, zielen, bestätigen | gebaut, je Klasse andere Geste |
| Zauber langsam und sichtbar | 33 Bewegungsarten; Schaden zählt erst beim Einschlag |
| Subklassen wie Twilight Sanctuary | über 90 Kräfte in der Kampfleiste |

## Rückmeldung zu 4.0 (Stand in 4.1)

| Beobachtung | Stand |
|---|---|
| Im Hideout am Boden, kein Aufstehen | Knopf „Stand up“, Kriechen kostet doppelt |
| Speer unter einem Monster | vom Nachbarfeld aufzuheben |
| Unklar, wer dran ist | Lichthülle und drehender Ring |
| Bonus-Angriff geht nicht (Javi) | Dolche waren alte Einträge; ersetzt, zweite Hand schlägt von selbst |
| Alte Items | werden einmal je Kampagne ersetzt |
| Munition | Items, Plätzchen in der Leiste, Sammeln mit Verlust |
| Attuned magic items als Kugel | weg, Kugel wählbar |
| Zu viele Fehlermeldungen | leeres Zeichen blinkt |
| Mods nur Resistenzen und Temp HP | neu gewichtet, fünf neue |
| Laterne in Javis Hand | kam aus dem eigenen Aussehen; Hände zeigen jetzt die Waffen |
| Größe und Beine wirken kaum | mehr als doppelt so stark, Vorschau mit festem Maßstab |
| Rucksäcke generisch | zehn Rucksäcke |
| Wenig Speicher im Browser | Figuren 85 % kleiner, 3D wird freigegeben |
| Loot, Händler, Geld umständlich | eigene Tabs im Game |
| Bestenliste, Reset | Solo und Duo, Reset je Held oder alle |

## Rückmeldung zu 3.9 (Stand in 4.0)

| Beobachtung | Stand |
|---|---|
| Prone steht aufrecht, Gegner stehen nicht auf | behoben |
| Trank nehmen von Targets überdeckt | behoben |
| Spieler sieht im Obelisk nur Nebel | Umgebung in Sichtweite erkennbar |
| Zucken bei Edit in den Items | behoben |
| Masterwork, Arcane Dust, Iron ohne Sinn | Schmuck-Modifier weg, Rest ist Verkaufsware mit Wert |
| Geworfene Items nach dem Run weg | kommen zurück |
| Zweihändig unklar, Speer nach dem Wurf noch nutzbar | behoben, auch für Gegner |
| Kampfsteuerung mau | neue Leiste mit Kugeln, andockbar |
| Safe Point ohne Wächter | jeder Wächter zählt einzeln |
| Gruppen-Runs, Bereitschaft, Spirale, Bleiben nach dem Sieg | erledigt |
| Kiste, Fallschaden, Funde und Tod im Hideout | erledigt |
| Rest blockiert, Tod unbemerkt | GM darf immer, Meldung und Raise |

## Rückmeldung zu 3.8 (Stand in 3.9)

| Beobachtung | Stand |
|---|---|
| Short und Long Rest fehlen | erledigt, mit Abstimmung und GM-Übersicht |
| WASD geht erst nach Klick mit dem Mausrad | behoben |
| Gefallene bleiben stehen | behoben, sie liegen |
| Death Save mitten auf dem Schirm, mehr Wege zu helfen | erledigt |
| Heilen nur durch den GM, Zauberplätze zurückgeben | erledigt |
| Quarterstaff wie eine Keule, Schilde mau | neu gebaut |
| Verstecken unklar, Sichtbereiche nicht zu sehen | rote Felder mit Alt, Auskunft zu jedem Feld |
| Sneak Attack geschieht unbemerkt | wählbar, vorher angezeigt, beim Treffer genannt |
| Überraschung fühlt sich unfair an | Nebel ab 60 ft, wer ihn spürt, ist bereit |
| Gegner in der Wand | Startplätze nur noch auf erreichbarem Boden |
| Schienen im Zickzack, Torbogen schief | durchgehende Kurven, freie Winkel |
| Mehr zu entdecken | Hidden Goodies |

## Rückmeldung zu 3.7 (Stand in 3.8)

| Beobachtung | Stand |
|---|---|
| Gegner sollen Klassen haben und klug zaubern | erledigt, Stärke am Tisch prüfen |
| Death Saves unklar | eigene Animation, der Spieler würfelt selbst |
| GM will vor dem Tod gefragt werden | stille Gnade, nicht im Obelisken |
| Zufallskampf nutzt Biome und Gruppen nicht | eine gemeinsame Quelle mit dem Obelisken |
| Game-Tab friert ein | behoben |
| Stockwerke, Dächer, Gebäude | ein bis fünf Etagen, immer ein Dach |
| Gemeinsames Versteck, Dinge schicken | erledigt |
| Aufstieg nur mit Freigabe des GM | erledigt, mit Respec-Bitte |
| Ausrüstung liegt doppelt über der Puppe | Puppe leer und blass, Slots neu geordnet, Schultern neu |
| Carrying Capacity | entfernt |
| Jeder Gegenstand soll an der Figur zu sehen sein | erledigt |
| Appearance überladen, Köpfe zu breit, Ohren zu klein | aufgeräumt, neu geformt |

## Rückmeldung zu 3.6 (Stand in 3.7)

| Beobachtung | Stand |
|---|---|
| Kamera-Ausblendung mit Punkten, Schnitten und Schwarz | behoben, weich durchsichtig; Boden bleibt zu |
| Hinweise wie „(sheet 30 ft)“ | entfernt, die App rechnet selbst |
| Eigene Oberfläche je Klasse | erledigt für 13 Klassen |
| Inventar als Hauptseite, Export | erledigt |
| Javis AC 15 statt 16 | behoben |
| Bestenliste des Obelisken | Knopf vorhanden |
| Gegner ohne 3D-Modell | jedes Wesen hat ein Modell oder einen passenden Ersatz |
| Uniques langweilig | überarbeitet, Stärke am Tisch prüfen |
| Regeldatenbank | Nachschlagewerk, Bogen und eigene Einträge |
| Erstellung und Level-Up | erste vollständige Fassung; Multiclassing offen |
| Obere Stockwerke | erledigt; Brände bleiben unten, Flieger im Haus nur bis 5 ft |
| Editor in drei Schritten, Farben der Objekte, Drehen, größere Karten | erledigt |
| Zelte, Brunnendach, Stoff | neu gebaut |
| Schnee und Regen auf neuen Böden | erledigt |
| Kampfleiste verdeckt die Karte | steht jetzt darunter |

## Encounter-Test des GM zu APEX 3.1 (Dezember 2026)

| # | Beobachtung | Priorität | Stand (zuletzt 3.7) |
|---|---|---|---|
| 18 | Die Musik ist grässlich | 1 | Ersetzt: acht Stücke auf Laute, Harfe und Flöte, dazu eigene Musikdateien. Geschmack bitte beurteilen |
| 19 | Vieles muss man doppelt klicken, etwa bei Ready mit Fire Bolt | 1 | Umgesetzt: Klicks während der Serverantwort gingen verloren, der neueste wird jetzt nachgeholt |
| 20 | Knopf „mach das gleiche wie beim letzten Mal“ mit Beschreibung | 2 | Umgesetzt: „Again“, auch Taste R |
| 21 | Eigene Knöpfe, Ready nach oben ziehen, Oberfläche anpassen | 2 | Umgesetzt für die Aktionsleiste; der Rest der Oberfläche offen |
| 22 | Über einem Gegner soll direkt ein Angriff angeboten werden, mit Standardangriff und kurzem Menü | 1 | Umgesetzt |
| 23 | Vorteil und Nachteil am Mauszeiger sehen | 1 | Umgesetzt: grünes Plus, rotes Minus, mit Grund |
| 24 | Downtime meldet „zu Hause“, obwohl alle auf der Battlemap sind | 1 | Behoben: Es zählt, wo jemand wirklich steht |
| 25 | Grafik näher an Tiny Glade, weniger kindisch | 2 | Großer Schritt: Pflanzen, Boden, Wasser, Häuser; Rest in AP 4 |
| 26 | Mehr Beispiele für Smart neighbours, mehr Vorlagen, zehnmal mehr Assets | 2 | 72 neue Kartenteile, 77 Naturmodelle, 18 neue Karten; zehnmal so viele Kartenteile sind es noch nicht |
| 27 | Charaktermodelle wirken amorph | 2 | Neu: echte Körper mit Skelett und Bewegungen. Gesichter und Tiere sind noch die alten |

## Nachträge des GM nach 3.0 (Dezember 2026)

3.0 war zu diesem Zeitpunkt noch nicht getestet. Die Punkte stammen aus demselben Playtest wie unten.

| # | Quelle | Beobachtung | Priorität | Stand in 3.1 |
|---|---|---|---|---|
| 15 | GM | Bei Bewegungen der Gegner fehlt teilweise die Animation, sie teleportieren | 1–2 | Umgesetzt: Der Server schickt den gegangenen Weg mit, die Karte spielt ihn ab |
| 16 | GM | Es ist schwer zu sehen, was Gegner getan haben oder gerade tun | 1–2 | Umgesetzt: Züge laufen nacheinander ab, mit Haltung, Symbol und einem Satz über der Karte |
| 17 | GM | „Ready Action“ fehlt | 2 | Umgesetzt für Angriff, Zauber, Bewegung und freien Text |

Ursache von 15: Läuft die Gegner-KI schnell, kamen mehrere Züge in einer Aktualisierung an. Der Browser kannte nur Anfang und Ende. Figuren, die aus dem Nebel kamen oder darin verschwanden, hatten gar keinen Weg.

## Offizieller Playtest zu APEX 2.13 (Dezember 2026)

Tests mit professionellen Testern, zusammengefasst vom GM. Die Tester sind hier anonym.

### Kern der Rückmeldung

> Der Funktionsumfang stimmt. Das Spiel fühlt sich zäh an, und Spieler wissen nicht, was gerade passiert.

| # | Quelle | Beobachtung | Priorität | Stand |
|---|---|---|---|---|
| 1 | GM, alle | Jede Bestätigung kostet 500–1000 ms und ruckelt | 1 | Umgesetzt, Messung unten; auf echten Geräten noch prüfen |
| 2 | GM, alle | Unklar: Was habe ich getan? Ist es bestätigt? Muss ich warten? | 1–2 | Umgesetzt: Statuszeile, Aktionsmeldung, Lade-Anzeige |
| 3 | GM | Undo in allen Editoren ohne Ressourcenverbrauch | 2 | Umgesetzt: Karten, Hideout, Figur, Gegner, Persönlichkeit |
| 4 | GM | Undo im Kampf als Anfrage an den GM | 2 | Umgesetzt |
| 5 | Reviewer 1 (eher positiv) | Speer: beidhändig falscher Würfel, geworfen kommt er von selbst zurück, nicht aufhebbar | 2 | Umgesetzt für alle vielseitigen und Wurfwaffen |
| 6 | Reviewer 1 | Symbole für Nah- und Fernkampf ohne Funktion oder verwirrend | 2 | Umgesetzt: vier Symbole und Reichweite auf jeder Kachel |
| 7 | Reviewer 1 | Weitere Funktionen müssen regelkonform werden | 2 | 3.1: Deckung, Loading, Heavy, Reach, Zweiwaffenkampf, Munition; Rest in AP 2 |
| 8 | Reviewer 1 | Figuren verschwinden beim Verlust der Sichtlinie | 2 | Umgesetzt: graue Figur am letzten bekannten Ort, drei Runden |
| 9 | Reviewer 1 | Suchen und Verstecken ist groß, aber kaum funktional | 2 | Teilweise: Verstecken braucht Deckung, Wirkung wird erklärt; 3.1 nennt vor dem Klick, wer zusieht; Rest in AP 2 |
| 10 | Reviewer 2 (sehr kritisch) | Oberfläche unbenutzbar: unklare Knöpfe, vieles doppelt | 1 | Im Kampf umgesetzt, seit 3.1 auch für den GM; übrige Bereiche in AP 1 |
| 11 | Reviewer 2 | Inventar, Live-Karte und Charakterbogen laufen auseinander | 2 | Teilweise: Waffen, Würfe, Aufheben; 3.1: Munition, Ablegen, Weitergeben; Rest in AP 3 |
| 12 | GM | 2D-Karte hängt hinter der 3D-Karte zurück | 3 | Teilweise, AP 4 |
| 13 | GM | Stil wie Tiny Glade: Nachbarn passen sich an | 3 | 3.1: durchgehende 3D-Mauern; Rest in AP 4 |
| 14 | GM | Zu viele Funktionen, frischer Blick nötig | 2 | Vorschlag in AP 1 |

### Regeln, die daraus folgen

1. **Jede Aktion gibt es genau einmal.** Neue Funktionen bekommen keinen zweiten Knopf.
2. **Jeder Klick zeigt sofort eine Reaktion**, auch wenn der Server noch rechnet.
3. **Eine Aktion ist eine Anfrage.** Nachladen nach einer Aktion ist ein Fehler.
4. **Ein Editor ohne Ressourcenverbrauch hat Undo und Redo.** Zufallswürfe und Crafting nicht.
5. **Vor neuen Funktionen kommt Regeltreue** der vorhandenen.

## Rückmeldung zu 3.2 (Stand in 3.3)

| Beobachtung | Stand |
|---|---|
| Mehr und bessere 3D-Objekte, Türen, Fenster, Dächer, Teppiche | erledigt |
| Fertige Gebäude, Flächen nach Thema füllen | erledigt |
| Szenen-Editor unübersichtlich | erledigt |
| Tiere wirken unecht, Muster wiederholen sich, Gesichter gleich | erledigt |
| Enemy Library zusammenlegen, Zugang aus dem Spiel, Lichtknöpfe | erledigt |
| Gegner reagieren nicht, Geräusche, automatischer Kampfbeginn | erledigt, Werte am Tisch prüfen |
| Klettern, Springen, Sturzrisiko, Baumgrößen | erledigt |
| Umgebung der Karte | erledigt |
| Abgleich mit Wikidot | nur Kreaturen (SRD), Rest offen |

## Rückmeldung zu 3.3 (Stand in 3.4)

| Beobachtung | Stand |
| --- | --- |
| Mind Sliver wirkt nicht | erledigt; das Ruckeln des Servers ließ sich nicht nachstellen |
| Alle Zauber funktionsfähig | Schaden, Rettungswürfe, Heilung, Buffs, Teleport umgesetzt; rein erzählerische Zauber bleiben beim GM |
| Krokodil und Gnoll | erledigt |
| Obelisk (Wächter, sicherer Punkt, Schlüssel, Rückblick, Rangliste, Extraktion, GM-Ansicht, Undo) | erledigt, Stärke der Wächter am Tisch prüfen |
| Schaden beim Zeigen, Spear Master, Use Object, Shove, Jump | erledigt |
| Item-Boni gelten überall, AC aus allen Teilen, Energy Shield | erledigt |
| Inventar als Gitter, Truhe, C und X, Beute feiern | erledigt |
| Journal schreibt selbst | erledigt, ohne KI-Dienst (feste Satzbausteine) |
| Initiative endet von selbst, Cube weg, mehr Uniques, stärkere Gegner | erledigt |

## Rückmeldung zu 3.4 (Stand in 3.5)

| Wunsch | Stand |
| --- | --- |
| Kamera blendet Gelände im Weg aus | erledigt |
| Alte Musik löschen | erledigt; keine mitgelieferte Musik, nur eigene Dateien |
| Höhenstufen mit Oberfläche statt glatter Wand | erledigt, Material folgt den Nachbarfeldern |
| Holzrahmen, Umgebung abgesenkt | erledigt (2D und 3D) |
| Karte wächst, wenn jemand hinausläuft und der GM zustimmt | erledigt; wächst rundum, nicht nur auf einer Seite |
| Inventar: eine Seite, 10 Spalten, große Figur, Truhe, Händler, Salvage, Itembilder | erledigt |
| Weniger Charakter-Tabs | erledigt: fünf statt neun |
| AC nicht zu hoch | erledigt: volles Set 16 / 17 / 18, am Tisch prüfen |
| Mehr Terrain, Objekte, Figuren | 12 Landschaften, 30 Kartenteile, 14 Figuren |

## Rückmeldung zu 3.5 (Stand in 3.6)

| Wunsch | Stand |
| --- | --- |
| Farbschema und Szenen-Einstellungen im Editor fehlen | zurück, Regal „🎭 Scene“ |
| Jede Szene in ein anderes Biom übertragen, mehr Situationen | erledigt: 23 Länder × 31 Situationen |
| D&D-Domänen, Lithoiden | erledigt, siehe Update 3.6 |
| Item-Icons auf Pergament, mehr Vielfalt | erledigt |
| Tiers mit Spannen, mehr Modifikatoren | erledigt, T1 = beste; Zahlen am Tisch prüfen |
| Orbs als Gegenstände, „Store all consumables“ | erledigt |
| Gegner tragen Items, ein Teil zerbricht | erledigt |
| Dinge untersuchen, anzünden, löschen, umwerfen, fällen, Türen | erledigt |
| Treppen steigen | teilweise: Höhenstufen und Klettern ja, Stockwerke übereinander noch nicht |
| Zerstörbares Gelände | erledigt, Feld für Feld |
| Oberfläche farblich an Diablo 3 | erledigt, Geschmack bitte beurteilen |
| Kugelhelm, Mundtücher | ersetzt |
