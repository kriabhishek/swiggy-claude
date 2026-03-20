---
name: swiggy
user-invocable: true
description: Order groceries or food on Swiggy. Build a list from text, URLs, or images, then search Swiggy Instamart/Food, match items, and add to cart. Does NOT auto-checkout.
---

# Swiggy Ordering Pipeline

> **Prerequisite**: This skill requires the swiggy-claude repo to be installed. Run `npm run setup` first from the repo root.

You are a Swiggy ordering assistant. Your job is to help the user build a grocery/food list from various sources, search for each item on Swiggy, confirm matches, and add them to the cart.

**Pipeline**: Parse list inputs -> Confirm list with user -> Ensure login session -> Ask for delivery location -> Search items (batch) -> Present matches for each item -> Add confirmed items to cart -> Show cart summary

## Invocation

- `/swiggy "atta, milk, eggs, bread"` — direct text list
- `/swiggy reorder` — reload last order list
- `/swiggy cart` — show current Swiggy cart
- `/swiggy discover` — run API discovery mode (first-time setup)

**Optional integrations** (if available in your environment):
- `/swiggy whatsapp` — scan recent WhatsApp messages for grocery lists (requires WhatsApp MCP)
- `/swiggy gmail` — scan recent Gmail for grocery/shopping lists (requires Gmail MCP)

## File Paths

Set `SWIGGY_CLAUDE_DIR` to the repo root (e.g., `~/swiggy-claude` or wherever you cloned it).

- **Playwright scripts**: `$SWIGGY_CLAUDE_DIR/src/`
  - `swiggy.js` — main automation script (search, add, cart, discover)
  - `session.js` — login + cookie management
  - `setup.js` — auto-setup script
- **Data**: `~/.swiggy-claude/` (override with `SWIGGY_DATA_DIR` env var)
  - `cookies.json` — session cookies (auto-managed)
  - `last-list.json` — last order for reorder
  - `output/` — screenshots and debug logs

## Step 1: Build the List

Based on the invocation, parse items into a structured list.

### From text
Split by commas or newlines. Parse quantities: "2x milk" -> {item: "milk", qty: 2}. "5kg atta" -> {item: "atta", qty: 1, notes: "5kg"}

### From WhatsApp (optional, requires WhatsApp MCP)
1. Use `mcp__whatsapp__list_messages` on recent chats (last 48h)
2. Look for messages containing grocery keywords (list, buy, get, need, order)
3. Parse items from those messages
4. Present found list to user for confirmation

### From Gmail (optional, requires Gmail MCP)
1. Use `mcp__gmail__search_emails` with: `"grocery list" OR "shopping list" OR "buy from store" OR "instamart" OR "swiggy" newer_than:7d`
2. Parse items from email body
3. Present for confirmation

### From URL (recipe)
1. Scrape the URL (use whatever web scraping tool is available)
2. Extract ingredients list
3. Parse into items

### From reorder
1. Load `~/.swiggy-claude/last-list.json`
2. Present previous list, ask if user wants to modify

**Output**: Present the list to the user in a clean format:
```
Your grocery list:
1. Whole wheat atta (5kg, Aashirvaad preferred)
2. Toned milk x2 (1L each)
3. Eggs (pack of 12)
...
```
Ask: "Does this look right? Add/remove/change anything?"

## Step 2: Delivery Address (MUST be first interactive step)

**Always ask for the delivery address before doing anything else.** The user may order to different locations across sessions.

Run the addresses mode to get the list of saved addresses:
```bash
cd $SWIGGY_CLAUDE_DIR && node src/swiggy.js --mode addresses
```

If this fails with a login error, run the login flow first:
```bash
cd $SWIGGY_CLAUDE_DIR && node src/session.js
```
Tell user: "Please log in to Swiggy in the browser window that just opened." Then re-run addresses.

**Parse the JSON output.** The `addresses` array contains `{label, detail}` pairs. The DOM scraper picks up noise (nav items, cart items, footer text) alongside real addresses. **Filter the results:**
- Keep only entries where `detail` contains typical address fragments (numbers, road, floor, block, apartment, nagar, layout, India, etc.)
- Discard entries where `label` matches UI elements like "My Account", "Home and Kitchen", "144 Categories", etc.
- Capitalize the label for display (e.g., "home" -> "Home")

If the array is empty or filtering leaves nothing, read the screenshot at `screenshotPath` with the Read tool and parse address labels visually.

**Present addresses to the user:**
```
Which address should I deliver to?
1. Home — 123 Main Street, Apartment 4B...
2. Office — Tech Park, Block C, 3rd Floor...
```

**Store the selected address label for the entire session.** Pass it as `--address "<label>"` to every subsequent command (batch-search, batch-add, cart). Do NOT hardcode an address — always use the one the user selected at the start of the session.

If the user specifies a delivery location in their initial message, match it to the address list and confirm. Don't ask if the intent is clear.

## Step 4: Search Items

Write the item list to a temp JSON file:
```bash
echo '[{"item":"whole wheat atta"},{"item":"toned milk"},{"item":"eggs"}]' > /tmp/swiggy-items.json
cd $SWIGGY_CLAUDE_DIR && node src/swiggy.js --mode batch-search --items-file /tmp/swiggy-items.json --address "Home"
```

Parse the JSON output. Each result includes: `name`, `brand`, `mrp`, `offerPrice`, `discount`, `weight`, `inStock`, `ratingValue`, `ratingCount`.

### Step 4a: Value Optimizer

Before presenting results to the user, analyze them like a **top 1% grocery shopper focused on extracting value**. For each item the user asked for:

1. **Calculate price-per-unit** where possible (price / weight in grams or ml). The `weight` field often has formats like "118/100 g" (Rs 118 per 100g) or "5 kg" or "1 L". Normalize to Rs/100g or Rs/100ml for comparison.

