const path = require('path');
const fs = require('fs');

// ─── Dependency check ──────────────────────────────────────────────
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch (e) {
  console.error(`
ERROR: playwright is not installed.

To install, run:
  cd ${path.resolve(__dirname, '..')} && npm install

Or install globally:
  npm install -g playwright
  npx playwright install chromium
`);
  process.exit(1);
}

// ─── Config ────────────────────────────────────────────────────────
const DATA_DIR = process.env.SWIGGY_DATA_DIR || path.join(process.env.HOME, '.swiggy-claude');
const COOKIES_PATH = path.join(DATA_DIR, 'cookies.json');
const COOKIE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

function log(msg) {
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 19);
  console.log(`[${ts}] ${msg}`);
}

function areCookiesFresh() {
  try {
    const stat = fs.statSync(COOKIES_PATH);
    return (Date.now() - stat.mtimeMs) < COOKIE_MAX_AGE_MS;
  } catch {
    return false;
  }
}

function loadCookies() {
  try {
    return JSON.parse(fs.readFileSync(COOKIES_PATH, 'utf8'));
  } catch {
    return null;
  }
}

function saveCookies(cookies) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(COOKIES_PATH, JSON.stringify(cookies, null, 2));
  log(`Saved ${cookies.length} cookies to ${COOKIES_PATH}`);
}

async function launchBrowser(headed = false) {
  const browser = await chromium.launch({
    headless: !headed,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--no-sandbox',
      '--disable-setuid-sandbox',
    ],
    slowMo: headed ? 50 : 0,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
  });

  // Mask webdriver detection
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
  });

  return { browser, context };
}

async function isLoggedIn(page) {
  try {
    // Check for Swiggy logged-in indicators
    // After login, Swiggy shows user name or account icon instead of login button
    const loginBtn = page.locator('a:has-text("Sign in"), button:has-text("Sign in"), a:has-text("Log in"), button:has-text("Log in")').first();
    const isLoginVisible = await loginBtn.isVisible({ timeout: 3000 }).catch(() => false);
    return !isLoginVisible;
  } catch {
    return false;
  }
}

async function login(opts = {}) {
  const { headed = true, url = 'https://www.swiggy.com/instamart' } = opts;

  // Try reusing existing cookies
  if (areCookiesFresh()) {
    log('Found fresh cookies, testing session...');
    const { browser, context } = await launchBrowser(false);
    const cookies = loadCookies();
    await context.addCookies(cookies);
    const page = await context.newPage();

    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(3000);

      if (await isLoggedIn(page)) {
        log('Session is valid, reusing cookies');
        return { browser, context, page, fresh: false };
      }
      log('Session expired, need fresh login');
    } catch (e) {
      log(`Cookie test failed: ${e.message}`);
    }
    await browser.close();
  }

  // Fresh login required — must be headed for OTP
  log('Opening headed browser for login...');
  const { browser, context } = await launchBrowser(true);
  const page = await context.newPage();

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(2000);

  console.log('\n╔══════════════════════════════════════════════════╗');
  console.log('║  Please log in to Swiggy in the browser window  ║');
  console.log('║  Enter your phone number and OTP                ║');
  console.log('║  You have 5 minutes...                          ║');
  console.log('╚══════════════════════════════════════════════════╝\n');

  // Wait for login to complete — detect URL change or logged-in state
  const startTime = Date.now();
  const timeout = 300000; // 5 minutes

  while (Date.now() - startTime < timeout) {
    await page.waitForTimeout(3000);
    if (await isLoggedIn(page)) {
      log('Login detected!');
      break;
    }
  }

  if (!(await isLoggedIn(page))) {
    log('Login timeout — closing browser');
    await browser.close();
    throw new Error('Login timeout after 5 minutes');
  }

  // Save cookies
  await page.waitForTimeout(2000); // Let cookies settle
  const cookies = await context.cookies();
  saveCookies(cookies);

  return { browser, context, page, fresh: true };
}

// CLI entrypoint
if (require.main === module) {
  const args = process.argv.slice(2);
  const url = args.includes('--food')
    ? 'https://www.swiggy.com'
    : 'https://www.swiggy.com/instamart';

  login({ headed: true, url })
    .then(({ browser, page }) => {
      log('Login successful! Cookies saved.');
      console.log(JSON.stringify({ success: true, cookiesPath: COOKIES_PATH }));
      return browser.close();
    })
    .catch(err => {
      console.error(JSON.stringify({ success: false, error: err.message }));
      process.exit(1);
    });
}

module.exports = { login, launchBrowser, saveCookies, loadCookies, areCookiesFresh, log, DATA_DIR };
