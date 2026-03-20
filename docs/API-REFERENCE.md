# API Reference

Complete documentation for all `swiggy.js` modes, their inputs, outputs, and error handling.

All modes are invoked via:

```bash
node src/swiggy.js --mode <MODE> [flags]
```

All output is structured JSON printed to stdout. Errors are printed to stderr with a non-zero exit code.

---

## Global flags

| Flag | Required | Default | Description |
|------|----------|---------|-------------|
| `--mode` | Yes | -- | Operation mode (see sections below) |
| `--address` | Most modes | -- | Saved address name or substring (e.g., "Home", "Office") |
| `--headed` | No | `false` | Run browser visibly instead of headless |
| `--cookies` | No | `data/cookies.json` | Path to session cookies file |
| `--timeout` | No | `30000` | Navigation timeout in milliseconds |
| `--screenshot` | No | `false` | Save debug screenshots to `data/screenshots/` |

---

## Mode: `addresses`

List all saved delivery addresses on the Swiggy account.

### Command

```bash
node src/swiggy.js --mode addresses
```

### Flags

No additional flags required.

### Output schema

```json
{
  "mode": "addresses",
  "success": true,
  "addresses": [
    {
      "id": "addr_abc123",
      "name": "Home",
      "address": "123 Example St, Koramangala, Bangalore 560034",
      "lat": 12.9352,
      "lng": 77.6245
    },
    {
      "id": "addr_def456",
      "name": "Office",
      "address": "456 Tech Park, Whitefield, Bangalore 560066",
      "lat": 12.9698,
      "lng": 77.7500
    }
  ]
}
```

### Error cases

| Error | Cause | Fix |
|-------|-------|-----|
| `SESSION_EXPIRED` | Cookies are invalid or expired | Run `npm run login` to re-authenticate |
| `NO_ADDRESSES` | Account has no saved addresses | Add an address in the Swiggy app first |

---

## Mode: `search`

Search Swiggy Instamart for a single item.

### Command

```bash
node src/swiggy.js --mode search --query "toned milk" --address "Home"
```

### Flags

| Flag | Required | Description |
|------|----------|-------------|
| `--query` | Yes | Search term (item name, brand, or description) |
| `--address` | Yes | Delivery address to search from (affects availability) |
| `--limit` | No | Max results to return (default: 10) |

### Output schema

```json
{
  "mode": "search",
  "success": true,
  "query": "toned milk",
  "address": "Home",
  "resultCount": 5,
  "results": [
    {
      "productId": "pg-12345678",
      "name": "Amul Toned Milk",
      "brand": "Amul",
      "size": "1 L",
      "price": 66,
      "mrp": 66,
      "discount": null,
      "discountPercent": 0,
      "rating": 4.4,
      "reviewCount": 8200,
      "inStock": true,
      "imageUrl": "https://instamart-media.swiggy.com/...",
      "category": "Dairy"
    },
    {
      "productId": "pg-87654321",
      "name": "Mother Dairy Toned Milk",
      "brand": "Mother Dairy",
      "size": "1 L",
      "price": 62,
      "mrp": 68,
      "discount": "Rs 6 OFF",
      "discountPercent": 8.8,
      "rating": 4.2,
      "reviewCount": 3100,
      "inStock": true,
      "imageUrl": "https://instamart-media.swiggy.com/...",
      "category": "Dairy"
    }
  ]
}
```

### Error cases

| Error | Cause | Fix |
|-------|-------|-----|
| `SESSION_EXPIRED` | Cookies invalid | Run `npm run login` |
| `ADDRESS_NOT_FOUND` | No saved address matches the `--address` flag | Check with `--mode addresses` |
| `NO_RESULTS` | Search returned 0 products | Try a different search term or check if Instamart is available at this address |
| `API_PARSE_ERROR` | Swiggy changed their API response format | Run `--mode discover --headed` and update parser |
| `LOCATION_MODAL` | Swiggy is showing a location picker overlay | Address was not set correctly; check `--address` value |

---

## Mode: `batch-search`

Search multiple items in a single browser session. More efficient than calling `search` repeatedly since it reuses the same page context.

### Command

```bash
node src/swiggy.js --mode batch-search --items-file examples/sample-items.json --address "Home"
```

