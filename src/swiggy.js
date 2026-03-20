#!/usr/bin/env node

const path = require('path');
const fs = require('fs');
const { login, launchBrowser, loadCookies, log, DATA_DIR } = require('./session');

const OUTPUT_DIR = path.join(DATA_DIR, 'output');
const LAST_LIST_PATH = path.join(DATA_DIR, 'last-list.json');

// ─── Arg parsing ────────────────────────────────────────────────────
function parseArgs() {
  const args = process.argv.slice(2);
  const parsed = { mode: 'help' };
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--mode':        parsed.mode = args[++i]; break;
      case '--query':       parsed.query = args[++i]; break;
      case '--product-id':  parsed.productId = args[++i]; break;
      case '--qty':         parsed.qty = parseInt(args[++i]) || 1; break;
      case '--items-file':  parsed.itemsFile = args[++i]; break;
      case '--headed':      parsed.headed = true; break;
      case '--food':        parsed.food = true; break;
      case '--address-index': parsed.addressIndex = parseInt(args[++i]); break;
      case '--address':      parsed.addressLabel = args[++i]; break;
    }
  }
  return parsed;
}

// ─── Helpers ────────────────────────────────────────────────────────
function ensureOutputDir() {
  const dir = path.join(OUTPUT_DIR, new Date().toISOString().slice(0, 10));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function screenshot(page, outputDir, label) {
  const filename = `${label.replace(/[^a-z0-9]/gi, '-').toLowerCase()}.png`;
  const filepath = path.join(outputDir, filename);
  await page.screenshot({ path: filepath, fullPage: false });
  log(`Screenshot: ${filename}`);
  return filepath;
}

async function getSession(opts = {}) {
  const url = opts.food
    ? 'https://www.swiggy.com'
    : 'https://www.swiggy.com/instamart';
  const session = await login({ headed: opts.headed || false, url });

  // Handle location modal — Swiggy shows "Share location to find the closest Instamart store"
  await handleLocationModal(session.page, opts.addressLabel || null);

  return session;
}

async function handleLocationModal(page, addressLabel) {
  await page.waitForTimeout(2000);

  // Check if location modal is present
  const modalSelectors = [
    'text=Share location to find',
    'text=share location',
    'text=Select from saved address',
    'text=detect my location',
  ];

  let modalVisible = false;
  for (const sel of modalSelectors) {
    try {
      if (await page.locator(sel).first().isVisible({ timeout: 3000 })) {
        modalVisible = true;
        break;
      }
    } catch {}
  }

  if (!modalVisible) {
    log('No location modal detected, proceeding');
    return;
  }

  log('Location modal detected — selecting saved address');

  // Click "See all" to expand full address list
  try {
    const seeAll = page.locator('text=See all').first();
    if (await seeAll.isVisible({ timeout: 3000 })) {
      await seeAll.click();
      log('Clicked "See all" to expand address list');
      await page.waitForTimeout(2000);
    }
  } catch {}

  // Take a screenshot to see what addresses are available
  await screenshot(page, ensureOutputDir(), 'address-list');

  let clicked = false;

  // If a specific address label/text was provided, search for it
  if (addressLabel) {
    log(`Looking for address: "${addressLabel}"`);
    try {
      // Try exact text match first
      const el = page.locator(`text=${addressLabel}`).first();
      if (await el.isVisible({ timeout: 3000 })) {
        await el.click();
        clicked = true;
        log(`Clicked address matching: "${addressLabel}"`);
      }
    } catch {}

    // Try partial match — search in all visible text elements
    if (!clicked) {
      try {
        const el = page.locator(`text=/${addressLabel}/i`).first();
        if (await el.isVisible({ timeout: 3000 })) {
          await el.click();
          clicked = true;
          log(`Clicked address matching (partial): "${addressLabel}"`);
        }
      } catch {}
    }
  }

  // If no specific label or label not found, try the search box in the modal
  if (!clicked) {
    try {
      const searchBox = page.locator('input[placeholder*="area"], input[placeholder*="address"], input[placeholder*="location"], input[placeholder*="search"]');
      const modalSearch = searchBox.first();
      if (await modalSearch.isVisible({ timeout: 3000 })) {
        const searchTerm = addressLabel || '';
        if (searchTerm) {
          await modalSearch.fill(searchTerm);
          log(`Typed "${searchTerm}" in address search`);
          await page.waitForTimeout(2000);

          // Click first suggestion
          const suggestion = page.locator('[class*="suggestion"], [class*="Suggestion"], [class*="result"], [class*="Result"], [class*="dropdown"] >> visible=true').first();
          if (await suggestion.isVisible({ timeout: 3000 })) {
            await suggestion.click();
            clicked = true;
            log('Clicked address search suggestion');
          }
        }
      }
    } catch {}
  }

  // Fallback: click first visible saved address
  if (!clicked) {
    const labels = ['Home', 'Office', 'Work', 'Other'];
    for (const label of labels) {
      try {
        const el = page.locator(`text=${label}`).first();
        if (await el.isVisible({ timeout: 1000 })) {
          await el.click();
          clicked = true;
          log(`Clicked address label: ${label}`);
          break;
        }
      } catch {}
    }
  }

  // Wait for modal to dismiss and page to load
  await page.waitForTimeout(4000);

  if (clicked) {
    log('Location set successfully');
  } else {
    log('WARN: Could not dismiss location modal — search may fail');
    await screenshot(page, ensureOutputDir(), 'location-modal-stuck');
  }
}

// ─── Mode: discover ─────────────────────────────────────────────────
// Open headed browser, intercept ALL network requests during manual browsing
// to discover Swiggy's API endpoints
async function modeDiscover(opts) {
  const { browser, context, page } = await getSession({ ...opts, headed: true });
  const outputDir = ensureOutputDir();
  const captured = [];

  page.on('response', async (response) => {
    const url = response.url();
    if (!url.includes('swiggy.com') && !url.includes('swiggystatic')) return;
    if (url.includes('.js') || url.includes('.css') || url.includes('.png') || url.includes('.jpg') || url.includes('.woff')) return;

    const status = response.status();
    const contentType = response.headers()['content-type'] || '';

    if (contentType.includes('json') || contentType.includes('text/html')) {
      try {
        const body = await response.text();
        if (body.length > 100) {
          captured.push({
            url,
            method: response.request().method(),
            status,
            contentType,
            bodyLength: body.length,
            bodyPreview: body.substring(0, 500),
            timestamp: new Date().toISOString(),
          });
        }
      } catch {}
    }
  });

  console.log('\n╔══════════════════════════════════════════════════════════╗');
  console.log('║  Discovery mode: Browse Swiggy normally.                ║');
  console.log('║  Search for items, add to cart, check addresses.        ║');
  console.log('║  All API calls are being recorded.                      ║');
  console.log('║  Close the browser when done (Ctrl+C or close window).  ║');
  console.log('╚══════════════════════════════════════════════════════════╝\n');

  // Wait until browser is closed
  try {
    await page.waitForEvent('close', { timeout: 600000 }); // 10 min max
  } catch {}

  // Save captured API calls
  const outFile = path.join(outputDir, 'api-discovery.json');
  fs.writeFileSync(outFile, JSON.stringify(captured, null, 2));
  log(`Captured ${captured.length} API calls → ${outFile}`);

  // Print summary
  const endpoints = [...new Set(captured.map(c => {
    try { return new URL(c.url).pathname; } catch { return c.url; }
  }))].sort();
  console.log('\n── Unique API endpoints ──');
  endpoints.forEach(e => console.log(`  ${e}`));

  console.log(JSON.stringify({ success: true, captured: captured.length, file: outFile }));
  await browser.close();
}

// ─── Mode: search ───────────────────────────────────────────────────
async function modeSearch(opts) {
  if (!opts.query) {
    console.error('ERROR: --query required for search mode');
    process.exit(1);
  }

  const { browser, context, page } = await getSession(opts);
  const outputDir = ensureOutputDir();
  const results = [];

  // Set up API interception — capture ALL JSON responses from swiggy after search
  let searchTriggered = false;
  page.on('response', async (response) => {
    if (!searchTriggered) return;
    const url = response.url();
    if (!url.includes('swiggy.com')) return;
    // Skip static assets
    if (url.match(/\.(js|css|png|jpg|svg|woff|ico)/)) return;
    try {
      const contentType = response.headers()['content-type'] || '';
      if (contentType.includes('json')) {
        const body = await response.json().catch(() => null);
        if (body) {
          results.push({ url, data: body });
        }
      }
    } catch {}
  });

  // Navigate to Instamart and search
  await page.waitForTimeout(2000);

  // Click search bar
  const searchSelectors = [
    'input[placeholder*="Search"]',
    'input[placeholder*="search"]',
    'input[type="search"]',
    '[data-testid*="search"] input',
    'input[aria-label*="Search"]',
    'input[aria-label*="search"]',
  ];

  let searchInput = null;
  for (const sel of searchSelectors) {
    try {
      const el = page.locator(sel).first();
      if (await el.isVisible({ timeout: 3000 })) {
        searchInput = el;
        break;
      }
    } catch {}
  }

  if (!searchInput) {
    // Try clicking a search icon/bar first to reveal the input
    const searchTriggers = [
      '[data-testid*="search"]',
      'div:has-text("Search for")',
      'button:has-text("Search")',
      '.search-bar',
      '[class*="SearchBar"]',
      '[class*="search-bar"]',
    ];
    for (const sel of searchTriggers) {
      try {
        const el = page.locator(sel).first();
        if (await el.isVisible({ timeout: 2000 })) {
          await el.click();
          await page.waitForTimeout(1000);
          break;
        }
      } catch {}
    }

    // Retry finding input
    for (const sel of searchSelectors) {
      try {
        const el = page.locator(sel).first();
        if (await el.isVisible({ timeout: 3000 })) {
          searchInput = el;
          break;
        }
      } catch {}
    }
  }

  if (!searchInput) {
    await screenshot(page, outputDir, 'search-input-not-found');
    console.error(JSON.stringify({ success: false, error: 'Could not find search input', screenshot: path.join(outputDir, 'search-input-not-found.png') }));
    await browser.close();
    process.exit(1);
  }

  // Type search query
  searchTriggered = true;
  await searchInput.fill('');
  await searchInput.fill(opts.query);
  log(`Searching for: ${opts.query}`);

  // Press Enter or wait for live search results
  await searchInput.press('Enter');
  await page.waitForTimeout(3000);

  // Take screenshot of results
  await screenshot(page, outputDir, `search-${opts.query}`);

  // If API interception captured results, save raw data for debugging
  if (results.length > 0) {
    log(`Captured ${results.length} API responses for search`);
    const rawFile = path.join(outputDir, `raw-api-${opts.query.replace(/[^a-z0-9]/gi, '-').toLowerCase()}.json`);
    fs.writeFileSync(rawFile, JSON.stringify(results, null, 2));
    log(`Raw API data saved to ${rawFile}`);
    const parsed = parseSearchResults(results);
    if (parsed.length > 0) {
      console.log(JSON.stringify({ success: true, query: opts.query, results: parsed, source: 'api' }));
      await browser.close();
      return;
    }
    log('API parser returned 0 results, falling back to DOM scraping');
  }

  // Fallback: scrape DOM for product cards
  log('Scraping search results from DOM');
  const domResults = await scrapeSearchResultsFromDOM(page);
  console.log(JSON.stringify({ success: true, query: opts.query, results: domResults, source: 'dom' }));
  await browser.close();
}

function parseSearchResults(apiResponses) {
  const products = [];
  for (const resp of apiResponses) {
    try {
      const cards = resp.data?.data?.cards || [];
      for (const cardWrapper of cards) {
        const card = cardWrapper?.card?.card;
        if (!card) continue;

        // Products are in gridElements.infoWithStyle.items OR directly in card.items
        const items = card?.gridElements?.infoWithStyle?.items || card?.items || [];
        for (const item of items) {
          if (typeof item === 'string') continue;
          const name = item?.displayName;
          if (!name) continue;

          const v = Array.isArray(item?.variations) ? item.variations[0] : {};
          const price = v?.price || {};
          const mrp = price?.mrp?.units || '0';
          const offerPrice = price?.offerPrice?.units || mrp;
          const discount = price?.offerApplied?.listingDescription || '';
          const weight = v?.quantity || v?.weight || v?.packDesc || price?.unitLevelPrice || '';
          const brand = v?.brandName || '';
          const inStock = v?.inStock !== false && item?.inStock !== false;
          const rating = v?.rating || {};

          products.push({
            name,
            brand,
            mrp: parseInt(mrp),
            offerPrice: parseInt(offerPrice),
            discount,
            weight,
            inStock,
            productId: item?.productId || '',
            parentProductId: item?.parentProductId || '',
            ratingValue: rating?.value || '',
            ratingCount: rating?.count || '',
          });
        }
      }
    } catch (e) {
      log(`API parse error: ${e.message}`);
    }
  }
  // Dedupe by productId
  const seen = new Set();
  return products.filter(p => {
    if (seen.has(p.productId)) return false;
    seen.add(p.productId);
    return true;
  }).slice(0, 10);
}

async function scrapeSearchResultsFromDOM(page) {
  return page.evaluate(() => {
    const products = [];

    // Strategy 1: Find product cards by looking for elements with "Add" buttons
    // and walking up to find the product container
    const addButtons = document.querySelectorAll('button');
    const productContainers = new Set();

    for (const btn of addButtons) {
      const text = btn.textContent?.trim();
      if (text === 'Add' || text === 'ADD' || text === '+') {
        // Walk up to find the product card container
        let el = btn.parentElement;
        for (let i = 0; i < 8; i++) {
          if (!el) break;
          // Product cards typically have a reasonable size and contain an image
          if (el.querySelector('img') && el.offsetHeight > 100) {
            productContainers.add(el);
            break;
          }
          el = el.parentElement;
        }
      }
    }

    for (const card of productContainers) {
      // Get all text content organized by element
      const texts = [];
      const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT, null, false);
      let node;
      while (node = walker.nextNode()) {
        const t = node.textContent?.trim();
        if (t && t.length > 1 && t.length < 200) texts.push(t);
      }

      // Find price (starts with rupee symbol or contains digits after rupee)
      const priceText = texts.find(t => /₹\s*\d/.test(t) || /^\d+$/.test(t)) || '';
      // Find weight/quantity (contains g, kg, ml, L, pack, pcs)
      const weightText = texts.find(t => /\d+\s*(g|kg|ml|l|pack|pcs|pieces|gm)\b/i.test(t)) || '';
      // Find delivery time (contains "MINS" or "mins")
      const deliveryText = texts.find(t => /mins/i.test(t)) || '';
      // Product name is usually the longest text that's not price/weight/delivery
      const nameTexts = texts.filter(t =>
        t !== priceText && t !== weightText && t !== deliveryText &&
        !/₹/.test(t) && !/^\d+$/.test(t) && !/mins/i.test(t) &&
        !/^(Add|ADD|\+|Off|OFF|Got it)$/i.test(t) && t.length > 3
      );
      const name = nameTexts.sort((a, b) => b.length - a.length)[0] || '';

      if (name) {
        products.push({
          name,
          brand: '',
          price: priceText.replace(/[^\d.]/g, ''),
          weight: weightText,
          inStock: true,
          productId: '',
          imageUrl: card.querySelector('img')?.src || '',
        });
      }
    }

    // Strategy 2: If strategy 1 found nothing, try generic approach
    if (products.length === 0) {
      // Look for any repeated card-like structures with images and prices
      const allDivs = document.querySelectorAll('div');
      const candidates = [];
      for (const div of allDivs) {
        const hasImg = div.querySelector('img');
        const text = div.textContent || '';
        const hasPrice = /₹\s*\d/.test(text);
        if (hasImg && hasPrice && div.offsetHeight > 100 && div.offsetHeight < 600 && div.offsetWidth > 100 && div.offsetWidth < 400) {
          candidates.push(div);
        }
      }

      // Dedupe overlapping containers (keep smallest)
      const filtered = candidates.filter((c, i) =>
        !candidates.some((other, j) => j !== i && c.contains(other) && c !== other)
      );

      for (const card of filtered.slice(0, 10)) {
        const text = card.textContent || '';
        const priceMatch = text.match(/₹\s*(\d+)/);
        const lines = text.split(/\n/).map(l => l.trim()).filter(l => l.length > 3);
        const name = lines.find(l => l.length > 5 && !/₹/.test(l) && !/mins/i.test(l) && !/^(Add|OFF|Got)/i.test(l)) || '';
        const weight = lines.find(l => /\d+\s*(g|kg|ml|l|pack)\b/i.test(l)) || '';

        if (name) {
          products.push({
            name,
            brand: '',
            price: priceMatch ? priceMatch[1] : '',
            weight,
            inStock: true,
            productId: '',
            imageUrl: card.querySelector('img')?.src || '',
          });
        }
      }
    }

    return products.slice(0, 10);
  });
}

