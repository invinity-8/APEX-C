/**
 * Contact sheets of the 3D assets (APEX 3.2). Needs `npm run dev:mock`; never targets production.
 *   node dev/gallery.cjs tiles <out.png> [id,id,…]     every battle tile's prop
 *   node dev/gallery.cjs figures <out.png> [preset,…]  figures of the library
 *   node dev/gallery.cjs spells <out.png> 'Fireball|Hex@warlock' [ms,ms,…]   a cast as a strip of pictures (holds: held in the hand)
 *   node dev/gallery.cjs mugs <out.png> 'folk=Tiefling:warlock;hair=long|…' [cols,turn,turn]   heads close up (APEX 4.4)
 */
const { chromium } = require(process.env.APEX_PLAYWRIGHT_MODULE || 'playwright');
const [, , what = 'tiles', out = 'gallery.png', list = '', colsArg = ''] = process.argv;
(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  page.on('pageerror', (e) => console.log('ERR', e.message));
  await page.goto('http://localhost:5174/dev-gallery-blank', { waitUntil: 'commit' });
  const shoot = () => page.evaluate(async ([what, list, colsArg]) => {
    const g = await import('/dev/gallery-page.ts');
    if (what === 'mugs') { const [cols, ...turns] = (colsArg || '6,0').split(',').map(Number); return g.mugs(list.split('|'), cols, turns.length ? turns : [0]); }
    if (what === 'spells' || what === 'holds') return g.spells(list.split('|'), (colsArg || '500,800,1100,1400,1800,2400').split(',').map(Number), what === 'holds');
    return g.sheet(what, list ? list.split(',') : [], Number(colsArg) || 0);
  }, [what, list, colsArg]);
  // the dev server reloads the page once after a change of the code
  const url = await shoot().catch(async () => { await page.waitForTimeout(2500); return shoot(); });
  require('fs').writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
