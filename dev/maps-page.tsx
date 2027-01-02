/** Browser side of dev/maps.cjs: the 3D map alone with a generated layout – no server, no login. */
import { createRoot } from 'react-dom/client';
import type { SceneMap } from '../src/campaign/maps';
import { isBed, isSeat } from '../src/game/sleep';
import { DEFAULT_LOOK } from '../src/game/figure';
import HexScene3D from '../src/components/map/HexScene3D';
import { decodeTiles, generateBattleScene, hexCentre, hexSceneMap, type HexPreset } from '../src/campaign/hexScene';
import { emptyMap } from '../src/campaign/maps';
import { newHexScene } from '../src/campaign/hexScene';
import { newGroupHome, type Variant } from '../src/campaign/groupHome';
import { furnish, withHomeGate } from '../src/campaign/homeStyle';
import { placeStructure, structure } from '../src/campaign/structures';
import { buildSituation } from '../src/campaign/situations';
import { rebiome } from '../src/campaign/biomes';
import { paintHexes } from '../src/campaign/hexScene';
import { ORIGIN, distance, hexKey, hexesInRange } from '../src/game/hex';
const hexInside = (h: { q: number; r: number }, r: number) => distance(h, ORIGIN) <= r, cubeRound = (q: number, r: number) => { const s = -q - r; let a = Math.round(q), b = Math.round(r); const c = Math.round(s), da = Math.abs(a - q), db = Math.abs(b - r), dc = Math.abs(c - s); if (da > db && da > dc) a = -b - c; else if (db > dc) b = -a - c; return { q: a, r: b }; };
import { craftOf } from '../src/campaign/crafts';
import { cutAt, heightsOfHouses } from '../src/campaign/storeys';
import '../src/index.css';

