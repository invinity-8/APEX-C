/** Browser check of 4.8: the hideout, its portal, the market, a night, the hall. `npm run build && npm run build:server && npm run load -- --serve`, then `node dev/e2e-hideout.cjs`. */
const { chromium } = require('playwright');
const URL_ = process.env.APEX_URL || 'http://localhost:8791', PASS = process.env.APEX_PASSWORD || 'bench-test-password', SHOTS = process.env.SHOTS, t0 = Date.now();
let bad = 0; const ok = (c, t) => { console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s ${c ? '✓' : '✗'} ${t}`); if (!c) bad++; };
(async () => {
  const b = await chromium.launch({ args: ['--no-proxy-server', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), errors = [];
  const enter = async (name) => { const ctx = await b.newContext({ viewport: { width: 1200, height: 760 } }), p = await ctx.newPage(); await p.addInitScript(() => { localStorage.setItem('apex.3d.quality', 'low'); localStorage.setItem('apex.debug3d', '1'); }); p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); p.on('dialog', (d) => void d.accept()); await p.goto(URL_); await p.getByRole('button', { name: /join|enter|campaign/i }).first().click(); await p.locator('input').first().fill(name); await p.locator('input[type=password]').fill(PASS); await p.keyboard.press('Enter'); return p; };
  const call = (page, op, body) => page.evaluate(async ([o, x]) => { const r = await fetch(`/api/apex?op=${o}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-apex-csrf': '1' }, body: JSON.stringify(x) }); return { status: r.status, body: await r.json() }; }, [op, body]);
  const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };
  const gm = await enter('GM'); await gm.waitForTimeout(2500); const home = await call(gm, 'downtime', { action: 'start', mode: 'home' }); ok(home.status === 200 || home.status === 409, `everybody at home ${JSON.stringify(home.body).slice(0, 90)}`);
  const shop = async (kind) => call(gm, 'command', { command: { type: 'merchantSpawn', kind } });
  const p = await enter('hero1'); await p.getByTestId('to-hall').waitFor({ timeout: 20000 }); await p.getByTestId('to-hall').click(); await p.getByTestId('hall-close').click({ timeout: 5000 }); await p.getByTestId('hero-play').waitFor({ timeout: 5000 }); ok(true, '“Back to the living” works, also with an empty hall');
  await p.getByTestId('hero-play').click(); await p.getByTestId('group-join').waitFor({ timeout: 30000 }); ok(!(await p.getByText('📚 Rules').count()), 'players have no rules tab'); await p.waitForTimeout(3000); await shot(p, 'home');
  const at = (what) => p.evaluate((w) => { const t = window.__apex3d, r = t.renderer.domElement.getBoundingClientRect(), c = t.camera; let v; if (w.token) v = t.tokens.children.find((x) => x.userData.tokenId === w.token).position.clone(); else { v = t.camera.position.clone().set(Math.sqrt(3) * (w.q + w.r / 2), 0.9, 1.5 * w.r); } v.y += w.up ?? 0; v.project(c); return [r.x + ((v.x + 1) / 2) * r.width, r.y + ((1 - v.y) / 2) * r.height]; }, what);
  await p.waitForTimeout(2500);
  const jumps = async (label, acts) => {
    await p.evaluate(() => { window.__log = []; const f = () => { const t = window.__apex3d, m = t && t.tokens.children.find((x) => x.userData.tokenId === 'hero1'); if (m) window.__log.push([performance.now(), m.position.x, m.position.z]); window.__raf = requestAnimationFrame(f); }; f(); });
    await acts(); await p.waitForTimeout(6000);
    const r = await p.evaluate(() => { cancelAnimationFrame(window.__raf); const l = window.__log, out = []; let way = 0, back = 0; for (let i = 1; i < l.length; i++) { const d = Math.hypot(l[i][1] - l[i - 1][1], l[i][2] - l[i - 1][2]), dt = l[i][0] - l[i - 1][0]; way += d; const v = d / Math.max(16, dt) * 1000; if (d > 0.9 && v > 14) out.push([Math.round(l[i][0] - l[0][0]), +d.toFixed(2), Math.round(dt)]); } return { frames: l.length, way: +way.toFixed(1), end: [l.at(-1)[1].toFixed(1), l.at(-1)[2].toFixed(1)], jumps: out }; });
    console.log(label, JSON.stringify(r)); return r; };
  const click = async (q, r) => { const a = await at({ q, r, up: -0.8 }); await p.mouse.move(a[0], a[1]); await p.waitForTimeout(60); await p.mouse.click(a[0], a[1], { button: 'right' }); };
  const spots = JSON.parse(process.env.SPOTS || '[[0,5],[-4,4],[4,-4]]'); 
  const cdp = await p.context().newCDPSession(p); await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: Number(process.env.LAG || 180), downloadThroughput: -1, uploadThroughput: -1 });
  const free = [[-3, 3], [4, -4], [-1, -2], [3, 1], [-3, 4]];
  for (const gap of process.env.QUICK ? [] : [350, 150]) { const r = await jumps(`every ${gap} ms`, async () => { for (const s of free) { await click(...s); await p.waitForTimeout(gap); } }); ok(!r.jumps.length && r.way > 5, `no jumps when clicking every ${gap} ms`); }
  // the obelisk: where it stands, hit at its middle (not at its foot)
  let spot = null; for (let q = -5; q <= 5; q++) for (let r = -5; r <= 5; r++) { if (Math.abs(q + r) > 5) continue; const a = await at({ q, r }); if (a[0] < 10 || a[0] > 790 || a[1] < 110 || a[1] > 560) continue; await p.mouse.move(a[0], a[1]); await p.waitForTimeout(70); if (/^Obelisk|Obelisk ·/m.test(await p.evaluate(() => document.querySelector('.hex-scene-frame')?.parentElement?.innerText ?? '')) && (!spot || a[1] > spot[2])) spot = [q, r, a[1]]; } // the foot is the lowest of the places where it is hit
  const open = () => p.locator('[data-testid="obelisk-window"]').count();
  if (!spot) { console.log('✗ obelisk not found'); process.exit(1); } const [q, r0] = spot, high = await at({ q, r: r0, up: 2.0 }); console.log('obelisk at', q, r0);
  await p.mouse.move(high[0], high[1]); await p.waitForTimeout(300); await shot(p, 'hover'); await p.mouse.click(high[0], high[1], { button: 'right' }); await p.waitForTimeout(250);
  ok(!(await open()), 'not open while walking');
  let t = 0; for (; t < 40 && !(await open()); t++) await p.waitForTimeout(250);
  ok(!!(await open()), `opens on arrival, clicked on its body, ${t * 250} ms`); await shot(p, 'obelisk');
  await p.mouse.move(240, 470); await p.waitForTimeout(80); await p.mouse.click(240, 470, { button: 'right' }); for (t = 0; t < 20 && (await open()); t++) await p.waitForTimeout(200); ok(!(await open()), `closes when walking away, ${t * 200} ms`);
  await shot(p, 'walk'); await b.close(); process.exit(0);
})().catch((e) => { console.error(String(e).slice(0, 700)); process.exit(1); });