// ─── Mode: batch-search ─────────────────────────────────────────────
async function modeBatchSearch(opts) {
  if (!opts.itemsFile) {
    console.error('ERROR: --items-file required for batch-search mode');
    process.exit(1);
  }

  const items = JSON.parse(fs.readFileSync(opts.itemsFile, 'utf8'));
  const { browser, context, page } = await getSession(opts);
  const outputDir = ensureOutputDir();
  const allResults = {};

  for (const item of items) {
    const query = item.item || item.query || item;
    log(`Searching for: ${query}`);

    const results = [];
    const handler = async (response) => {
      const url = response.url();
      if (!url.includes('swiggy.com')) return;
      if (url.match(/\.(js|css|png|jpg|svg|woff|ico)/)) return;
      try {
        const ct = response.headers()['content-type'] || '';
        if (ct.includes('json')) {
          const body = await response.json().catch(() => null);
          if (body) results.push({ url, data: body });
        }
      } catch {}
    };
    page.on('response', handler);

    // Navigate directly to search URL with query
    const searchUrl = `https://www.swiggy.com/instamart/search?query=${encodeURIComponent(query)}`;
    try {
      await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(5000); // Wait for API response
    } catch (e) {
      log(`Navigation failed for "${query}": ${e.message}`);
    }

    page.off('response', handler);

    let parsed = parseSearchResults(results);
    if (parsed.length === 0) {
      log(`No API results for "${query}", trying DOM scrape`);
      parsed = await scrapeSearchResultsFromDOM(page);
    }

    allResults[query] = parsed;
    await screenshot(page, outputDir, `search-${query}`);

    // Small delay between searches
    await page.waitForTimeout(1000);
  }

  console.log(JSON.stringify({ success: true, results: allResults }));
  await browser.close();
}

