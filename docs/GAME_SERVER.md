# APEX – dauerhaft laufender Spielserver

**Status: in Produktion aktiv seit dem 1. Januar 2027.** Adresse <https://www.4pex.online> (`4pex.online` leitet über Vercel dorthin weiter), Railway-Projekt
`apex-production`. Vercel schreibt nicht mehr (`APEX_RETIRED=1`, dazu die Sperre in der Datenbank). Sicherung von vor der Umstellung: Schema `apex_backup_20270101`.

## Warum

Der ganze Spielstand liegt in einer Zeile (`apex_game_states`, ca. 0,56 MB). Jede Aktion lädt, sperrt und schreibt sie oft mehrfach
über Vercel und Supabase, danach laden alle Clients neu. Im Playtest gab es 156 Datenbank-Timeouts.

## Aufbau

```
Browser ──HTTP /api/apex──▶ HTTP ─▶ Warteschlange je Kampagne ─▶ handleApi() ─▶ LiveRepo (RAM)
        ◀──WebSocket /live── eigene gefilterte Ansicht als Differenz ◀── Änderung ──┘  │ nach 1 s, bei Wichtigem sofort
Takt (Gegnerzüge, Obelisk) ────────▶ dieselbe Warteschlange                            ▼
                                                     apex_server_flush(): EINE Transaktion, nur mit gültigem Fencing-Token
```

| Teil | Datei |
|---|---|
| Repo im RAM (gleiche Schnittstelle wie `SupabaseRepo`) | `src/server/live/liveRepo.ts`, `campaign.ts` |
| Speichern, Wiederholen | `src/server/live/persister.ts` |
| Datenbank: Sperre, Laden, Speichern | `src/server/live/store.ts` |
| Ablauf, Sperre erneuern, Herunterfahren | `src/server/live/gameServer.ts` |
| Warteschlangen | `src/server/live/lanes.ts` |
| Gegnerzüge und Obelisk-Takt | `src/server/live/driver.ts` |
| WebSocket | `src/server/live/hub.ts`, Browser: `src/online/live.ts` |
| HTTP, Website, `/healthz` | `src/server/live/http.ts` |
| Einstellungen und Schutz vor der falschen Datenbank | `src/server/live/env.ts` |
| Start | `server/main.ts` |
| SQL | `supabase/migrations/20270101120000_apex_game_server.sql` |

`handleApi()` und die Spielregeln sind unverändert; Vercel und der Spielserver benutzen denselben Code. Die Website erkennt an einer
Markierung im Seitenkopf, wer sie ausgeliefert hat. Nur dann benutzt sie `/live` und überlässt den Takt dem Server.

### Was wo geschrieben wird

- **RAM zuerst, Datenbank im Hintergrund:** Spielstand, Charakterbögen, Positionen, Bewegungsbudgets, Erkundung, Sicht, Szenen,
  Zuordnungen, Reisen, Anfrage-IDs, Protokoll, Archive, Backups.
- **Sofort in die Datenbank:** Profile, Passwörter, Sitzungen, Tagebuch, Bilder, Meldungen, eigene Regeln, Sanctuary. Im Kampf wartet darauf niemand.
- **Zwei Warteschlangen je Kampagne:** eine für alles, was das Spiel ändert, eine für Tagebuch, Bilder und Meldungen. In beiden läuft
  immer nur eine Aktion; ein langsamer Bild-Upload hält so keinen Kampf auf.

### Takt

Gleicher Rhythmus wie vorher im Browser. Gegner handeln nur, solange jemand aus der Kampagne verbunden ist, ein Obelisk-Lauf nur,
solange einer seiner Helden verbunden ist. Sonst pausiert er, auch wenn der Server weiterläuft.
Zwei Hänger, die es schon vorher gab und die bisher der GM von Hand lösen musste, löst der Takt jetzt mit denselben GM-Aktionen: eine offene
Reaktion eines gefallenen Gegners wird abgelehnt, und ein Spielerblock, in dem alle fertig sind, geht weiter (ein neuer Gegner kann ihn mittendrin teilen).
Das nächtliche Schlafen (`nightCheck`) stößt weiterhin der Browser an; das war nicht Teil des Auftrags.

