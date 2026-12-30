/**
 * Local battle for looking and measuring (APEX 3.0). Needs `npm run dev:mock`; never targets production.
 *   node dev/battle-lab.cjs [--measure] [--shots=<dir>] [--latency=150] [--base=http://localhost:5174]
 * As a module: const { lab } = require('./battle-lab.cjs').
 */
const { chromium } = require(process.env.APEX_PLAYWRIGHT_MODULE || 'playwright');
const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith(`--${n}`)); return a ? (a.includes('=') ? a.split('=')[1] : true) : d; };
const BASE = arg('base', 'http://localhost:5174');

async function call(page, op, body, query = '') {
  return page.evaluate(async ([op, body, query]) => {
    const r = await fetch(`/api/apex?op=${op}${query}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-apex-csrf': '1' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  }, [op, body, query]);
}
const must = (r, what) => { if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };

/** Fresh campaign with a published battle map, Hannah's character and three goblins on it. */
async function lab({ preset = 'forest', radius = 14, view3d = true, quality = 'low', viewport = { width: 1440, height: 900 }, initiative = true, scale = 1, sheet = {}, edit = null, choose = false } = {}) {
  await fetch(`${BASE}/__mock/reset`, { method: 'POST' });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  const device = async () => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale });
    await ctx.addInitScript(([v, q, c]) => { localStorage.setItem('apex.map.view3d', v ? '1' : '0'); localStorage.setItem('apex.3d.quality', q); window.__long = []; try { if (!c) sessionStorage.setItem('apex.playing', 'sinna'); } catch { /* none */ } try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ entryTypes: ['longtask'] }); } catch { /* unsupported */ } }, [view3d, quality, choose]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${e.message} ${(e.stack ?? '').split('\n').slice(1, 4).join(' ').replace(/http:..localhost:\d+/g, '')}`));
    await page.goto(BASE);
    return page;
  };
  const gm = await device();
  const code = (await (await fetch(`${BASE}/__mock/setup-code`)).json()).code;
  must(await call(gm, 'setup', { code, password: 'gm-lab-password' }), 'setup');
  const campaignId = must(await call(gm, 'session'), 'session').campaigns[0].id;
  if (!must(await call(gm, 'state'), 'state').state) must(await call(gm, 'admin', { campaignId, action: 'initCampaign', radius: 12, seed: 5, requestId: `lab${Date.now()}xx` }), 'init');
  const scene0 = must(await call(gm, 'scenes', { name: 'The Old Mill', category: 'battle', template: 'hex-battle' }), 'create').scene;
  const map = await gm.evaluate(async ([meta, preset, radius, editSrc]) => {
    const m = await import('/src/campaign/hexScene.ts');
    const made = m.newHexScene(meta, preset, radius, 7, 'battle');
    // eslint-disable-next-line no-new-func
    return editSrc ? await new Function('map', 'm', `return (${editSrc})(map, m)`)(made, m) : made;
  }, [scene0.metadata, preset, radius, edit ? edit.toString() : null]);
  const scene = must(await call(gm, 'scenes', { action: 'publish', id: scene0.id, revision: scene0.revision, map }), 'publish').scene;
  const players = must(await call(gm, 'scene-runtime'), 'players').players;
  const hannah = await device();
  must(await call(hannah, 'login', { profile: 'hannah', password: 'hannah-test-pass' }), 'login');
  const target = players.find((p) => /hannah/i.test(p.name));
  must(await call(gm, 'scene-runtime', { sceneId: scene.id, targets: [{ userId: target.userId, revision: target.revision }], requestId: crypto.randomUUID() }), 'assign');
  const hero = target.tokenIds[0];
  const cur = must(await call(hannah, 'sheet', null, `&token=${hero}`), 'sheet');
  const base = { ...cur.sheet, details: [{ id: 'c', label: 'Race, class & level', value: 'Fighter 5' }], attributes: [{ id: 's', name: 'Strength', value: '16', modifier: '+3' }, { id: 'd', name: 'Dexterity', value: '14', modifier: '+2' }], combat: [{ id: 'p', label: 'Proficiency bonus', value: '+3' }, { id: 's', label: 'Speed (walking)', value: '30ft.' }], hitPoints: { current: 40, max: 40, temp: 0 }, ...sheet };
  must(await call(hannah, 'sheet', { action: 'save', tokenId: hero, sheet: base, expectedVersion: cur.version ?? 0 }), 'sheet save');
  const me = async () => { const s = must(await call(hannah, 'state'), 'state').scene; return { snapshot: s, token: s.motion.tokens.find((t) => t.tokenId === hero) }; };
  const turn = async (page, body) => call(page, 'scene-turn', { sceneId: scene.id, ...body });
  const at = (await me()).token;
  const free = await gm.evaluate(async ([map, at]) => {
    const m = await import('/src/campaign/hexScene.ts'); const h = await import('/src/game/hex.ts');
    const c = m.hexAt(map, at);
    return h.hexesInRange(c, 5).filter((x) => h.distance(x, c) >= 2 && m.passable(map, x)).map((x) => ({ ...m.hexCentre(map, x), d: h.distance(x, c) })).sort((a, b) => a.d - b.d);
  }, [scene.published_metadata ?? map, at]);
  for (const [i, templateId] of ['goblin', 'goblin', 'wolf'].entries()) { const s = free[(i * 7 + 2) % free.length]; const r = await turn(gm, { action: 'enemyAdd', templateId, x: s.x, y: s.y }); if (r.status !== 200) console.log('enemy', r.body); }
  if (!initiative) await turn(gm, { action: 'endInitiative' });
  else for (let i = 0; i < 6; i++) { // until it is the hero's turn
    const enc = must(await call(gm, 'state'), 'state').state.sceneEncounters?.[scene.id];
    if (!enc || enc.status !== 'active') { await turn(gm, { action: 'startInitiative' }); continue; }
    if (enc.participants[enc.turnIndex]?.tokenId === hero) break;
    await turn(gm, { action: 'endTurn', encounterId: enc.id, turnSerial: enc.turnSerial ?? 0 });
  }
  await hannah.reload();
  if (!choose) await hannah.waitForSelector(view3d ? '[data-testid=hex-scene-3d] canvas' : '.hex-scene-frame svg, .hex-scene-frame canvas', { timeout: 15000 }).catch(async (e) => { await hannah.screenshot({ path: '/tmp/lab-fail.png' }); await browser.close(); throw new Error(errors.join(' | ') || e.message); });
  await hannah.waitForTimeout(1500);
  return { browser, gm, hannah, scene, hero, me, turn, call, must, free, errors, latency: (ms) => fetch(`${BASE}/__mock/latency?ms=${ms}`), requests: async () => (await (await fetch(`${BASE}/__mock/stats`)).json()).requests };
}
module.exports = { lab, call, must, BASE };

