/** Browser side of dev/gallery.cjs: renders assets of the 3D map on one contact sheet. */
import * as THREE from 'three';
import { TILESETS, tileDef } from '../src/campaign/hexScene';
import { tileProp } from '../src/components/map/world3d';
import { hasRecipe, kitProp } from '../src/components/map/props33';
import { loadProps, mergeKit } from '../src/components/map/kitProps';
import { BACKED33 } from '../src/campaign/tiles33';
import { buildLowPoly } from '../src/components/map/lowpoly';
import { FIGURE_PRESETS, lookFromPreset } from '../src/game/figure';

export async function sheet(what: string, ids: string[], columns = 0): Promise<string> {
  // “~120” in the list: seen from another side (degrees)
  const turn = Number(ids.find((x) => x.startsWith('~'))?.slice(1) ?? 0); ids = ids.filter((x) => !x.startsWith('~'));
  const items: Array<{ name: string; obj: THREE.Object3D | null }> = [];
  const anim = { crowns: [], flames: [] } as never;
  if (what === 'nature') {
    const N = await import('../src/components/map/nature3d');
    await new Promise<void>((ok) => { N.loadNature(ok); });
    for (const n of N.natureNames().filter((x) => !ids.length || ids.some((i) => x.includes(i)))) {
      const pl = new N.Planter(), m = N.natureModel(n)!; pl.add(n, 0, 0, 0, 0.4, 2 / Math.max(0.6, m.height), new THREE.Color(/Pine|Thick/.test(n) ? '#3f7a3c' : /Birch/.test(n) ? '#c7a23a' : /Cherry/.test(n) ? '#f2a9c0' : '#6fa03c'));
      const g = new THREE.Group(); for (const x of pl.build({ time: { value: 0 }, rock: 'moss', leaves: 1, sway: false, shadow: true, own: (q) => q })) g.add(x); g.userData.h = 2; items.push({ name: `${n} ${m.height.toFixed(1)}`, obj: g });
    }
  } else if (what === 'outfits') {
    // the same person in other gear: “outfits <out> name+name,name …” (bases by name, * = splendid)
    const R = await import('../src/components/map/figureRig'), F = await import('../src/game/figure'), G = await import('../src/game/gearLook'), E = await import('../src/game/equipment'), I = await import('../src/game/items/bases'); await new Promise<void>((ok) => { R.loadRig(ok); });
    const act = ids.find((x) => x.startsWith('@'))?.slice(1); ids = ids.filter((x) => !x.startsWith('@'));
    for (const id of ids) { const worn = id.split('+').map((n) => { const fine = n.startsWith('*'), b = I.BASE_ITEMS.find((x) => x.name.toLowerCase() === n.replace('*', '').toLowerCase()); if (!b?.equip) { console.log('no', n); return null as never; } const slot = E.EQUIP_SLOTS.find((q) => E.slotAccepts(q, b.equip))!; return { slot, active: true, item: { name: b.name, baseId: b.id, equip: b.equip, rarity: fine ? 'rare' : 'normal' } }; }).filter(Boolean);
      const f = buildLowPoly(G.gearLook({ ...F.DEFAULT_LOOK }, worn as never)); if (act && f.mover) { const [mv, sec] = act.split(':'); f.mover.play(mv, { hold: true }); for (let i = 0; i < 20; i++) f.mover.update(Number(sec) / 20); } items.push({ name: id.slice(0, 40), obj: f.group }); }
  } else if (what === 'goodies') {
    const M = await import('../src/components/map/goodies3d'), R = await import('../src/components/map/figureRig'), B = await import('../src/components/map/beastRig'), Gd = await import('../src/campaign/goodies'); await new Promise<void>((ok) => { R.loadRig(ok); }); await new Promise<void>((ok) => { B.loadBeasts(ok); });
    for (const g of Gd.GOODIES.filter((x) => (ids.length ? ids.includes(x.id) : !!x.family))) for (const open of [false, true]) items.push({ name: `${g.id}${open ? ' open' : ''}`, obj: M.goodieModel(g.id, 5, open, false) });
  } else if (what === 'traders') {
    const T = await import('../src/components/map/trader3d'), P = (x: number, z: number) => new THREE.Vector3(x, 0, z);
    for (const n of Object.keys(T.TRADER_LOOKS).filter((x) => !ids.length || ids.includes(x) || ids.includes(`${x}!`))) { const L = T.TRADER_LOOKS[n]; if (ids.includes(`${n}!`)) { items.push({ name: n, obj: T.merchant(L).root }); items.push({ name: L.beast, obj: T.packBeast(L.beast, ...L.coats[0], L.rugs[0]).root }); } else items.push({ name: n, obj: T.buildTrader([P(0, -9), P(0, 0)], Infinity, performance.now(), P(0, 6), n).group }); }
  } else if (what === 'backs') {
    // what is carried on the back, seen from behind: “backs <out> backpack,basket …”
    const R = await import('../src/components/map/figureRig'), F = await import('../src/game/figure'); await new Promise<void>((ok) => { R.loadRig(ok); });
    for (const id of ids.length ? ids : F.FIGURE_PARTS.back.filter((x) => x !== 'none')) { const f = buildLowPoly({ ...F.DEFAULT_LOOK, torso: id === 'framepack' ? 'plate' : 'tunic', main: 'none', back: id as never }), g = new THREE.Group(); f.group.rotation.y = Math.PI - 0.75; g.add(f.group); items.push({ name: F.partLabel(id), obj: g }); }
  } else if (what === 'shields') {
    const G = await import('../src/components/map/gear3d'), K = await import('../src/components/map/kit3d'), c = ['#7a2a26', '#2d4f8f', '#2f6b3a', '#5a2a6e', '#8a6a2a', '#e6dcc4'], t = ['#d8b25a', '#e6dcc4', '#b87333', '#c9a24a', '#8e2f2f', '#2d4f8f'];
    const M = (x: string, surface: 'metal' | 'leather' | 'cloth' | 'wood', glow = 0) => K.skin(x, { surface, ...(surface === 'metal' ? { metal: 0.75, rough: 0.4 } : {}), ...(glow ? { glow } : {}) });
    for (const id of ids) for (let i = 0; i < 6; i++) { const o = G.offModel(id as never, { cut: i, fine: i % 3, metal: M('#aab0b8', 'metal'), metalD: M('#6c7078', 'metal'), leather: M('#6b4a2b', 'leather'), leatherD: M('#4a3220', 'leather'), prim: M(c[i], 'leather'), sec: M(t[i], 'cloth'), gold: M('#c9a24a', 'metal'), wood: M('#7a5636', 'wood'), glow: M('#ffb347', 'metal', 1.4), flame: M('#ffb347', 'metal'), bone: M('#e0d6bc', 'leather'), dark: M('#222222', 'metal') } as never)!, g = new THREE.Group(); o.position.y = 1; g.add(o); g.userData.h = 1.1; g.userData.close = true; items.push({ name: `${id} ${i}`, obj: g }); }
  } else if (what === 'heads') {
    // faces close up: “heads <out> villager,noble 8” – eight faces per figure
    const R = await import('../src/components/map/figureRig'), F = await import('../src/game/figure'); await new Promise<void>((ok) => { R.loadRig(ok); });
    const mouths = ids.filter((x) => x.startsWith('m:')).map((x) => x.slice(2)); ids = ids.filter((x) => !x.startsWith('m:'));
    for (const id of ids.length ? ids : ['villager']) for (let i = 0; i < (columns || 8); i++) { const p = FIGURE_PRESETS.find((x) => x.id === id)!, look = { ...lookFromPreset(p, i * 31 + 5), faceNo: i * 7 + 1, hat: 'none' as const, ...((id2) => (id2 ? { mouth: id2 as never } : {}))(mouths[i % mouths.length]) }; void F; const f = buildLowPoly(look), g = new THREE.Group(); g.add(f.group); f.group.updateMatrixWorld(true); const h = new THREE.Vector3(); (f.head ?? f.group).getWorldPosition(h); f.group.position.set(-h.x, 1 - h.y, -h.z); g.userData.h = 0.62; g.userData.close = true; items.push({ name: `${id} ${i * 7 + 1}`, obj: g }); }
  } else if (what === 'creatures') {
    const C = await import('../src/components/map/creatures3d'), B = await import('../src/components/map/beastRig'), S = await import('../src/components/map/species3d'); await new Promise<void>((ok) => { B.loadBeasts(ok); });
    const [move, at] = (ids.find((x) => x.startsWith('@')) ?? '').slice(1).split(':'); ids = ids.filter((x) => !x.startsWith('@'));
    for (const c of (ids[0] === 'species' ? Object.keys(S.SPECIES) : ids.length ? ids : Object.keys(C.CREATURES)).map((id) => ({ id })).filter(() => true)) { const m = C.buildCreature(c.id, undefined, false); if (m) { if (move && m.mover) { m.mover.play(move, { hold: true }); for (let i = 0; i < 20; i++) m.mover.update(Number(at ?? 1) / 20); } const g = new THREE.Group(); g.add(m.group); m.group.updateMatrixWorld(true); const bx = new THREE.Box3(); m.group.traverse((o) => { const q = o as THREE.SkinnedMesh; if (q.isSkinnedMesh) { q.computeBoundingBox(); bx.union(q.boundingBox!.clone().applyMatrix4(q.matrixWorld)); } else if ((o as THREE.Mesh).isMesh) bx.expandByObject(o); }); const z = bx.getSize(new THREE.Vector3()); m.group.scale.multiplyScalar(2.3 / Math.max(Math.min(z.x, z.z * 1.3), z.y, z.z)); m.group.rotation.y = 0.75; g.userData.h = 1.7; items.push({ name: c.id, obj: g }); } }
  } else if (what === 'tiles') {
    await new Promise<void>((ok) => { loadProps(ok); });
    // “kit:2/4” – the second quarter of the tiles built from the packs
    const part = /^kit:(\d+)\/(\d+)$/.exec(ids[0] ?? ''); if (part) { const l = TILESETS.battle.filter((t) => hasRecipe(t.id)).map((t) => t.id), n = Math.ceil(l.length / Number(part[2])); ids = l.slice((Number(part[1]) - 1) * n, Number(part[1]) * n); }
    for (const t of TILESETS.battle) {
      if (ids.length && !ids.includes(t.id)) continue;
      const variants = ids.length && ids.length < 12 ? 4 : 1;
      for (let v = 0; v < variants; v++) {
        const rnd = (i: number) => { const x = Math.sin((v + 1) * 73.1 + i * 12.9898) * 43758.5453; return x - Math.floor(x); };
        const g = new THREE.Group();
        const base = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.1, 6), new THREE.MeshStandardMaterial({ color: tileDef('battle', t.id)!.fill, roughness: 1 })); base.position.y = -0.05; base.receiveShadow = true;
        g.add(base);
        const p = kitProp(t.id, rnd, anim, { back: 0, left: false, right: false }) ?? tileProp(t.id, t.fill, rnd, anim); if (p) { p.rotation.y = 0.42; g.add(p); if (BACKED33.includes(t.id)) { const w = new THREE.Mesh(new THREE.BoxGeometry(2, 2.9, 0.1), new THREE.MeshStandardMaterial({ color: '#cbbd9a' })); w.position.set(0, 1.45, -0.86); w.receiveShadow = true; const h = new THREE.Group(); h.rotation.y = 0.42; h.add(w); g.add(h); } g.updateMatrixWorld(true); const k = mergeKit(g); if (k) g.add(k); } else if (!ids.length) continue;
        items.push({ name: t.id, obj: g });
      }
    }
  } else {
    const R = await import('../src/components/map/figureRig');
    await new Promise<void>((ok) => { R.loadRig(ok); });
    const [move, at] = (ids.find((x) => x.startsWith('@')) ?? '').slice(1).split(':'); ids = ids.filter((x) => !x.startsWith('@'));
    { const B = await import('../src/components/map/beastRig'); await new Promise<void>((ok) => { B.loadBeasts(ok); }); }
    const list = FIGURE_PRESETS.filter((p) => !ids.length || ids.includes(p.id));
    for (const p of list) { const f = buildLowPoly({ ...lookFromPreset(p, 7), ...JSON.parse((globalThis as { LOOK?: string }).LOOK ?? '{}') }); if (move && f.mover) { f.mover.play(move, { hold: true }); for (let i = 0; i < 20; i++) f.mover.update(Number(at ?? 1) / 20); } items.push({ name: p.id, obj: f.group }); }
  }
  if (turn) for (const it of items) { const g = new THREE.Group(); if (it.obj) g.add(it.obj); g.rotation.y = turn * Math.PI / 180; g.userData = { ...it.obj?.userData }; it.obj = g; }
  const cols = columns || Math.ceil(Math.sqrt(items.length * 1.5)), rows = Math.ceil(items.length / cols);
  const step = 2.9, W = 1500, H = Math.max(300, Math.round((W / cols) * rows * (what === 'tiles' ? 1.12 : 1.15)));
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(W, H); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
  r.setScissorTest(true);
  const cw = W / cols, ch = H / rows;
  for (const [i, it] of items.entries()) {
    const s = new THREE.Scene(); s.background = new THREE.Color(0xb9c4a6);
    s.add(new THREE.HemisphereLight(0xdfe9ff, 0x7a7050, 1.5));
    const sun = new THREE.DirectionalLight(0xffe6bf, 2.6); sun.position.set(-3, 6, 4); sun.castShadow = true; sun.shadow.mapSize.set(512, 512); sun.shadow.normalBias = 0.03; Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 4, bottom: -3 }); s.add(sun);
    if (it.obj) s.add(it.obj);
    const box = new THREE.Box3().setFromObject(it.obj!), h = it.obj!.userData.h ?? Math.max(what === 'tiles' ? 1.6 : 2, box.max.y);
    const cam = new THREE.PerspectiveCamera(28, cw / ch, 0.1, 100); const d = Math.max(step * 1.7, h * 2.6) * (what === 'tiles' ? 1 : 0.92);
    cam.position.set(d * 0.25, h * 0.5 + d * (what === 'tiles' ? 0.55 : 0.2), d * 0.9); cam.lookAt(0, h * 0.46, 0); if (it.obj?.userData.close) { cam.position.set(0.17, 0.96, 0.98); cam.lookAt(0, 1.0, 0); }
    const x = (i % cols) * cw, y = H - (Math.floor(i / cols) + 1) * ch;
    r.setViewport(x, y, cw, ch); r.setScissor(x, y, cw, ch); r.render(s, cam);
  }
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d')!; c.drawImage(r.domElement, 0, 0); c.font = '12px sans-serif'; c.fillStyle = '#1a140c';
  items.forEach((it, i) => c.fillText(it.name, (i % cols) * cw + 4, Math.floor(i / cols) * ch + 13));
  return cv.toDataURL('image/png');
}