## SQL-Funktionen, die `apex_game_states` direkt ändern

| Funktion / Trigger | Zweck | Auf dem Spielserver |
|---|---|---|
| `apex_save_state` | Spielstand speichern | `saveState` |
| `apex_write_scene_motion`, `_v2`, `_v3` | Bewegung | `sceneMotion.write` / `localWrite` |
| `apex_advance_scene_interval` | Zeit (Runde, Stunde) | `sceneMotion.advance` |
| `apex_assign_scene` | Szenenwechsel | `sceneRuntime.transition` |
| `apex_world_travel_action` | Reise | `sceneTravel.action` |
| `apex_world_transition` | Weltwechsel mit Archiv | `worldTransition` |
| `apex_update_scene`, Trigger `apex_notify_scene_publication` | Szene ändern, veröffentlichen | `sceneCatalog.update` |
| direktes `update`/`upsert` | Import, Wiederherstellung | `replaceState` |

Der Spielserver ruft keine davon auf. Zusätzlich lehnt die Datenbank im Modus `server` **jeden** Schreibzugriff ohne gültiges Token ab
(Trigger `apex_writer_guard` auf allen APEX-Tabellen), egal über welche Funktion oder welches alte Deployment er kommt. Ausgenommen
sind nur die Schema-Version, der Asset-Katalog und die GM-Setup-Codes aus dem SQL-Editor.

## Datensicherheit

- **Ein Paket, eine Transaktion.** Spielstand, Positionen, Bögen und Anfrage-IDs werden gemeinsam gespeichert oder gar nicht, und immer
  nur zwischen zwei Aktionen, nie mitten in einer.
- **Wann:** eine Sekunde nach der ersten Änderung. Sofort bei Kampfende, Ende oder Sieg im Obelisk, jeder Änderung an Inventar, Truhe oder
  Währung (Beute, Handel, Geschenke), Level-up, Weltwechsel, Import und bei SIGTERM. Die Antwort an den Spieler wartet nicht darauf.
- **Harter Absturz:** Es fehlt höchstens, was noch nicht gespeichert war (etwa die letzte Sekunde; wenn die Datenbank gerade hängt, entsprechend mehr).
  Der geladene Stand passt in sich zusammen. Eine verlorene Aktion ist als „nicht gespeichert“ erkennbar und darf wiederholt werden.
- **Verlorene Antwort der Datenbank:** Dasselbe Paket wird mit derselben Nummer noch einmal geschickt und zählt nur einmal.
- **Speichern schlägt fehl:** Der Server versucht es nach 0,5 bis 5 s immer wieder, das Spiel geht weiter. Der GM sieht einen roten Hinweis
  mit Uhrzeit, `/healthz` zeigt `saving: failing`. Ein Neustart in dieser Zeit würde die ungespeicherten Änderungen kosten.
- **Genau ein Schreiber:** Sperre in der Datenbank (15 s gültig, alle 5 s erneuert) mit aufsteigendem Token. Beim Deployment wartet die neue
  Instanz, bis die alte gespeichert und die Sperre zurückgegeben hat. Wer die Sperre verliert, beendet sich.

## Tests

| Was | Wie |
|---|---|
| Alle Tests | `npm test` |
| Neustart, Absturz, doppelte und gleichzeitige Anfragen, Sperre, Fehler beim Speichern | `tests/gameServer.test.ts` |
| WebSocket, Reconnect, Abmelden, Takt | `tests/gameServerLive.test.ts` |
| Sperre, Fencing, Speichern in echtem PostgreSQL | `supabase/tests/game_server_check.sql` (in `npm run verify:db`) |
| Lasttest | `npm run build:server && npm run load -- --minutes 30` |
| Absturz unter Last (`kill -9`) | `npm run load -- --minutes 2 --crash` |
| Browser | `npm run build && npm run build:server && npm run load -- --serve`, dann `node dev/e2e-game-server.cjs` |

