/** Builds public/thumbs/tiles.webp (pictures of the tile library). Needs `npm run dev:mock`: node dev/atlas.cjs <folder with node_modules of the tools> */
const { chromium } = require(process.env.APEX_PLAYWRIGHT_MODULE || 'playwright'), path = require('path'), fs = require('fs');
// with a .png path instead of the folder the picture is written as PNG (to be packed as WebP by hand)
const png = /\.png$/.test(process.argv[2] ?? ''), sharp = png ? null : require(path.join(process.argv[2], 'node_modules/sharp'));
(async () => {
  const b = await chromium.launch({ args: ['--no-proxy-server', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 300)));
  const open = async () => { await p.goto('http://localhost:5174/dev-atlas-blank', { waitUntil: 'commit' }); return p.evaluate(async () => { const m = await import('/dev/gallery-page.ts'); return m.atlas(0, 999); }); };
  const url = await open().catch(async (e) => { console.log(e.message.slice(0, 300)); await p.waitForTimeout(2500); return open(); });
  if (png) { fs.writeFileSync(process.argv[2], Buffer.from(url.split(',')[1], 'base64')); await b.close(); return; }
  fs.mkdirSync('public/thumbs', { recursive: true }); await sharp(Buffer.from(url.split(',')[1], 'base64')).webp({ quality: 82, alphaQuality: 80 }).toFile('public/thumbs/tiles.webp'); console.log(fs.statSync('public/thumbs/tiles.webp').size); await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