### Input file format (`sample-items.json`)

```json
{
  "items": [
    "atta 5kg",
    "toned milk 1L",
    "makhane",
    "banana chips"
  ]
}
```

### Flags

| Flag | Required | Description |
|------|----------|-------------|
| `--items-file` | Yes | Path to JSON file with item list |
| `--address` | Yes | Delivery address |
| `--limit` | No | Max results per item (default: 10) |

### Output schema

```json
{
  "mode": "batch-search",
  "success": true,
  "address": "Home",
  "itemCount": 4,
  "results": {
    "atta 5kg": {
      "query": "atta 5kg",
      "resultCount": 8,
      "results": [
        {
          "productId": "pg-11111111",
          "name": "Aashirvaad Whole Wheat Atta",
          "brand": "Aashirvaad",
          "size": "5 kg",
          "price": 299,
          "mrp": 310,
          "discount": "Rs 11 OFF",
          "discountPercent": 3.5,
          "rating": 4.6,
          "reviewCount": 20400,
          "inStock": true,
          "imageUrl": "https://...",
          "category": "Atta & Flours"
        }
      ]
    },
    "toned milk 1L": {
      "query": "toned milk 1L",
      "resultCount": 5,
      "results": []
    }
  }
}
```

### Error cases

Same as `search`, plus:

| Error | Cause | Fix |
|-------|-------|-----|
| `FILE_NOT_FOUND` | Items file does not exist | Check the `--items-file` path |
| `INVALID_JSON` | Items file is not valid JSON | Validate the file format |
| `PARTIAL_FAILURE` | Some items returned results, others did not | Check individual item results; `resultCount: 0` items may need different search terms |

---

## Mode: `add`

Add a single product to the cart by its Swiggy product ID.

### Command

```bash
node src/swiggy.js --mode add --product-id "pg-12345678" --qty 2 --address "Home"
```

### Flags

| Flag | Required | Default | Description |
|------|----------|---------|-------------|
| `--product-id` | Yes | -- | Swiggy product ID (from search results) |
| `--qty` | No | `1` | Quantity to add |
| `--address` | Yes | -- | Delivery address |

### Output schema

```json
{
  "mode": "add",
  "success": true,
  "product": {
    "productId": "pg-12345678",
    "name": "Amul Toned Milk",
    "qty": 2,
    "price": 66,
    "subtotal": 132
  }
}
```

### Error cases

| Error | Cause | Fix |
|-------|-------|-----|
| `PRODUCT_NOT_FOUND` | Product ID is invalid or product is no longer listed | Re-search the item to get a current product ID |
| `OUT_OF_STOCK` | Product exists but is currently unavailable | Try a different brand/variant |
| `ADD_FAILED` | DOM click did not register or cart did not update | Retry; if persistent, check with `--headed` |

---

## Mode: `batch-add`

Add multiple products to the cart with pre- and post-verification of cart item count.

### Command

```bash
node src/swiggy.js --mode batch-add --items-file examples/sample-cart.json --address "Home"
```

### Input file format (`sample-cart.json`)

```json
{
  "items": [
    { "productId": "pg-11111111", "qty": 1 },
    { "productId": "pg-22222222", "qty": 2 },
    { "productId": "pg-33333333", "qty": 1 },
    { "productId": "pg-44444444", "qty": 1 }
  ]
}
```

### Flags

| Flag | Required | Description |
|------|----------|-------------|
| `--items-file` | Yes | Path to JSON file with product IDs and quantities |
| `--address` | Yes | Delivery address |

### Output schema

```json
{
  "mode": "batch-add",
  "success": true,
  "preCheck": {
    "cartItemCount": 0
  },
  "added": [
    { "productId": "pg-11111111", "name": "Aashirvaad Atta 5kg", "qty": 1, "status": "added" },
    { "productId": "pg-22222222", "name": "Amul Toned Milk 1L", "qty": 2, "status": "added" },
    { "productId": "pg-33333333", "name": "Nutraj Makhana", "qty": 1, "status": "added" },
    { "productId": "pg-44444444", "name": "Chheda's Banana Chips", "qty": 1, "status": "added" }
  ],
  "failed": [],
  "postCheck": {
    "cartItemCount": 4,
    "expectedItemCount": 4,
    "verified": true
  },
  "estimatedTotal": 587
}
```

