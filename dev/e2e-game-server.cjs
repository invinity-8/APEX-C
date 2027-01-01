/** Browser check of the game server: `npm run build && npm run build:server && npm run load -- --serve`, then `node dev/e2e-game-server.cjs`. */
const { chromium } = require('playwright');
const URL_ = process.env.APEX_URL || 'http://localhost:8791', PASS = process.env.APEX_PASSWORD || 'bench-test-password', SHOTS = process.env.SHOTS;
let bad = 0; const ok = (c, t) => { console.log(`${c ? '✓' : '✗'} ${t}`); if (!c) bad++; };
(async () => {
  const b = await chromium.launch(), errors = [], asked = {};
  const enter = async (name, size) => {
    const ctx = await b.newContext({ viewport: size || { width: 1400, height: 900 } }), p = await ctx.newPage(); asked[name] = []; const socks = [];
    p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); p.on('request', (r) => { const m = /op=([\w-]+)/.exec(r.url()); if (m) asked[name].push(`${r.method()} ${m[1]} ${(r.postData() || '').slice(0, 80)}`); if (/supabase\.co/.test(r.url())) errors.push(`${name}: asks Supabase`); });
    p.on('websocket', (w) => socks.push(w.url()));
    await p.goto(URL_); await p.getByRole('button', { name: /join|enter|campaign/i }).first().click(); await p.locator('input').first().fill(name); await p.locator('input[type=password]').fill(PASS); await p.keyboard.press('Enter'); return { p, ctx, socks };
  };
  const gm = await enter('GM'); await gm.p.getByTestId('game-scenes').or(gm.p.locator('canvas').first()).first().waitFor({ timeout: 30000 }); for (let i = 0; i < 40 && !gm.socks.length; i++) await gm.p.waitForTimeout(250); ok(gm.socks.some((u) => u.endsWith('/live')), 'the GM is connected to /live');
  const hero = await enter('hero1'); await hero.p.waitForTimeout(2500); if (SHOTS) await hero.p.screenshot({ path: `${SHOTS}/choose.png` });
  const card = hero.p.getByText(/^hero1$/i).first(); if (await card.count()) { await card.click().catch(() => {}); } const play = hero.p.getByRole('button', { name: /play|enter|begin|go/i }).first(); if (await play.count()) await play.click().catch(() => {});
  await hero.p.waitForTimeout(4000); ok(hero.socks.some((u) => u.endsWith('/live')), 'the player is connected to /live');
  const call = (page, op, body) => page.evaluate(async ([o, x]) => { const r = await fetch(`/api/apex?op=${o}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-apex-csrf': '1' }, body: JSON.stringify(x) }); return { status: r.status, body: await r.json() }; }, [op, body]);
  const before = asked.hero1.length, s = await call(gm.p, 'obelisk', { action: 'anytime', on: true }); ok(s.status === 200, 'the cookie and the origin check work on one address');
  await hero.p.waitForTimeout(1000); ok(!asked.hero1.slice(before).some((x) => x.startsWith('GET state')), 'a change reaches the player without a request');
  const st = await call(hero.p, 'obelisk', { action: 'start', tokenId: 'hero1', tier: 1 }); ok(st.status === 200, `a trial starts ${st.status === 200 ? '' : JSON.stringify(st.body)}`);
  await hero.p.getByTestId('im-ready').click({ timeout: 20000 }); await hero.p.getByTestId('obelisk-banner').waitFor({ timeout: 20000 }); ok(true, 'ready check, count of three, the trial runs');
  await hero.p.waitForTimeout(6000); ok(!asked.hero1.some((x) => x.includes('"tick"')), 'the browser does not keep the beat'); ok(!asked.GM.some((x) => x.includes('aiStep')), 'the browser does not move enemies');
  if (SHOTS) { await hero.p.screenshot({ path: `${SHOTS}/trial.png` }); await gm.p.screenshot({ path: `${SHOTS}/gm.png` }); }
  const run = st.body.run; const over = await call(gm.p, 'obelisk', { action: 'end', userId: (run.party || [{}])[0].userId }); ok(over.status === 200, 'the GM ends the trial'); await hero.p.getByTestId('obelisk-result').waitFor({ timeout: 10000 }).then(() => ok(true, 'the player sees the outcome'), () => ok(false, 'the player sees the outcome'));
  await hero.ctx.setOffline(true); await hero.p.waitForTimeout(1500); await hero.ctx.setOffline(false); await hero.p.waitForTimeout(3000);
  ok(errors.length === 0, `no errors ${errors.slice(0, 5).join(' | ')}`); await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
