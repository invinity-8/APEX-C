/**
 * Pictures of the structure library → public/thumbs/structures.webp (5 in a row, 240 × 160). Needs `npm run dev:mock`.
 *   node dev/houses.cjs shoot <folder> <first> <last>     node dev/houses.cjs join <folder> <folder with sharp>
 */
const path = require('path'), fs = require('fs'), [, , mode, dir, a, b] = process.argv;
(async () => {
  if (mode === 'join') { const sharp = require(path.join(a, 'node_modules/sharp')), files = fs.readdirSync(dir).filter((f) => /^h\d+\.png$/.test(f)).sort(); await sharp({ create: { width: 1200, height: Math.ceil(files.length / 5) * 160, channels: 3, background: '#1b1712' } }).composite(files.map((f, i) => ({ input: path.join(dir, f), left: (i % 5) * 240, top: Math.floor(i / 5) * 160 }))).webp({ quality: 80 }).toFile('public/thumbs/structures.webp'); console.log(files.length, fs.statSync('public/thumbs/structures.webp').size); return; }
  const { chromium } = require(process.env.APEX_PLAYWRIGHT_MODULE || 'playwright'); fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  const ids = await (async () => { const f = async () => { await page.goto('http://localhost:5174/dev-blank', { waitUntil: 'commit' }); return page.evaluate(async () => { const m = await import('/src/campaign/structures.ts'); return m.STRUCTURES.map((s) => [s.id, m.structureReach(s)]); }); }; return f().catch(async () => { await page.waitForTimeout(2500); return f(); }); })();
  for (let i = Number(a); i <= Math.min(Number(b), ids.length - 1); i++) {
    const [id, reach] = ids[i];
    await page.goto('http://localhost:5174/dev-blank', { waitUntil: 'commit' }); await page.evaluate(async ([id, r]) => { const m = await import('/dev/maps-page.tsx'); m.show(`house:${id}`, r, 7, 'medium', []); }, [id, reach + 3]);
    await page.waitForFunction(() => window.__apex3d && window.__apex3d.dynamic.children.some((c) => c.userData.nature), null, { timeout: 30000 }).catch(() => undefined); await page.waitForTimeout(900);
    const url = await page.evaluate((dist) => { const t = window.__apex3d, c = t.camera.clone(); c.aspect = 1.5; c.fov = 34; c.position.set(Math.sin(0.35) * Math.cos(0.95) * dist, Math.sin(0.95) * dist, Math.cos(0.35) * Math.cos(0.95) * dist); c.lookAt(0, 0.6, 0); c.updateProjectionMatrix(); t.renderer.setPixelRatio(1); t.renderer.setSize(480, 320, false); t.renderer.render(t.scene, c); const v = document.createElement('canvas'); v.width = 240; v.height = 160; v.getContext('2d').drawImage(t.renderer.domElement, 0, 0, 240, 160); return v.toDataURL('image/png'); }, 5.2 + reach * 3.6);
    fs.writeFileSync(path.join(dir, `h${String(i).padStart(2, '0')}.png`), Buffer.from(url.split(',')[1], 'base64'));
  }
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
