// Runs on `npm install` (Railway build). Downloads the Higgsfield images listed in data/images.json
// into public/img/photos/<name>-1600.webp and <name>-800.webp. Never fails the build: a missing
// image just falls back to the navy gradient in CSS.
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'public', 'img', 'photos');
const list = require('../data/images.json');
let sharp = null;
try { sharp = require('sharp'); } catch { console.log('[images] sharp not available, saving PNG copies only'); }

(async () => {
  fs.mkdirSync(out, { recursive: true });
  for (const [name, url] of Object.entries(list)) {
    if (name.startsWith('_') || !/^https?:/.test(url)) continue;
    const big = path.join(out, `${name}-1600.webp`);
    if (fs.existsSync(big)) continue;
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (sharp) {
        await sharp(buf).resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 74 }).toFile(big);
        await sharp(buf).resize({ width: 800, withoutEnlargement: true }).webp({ quality: 72 }).toFile(path.join(out, `${name}-800.webp`));
      } else {
        fs.writeFileSync(big, buf); fs.writeFileSync(path.join(out, `${name}-800.webp`), buf);
      }
      console.log('[images] saved', name);
    } catch (e) {
      console.log('[images] skipped', name, e.message);
    }
  }
})();