// ─── Mode: add ──────────────────────────────────────────────────────
async function modeAdd(opts) {
  if (!opts.productId) {
    console.error('ERROR: --product-id required for add mode');
    process.exit(1);
  }

  const qty = opts.qty || 1;
  const { browser, context, page } = await getSession(opts);
  const outputDir = ensureOutputDir();

  // Strategy 1: Find product on page and click Add
  // This assumes we're on a search results page with the product visible
  // The skill should navigate to the product first via search

  // Look for Add button near the product
  const addSelectors = [
    'button:has-text("ADD")',
    'button:has-text("Add")',
    'button:has-text("+")',
    '[data-testid*="add"]',
    '[class*="AddButton"]',
    '[class*="add-button"]',
  ];

  let added = false;
  for (const sel of addSelectors) {
    try {
      const btns = page.locator(sel);
      const count = await btns.count();
      if (count > 0) {
        await btns.first().click();
        added = true;
        log(`Clicked add button: ${sel}`);
        break;
      }
    } catch {}
  }

  if (!added) {
    // Strategy 2: Try API-based add
    try {
      const result = await page.evaluate(async (pid, q) => {
        // Attempt common Swiggy cart API patterns
        const endpoints = [
          '/dapi/cart/update',
          '/api/instamart/cart/update',
          '/mapi/cart/update',
        ];
        for (const endpoint of endpoints) {
          try {
            const resp = await fetch(endpoint, {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ product_id: pid, quantity: q }),
            });
            if (resp.ok) {
              return { success: true, endpoint, data: await resp.json() };
            }
          } catch {}
        }
        return { success: false };
      }, opts.productId, qty);

      if (result.success) {
        log(`Added via API: ${result.endpoint}`);
        added = true;
      }
    } catch {}
  }

  // Handle quantity > 1
  if (added && qty > 1) {
    for (let i = 1; i < qty; i++) {
      try {
        await page.locator('button:has-text("+")').first().click();
        await page.waitForTimeout(500);
      } catch {}
    }
    log(`Set quantity to ${qty}`);
  }

  await screenshot(page, outputDir, 'after-add');
  console.log(JSON.stringify({ success: added, productId: opts.productId, qty }));
  await browser.close();
}