When items fail:

```json
{
  "mode": "batch-add",
  "success": false,
  "preCheck": { "cartItemCount": 0 },
  "added": [
    { "productId": "pg-11111111", "name": "Aashirvaad Atta 5kg", "qty": 1, "status": "added" }
  ],
  "failed": [
    { "productId": "pg-99999999", "qty": 1, "status": "OUT_OF_STOCK", "error": "Product is out of stock" }
  ],
  "postCheck": {
    "cartItemCount": 1,
    "expectedItemCount": 2,
    "verified": false
  },
  "estimatedTotal": 299
}
```

### Error cases

Same as `add`, plus:

| Error | Cause | Fix |
|-------|-------|-----|
| `VERIFICATION_MISMATCH` | Post-check cart count does not match expected count | Some adds may have silently failed; review `added` vs `failed` arrays |

---

## Mode: `cart`

View the current contents of the Swiggy cart.

### Command

```bash
node src/swiggy.js --mode cart --address "Home"
```

### Flags

| Flag | Required | Description |
|------|----------|-------------|
| `--address` | Yes | Delivery address (cart contents can vary by address/store) |

### Output schema

```json
{
  "mode": "cart",
  "success": true,
  "address": "Home",
  "itemCount": 4,
  "items": [
    {
      "productId": "pg-11111111",
      "name": "Aashirvaad Whole Wheat Atta 5kg",
      "qty": 1,
      "price": 299
    },
    {
      "productId": "pg-22222222",
      "name": "Amul Toned Milk 1L",
      "qty": 2,
      "price": 66
    }
  ],
  "subtotal": 431,
  "deliveryFee": 25,
  "discount": 0,
  "estimatedTotal": 456
}
```

### Error cases

| Error | Cause | Fix |
|-------|-------|-----|
| `EMPTY_CART` | Cart has no items (not strictly an error; `itemCount` will be 0) | -- |
| `SESSION_EXPIRED` | Cookies invalid | Run `npm run login` |

---

## Mode: `discover`

Records all API endpoints that Swiggy's frontend hits during a browsing session. Useful for debugging when the parser stops working after a Swiggy frontend update.

### Command

```bash
node src/swiggy.js --mode discover --headed
```

### Flags

| Flag | Required | Description |
|------|----------|-------------|
| `--headed` | Recommended | Run visibly so you can navigate Swiggy manually while endpoints are recorded |
| `--duration` | No | How long to record in seconds (default: 60) |
| `--output` | No | File path to save discovered endpoints (default: stdout) |

### Output schema

```json
{
  "mode": "discover",
  "success": true,
  "duration": 60,
  "endpointsFound": 23,
  "endpoints": [
    {
      "url": "https://www.swiggy.com/api/instamart/search?query=milk",
      "method": "GET",
      "status": 200,
      "responseSize": 14520,
      "timestamp": "2026-03-20T10:30:15.123Z"
    },
    {
      "url": "https://www.swiggy.com/api/instamart/home",
      "method": "GET",
      "status": 200,
      "responseSize": 45200,
      "timestamp": "2026-03-20T10:30:12.456Z"
    }
  ]
}
```

### Notes

- This mode is primarily a diagnostic tool. You typically only need it when search or cart operations start returning errors.
- Browse around Instamart manually while it records -- search for items, open product pages, add to cart -- to capture the full range of endpoints.

---

## Exit codes

| Code | Meaning |
|------|---------|
| `0` | Success |
| `1` | General error (check stderr for details) |
| `2` | Invalid arguments or missing required flags |
| `3` | Session expired / authentication required |
| `4` | API parse error (Swiggy may have changed their format) |

---

## Environment variables

| Variable | Description | Default |
|----------|-------------|---------|
| `SWIGGY_COOKIES_PATH` | Override default cookies file location | `data/cookies.json` |
| `SWIGGY_HEADLESS` | Set to `false` to always run headed | `true` |
| `SWIGGY_TIMEOUT` | Default navigation timeout (ms) | `30000` |
| `DEBUG` | Set to `swiggy:*` for verbose logging | -- |