if (require.main === module) (async () => {
  const shots = arg('shots', null), latency = Number(arg('latency', 150));
  const L = await lab({ quality: arg('quality', 'low'), preset: arg('preset', 'forest'), view3d: arg('2d', false) !== true });
  try {
    if (shots) await L.hannah.screenshot({ path: `${shots}/player.png` });
    if (arg('measure', false)) {
      await L.latency(latency);
      await L.gm.close(); // only the player's own requests count
      const page = L.hannah;
      if (arg('trace', false)) page.on('request', (r) => { if (r.url().includes('/api/')) console.log('   >', r.method(), r.url().split('op=')[1]); });
      /** Times one action inside the page: from the event to the first visible sign and to the confirmed result. */
      const run = async (name, start, sign) => {
        const n0 = await L.requests();
        const r = await page.evaluate(async ([start, sign]) => {
          const look = () => (0, eval)(sign)();
          window.__long.length = 0;
          const was = look(), t0 = performance.now();
          (0, eval)(start)();
          while (look() === was && performance.now() - t0 < 6000) await new Promise((r) => setTimeout(r, 8));
          const visible = Math.round(performance.now() - t0);
          await new Promise((r) => setTimeout(r, 2600));
          const long = window.__long.map((x) => x[1]);
          return { visible, longTasks: long.length, longest: Math.max(0, ...long), blockedMs: long.reduce((a, b) => a + b, 0) };
        }, [start.toString(), sign.toString()]);
        console.log(JSON.stringify({ name, ...r, requests: (await L.requests()) - n0 }));
      };
      await page.waitForTimeout(500);
      await run('light a torch', () => document.querySelector('[data-testid=torch]').click(), () => document.querySelector('[data-testid=torch]').textContent);
      const { token } = await L.me();
      const near = await page.evaluate(async ([map, at]) => { const m = await import('/src/campaign/hexScene.ts'); return [...m.hexReach(map, at, 30).entries()].filter(([, v]) => v.cost >= 3).map(([k]) => { const [q, r] = k.split(',').map(Number); return m.hexCentre(map, { q, r }); }); }, [(await L.me()).snapshot.scene.map, token]);
      const figs = (await L.me()).snapshot.figures ?? [];
      const to = near.find((n) => figs.every((f) => Math.hypot(f.x - n.x, f.y - n.y) > 60)) ?? near[0];
      await page.evaluate(([to, w, h]) => { window.__to = { x: (to.x - w / 2) / 30, z: (to.y - h / 2) / 30 }; }, [to, (await L.me()).snapshot.scene.map.width, (await L.me()).snapshot.scene.map.height]);
      await run('walk (right-click)', () => {
        const t = window.__apex3d, el = t.renderer.domElement, r = el.getBoundingClientRect();
        const v = t.camera.position.clone().set(window.__to.x, 0.4, window.__to.z).project(t.camera);
        const at = { clientX: r.left + ((v.x + 1) / 2) * r.width, clientY: r.top + ((1 - v.y) / 2) * r.height, bubbles: true, button: 2 };
        el.dispatchEvent(new MouseEvent('contextmenu', at));
      }, () => JSON.stringify(window.__apex3d.tokens.children.map((c) => [c.userData.tokenId, Math.round(c.position.x * 20), Math.round(c.position.z * 20)]).sort()));
      console.log('   ', (await page.locator('.action-feed').innerText().catch(() => '')).replace(/\s+/g, ' '));
      await run('end turn', () => document.querySelector('[data-testid=end-turn-bar]').click(), () => document.querySelector('[data-testid=movement-status]').textContent);
    }
    if (L.errors.length) console.log('PAGE ERRORS', L.errors);
  } finally { await L.browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