Lasttest: GM und 8 Spieler, zwei Obelisk-Läufe nebeneinander, dazu ein Kampf mit 6 Helden. Echtes PostgreSQL, PostgREST und der gebaute
Server als eigener Prozess; die Leitung zur Datenbank ist auf 25 ms verzögert, 1 % der Anfragen hängen 1,5 s.

Ergebnis vom 1. Januar 2027, 30 Minuten, auf einem Rechner mit 4 Kernen (Datenbank und Testgeräte liefen auf demselben Rechner):

| | |
|---|---|
| Angenommene Aktionen | 8449 (von 10635 gesendeten; was die Regeln ablehnen, zählt nicht in die Zeiten) |
| Timeouts, Serverfehler, Verbindungsabbrüche | 0 |
| Antwortzeit | 50 % unter 56 ms, **95 % unter 147 ms**, 99 % unter 211 ms |
| Änderung bei einem anderen Spieler sichtbar | 50 % unter 92 ms, 95 % unter 257 ms |
| Obelisk-Läufe / Zugwechsel im Hauptkampf | 58 / 792, kein Stillstand |
| Speichern | 1628 Pakete, 0 Fehler; älteste Änderung 2,7 s (bei einem der künstlichen 1,5-s-Hänger) |
| Prozessor / Speicher | 57 % eines Kerns / höchstens 375 MB |

Derselbe Test auf Railway (Staging, 30 Minuten, künstliche Testwelt): 6996 angenommene Aktionen, 0 Fehler, Rechenzeit auf dem Server 50 % unter 65 ms,
**95 % unter 166 ms**, 99 % unter 274 ms; dazu kommt der Weg durchs Internet. Der echte Spielstand ist größer als die Testwelt, deshalb zählt am Ende ein Probeabend.

## Staging auf Railway

Projekt `apex-staging`, Dienst `game-server`, Region EU West (Amsterdam, `europe-west4-drams3a`), eine Instanz, Healthcheck `/healthz`,
40 s Zeit zum Speichern beim Herunterfahren, kein Einschlafen. Railways `railway.json` ist abgekündigt, deshalb steht die Einstellung im Dienst selbst.

| Einstellung | Wert |
|---|---|
| Build | `npm run build && npm run build:server` |
| Start | `node dist-server/main.js` |
| `APEX_ENV` | `staging` |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | vom **Staging**-Projekt, trägt der Besitzer selbst ein |

**Schutz vor der Produktionsdatenbank:** Mit `APEX_ENV=staging` startet der Server nicht, wenn Adresse oder Schlüssel zum Produktionsprojekt
gehören. Auf Railway liegt nie ein Produktionsschlüssel.

Einrichten (einmalig):

1. In Supabase ein zweites Projekt anlegen, z. B. `APEX STAGING`, Region *West EU (Ireland)*.
2. `node scripts/staging-sql.mjs > staging.sql` erzeugen, Inhalt im SQL-Editor des **Staging**-Projekts ausführen. In einem Projekt,
   das APEX schon enthält, bricht das Skript ab, ohne etwas zu ändern.
3. Spielstand kopieren, während niemand spielt: `STAGING_URL=https://….supabase.co node scripts/copy-to-staging.mjs --with-passwords`.
   Das Skript fragt beide Schlüssel verdeckt ab und liest aus der Produktion nur (ausschließlich GET). Ohne `--with-passwords` werden keine
   Passwort-Hashes kopiert; dann im SQL-Editor mit `select apex_private.create_gm_setup_code();` einen GM-Code erzeugen.
   Bilder werden nicht kopiert und fehlen auf Staging.
4. Im SQL-Editor des Staging-Projekts: `select apex_private.set_writer('server');`
5. In Railway → `apex-staging` → `game-server` → *Variables*: `SUPABASE_URL` und `SUPABASE_SECRET_KEY` des Staging-Projekts eintragen.

