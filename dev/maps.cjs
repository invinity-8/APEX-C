/**
 * Pictures of battle layouts in 3D (APEX 3.2). Needs `npm run dev:mock`.
 *   node dev/maps.cjs <out.png> <preset,preset,…> [distance] [tilt] [radius] [quality] [seed]
 */
const { chromium } = require(process.env.APEX_PLAYWRIGHT_MODULE || 'playwright');
const [, , out, list, dist = '26', tilt = '0.7', radius = '9', quality = 'medium', seed = '42'] = process.argv;
(async () => {
  const names = list.split(','), t0 = Date.now(), shots = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  page.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 200)));
  for (const n of names) {
    const open = async () => { await page.goto('http://localhost:5174/dev-maps-blank', { waitUntil: 'commit' }); await page.evaluate(async (a) => { const m = await import('/dev/maps-page.tsx'); m.show(...a); }, [n, Number(radius), Number(seed), quality, (process.env.LOOKS || '').split(',').filter(Boolean)]); };
    await open().catch(async () => { await page.waitForTimeout(2500); await open(); });
    await page.waitForFunction(() => window.__apex3d && window.__apex3d.dynamic.children.some((c) => c.userData.nature), null, { timeout: 30000 }).catch(() => console.log('no plants on', n));
    await page.waitForTimeout(700); await page.waitForFunction(() => window.__apex3d.tokens.children.every((c) => !c.userData.posture || c.userData.eased === 1), null, { timeout: 15000 }).catch(() => console.log('not at rest'));
    const [url, info] = await page.evaluate(([dist, tilt, yaw]) => { const t = window.__apex3d, c = t.camera.clone(); c.aspect = 1.5; c.fov = 38; c.position.set(Math.sin(yaw) * Math.cos(tilt) * dist, Math.sin(tilt) * dist + 1, Math.cos(yaw) * Math.cos(tilt) * dist); c.lookAt(0, 0.8, 0); c.updateProjectionMatrix(); const r = t.renderer; r.setPixelRatio(1); r.setSize(750, 500, false); r.shadowMap.needsUpdate = true; r.render(t.scene, c); return [r.domElement.toDataURL('image/png'), `${r.info.render.calls} calls ${r.info.render.triangles} triangles`]; }, [Number(dist), Number(tilt), Number(process.env.YAW || 0.5)]);
    shots.push([n, url]); console.log(((Date.now() - t0) / 1000).toFixed(1), n, info);
  }
  const sheet = await page.evaluate(async (shots) => { const cols = Math.min(2, shots.length), cv = document.createElement('canvas'); cv.width = 750 * cols; cv.height = 500 * Math.ceil(shots.length / cols); const c = cv.getContext('2d'); for (const [i, [n, u]] of shots.entries()) { const im = new Image(); im.src = u; await im.decode(); c.drawImage(im, (i % cols) * 750, Math.floor(i / cols) * 500); c.font = 'bold 18px sans-serif'; c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = 4; c.strokeText(n, (i % cols) * 750 + 10, Math.floor(i / cols) * 500 + 24); c.fillText(n, (i % cols) * 750 + 10, Math.floor(i / cols) * 500 + 24); } return cv.toDataURL('image/png'); }, shots);
  require('fs').writeFileSync(out, Buffer.from(sheet.split(',')[1], 'base64')); await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