export function show(preset: string, radius: number, seed: number, quality: string, looks: string[]) {
  localStorage.setItem('apex.3d.quality', quality);
  document.body.innerHTML = '<div id="stage" style="width:900px;height:600px"></div>';
  // “house:tavern” – one building of the structure library on a meadow; “+roof” keeps its roof on
  const wx = preset.split('%')[1] ?? ''; preset = preset.split('%')[0]; // “village%snow”, “village%rain”
  const foggy = preset.endsWith('~fog'); if (foggy) preset = preset.slice(0, -4); // “forest~fog”: what a player sees who knows only the middle
  const [kind, id] = preset.split(':'), [name, roof] = (id ?? '').split('+'); localStorage.setItem('apex.3d.roofs', roof ? 'on' : kind === 'house' ? 'off' : 'auto');
  // “leycircle@hell” – a situation in a land; “forest>air” – a layout moved to another land
  const [sit, land] = preset.split('@'), [lay, to] = preset.split('>');
  let data = preset.includes('#') ? generateBattleScene('forest', 6, 1) : land ? buildSituation(sit, land, radius, seed)!.hex : to ? rebiome(generateBattleScene(lay as HexPreset, radius, seed), to, seed) : generateBattleScene((kind === 'house' ? 'meadow' : preset) as HexPreset, radius, seed);
  if (kind === 'house') { data = paintHexes({ ...data, heights: undefined, fine: undefined }, hexesInRange(ORIGIN, radius).map(hexKey), 'grass'); data = placeStructure(data, structure(name)!, '0,0', 0, seed).hex; }
  // “group#fighter-forest,druid-swamp” is written with “+”: group#forest-water – the shared hideout in this land and variant; “home#druid-forest” – one's own
  const home = /^(group|home)#(.*)$/.exec(preset); let ready: ReturnType<typeof hexSceneMap> | null = null;
  if (home) { const who = home[2].split('+').map((x) => x.split('-')), own = (l: string) => newHexScene(emptyMap('battle'), l as HexPreset, 8, seed, 'battle'); if (home[1] === 'home') { const m = own(who[0][1]); ready = withHomeGate(furnish(m, who[0][0], ORIGIN, 3, 6, 6, 7, 'c')); } else { ready = newGroupHome(who[0][0], seed, (who[0][1] as Variant) || 'open', ['Hannah', 'Jean', 'Jannik']); } data = ready.hex!; }
  // “tiles#tent+stall+yurt” – things side by side on a lawn, to compare styles; “trader#smith” – a merchant who sits there already
  const row = /^(tiles|trader)#(.*)$/.exec(preset), things = row?.[1] === 'tiles' ? row[2].split('+') : []; if (row) { data = paintHexes({ ...data, heights: undefined, fine: undefined, turns: undefined }, hexesInRange(ORIGIN, radius).map(hexKey), 'grass'); things.forEach((t, i) => { const w = Math.ceil(Math.sqrt(things.length * 1.6)), r = Math.floor(i / w) * 2 - Math.floor((things.length - 1) / w), q = (i % w) * 2 - w + 1 - Math.floor(r / 2); data = paintHexes(data, [hexKey({ q, r })], t); }); }
  // “bridges#2” – a river with crossings of this width: straight, slanting, steep
  const br = /^bridges#(\d)$/.exec(preset); if (br) { const wide = Number(br[1]), all = hexesInRange(ORIGIN, radius), x = (h: { q: number; r: number }) => h.q + h.r / 2, inRiver = all.filter((h) => Math.abs(x(h)) < 2.6).map(hexKey); data = paintHexes({ ...data, heights: undefined, fine: undefined, turns: undefined }, all.map(hexKey), 'grass'); data = paintHexes(data, inRiver, 'deep');
    for (const [a, b] of [[[-3, -9], [6, -9]], [[-7, 2], [6, -5]], [[-9, 6], [2, 6]], [[-7, 7], [-2, 10]]] as const) { const from = { q: a[0], r: a[1] }, to = { q: b[0], r: b[1] }, d = distance(from, to), line = Array.from({ length: d + 1 }, (_, i) => cubeRound(from.q + ((to.q - from.q) * i) / d + 1e-6, from.r + ((to.r - from.r) * i) / d + 2e-6)).flatMap((h) => Array.from({ length: wide }, (_, n) => ({ q: h.q, r: h.r + n }))).filter((h) => hexInside(h, radius)).map(hexKey); data = paintHexes(data, line.filter((k) => inRiver.includes(k)), 'bridge'); data = paintHexes(data, line.filter((k) => !inRiver.includes(k)), 'dirt'); } }
  const full = ready ?? hexSceneMap(emptyMap('battle'), data), tall = heightsOfHouses(data), craft = craftOf(land ?? to), map = { ...cutAt(full, 0), ...(craft ? { craft } : {}) }; if (tall) map.hex = { ...map.hex!, tall };
  const tokens = looks.map((l, i) => ({ tokenId: `t${i}`, ...hexCentre(map, { q: i * 2 - looks.length + 1, r: 1 }), name: l, color: '#8bb5dc', enemy: { icon: '?', ally: i % 2 === 0, condition: 'healthy', look: undefined, breed: l } }));
  createRoot(document.getElementById('stage')!).render(<HexScene3D traders={row?.[1] === 'trader' ? row[2].split('+').map((kind, i, l) => ({ spot: { q: i * 5 - Math.floor((l.length - 1) * 2.5), r: 0 }, kind, id: kind, since: Date.now() - 600000 })) as never : undefined} map={map} label={preset} tokens={(resting(things, map) ?? tokens) as never} gm={!foggy} fog={foggy ? hexesInRange(ORIGIN, radius).map((h) => { const d = (Math.abs(h.q) + Math.abs(h.r) + Math.abs(h.q + h.r)) / 2; return d <= 5 ? 'v' : d <= 7 && h.q > -2 ? 'e' : '.'; }).join('') : undefined} phase="day" lie={undefined} boss={/boss/.test(wx) ? { tokenId: 't1', colour: '#ff7a2a', share: 0.3 } : undefined} env={{ hour: /night/.test(wx) ? 22 : 10, mist: /mist/.test(wx) ? 0.9 : 0, ...(wx === 'snow' ? { snow: 1, season: 'winter' } : wx === 'rain' ? { weather: { sky: 'overcast', rain: true, fog: false, snow: false } } : {}) } as never} />);
}
/** APEX 4.9 – “tiles#…” with beds and seats: somebody lies or sits on each. */
function resting(things: string[], map: SceneMap) { const out: object[] = []; if (!things.length || !map.hex) return null; for (const [k, t] of decodeTiles(map.hex)) { const posture = isBed(t.id) ? 'bed' : isSeat(t.id) ? 'seat' : null; if (!posture) continue; const [q, r] = k.split(',').map(Number); out.push({ tokenId: `r${out.length}`, ...hexCentre(map, { q, r }), name: t.id, color: '#8bb5dc', posture, look: { ...DEFAULT_LOOK, sex: out.length % 2 ? 'female' : 'male' } }); } return out.length ? out : null; }
