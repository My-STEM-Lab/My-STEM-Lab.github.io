/**
 * Renders poster/poster.html to MyStemLab_Poster.png at A4 / 200 DPI.
 *
 * Prices come from the `pricing:` block in _config.yml — the same single source
 * the website uses — so the poster can never drift from the site. Each row in
 * poster.html carries data-tier="<match value from _config.yml>"; the amounts
 * written into that file are only a preview for viewing it directly.
 *
 * One-off setup:   npm install playwright
 * Then, any time:  node poster/render.js
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

/** Pull { "<match>": "<price>" } out of the pricing: block in _config.yml. */
function readPricing(configPath) {
  const text = fs.readFileSync(configPath, 'utf8');
  const block = text.match(/^pricing:\n((?:[ \t]+.*\n|\n)*)/m);
  if (!block) throw new Error(`No "pricing:" block found in ${configPath}`);

  const tiers = {};
  // The block starts straight at "  - level: ...", so there is no empty leading
  // chunk to discard — splitting on the list dashes yields one entry each.
  for (const entry of block[1].split(/^\s*-\s+/m).filter((e) => e.trim())) {
    const strip = (s) => s.replace(/\s+#.*$/, '').replace(/^["']|["']$/g, '').trim();
    const m = /^\s*match:\s*(.+)$/m.exec(entry);
    const p = /^\s*price:\s*(.+)$/m.exec(entry);
    if (m && p) tiers[strip(m[1])] = strip(p[1]);
  }
  if (Object.keys(tiers).length === 0) {
    throw new Error('Parsed the pricing: block but found no match:/price: pairs');
  }
  return tiers;
}

(async () => {
  const root = path.resolve(__dirname, '..');
  const tiers = readPricing(path.join(root, '_config.yml'));

  // CHROMIUM_PATH lets you point at an existing browser; normally not needed.
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}
  );
  const page = await browser.newPage({ viewport: { width: 1654, height: 2339 } });

  await page.goto('file://' + path.join(root, 'poster', 'poster.html'));
  await page.waitForLoadState('networkidle');

  // Write the config prices into the poster before capturing.
  const result = await page.evaluate((tiers) => {
    const applied = [];
    const unknown = [];
    document.querySelectorAll('.price-row[data-tier]').forEach((row) => {
      const key = row.dataset.tier;
      const amt = row.querySelector('.amt');
      if (!(key in tiers) || !amt) { unknown.push(key); return; }
      // .amt is "£25 <span>/ hr</span>" — replace only the leading text node.
      amt.childNodes[0].nodeValue = tiers[key] + ' ';
      applied.push(key + ' = ' + tiers[key]);
    });
    return { applied, unknown, rows: document.querySelectorAll('.price-row').length };
  }, tiers);

  if (result.unknown.length) {
    throw new Error(
      `No price in _config.yml for tier(s): ${result.unknown.join(', ')}. ` +
      `Known tiers: ${Object.keys(tiers).join(', ')}`
    );
  }
  if (result.applied.length !== result.rows) {
    throw new Error(
      `${result.rows} price rows in poster.html but only ${result.applied.length} ` +
      `carry a data-tier that matched _config.yml — refusing to render a stale poster.`
    );
  }

  // Give the webfonts a moment to settle before capturing.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);

  await page.screenshot({
    path: path.join(root, 'MyStemLab_Poster.png'),
    clip: { x: 0, y: 0, width: 1654, height: 2339 },
  });

  await browser.close();
  console.log('Prices from _config.yml: ' + result.applied.join(' · '));
  console.log('Wrote MyStemLab_Poster.png');
})();
