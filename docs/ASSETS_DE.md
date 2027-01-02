# Modelle, Klänge, Stimmen: Herkunft und Lizenzen (Stand 4.11)

## Dienste

| Dienst | Stand | Wofür |
|---|---|---|
| ElevenLabs | läuft (Starter) | Musik, Geräusche, Stimmen |
| Blender 5.3 | läuft als Python-Modul (`bpy`) in der Cloud | Modelle verkleinern, umfärben, selbst bauen. Das Blender auf dem eigenen PC ist von dort nicht erreichbar |
| Sketchfab | Suche und Download laufen | CC0-Modelle |
| Poly Haven | Suche und Download laufen | CC0-Texturen |
| Poly Pizza | nur die Suche läuft | den Download sperrt eine Bot-Abfrage der Seite; sie wird nicht umgangen |
| Suno | Kontingent verbraucht | sieben Stücke aus 4.10 |

Zugangsdaten liegen nur in der Umgebung, nie im Repository.

## Modelle

| Stück | Quelle | Lizenz | Dreiecke vorher → im Spiel |
|---|---|---|---|
| Steinlöwe | Sketchfab, nebulousflynn, „Lion Statue - optimized“ (62662d27c94d4994b2479b8de3a66ca7) | CC0 | 28.488 → 2.600 |
| Dunkler Altar | Sketchfab, noobozkurt, „Cursed Altar“ (7c28d4906f634c24b927e999ea30af0d) | CC0 | 29.893 → 3.200 |
| Obelisk | eigenes Modell, Steinfarbe aus Poly Haven „Rock Face“ | eigen / CC0 | 1.384 |
| alles andere | `public/models/CREDITS.txt` | CC0 | |

Verworfen, weil sie klein gerechnet unsauber aussahen: Ritterstatue, offene Truhe, Gargoyle. Die bisherigen Modelle bleiben dort.

Ablauf: Datei herunterladen, `dev/build-relics.py` verkleinert sie, macht aus der Textur Eckfarben und hängt sie an `public/models/props.bin` an (105 KB mehr). Das Rezept steht in `src/components/map/props411.ts`. Nach `dev/build-props.mjs` erneut ausführen. Regeln: am liebsten CC0, CC-BY nur mit Nennung, nichts mit „NC“ oder unklarer Lizenz, keine geschützten Figuren.

## Klänge und Stimmen

| Was | Datei | Quelle |
|---|---|---|
| Schritte (Gras, Laub, Erde, Stein, Holz, Schnee, Sand, Wasser, Schlamm, Kies), Hieb, Bogen, Feuer, Heilung, Trank, Truhe, Obelisk | `public/audio/eleven/takes.mp3`, Tabelle in `src/audio/takes.ts` | ElevenLabs |
| Login-Musik „A Light in the Window“ | `public/audio/music/welcome.mp3` | ElevenLabs Music |
| sieben weitere Stücke | `public/audio/music/` | Suno, **nur nicht-kommerziell** |
| übrige Geräusche | `public/audio/kenney/` | Kenney, CC0 |

| Wächter | Stimme aus der ElevenLabs-Bibliothek |
|---|---|
| Lich | Archivist Arkadi |
| Drache | Draconius |
| Schmiedemeister | Bloodgrin |
| Knochenwärter | Grav |
| Hexenkönigin | Kayla |
| Torwolf, Spinnenmutter, Eiserner König | keine Worte, nur Laute |

Alle Dateien sind vorproduziert; im Spiel wird nichts erzeugt und es entstehen keine laufenden Kosten. Keine Stimme ahmt eine echte Person nach.

## Kosten für Dialoge

Gemessen: Sprache etwa 1–2 Credits je Zeichen, Geräusche etwa 3,3 je Sekunde, Musik 2.400 für 160 Sekunden. Eine Händlerzeile mit 80 Zeichen kostet also 80–160 Credits. Zehn Figuren mit je zwanzig Zeilen (16.000 Zeichen) lägen bei 16.000–32.000 Credits und passen knapp in einen Monat Starter (40.000).