/** The pictures of the tile library (public/thumbs/tiles.webp): every battle tile, 72 px, 20 in a row, in the order of the list. */
export async function atlas(from: number, to: number): Promise<string> {
  await new Promise<void>((ok) => { loadProps(ok); }); const N = await import('../src/components/map/nature3d'), FL = await import('../src/components/map/flora3d'), W3 = await import('../src/components/map/walls33'), SM = await import('../src/components/map/smart3d'), WD = await import('../src/components/map/world3d'), HO = await import('../src/components/map/houses3d'), RU = await import('../src/components/map/rugs3d'); await new Promise<void>((ok) => { N.loadNature(ok); });
  const px = 72, cols = 20, list = TILESETS.battle, cv = document.createElement('canvas'); cv.width = cols * px; cv.height = Math.ceil(list.length / cols) * px; const c = cv.getContext('2d')!;
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(px * 2, px * 2); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15; r.setClearColor(0, 0);
  for (let i = from; i < Math.min(to, list.length); i++) {
    const t = list[i], g = new THREE.Group(), rnd = (j: number) => { const x = Math.sin(73.1 + i * 3.7 + j * 12.9898) * 43758.5453; return x - Math.floor(x); }, anim = { crowns: [], flames: [] } as never;
    const tex = WD.surfaceTexture(WD.surfaceOf(t.id)), base = new THREE.CylinderGeometry(1, 1, 0.12, 6), uv = base.attributes.uv, P = base.attributes.position; for (let j = 0; j < uv.count; j++) uv.setXY(j, P.getX(j) * 0.8, P.getZ(j) * 0.8);
    const wall = /wall|window|door|archway|curtainway|portcullis|bars|railing|fence|hedge|palisade|gate|stainedglass/.test(t.id), stand = !wall && /table|bed|chair|chest/.test(t.id); void stand;
    const b = new THREE.Mesh(base, new THREE.MeshStandardMaterial({ color: wall && !/^#[4-6]f/.test(t.fill) ? '#7d8a55' : t.fill, map: tex, roughness: 1 })); b.position.y = -0.06; g.add(b);
    const line = (k: string) => (k === '0,0' ? { id: t.id, cost: t.cost } : k === '1,0' || k === '-1,0' ? { id: /door|window|arch|curtain|portcullis|stained|cracked|gate/.test(t.id) && !/^(fence|hedge)/.test(t.id) ? 'wall' : t.id, cost: null } : { id: 'grass', cost: 1 });
    const pl = new N.Planter(); FL.growOn(pl, { id: t.id, look: line as never, k: '0,0', rnd, x: 0, z: 0, y: () => 0, biome: 'temperate' as never, tint: (x: THREE.Color) => x, dense: 1 } as never); for (const x of pl.build({ time: { value: 0 }, rock: 'moss', leaves: 1, sway: false, shadow: false, own: (q: THREE.Material) => q } as never)) g.add(x);
    if (RU.RUGS.has(t.id)) g.add(RU.buildRug(t.id, ['0,0'], () => ({ x: 0, z: 0, y: 0 }), line as never, 3)); else if (HO.isHouse(t.id)) g.add(HO.buildHouse(t.id, ['0,0'], 0, line as never, new THREE.MeshStandardMaterial({ color: '#8f8678' })));
    else if (!FL.GROWS.has(t.id)) { const j = SM.joinedProp(t.id, line as never, '0,0', rnd), p = j?.children.length ? j : kitProp(t.id, rnd, anim, { back: 0, left: false, right: false }) ?? tileProp(t.id, t.fill, rnd, anim); if (p) { if (!j?.children.length) p.rotation.y = 0.35; g.add(p); } }
    void W3; g.updateMatrixWorld(true); const s = new THREE.Scene(); s.add(new THREE.HemisphereLight(0xe8efff, 0x8a7a5a, 1.7)); const sun = new THREE.DirectionalLight(0xffeccb, 2.6); sun.position.set(-3, 5, 4); s.add(sun, g);
    const box = new THREE.Box3().setFromObject(g), h = Math.max(0.35, box.max.y), w = Math.max(1.9, Math.min(3.4, box.max.x - box.min.x)), d = Math.max(w * 1.5, h * 1.72 + 1.15), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100); cam.position.set(d * 0.42, h * 0.5 + d * 0.78, d * 1.18); cam.lookAt(0, h * 0.44 - 0.08, 0);
    r.render(s, cam); c.drawImage(r.domElement, (i % cols) * px, Math.floor(i / cols) * px, px, px);
  }
  return cv.toDataURL('image/png');
}

/** APEX 4.2 – spells as strips of pictures: “spells <out> Fireball|Magic Missile …”: a caster, two targets, one row per spell, one picture per moment (ms). `held` shows the classes holding a spell instead. */
export async function spells(names: string[], times: number[], classes = false): Promise<string> {
  const S = await import('../src/components/map/spell3d'), Y = await import('../src/game/spellStyle'), F = await import('../src/components/map/fire3d'), X = await import('../src/game/sceneFx'), SM = await import('../src/game/srdSpellMechanics'), A = await import('../src/game/spells'), SC = await import('../src/game/sceneCombat'), R = await import('../src/components/map/figureRig'), BK = await import('../src/game/spellEffects'); void A; void SC;
  await new Promise<void>((ok) => { (R as unknown as { loadFigures?: (f: () => void) => void }).loadFigures?.(ok) ?? ok(); });
  const cols = times.length, W = 1500, cw = W / cols, ch = Math.round(cw * 0.74), H = ch * names.length, r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(W, H); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05; r.setScissorTest(true); r.shadowMap.enabled = true;
  names.forEach((raw, row) => {
    const [name, cls = 'wizard'] = raw.split('@'), sp = SM.withSrdMechanics({ id: 'x', name, level: 0, prepared: true, source: '', notes: '', school: '', castingTime: '', range: '', components: '', duration: '', concentration: false, ritual: false, description: '' }), def = BK.spellEffectOf(sp), text = `${sp.range} ${sp.description}`, size = /(\d+)-foot(?:-radius)?[ -](sphere|cube|cone|line|cylinder)/.exec(text), shape = size?.[2] === 'cylinder' ? 'sphere' : size?.[2], el = X.elementOf(`${/([a-z]+) damage/.exec(text)?.[1] ?? ''} ${name}`, true), style = Y.styleOf(name, el, { shape, level: Number(/level|(\d)/.exec('1')?.[1] ?? 1) });
    const s = new THREE.Scene(); s.background = new THREE.Color(0x2a3326); s.add(new THREE.HemisphereLight(0xbfd0ff, 0x4a4430, 0.9)); const sun = new THREE.DirectionalLight(0xffe6bf, 1.5); sun.position.set(-3, 6, 4); s.add(sun); const g = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5f7a42, roughness: 1 })); s.add(g);
    const man = (x: number, z: number, look: number, id: number) => { const f = buildLowPoly({ ...lookFromPreset(FIGURE_PRESETS[id % FIGURE_PRESETS.length], 7) }); f.group.position.set(x, 0, z); f.group.rotation.y = look; s.add(f.group); return f; }; const me = man(-5, 0, Math.PI / 2, 2), foes = [man(2, -1.1, -Math.PI / 2, 5), man(3.2, 1.2, -Math.PI / 2, 9)]; me.mover?.play('Spell_Simple_Shoot', { hold: true }); for (let i = 0; i < 8; i++) me.mover?.update(0.05);
    let hand = new THREE.Vector3(-4.5, 1.35, 0.1); me.group.updateMatrixWorld(true); me.group.traverse((o) => { if (o.name === 'hand_r') hand = o.getWorldPosition(new THREE.Vector3()); });
    const ally = def?.targeting === 'ally' || def?.targeting === 'self', area = !!shape && !def?.projectiles, n = def?.projectiles ? 3 : 1, T = area ? foes.map((f) => f.group.position.clone().setY(1.1)) : ally ? [new THREE.Vector3(-5, 1.1, 0)] : Array.from({ length: n }, (_, i) => foes[i % 2].group.position.clone().setY(1.1));
    const rad = size ? Math.min(4.2, (Number(size[1]) / 5) * 0.95 * (shape === 'cone' || shape === 'line' ? 0.6 : 0.8)) : 0, foot = () => new THREE.Vector3(-5, 0, 0), stage = classes ? null : S.castShow({ style, cls, hand: () => hand.clone(), foot, facing: () => Math.PI / 2, targets: T, point: area || def?.teleport || def?.summon ? new THREE.Vector3(2.4, 0, 0) : null, radius: rad, shape, leap: def?.teleport ? foot() : null, held: false, ground: () => 0, px: 420, friendly: ally }, row + 3), hold = classes ? S.holdShow(style, cls, () => hand.clone(), foot, () => Math.PI / 2, 420) : null;
    s.add((stage?.stage ?? hold!).group);
    times.forEach((ms, i) => { F.fireTime.value = ms / 1000; const cam = new THREE.PerspectiveCamera(classes ? 24 : 34, cw / ch, 0.1, 100); if (classes) { cam.position.set(-2.4 + i, 2.7, 6.2); cam.lookAt(-4.9, 1.1, 0); } else { cam.position.set(-1.6, 5.6, 11.4); cam.lookAt(-0.9, 0.9, 0); } S.CAMERA.copy(cam.position); (stage?.stage ?? hold!).step(ms); const x = i * cw, y = H - (row + 1) * ch; r.setViewport(x, y, cw, ch); r.setScissor(x, y, cw, ch); r.render(s, cam); });
  });
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d')!; c.drawImage(r.domElement, 0, 0); c.font = '13px sans-serif'; c.fillStyle = '#fff'; names.forEach((n, i) => times.forEach((t, k) => c.fillText(k ? `${t}` : `${n} ${t}`, k * cw + 5, i * ch + 15))); return cv.toDataURL('image/png');
}

