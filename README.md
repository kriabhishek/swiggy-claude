# swiggy-claude

**AI-powered Swiggy grocery ordering via Claude Code + Playwright**

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18-green?logo=node.js)](https://nodejs.org/)
[![Playwright](https://img.shields.io/badge/Playwright-automated-blue?logo=playwright)](https://playwright.dev/)
[![Claude Code](https://img.shields.io/badge/Claude%20Code-compatible-orange?logo=anthropic)](https://claude.ai/claude-code)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Tell Claude what you need from Swiggy. It searches Instamart, finds value picks, adds items to your cart, and gets out of the way before checkout. Works with natural language lists from text, WhatsApp, Gmail, URLs, or images.

---

## What it does

- **Natural language grocery lists** -- paste a text list, forward a WhatsApp message, drop a recipe URL, or share a photo of a handwritten list. Claude parses it into searchable items.
- **Real-time Instamart search** -- searches Swiggy Instamart for each item with live pricing, star ratings, review counts, and stock availability.
- **Value Optimizer** -- flags cheaper alternatives that have comparable or better reviews. You pick premium or value for each item.
- **Cart automation with verification** -- adds selected items to your Swiggy cart with pre/post item count checks to confirm nothing was missed.
- **Swiggy Food support** -- also works with Swiggy's restaurant ordering (search restaurants, browse menus).
- **Session management** -- logs in once via OTP, persists cookies for ~24 hours. No repeated logins.
- **Address selection** -- fetches your saved Swiggy addresses and lets you pick which one to deliver to.
- **No auto-checkout** -- always stops at the cart. You review totals and complete payment on your phone or browser. Never spends money without you.

---

## Example flow

```
> /swiggy "atta, milk, makhane, banana chips"

Fetching your saved addresses...
1. Home - 123 Example St, Bangalore
2. Office - 456 Tech Park, Bangalore
Which address? > Home

Searching Swiggy Instamart...

ATTA - 8 results
  VALUE PICK: Fortune Chakki Fresh 5kg - Rs 265 (4.5 stars, 12k reviews)
  YOUR MATCH: Aashirvaad Whole Wheat 5kg - Rs 299 (4.6 stars, 20k reviews)
  Pick [1-2]: > 2

MILK - 5 results
  TOP MATCH: Amul Toned Milk 1L - Rs 66 (4.4 stars, 8k reviews)
  Added automatically (clear winner)

MAKHANE - 10 results
  VALUE PICK: Nutraj Phool Makhana - Rs 154 (50% OFF, 4.3 stars)
  YOUR MATCH: KEPPS Cream & Onion - Rs 250 (4.1 stars)
  Pick [1-2]: > 1 (nice find!)

BANANA CHIPS - 6 results
  TOP MATCH: Chheda's Banana Chips 170g - Rs 75 (4.3 stars, 3k reviews)
  Added automatically (clear winner)

Adding 4 items to cart...
PRE-CHECK: Cart has 0 items
Added: Aashirvaad Atta ✓
Added: Amul Toned Milk ✓
Added: Nutraj Makhana ✓
Added: Chheda's Banana Chips ✓
POST-VERIFY: Cart has 4 items ✓

Open Swiggy to checkout. Total: ~Rs 587
```

---

## Prerequisites

- **Node.js >= 18** -- [download](https://nodejs.org/)
- **Claude Code** (Anthropic CLI) -- [install guide](https://claude.ai/claude-code)
- **A Swiggy account** with at least one saved delivery address
- **macOS or Linux** (Windows is untested)

---

## Quick start

```bash
git clone https://github.com/kriabhishek/swiggy-claude.git
cd swiggy-claude
npm run setup    # Installs Playwright + Chromium, creates data dir
npm run login    # Opens browser for Swiggy OTP login
```

Then in Claude Code:

```bash
# Copy the skill to Claude Code
cp -r skill/SKILL.md ~/.claude/skills/swiggy/SKILL.md

# Start ordering
/swiggy "milk, bread, eggs"
```

That's it. Claude handles parsing, searching, comparing, and carting.

---

## Standalone usage (without Claude Code)

You can run the Playwright scripts directly from the command line. Every mode outputs structured JSON to stdout.

```bash
# Search for a single item
node src/swiggy.js --mode search --query "milk" --address "Home"

# Batch search multiple items
node src/swiggy.js --mode batch-search --items-file examples/sample-items.json --address "Home"

# Add items to cart
node src/swiggy.js --mode batch-add --items-file examples/sample-cart.json --address "Home"

# Check current cart contents
node src/swiggy.js --mode cart --address "Home"

# List saved addresses
node src/swiggy.js --mode addresses

# Discover API endpoints (useful for debugging)
node src/swiggy.js --mode discover --headed
```

---

## Architecture

### How it works

swiggy-claude uses Playwright to automate a real Chromium browser session on swiggy.com. Instead of scraping the DOM (fragile), it intercepts Swiggy's internal API responses as the page loads. This gives structured JSON with product details, prices, ratings, and availability -- far more reliable than parsing HTML.

The Claude Code skill layer sits on top: it takes your natural language input, breaks it into search queries, calls the Playwright scripts, analyzes the results (value picks, rating comparisons), and orchestrates the cart-building flow.

### Data flow

```
User
  |
  v
Claude Code Skill (/swiggy)
  |  - Parses natural language list
  |  - Manages conversation flow
  v
Playwright Scripts (src/swiggy.js)
  |  - Launches Chromium with saved cookies
  |  - Navigates Swiggy Instamart
  |  - Intercepts API responses
  v
Swiggy Web (swiggy.com)
  |  - Search results via internal API
  |  - Cart operations via internal API
  v
Structured JSON output
  |
  v
Claude Code Skill
  |  - Scores results (Value Optimizer)
  |  - Presents options to user
  |  - Triggers add-to-cart
  v
User reviews cart on Swiggy app/web
```

### File structure

```
swiggy-claude/
├── src/
│   └── swiggy.js          # Main Playwright automation script
├── skill/
│   └── SKILL.md           # Claude Code skill definition
├── examples/
│   ├── sample-items.json   # Example batch search input
│   └── sample-cart.json    # Example batch add input
├── docs/
│   ├── API-REFERENCE.md    # Detailed mode/schema docs
│   └── TROUBLESHOOTING.md  # Common issues and fixes
├── data/                   # Created by setup (gitignored)
│   ├── cookies.json        # Swiggy session cookies
│   └── screenshots/        # Debug screenshots
├── package.json
├── LICENSE
└── README.md
```

---

## Modes reference

| Mode | Command | Description |
|------|---------|-------------|
| `discover` | `--mode discover --headed` | Opens browser visibly, records all Swiggy API endpoints hit during navigation. Useful for debugging when APIs change. |
| `search` | `--mode search --query "X"` | Search Instamart for a single item. Returns top results with price, rating, review count, offers. |
| `batch-search` | `--mode batch-search --items-file F` | Search multiple items in one session. Takes a JSON file with item names. |
| `add` | `--mode add --product-id X --qty N` | Add a single product to cart by its Swiggy product ID. |
| `batch-add` | `--mode batch-add --items-file F` | Add multiple items to cart with pre/post verification. Takes a JSON file with product IDs and quantities. |
| `cart` | `--mode cart` | Fetch current cart contents, item count, and estimated total. |
| `addresses` | `--mode addresses` | List all saved delivery addresses on the account. |

All modes except `discover` run headless by default. Add `--headed` to any mode to watch the browser.

---

## Value Optimizer

When you search for an item, the Value Optimizer scores every result and flags two picks:

**YOUR MATCH** -- the closest result to what you asked for (name similarity, brand recognition, typical size).

**VALUE PICK** -- a cheaper alternative that still holds up on quality. Flagged when:

1. **Price is at least 15% lower** than the top match
2. **Rating is within 0.3 stars** (e.g., 4.3 vs 4.6 is acceptable; 3.8 vs 4.6 is not)
3. **Review count is above 500** (enough signal to trust the rating)
4. **Active discount** gets bonus weight (a 50% off deal on a 4.3-star product is hard to ignore)

The optimizer does not auto-select. It presents both options and you pick. For items where there is no meaningful value alternative (e.g., only one brand of toned milk at your location), it skips the comparison and adds the top match directly.

Scoring weights:
- Price per unit: 40%
- Rating (stars): 25%
- Review volume: 15%
- Active offers/discounts: 15%
- Name match relevance: 5%

---

## Known limitations

- **OTP login** -- Swiggy requires phone OTP to log in. This step opens a visible browser window for you to enter the code manually. Cookies persist for ~24 hours after that.
- **Cart flakiness** -- Swiggy's React frontend occasionally drops cart operations silently. The batch-add mode runs pre/post item count checks to catch this, but always verify on your phone before checkout.
- **Quantity increment** -- incrementing quantity on items already in the cart (hitting the + button) is unreliable due to dynamic DOM updates. Better to clear cart and re-add.
- **India only** -- only works with swiggy.com (India). No support for other markets.
- **API changes** -- Swiggy can change their internal API structure at any time. If search returns 0 results unexpectedly, run `--mode discover --headed` to check if endpoints have changed.
- **Rate limiting** -- rapid successive searches may trigger Swiggy's rate limiter. Space out batch searches if you hit errors.
- **No checkout** -- by design, the tool never clicks "Place Order" or processes payment. You always complete checkout manually.

---

## Extending the skill

### Adding new list sources

The Claude Code skill accepts any text input and parses it into item names. To add a new source (Telegram, Slack, Notion):

1. Get the raw text/message content via your source's API or MCP tool
2. Pass it to Claude as a string -- the skill's parser handles comma-separated lists, bullet points, numbered lists, and freeform text
3. No code changes needed; the parsing happens in Claude's context

### Updating API parsers

When Swiggy changes their frontend:

1. Run `node src/swiggy.js --mode discover --headed` to see current API endpoints
2. Compare intercepted responses against the parser expectations in `src/swiggy.js`
3. Update the response parsing logic to match the new schema
4. Test with `--mode search --query "milk"` to verify

### Adding other grocery platforms

The architecture is platform-agnostic at the skill layer. To add Zepto, BigBasket, or Blinkit:

1. Create a new Playwright script (e.g., `src/zepto.js`) following the same mode/flag pattern
2. Implement API interception for that platform's internal endpoints
3. Output the same JSON schema so the skill layer works without changes
4. Update the skill's SKILL.md to route based on a `--platform` flag

### Customizing the Value Optimizer

Edit the scoring weights in the skill definition (`skill/SKILL.md`). The optimizer logic lives in Claude's context, not in the Playwright scripts. Adjust thresholds for:
- Minimum price difference to flag a value pick (default: 15%)
- Minimum rating threshold (default: within 0.3 stars)
- Minimum review count (default: 500)

---

## Contributing

Contributions are welcome.

1. Fork the repo
2. Create a feature branch (`git checkout -b feature/zepto-support`)
3. Make your changes
4. Test with both standalone CLI and Claude Code skill
5. Submit a pull request

If you find that Swiggy's API has changed and searches are broken, please open an issue with:
- The output of `--mode discover --headed`
- A screenshot of what Swiggy shows in the browser
- Your Node.js version (`node --version`)

---

## License

MIT -- see [LICENSE](LICENSE) for details.