Neu kopieren: im Staging-Projekt `select apex_private.set_writer('vercel', true);` (der Server wartet dann von selbst), Schritt 3 und 4 wiederholen.
Staging nutzt das Supabase-Projekt `nkldrlhezswernbpmkij`, Adresse <https://game-server-staging-c25c423f.up.railway.app>.

## Umschaltung der Produktion

Freigegeben vom Besitzer am 1. Januar 2027. Die Migration liegt in `supabase/migrations` und wird beim Merge nach `main` angewendet. Sie ändert am
laufenden Spiel nichts: Vercel bleibt der Schreiber, bis umgeschaltet wird. Sicherung vor der Umstellung: Schema `apex_backup_20270101` in der Produktionsdatenbank.

Vorbereitung:

1. Merge nach `main`.
2. Produktionsdienst in Railway anlegen wie Staging, mit `APEX_ENV=production`, Branch `main` und den Produktionsschlüsseln. Er meldet
   `role: waiting` und antwortet auf Spielanfragen mit 503, bis umgeschaltet wird.
3. `4pex.online` bei diesem Dienst als eigene Domain eintragen, die TTL des DNS-Eintrags vorher auf 60 s senken.

Umschalten (ohne laufendes Spiel, wenige Minuten):

1. GM: Backup anlegen (*Players & Access → Backups*).
2. SQL-Editor: `select apex_private.set_writer('server');` – ab diesem Moment lehnt die Datenbank jeden Schreibzugriff von Vercel ab.
3. `https://<railway-adresse>/healthz` zeigt nach wenigen Sekunden `role: active`.
4. In Vercel `APEX_RETIRED=1` setzen und neu deployen. Das sorgt nur für eine verständliche Meldung; die Sperre aus Schritt 2 gilt auch ohne sie.
5. DNS von `4pex.online` auf Railway stellen. Sitzungen bleiben gültig (gleiche Domain, gleiche Datenbank).
6. Prüfen: Anmelden, Bewegung, Kampf, Obelisk, `/healthz`.

Solange der Modus `server` ist, kommen auch Änderungen von Hand im SQL-Editor und Datenänderungen in Migrationen nicht durch. Das ist Absicht,
denn der Server würde sie nicht bemerken. Dafür den Server stoppen und kurz auf `vercel` stellen. Neue APEX-Tabellen nimmt
`select apex_private.install_writer_guard();` in den Schutz auf.

## Rückweg zu Vercel

1. Dienst in Railway stoppen. Er speichert alles und gibt die Sperre zurück; in den Logs steht `stopped, everything saved`.
2. SQL-Editor: `select apex_private.set_writer('vercel');`. Läuft noch ein Server, wird das abgelehnt. Nur wenn er endgültig verloren ist:
   `select apex_private.set_writer('vercel', true);`
3. In Vercel `APEX_RETIRED` entfernen und neu deployen, bei Namecheap den CNAME `www` auf `eb42f3a0dacf31b4.vercel-dns-017.com` zurückstellen.

Beide Wege benutzen dieselben Tabellen im selben Format. Es wird nichts umgewandelt und der Spielstand läuft nahtlos weiter.

## Neue Versionen ausliefern

Railway baut bei einem Push bisher nicht von selbst: In `apex-production` → `game-server` den neuesten Stand von `main` deployen. Solange das nicht
passiert ist, schlägt `verify-production` nach einem Merge fehl, weil `www.4pex.online` noch den alten Commit meldet.

## Grenzen

- Eine Instanz, ein Prozessorkern: Bei einem Deployment hängen Anfragen einige Sekunden, nach einem harten Absturz bis etwa 15 s.
- Scene-Aktionen ohne Anfrage-ID (z. B. Angriffe) sind wie bisher über Zugnummer und Aktionsökonomie geschützt, nicht über eine ID.
- Die Prüfung nach jedem Push (`verify-production`) fragt `APEX_URL`. Nach der Umschaltung beantwortet sie der Spielserver.