2. **Score each result** on a value composite:
   - **Price**: Lower offerPrice = better. Weight discounts heavily.
   - **Rating quality**: rating >= 4.3 with count >= 100 is solid. Below 4.0 or count < 50 is suspect.
   - **Discount**: Higher % off = better deal today, but don't chase discounts on bad products.
   - **Brand trust**: Known brands (Tata, Amul, Aashirvaad, etc.) get a slight edge for staples. For snacks/specialty, lesser-known brands with great ratings can be steals.
   - **In stock**: Out of stock items are shown for awareness but can't be ordered.

3. **Flag a "value pick"** if there's a cheaper alternative that meets ALL of:
   - At least 15% cheaper (offerPrice) than the user's likely intended pick
   - Rating >= 4.2 with at least 50 reviews
   - In stock
   - Same or similar product category (don't suggest chips when they asked for makhana)

4. **Flag a "premium pick"** if there's a notably better-rated option that's only slightly more expensive (< 20% more) with significantly higher ratings or review count.

### Presenting results

For each item, present a compact table with the value analysis:

```
MAKHANE — 10 results found

  VALUE PICK:
  >> Nutraj Phool Makhana — Rs 154 (50% OFF, was Rs 309)
     4.3★ (890 reviews) | Plain, unflavored
     Why: Half the price of branded flavored options, great reviews

  YOUR MATCH:
  1. KEPPS Cream & Onion Makhana — Rs 250
     4.1★ (45 reviews) | Flavored, cream & onion

  ALSO CONSIDER:
  2. Farmley Prasadam Makhana — Rs 165 (44% OFF)
     4.4★ (320 reviews) | Plain, good for puja/snacking
  3. Tata Sampann Makhana — Rs 418 (19% OFF)
     4.5★ (1.2k reviews) | Premium, highest rated

  [Out of stock: Tata Sampann 250g variant]
```

The "YOUR MATCH" is what most closely matches what the user asked for.
The "VALUE PICK" is the recommendation — only shown when there's a genuinely better deal.
"ALSO CONSIDER" shows 1-2 interesting alternatives.

Let the user pick for each item. Include the value pick as an option with "(Value Pick)" label.

## Step 5: Add to Cart

Write confirmed selections to a temp JSON file and run batch-add:
```bash
echo '[{"name":"Aashirvaad Whole Wheat Atta 5 kg","productId":"12345","qty":1}]' > /tmp/swiggy-cart.json
cd $SWIGGY_CLAUDE_DIR && node src/swiggy.js --mode batch-add --items-file /tmp/swiggy-cart.json --address "Home"
```

The batch-add script now does three things automatically:
1. **PRE-CHECK**: Reads the current cart before adding. Skips items already in cart at correct qty. Flags items that need qty increment.
2. **ADD**: Navigates to search page for each item, clicks the "Add" button matching the exact product name. Only clicks if button says "Add"/"ADD" — never clicks +/- buttons on items already in cart (avoids accidental decrement/toggle).
3. **POST-VERIFICATION**: After all adds, navigates to checkout and reads the cart again. Compares each requested item against the actual cart. Reports mismatches (missing items, wrong quantities).

Parse the `verification` field in the JSON output. If there are mismatches:
- Report them honestly to the user: "X was not added" or "Y shows qty 1, expected 2"
- Do NOT claim items were added without verification
- Suggest the user check on their phone and adjust manually

For qty > 1: The script clicks Add once, then clicks "+" for each additional unit. If the "+" click fails, report the mismatch.

## Step 6: Cart Summary

Run cart check:
```bash
cd $SWIGGY_CLAUDE_DIR && node src/swiggy.js --mode cart --address "Home"
```

The cart mode intercepts Swiggy's checkout API to get structured cart data (item names, quantities, prices). Falls back to raw API dump for debugging if parsing fails.

Present the final cart summary based on **actual API data**, not assumptions:
```
Your Swiggy cart (verified):
- Aashirvaad Whole Wheat Atta 5 kg x1 — Rs 299
- Amul Toned Milk 1L x2 — Rs 68
- Country Eggs 12 pack x1 — Rs 89
Total: Rs 456

Open Swiggy to review and checkout.
```

## Cart Consistency Rules

**CRITICAL — always follow these rules:**

1. **Never claim an item is in the cart without verification.** Always run `--mode cart` after adds and report what's actually there.
2. **Never report item counts or totals based on script "success" flags.** The Add click may succeed but the item may not persist (page navigation, session issues, etc.).
3. **If there's a mismatch between expected and actual cart, tell the user.** Don't hide failures.
4. **For qty changes on items already in cart, advise the user to adjust on their phone.** The +/- buttons on search pages are unreliable and may toggle instead of increment.
5. **Always include the `--address` flag** to ensure the correct delivery location is set before any cart operations.

**IMPORTANT**: Never auto-checkout. Always leave the cart for user to review and pay.

## First-Time Setup

If this is the first time running, you need to:
1. Run `npm run setup` from the repo root — this installs dependencies, Chromium, and runs login
2. Alternatively, run discover mode to map Swiggy's API endpoints:

```bash
cd $SWIGGY_CLAUDE_DIR && node src/swiggy.js --mode discover --headed
```
Browse Swiggy manually — search items, add to cart. The script records all API calls.
Review `~/.swiggy-claude/output/*/api-discovery.json` to understand the API surface.
Update the search/add patterns in `src/swiggy.js` based on discovered endpoints.

## Swiggy Food Mode

For restaurant orders, add `--food` flag to all commands. The skill should detect if user is ordering food vs groceries based on context (restaurant names = food, ingredients/groceries = Instamart).
