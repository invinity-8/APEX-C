/** Pictures of all items (dev/items3d.ts). Needs `npm run dev:mock`. node dev/items.cjs <tall|small> <out.png> [from] [to] [columns] [id,id…] – pack as WebP into public/thumbs/items-<sheet>.webp */
const { chromium } = require(process.env.APEX_PLAYWRIGHT_MODULE || 'playwright');
const [, , sheet, out, from = '0', to = '9999', cols = '0', only = ''] = process.argv;
(async () => {
  const b = await chromium.launch({ args: ['--no-proxy-server', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 300))); p.on('console', (m) => /no model|bad size/.test(m.text()) && console.log(m.text()));
  const run = async () => { await p.goto('http://localhost:5174/dev-items-blank', { waitUntil: 'commit' }); return p.evaluate(async ([s, f, t, c, o]) => { const m = await import('/dev/items3d.ts'); return m.drawSheet(s, Number(f), Number(t), Number(c) || undefined, o ? o.split(',') : undefined); }, [sheet, from, to, cols, only]); };
  const r = await run().catch(async (e) => { console.log(e.message.slice(0, 300)); await p.waitForTimeout(2500); return run(); });
  require('fs').writeFileSync(out, Buffer.from(r.url.split(',')[1], 'base64')); await b.close();
})().catch((e) => { console.error(e.message.slice(0, 500)); process.exit(1); });
