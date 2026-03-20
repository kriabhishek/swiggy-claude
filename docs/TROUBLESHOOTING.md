# Troubleshooting

Common issues and how to fix them.

---

## Login and session issues

### "Login timeout" or browser window not appearing

**Symptom**: `npm run login` seems to hang, or you never see a browser window.

**Cause**: The browser window may have opened behind other windows, or Playwright failed to launch Chromium.

**Fix**:
1. Check if a Chromium window is open behind your other windows (Cmd+Tab on macOS)
2. If no window appeared, run with verbose logging: `DEBUG=swiggy:* npm run login`
3. Make sure Chromium was installed: `npx playwright install chromium`
4. On macOS, you may need to clear the quarantine flag: `xattr -c ~/.cache/ms-playwright/chromium-*/chrome-mac/Chromium.app`

### "Session expired" errors

**Symptom**: Commands that were working earlier now fail with `SESSION_EXPIRED`.

**Cause**: Swiggy session cookies expire after approximately 24 hours.

**Fix**:
1. Delete the old cookies: `rm data/cookies.json`
2. Re-login: `npm run login`
3. Verify the session works: `node src/swiggy.js --mode addresses`

### OTP not being sent

**Symptom**: The login page loads but you never receive an SMS OTP.

**Cause**: This is a Swiggy-side issue, not a tool issue.

**Fix**:
1. Make sure the phone number is correct and has active service
2. Try logging in through the normal Swiggy app/website to confirm OTP works
3. Wait a few minutes and retry -- Swiggy sometimes rate-limits OTP requests

---

## Search issues

### "Could not find search input" or search not working

**Symptom**: Search mode fails immediately after page load.

**Cause**: Swiggy is showing a location/address selection modal that covers the search bar.

**Fix**:
1. Verify your address flag is correct: `node src/swiggy.js --mode addresses`
2. Use the exact address name as shown in the output (case-sensitive)
3. If the problem persists, run with `--headed` to see what the page looks like
4. Take a screenshot for debugging: `node src/swiggy.js --mode search --query "milk" --address "Home" --screenshot --headed`

### "API parser returned 0 results" but items exist on Swiggy

**Symptom**: Search returns `resultCount: 0` for items you can see on the Swiggy website.

**Cause**: Swiggy changed their API response format and the parser no longer matches.

**Fix**:
1. Run discover mode to see current API structure:
   ```bash
   node src/swiggy.js --mode discover --headed
   ```
2. Manually search for the item in the headed browser while discover runs
3. Compare the intercepted API response against the parser expectations in `src/swiggy.js`
4. Update the response parsing logic to match the new schema
5. If you can't fix it yourself, [open an issue](https://github.com/kriabhishek/swiggy-claude/issues) with the discover output

### Search returns products from wrong category

**Symptom**: Searching "milk" returns milkshakes or milk powder instead of liquid milk.

**Cause**: Swiggy's search is broad by default. The search term may need refinement.

**Fix**:
1. Be more specific: use "toned milk 1L" instead of "milk"
2. Include the brand name if you have a preference: "amul toned milk"
3. The Claude Code skill handles this automatically by refining vague search terms

---

## Cart issues

### Items not being added to cart

**Symptom**: `batch-add` reports items as added but `postCheck` shows fewer items than expected.

**Cause**: Swiggy's React DOM can be slow to update, and click events may not register.

**Fix**:
1. Run the add again with `--headed` to watch what happens
2. Check if the items are out of stock (the button may say "Notify Me" instead of "Add")
3. Try adding items one at a time with `--mode add` to isolate which item fails
4. Always verify the final cart on your Swiggy app/phone before checkout

### Quantity increment not working

**Symptom**: Trying to increase quantity of an item already in the cart does not work.

**Cause**: The + button in Swiggy's cart uses dynamic selectors that are hard to target reliably.

**Fix**:
1. This is a known limitation. The workaround is to clear your cart on Swiggy first, then re-add all items with the correct quantities in a single `batch-add`
2. For critical quantity needs, verify and adjust manually on the Swiggy app

### "Cart shows items from a different store"

**Symptom**: Cart has items but they are from a previous order or different Instamart store.

**Cause**: Swiggy maintains separate carts per store. Changing your address may switch the active store.

**Fix**:
1. Clear the cart on Swiggy (app or website) before starting a new order
2. Make sure you are using the correct `--address` flag for your intended delivery location

---

## Setup issues

### "Playwright not found" or "Cannot find module"

**Symptom**: Running any command fails with a module resolution error.

**Fix**:
1. Run the setup script: `npm run setup`
2. If that fails, install manually:
   ```bash
   npm install
   npx playwright install chromium
   ```
3. Verify: `npx playwright --version`

### "data/ directory missing"

**Symptom**: Errors about cookies file not found.

**Fix**:
```bash
mkdir -p data/screenshots
```
Or just re-run `npm run setup`.

### Node.js version too old

**Symptom**: Syntax errors on startup (unexpected token, etc.)

**Fix**: swiggy-claude requires Node.js 18 or later.
```bash
node --version  # Should be >= 18
```
Install the latest LTS from [nodejs.org](https://nodejs.org/) or use `nvm`:
```bash
nvm install 18
nvm use 18
```

---

## Screenshots show wrong page

**Symptom**: Debug screenshots saved by `--screenshot` show a blank page, the Swiggy homepage instead of Instamart, or a completely unrelated page.

**Cause**: Usually an address/location issue. If the address is not set correctly, Swiggy redirects to its homepage or shows a location picker.

**Fix**:
1. List your addresses first: `node src/swiggy.js --mode addresses`
2. Use the exact name from that output
3. If screenshots still look wrong, the session may be expired: re-login with `npm run login`

---

## Performance tips

- **Batch search is faster than sequential single searches** -- always prefer `batch-search` over calling `search` in a loop
- **Headless is faster than headed** -- only use `--headed` for debugging
- **Don't search too fast** -- if you hit rate limits, add a few seconds between operations
- **Reuse sessions** -- cookies last ~24 hours, so log in once per day

---

## Getting more help

If your issue is not listed here:

1. Run the failing command with `--headed --screenshot` and check the screenshots in `data/screenshots/`
2. Run with `DEBUG=swiggy:*` for verbose logging
3. Check if Swiggy itself is working (try ordering through the app)
4. [Open an issue](https://github.com/kriabhishek/swiggy-claude/issues) with:
   - The command you ran
   - The error output
   - Your Node.js version
   - Whether Swiggy works normally in your browser