/** APEX 4.3 – first looks of new heroes (“Half-Orc:barbarian”), the face and the whole figure side by side. */
export async function folk(list: string[]): Promise<string> {
  const R = await import('../src/components/map/figureRig'), B = await import('../src/components/map/beastRig'), F = await import('../src/game/figure'); await new Promise<void>((ok) => { R.loadRig(ok); }); await new Promise<void>((ok) => { B.loadBeasts(ok); });
  const cols = 6, cw = 250, ch = 300, rows = Math.ceil(list.length / cols), r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(cols * cw, rows * ch * 2); r.toneMapping = THREE.ACESFilmicToneMapping; r.setScissorTest(true);
  list.forEach((n, i) => { const [people, cls] = n.split(':'), f = buildLowPoly(F.lookFor(people, cls ?? 'fighter', i * 7 + 3)), s = new THREE.Scene(); s.background = new THREE.Color(0x3a4250); s.add(new THREE.HemisphereLight(0xe8efff, 0x6a6258, 1.6), f.group); const sun = new THREE.DirectionalLight(0xffeccb, 2.4); sun.position.set(-2, 4, 5); s.add(sun); f.group.updateMatrixWorld(true); const h = new THREE.Vector3(); (f.head ?? f.group).getWorldPosition(h);
    for (const near of [1, 0]) { const cam = new THREE.PerspectiveCamera(28, cw / ch, 0.05, 60); if (near) { cam.position.set(h.x + 0.2, h.y + 0.04, h.z + 1.25); cam.lookAt(h.x, h.y - 0.02, h.z); } else { cam.position.set(1.4, f.height * 0.75, 5.6); cam.lookAt(0, f.height * 0.48, 0); } const x = (i % cols) * cw, y = rows * ch * 2 - (Math.floor(i / cols) * 2 + (near ? 1 : 2)) * ch; r.setViewport(x, y, cw, ch); r.setScissor(x, y, cw, ch); r.render(s, cam); } });
  const cv = document.createElement('canvas'); cv.width = cols * cw; cv.height = rows * ch * 2; const c = cv.getContext('2d')!; c.drawImage(r.domElement, 0, 0); c.font = '14px sans-serif'; c.fillStyle = '#fff'; list.forEach((n, i) => c.fillText(n, (i % cols) * cw + 6, Math.floor(i / cols) * ch * 2 + 16)); return cv.toDataURL('image/png');
}

