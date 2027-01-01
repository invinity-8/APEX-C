# APEX – dauerhaft laufender Spielserver

Status: **Plan**. Nichts davon ist in Produktion aktiv.

## Ausgangslage

- Der ganze Spielstand liegt in einer Zeile (`apex_game_states`, ca. 0,56 MB). Eine Aktion lädt, sperrt und schreibt sie oft
  mehrfach, danach laden alle Clients neu.
- Spielregeln und API (`handleApi(req, repo)`) hängen nur an der Schnittstelle `Repo`. Dort wird angesetzt, nicht in den Regeln.

## Aufbau

```
Browser ──HTTP /api/apex──▶ HTTP-Schicht ─▶ Warteschlange je Kampagne ─▶ handleApi() ─▶ LiveRepo (RAM)
        ◀──WebSocket /live── gefilterte Ansicht als Differenz ◀──────────── Änderungsmeldung ─┘   │ alle ≤ 2 s / sofort
Takt (Gegnerzüge, Obelisk) ────────────────▶ dieselbe Warteschlange                               ▼
                                                                     apex_server_flush(): EINE Transaktion, nur mit Fencing-Token
```

| Teil | Datei |
|---|---|
| Repo im RAM, Änderungen sammeln | `src/server/live/liveRepo.ts` |
| Speichern, Wiederholen, Sperre | `src/server/live/persister.ts`, `src/server/live/lease.ts` |
| Datenbankzugriff (RPC) | `src/server/live/store.ts` |
| Warteschlange, Takt, WebSocket, HTTP | `src/server/live/{lanes,driver,hub,http}.ts` |
| Start | `server/main.ts` |
| SQL (Sperre, Fencing, Sammelspeichern) | `supabase/pending/20270101120000_apex_game_server.sql` |

## SQL-Funktionen, die `apex_game_states` direkt ändern

| Funktion / Trigger | Zweck | Auf dem Spielserver |
|---|---|---|
| `apex_save_state` | Spielstand speichern | ersetzt durch `LiveRepo.saveState` |
| `apex_write_scene_motion`, `_v2`, `_v3` | Bewegung (Position, Budget, Erkundung, Sicht) | `LiveRepo.sceneMotion` |
| `apex_advance_scene_interval` | Zeit (Runde/Stunde) | `LiveRepo.sceneMotion.advance` |
| `apex_assign_scene` | Szenenwechsel | `LiveRepo.sceneRuntime.transition` |
| `apex_world_travel_action` | Reise | `LiveRepo.sceneTravel.action` |
| `apex_world_transition` | Weltwechsel mit Archiv | `LiveRepo.worldTransition` |
| `apex_update_scene` + Trigger `apex_notify_scene_publication` | Szene veröffentlichen | `LiveRepo.sceneCatalog` |
| direkte `update`/`upsert` (`replaceState`, Rückfallweg von `saveState`) | Import, Wiederherstellung | `LiveRepo.replaceState` |

Keine dieser Funktionen wird vom Spielserver aufgerufen. Zusätzlich weist die Datenbank jeden Schreibzugriff ohne gültiges
Fencing-Token ab (Trigger auf allen APEX-Tabellen), egal über welche Funktion er kommt.

## Schritte

1. SQL: Sperre, Fencing, Laden, Sammelspeichern; Prüfung gegen echtes PostgreSQL.
2. `LiveRepo` + Speichern; Tests gegen ein nachgebautes Ziel.
3. Warteschlange, HTTP, statische Dateien, Healthcheck, SIGTERM.
4. WebSocket und Client-Anbindung; Takt auf dem Server.
5. Tests (Neustart, Absturz, Reconnect, doppelte und gleichzeitige Anfragen), Lasttest.
6. Railway-Staging, Beschreibung von Umschaltung und Rückweg.