// ─── Mode: batch-add ────────────────────────────────────────────────
async function modeBatchAdd(opts) {
  if (!opts.itemsFile) {
    console.error('ERROR: --items-file required for batch-add mode');
    process.exit(1);
  }

  const items = JSON.parse(fs.readFileSync(opts.itemsFile, 'utf8'));
  const { browser, context, page } = await getSession(opts);
  const outputDir = ensureOutputDir();

  // ── PRE-CHECK: Get current cart state ──
  log('PRE-CHECK: Reading current cart...');
  const preCart = await getCartContents(page);
  log(`Current cart has ${preCart.items.length} items`);
  if (preCart.items.length > 0) {
    for (const ci of preCart.items) {
      log(`  - ${ci.name} x${ci.qty} (Rs ${ci.price})`);
    }
  }

  // Build a map of what's already in cart by name (lowercase for fuzzy match)
  const cartMap = {};
  for (const ci of preCart.items) {
    cartMap[ci.name.toLowerCase()] = ci;
  }

  const results = [];

  for (const item of items) {
    const { name, query, productId, qty = 1 } = item;
    const displayName = name || query || productId;

    // Check if item is already in cart
    const existing = cartMap[displayName.toLowerCase()];
    if (existing) {
      const existingQty = parseInt(existing.qty) || 0;
      if (existingQty >= qty) {
        log(`SKIP: "${displayName}" already in cart x${existingQty} (need ${qty})`);
        results.push({ name: displayName, productId, qty, success: true, action: 'already_in_cart', existingQty });
        continue;
      } else {
        log(`"${displayName}" in cart x${existingQty}, need ${qty} more clicks to reach ${qty}`);
        // Will need to add (qty - existingQty) more — but we do this from the cart page
        // For now, flag it
        results.push({ name: displayName, productId, qty, success: false,
          action: 'needs_increment', existingQty,
          note: `Item in cart x${existingQty}, needs increment to x${qty}. Use + button on checkout page.` });
        continue;
      }
    }

    log(`Adding to cart: ${displayName} x${qty}`);

    try {
      // Navigate to search page for this product
      const searchQuery = name || query || '';
      const searchUrl = `https://www.swiggy.com/instamart/search?query=${encodeURIComponent(searchQuery)}`;
      await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(4000);

      let added = false;

      // Strategy: Find the product card with matching name, click its Add button
      // IMPORTANT: Only click if button says "Add"/"ADD", NOT if it shows a qty selector
      // (qty selector means it's already in cart — clicking could decrement)
      const addResult = await page.evaluate((targetName) => {
        const textNodes = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let node;
        while (node = walker.nextNode()) {
          if (node.textContent?.trim() === targetName) {
            textNodes.push(node);
          }
        }

        for (const textNode of textNodes) {
          let el = textNode.parentElement;
          for (let i = 0; i < 10; i++) {
            if (!el) break;
            // Look for Add button — must say "Add" or "ADD", not a number or +/-
            const buttons = el.querySelectorAll('button');
            for (const btn of buttons) {
              const text = btn.textContent?.trim();
              if (text === 'Add' || text === 'ADD') {
                btn.click();
                return { clicked: true, buttonText: text };
              }
            }
            el = el.parentElement;
          }
        }

        // Check if it's already showing a qty selector (item already in cart)
        for (const textNode of textNodes) {
          let el = textNode.parentElement;
          for (let i = 0; i < 10; i++) {
            if (!el) break;
            const buttons = el.querySelectorAll('button');
            for (const btn of buttons) {
              const text = btn.textContent?.trim();
              if (/^\d+$/.test(text) || text === '+' || text === '-') {
                return { clicked: false, alreadyInCart: true };
              }
            }
            el = el.parentElement;
          }
        }

        return { clicked: false, alreadyInCart: false };
      }, displayName);

      if (addResult.clicked) {
        added = true;
        log(`Clicked Add for: ${displayName}`);
        await page.waitForTimeout(2000);

        // For qty > 1: click the "+" button (qty - 1) more times
        // The "+" button appears after the initial Add click
        if (qty > 1) {
          for (let i = 1; i < qty; i++) {
            const incremented = await page.evaluate((targetName) => {
              const textNodes = [];
              const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
              let node;
              while (node = walker.nextNode()) {
                if (node.textContent?.trim() === targetName) {
                  textNodes.push(node);
                }
              }
              for (const textNode of textNodes) {
                let el = textNode.parentElement;
                for (let j = 0; j < 10; j++) {
                  if (!el) break;
                  const plusBtns = el.querySelectorAll('button');
                  for (const btn of plusBtns) {
                    if (btn.textContent?.trim() === '+') {
                      btn.click();
                      return true;
                    }
                  }
                  el = el.parentElement;
                }
              }
              return false;
            }, displayName);

            if (incremented) {
              log(`Incremented qty for: ${displayName} (${i + 1}/${qty})`);
            } else {
              log(`WARN: Could not increment qty for: ${displayName}`);
            }
            await page.waitForTimeout(1000);
          }
        }
      } else if (addResult.alreadyInCart) {
        log(`"${displayName}" already in cart (qty selector visible), skipping add`);
        added = true; // Don't click again
      }

      // Fallback: try clicking first visible "Add" button (NOT +/- buttons)
      if (!added) {
        try {
          const addBtn = page.locator('button:has-text("Add"), button:has-text("ADD")').first();
          const btnText = await addBtn.textContent().catch(() => '');
          if (btnText.trim() === 'Add' || btnText.trim() === 'ADD') {
            await addBtn.waitFor({ state: 'visible', timeout: 3000 });
            await addBtn.click();
            added = true;
            log(`Clicked first Add button (fallback) for: ${displayName}`);
            await page.waitForTimeout(2000);
          }
        } catch {}
      }

      results.push({
        name: displayName, productId, qty,
        success: added,
        action: added ? 'added' : 'failed',
        error: added ? undefined : 'Could not find Add button'
      });

      await screenshot(page, outputDir, `add-${displayName.substring(0, 30)}`);
    } catch (e) {
      results.push({ name: displayName, productId, qty, success: false, action: 'error', error: e.message });
      log(`Failed to add ${displayName}: ${e.message}`);
    }

    await page.waitForTimeout(1000);
  }

  // ── POST-VERIFICATION: Check cart state after all adds ──
  log('POST-VERIFICATION: Reading cart after adds...');
  const postCart = await getCartContents(page);
  log(`Cart now has ${postCart.items.length} items`);

  const verification = {
    preCartItems: preCart.items.length,
    postCartItems: postCart.items.length,
    postCart: postCart.items,
    mismatches: [],
  };

  // Check each requested item is in the post-cart
  for (const item of items) {
    const displayName = item.name || item.query || item.productId;
    const found = postCart.items.find(ci =>
      ci.name.toLowerCase().includes(displayName.toLowerCase().substring(0, 20)) ||
      displayName.toLowerCase().includes(ci.name.toLowerCase().substring(0, 20))
    );
    if (!found) {
      verification.mismatches.push({ item: displayName, issue: 'NOT_IN_CART' });
      log(`MISMATCH: "${displayName}" not found in post-cart`);
    } else {
      const foundQty = parseInt(found.qty) || 0;
      if (foundQty < (item.qty || 1)) {
        verification.mismatches.push({
          item: displayName, issue: 'WRONG_QTY',
          expected: item.qty || 1, actual: foundQty
        });
        log(`MISMATCH: "${displayName}" qty expected=${item.qty || 1} actual=${foundQty}`);
      } else {
        log(`VERIFIED: "${displayName}" x${foundQty} in cart`);
      }
    }
  }

  await screenshot(page, outputDir, 'cart-after-batch-add');

  // Save last list
  fs.writeFileSync(LAST_LIST_PATH, JSON.stringify(items, null, 2));
  log(`Saved list to ${LAST_LIST_PATH}`);

  console.log(JSON.stringify({ success: true, results, verification }));
  await browser.close();
}