/** APEX 4.4 – heads close up. Every entry: “key=value;key=value”, laid over the first look of a people (`folk=Tiefling:warlock`); `turn` = degrees. */
export async function mugs(list: string[], cols = 6, turns = [0]): Promise<string> {
  const R = await import('../src/components/map/figureRig'), B = await import('../src/components/map/beastRig'), F = await import('../src/game/figure'); await new Promise<void>((ok) => { R.loadRig(ok); }); await new Promise<void>((ok) => { B.loadBeasts(ok); });
  const cw = Math.floor(1560 / cols), ch = Math.round(cw * 1.12), n = list.length * turns.length, rows = Math.ceil(n / cols), r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(cols * cw, rows * ch); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1; r.setScissorTest(true); let i = 0; const names: string[] = [];
  for (const [k, e] of list.entries()) { const o = Object.fromEntries(e.split(';').filter(Boolean).map((x) => x.split('='))) as Record<string, string>, [people, cls] = (o.folk ?? 'Human:fighter').split(':'), num = Number(o.seed ?? k * 7 + 3), look = { ...F.lookFor(people, cls ?? 'fighter', num), hat: 'none', ...Object.fromEntries(Object.entries(o).filter(([q]) => !['folk', 'seed', 'far'].includes(q)).map(([q, v]) => [q, q === 'faceNo' ? Number(v) : v])) } as never;
    for (const t of turns) { const f = buildLowPoly(look), s = new THREE.Scene(); s.background = new THREE.Color(0x4a4238); s.add(new THREE.HemisphereLight(0xe8efff, 0x6a5a48, 1.5), f.group); const sun = new THREE.DirectionalLight(0xffeccb, 2.4); sun.position.set(-1.6, 2.6, 3); s.add(sun); const rim = new THREE.DirectionalLight(0xbcd4ff, 1.1); rim.position.set(2.5, 2, -3); s.add(rim); f.group.updateMatrixWorld(true); const h = f.head!.getWorldPosition(new THREE.Vector3()), far = Number(o.far ?? 1), a = (t + 22) * Math.PI / 180, cam = new THREE.PerspectiveCamera(26, cw / ch, 0.02, 60); cam.position.set(h.x + Math.sin(a) * 1.3 * far, h.y + 0.08 * far, h.z + Math.cos(a) * 1.3 * far); cam.lookAt(h.x, h.y - (far > 1.5 ? 0.12 * far : far < 0.3 ? 0.16 : 0.02), h.z);
      const x = (i % cols) * cw, y = (rows - 1 - Math.floor(i / cols)) * ch; r.setViewport(x, y, cw, ch); r.setScissor(x, y, cw, ch); r.render(s, cam); names.push(e.replace(/folk=/, '').slice(0, 40)); i++; } }
  const cv = document.createElement('canvas'); cv.width = cols * cw; cv.height = rows * ch; const c = cv.getContext('2d')!; c.drawImage(r.domElement, 0, 0); c.font = '12px sans-serif'; c.fillStyle = '#fff'; names.forEach((m, q) => c.fillText(m, (q % cols) * cw + 4, Math.floor(q / cols) * ch + 14)); return cv.toDataURL('image/png');
}
