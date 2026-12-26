# Anforderungen (Peters Wünsche, die weiter gelten)

Status ändert nur Peter. Je Version alle Zeilen mit `gilt` prüfen, mit Standard-Reglern. Angelegt mit 0.1.20 (26.12.2026).

| Nr | Wunsch | gilt ab | Status | Prüfung | 0.1.20 |
|---|---|---|---|---|---|
| A01 | „kein abschmieren in der luft wenn ich pfeil hinauf halte“ (20.10.) | 0.1.4 | gilt | Node: „Eingabe: ↑ über den Absprung gehalten“, „Ganze Runden mit ↑ dauerhaft“, „Riesensprünge: ↑ dauerhaft“ | grün |
| A02 | „kürzere rennen (max 5min)“ (20.10.) | 0.1.4 | gilt | Node: „Rennen über die Standard-Rundenzahl“; `test_waffen.mjs` je Strecke mit Waffen | grün |
| A03 | „abwechslungsreichere strecken“ (20.10.) | P2 | gilt | Node: Strecken-Register, „Zufällig“ nie zweimal dieselbe (5 Strecken); ob sie abwechslungsreich genug sind, entscheidet Peter | grün |
| A04 | „Das mit der Energie ist doof“ | 0.1.18 | gilt | Node: „P3 Standard ohne Energie“; live: keine Energie-Anzeige | grün |
| A05 | Luftbremsen-Knöpfe am Handy weg | 0.1.18 | gilt | live am Handyformat: 0 Brems-Knöpfe | grün |
| A06 | Zeitlupe „in der Luft eher störend“: nur bei der Zieldurchfahrt | 0.1.17 | gilt | live: `ZEIT.slowmo` 0, `ACTION.nurZiel` 1 | grün |
| A07 | Reset-Knopf nicht in der Lenkfläche | 0.1.16 | gilt | live: ↺ oben rechts unter der Pause | grün |
| A08 | Kein Motorsound, Musik deutlich lauter | 0.1.15 | gilt | live: `MISCHUNG` ohne Antrieb, Musik 0,8 | grün |
| A09 | „Zusammenstöße mit anderen Gleitern sind sehr hart“: weicher | 0.1.x | gilt | Node: „Weicher Stoß“ | grün |
| A10 | „Kamera clippt im Looping durch den Boden“ | 0.1.1 | gilt | Node: „Kamera bleibt über der Fahrbahn“ | grün |
| A11 | „Waffen hart: Gleiter explodieren, Respawn nach ~2 s“ (08.10.) | 0.1.20 | gilt | `tests/node/test_waffen.mjs`; live: Wiederkehr nach 1,8 s | grün |
| A12 | Start hält Netzaussetzer aus, sonst Knopf zum Neuladen (26.12., wie Stuntbahn) | 0.1.21 | gilt | `tests/test_start_netz.py` | neu in 0.1.21 |

Bekannt rot, kein Wunsch von Peter: `wueste: KI-Gate` (Wandtreffer 0,41 statt höchstens 0,36 je Gleiter-Minute), schon vor 0.1.20.
