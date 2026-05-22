# Pricing Table Contract

Phase 5 expects the Railway MySQL pricing table to use this lookup shape:

```sql
CREATE TABLE wood_configurator_prices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  material_type VARCHAR(64) NOT NULL,
  product_type VARCHAR(64) NOT NULL,
  hardware VARCHAR(64) NOT NULL,
  thickness_key VARCHAR(32) NOT NULL,
  depth_bucket VARCHAR(32) NOT NULL,
  width_inches INT NOT NULL,
  price_cents INT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  active TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY unique_configurator_price (
    material_type,
    product_type,
    hardware,
    thickness_key,
    depth_bucket,
    width_inches
  )
);
```

The table name can be changed with `MYSQL_PRICING_TABLE`.

Pricing CSV imports use these required columns:

```text
material_type,product_type,hardware,thickness_key,depth_bucket,width_inches,price_cents,currency,active
```

`product_type` uses the same values as the storefront payload: `slab` or
`shelf-with-hardware`. Exact thickness is intentionally stored as a cart line
property only; pricing uses the selected `thickness_key` bucket/range.

## Cart Integration

Successful price lookups return a short-lived `priceToken` signed with `SHOPIFY_API_SECRET`.
The theme extension adds that token and the normalized manufacturing dimensions to line item
properties before the product form submits.

Phase 10 enforces checkout pricing by adding a dedicated configurator product variant to cart.
The storefront submit handler sends the signed price token back through the app proxy, the server
verifies the token, re-runs the authoritative MySQL lookup, creates or reuses a variant whose price
matches the lookup, and returns that variant ID for `/cart/add.js`.

Operational limits:

- The dedicated product must be active and available to the Online Store sales channel.
- One variant is created per unique currency/price combination.
- Shopify variant limits still apply to the dedicated configurator product.