// ─── Cart helpers ───────────────────────────────────────────────────

// Get cart contents by navigating to checkout and intercepting API + scraping
async function getCartContents(page) {
  const cartApiData = [];

  const handler = async (response) => {
    const url = response.url();
    if (!url.includes('swiggy.com')) return;
    if (url.match(/\.(js|css|png|jpg|svg|woff|ico)/)) return;
    try {
      const ct = response.headers()['content-type'] || '';
      if (ct.includes('json')) {
        const body = await response.json().catch(() => null);
        if (body) cartApiData.push({ url, data: body });
      }
    } catch {}
  };
  page.on('response', handler);

  // Navigate to checkout
  await page.goto('https://www.swiggy.com/instamart/checkout', {
    waitUntil: 'domcontentloaded', timeout: 30000
  });
  await page.waitForTimeout(5000);

  page.off('response', handler);

  // Parse cart from API responses
  let cartItems = [];
  let total = '';

  for (const resp of cartApiData) {
    try {
      const data = resp.data;
      // Look for cart items in various response shapes
      const findItems = (obj, path) => {
        if (!obj || typeof obj !== 'object') return;
        // Look for arrays of items with name + quantity + price patterns
        if (Array.isArray(obj)) {
          for (const item of obj) {
            if (item && typeof item === 'object' &&
                (item.displayName || item.name || item.productName) &&
                (item.quantity !== undefined || item.count !== undefined)) {
              cartItems.push({
                name: item.displayName || item.name || item.productName || '',
                qty: item.quantity || item.count || 1,
                price: item.price?.offerPrice?.units || item.offerPrice || item.price || '',
                mrp: item.price?.mrp?.units || item.mrp || '',
                productId: item.productId || item.id || '',
                weight: item.weight || item.packDesc || '',
              });
            }
          }
        }
        if (typeof obj === 'object' && !Array.isArray(obj)) {
          for (const [k, v] of Object.entries(obj)) {
            if (k === 'cartItems' || k === 'items' || k === 'products' || k === 'orderItems') {
              findItems(v, `${path}.${k}`);
            } else if (k === 'totalAmount' || k === 'toPay' || k === 'grandTotal') {
              total = String(v);
            } else {
              findItems(v, `${path}.${k}`);
            }
          }
        }
      };
      findItems(data, '');
    } catch {}
  }

  // Dedupe
  const seen = new Set();
  cartItems = cartItems.filter(item => {
    const key = item.name + item.productId;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // If API parsing failed, save raw data for debugging
  if (cartItems.length === 0 && cartApiData.length > 0) {
    const outputDir = ensureOutputDir();
    const rawFile = path.join(outputDir, 'raw-cart-api.json');
    fs.writeFileSync(rawFile, JSON.stringify(cartApiData, null, 2));
    log(`Cart API parsing returned 0 items. Raw data saved to ${rawFile}`);
  }

  return { items: cartItems, total, rawApiCount: cartApiData.length };
}

// ─── Mode: cart ─────────────────────────────────────────────────────
async function modeCart(opts) {
  const { browser, context, page } = await getSession(opts);
  const outputDir = ensureOutputDir();

  const cart = await getCartContents(page);
  await screenshot(page, outputDir, 'cart');

  console.log(JSON.stringify({ success: true, cart }));
  await browser.close();
}

// ─── Mode: addresses ────────────────────────────────────────────────
// Lists saved addresses WITHOUT selecting one — just returns the list
async function modeAddresses(opts) {
  const url = opts.food
    ? 'https://www.swiggy.com'
    : 'https://www.swiggy.com/instamart';
  const session = await login({ headed: opts.headed || false, url });
  const { browser, page } = session;
  const outputDir = ensureOutputDir();

  await page.waitForTimeout(2000);

  // Check if location modal is present and click "See all"
  try {
    const seeAll = page.locator('text=See all').first();
    if (await seeAll.isVisible({ timeout: 5000 })) {
      await seeAll.click();
      log('Clicked "See all" to expand address list');
      await page.waitForTimeout(2000);
    }
  } catch {}

  await screenshot(page, outputDir, 'addresses-full-list');

  // Scrape addresses from the expanded modal/page
  const addresses = await page.evaluate(() => {
    const addrs = [];
    // Strategy: Find all clickable elements that look like address entries
    // Address entries typically have a label (Home, Office, etc.) and detail text
    const allElements = document.querySelectorAll('div, li, a, button');

    for (const el of allElements) {
      // Skip tiny or huge elements
      if (el.offsetHeight < 30 || el.offsetHeight > 200) continue;
      if (el.offsetWidth < 150) continue;

      const text = el.textContent?.trim() || '';
      // Address entries typically contain location keywords
      if (text.length < 10 || text.length > 500) continue;

      // Look for elements that contain both a label-like short text and address details
      const children = el.children;
      if (children.length < 1) continue;

      // Check if this looks like an address card (has short label + longer address text)
      const childTexts = Array.from(children).map(c => c.textContent?.trim()).filter(t => t && t.length > 0);

      // Look for known address label patterns
      const labelPatterns = /^(Home|Office|Work|Other|Friend|Hotel|Hostel|PG|Apartment|Flat)/i;
      const hasLabel = childTexts.some(t => labelPatterns.test(t));

      // Also check if text contains typical address fragments
      const hasAddress = /\d|road|street|floor|block|sector|colony|apartment|nagar|layout|cross|main/i.test(text);

      if (hasLabel || hasAddress) {
        // Extract label (first short text) and detail (longer text)
        const shortTexts = childTexts.filter(t => t.length < 30);
        const longTexts = childTexts.filter(t => t.length >= 30);

        const label = shortTexts.find(t => labelPatterns.test(t)) || shortTexts[0] || '';
        const detail = longTexts[0] || text.substring(0, 200);

        // Avoid duplicates
        if (label && !addrs.some(a => a.label === label)) {
          addrs.push({ label, detail: detail.substring(0, 200) });
        }
      }
    }

    // Fallback: if we found nothing, try to find any text that looks like an address label
    if (addrs.length === 0) {
      const labels = ['Home', 'Office', 'Work', 'Other'];
      for (const label of labels) {
        const els = document.querySelectorAll(`*`);
        for (const el of els) {
          if (el.textContent?.trim() === label && el.offsetHeight > 0) {
            const parent = el.parentElement?.parentElement;
            const detail = parent?.textContent?.trim()?.substring(0, 200) || '';
            if (!addrs.some(a => a.label === label)) {
              addrs.push({ label, detail });
            }
            break;
          }
        }
      }
    }

    return addrs;
  });

  // Also save the screenshot path so the skill can show it if scraping fails
  const screenshotPath = path.join(outputDir, 'addresses-full-list.png');

  console.log(JSON.stringify({
    success: true,
    addresses,
    screenshotPath,
    note: addresses.length === 0 ? 'DOM scraping returned 0 addresses. Check the screenshot to see available addresses.' : ''
  }));
  await browser.close();
}

// ─── Main ───────────────────────────────────────────────────────────
const MODES = {
  discover:     modeDiscover,
  search:       modeSearch,
  'batch-search': modeBatchSearch,
  add:          modeAdd,
  'batch-add':  modeBatchAdd,
  cart:         modeCart,
  addresses:    modeAddresses,
};

async function main() {
  const opts = parseArgs();

  if (opts.mode === 'help' || !MODES[opts.mode]) {
    console.log(`
swiggy-claude — Swiggy Automation via Playwright

Usage: node src/swiggy.js --mode <mode> [options]

Modes:
  discover          Open headed browser, record all API endpoints
  search            Search for a single item (--query "milk")
  batch-search      Search for multiple items (--items-file items.json)
  add               Add item to cart (--product-id X --qty N)
  batch-add         Add multiple items to cart (--items-file cart.json)
  cart              Get current cart contents
  addresses         List saved delivery addresses

Options:
  --headed          Run in headed (visible) browser mode
  --food            Use Swiggy Food instead of Instamart
  --address "<label>" Select a saved address by label
  --address-index N Select Nth saved address
  --items-file F    Path to JSON file with items list

Data directory: ${DATA_DIR}
Override with SWIGGY_DATA_DIR environment variable.
`);
    process.exit(0);
  }

  try {
    await MODES[opts.mode](opts);
  } catch (err) {
    console.error(JSON.stringify({ success: false, mode: opts.mode, error: err.message }));
    process.exit(1);
  }
}

main();
