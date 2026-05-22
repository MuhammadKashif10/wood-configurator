# Wood Configurator

Shopify embedded app and theme app extension for pricing custom wood products on
the storefront. Customers configure material, product type, thickness bucket,
dimensions, finish, and quantity. The app looks up a MySQL price, verifies it
with a signed token, creates or reuses an exact-price Shopify variant, and adds
the configured item to cart with line item properties.

## Required Environment Variables

```text
SHOPIFY_API_KEY=
SHOPIFY_API_SECRET=
SHOPIFY_APP_URL=
SCOPES=read_products,write_products,read_publications,write_publications
DATABASE_URL="file:./dev.sqlite"

MYSQL_HOST=
MYSQL_PORT=3306
MYSQL_DATABASE=
MYSQL_USER=
MYSQL_PASSWORD=
MYSQL_SSL=true
MYSQL_SSL_REJECT_UNAUTHORIZED=true
MYSQL_CONNECTION_LIMIT=10
MYSQL_PRICING_TABLE=wood_configurator_prices

CONFIGURATOR_ADMIN_PASSWORD=
CONFIGURATOR_PRODUCT_HANDLE=wood-configurator-custom-order
CONFIGURATOR_PRODUCT_TITLE=Wood Configurator Custom Order
CONFIGURATOR_DEBUG=false
```

Set `MYSQL_SSL_REJECT_UNAUTHORIZED=false` only for a database provider that
requires it and after accepting the certificate tradeoff.

## Shopify Configuration

Before production deployment, update `shopify.app.toml` with the public app URL
and app proxy origin for that environment. The storefront theme block expects:

```text
/apps/wood-configurator/api/configurator/price
/apps/wood-configurator/api/configurator/cart-variant
```

The app uses Shopify Admin API `2025-10` and app scopes:

```text
read_products,write_products,read_publications,write_publications
```

Those scopes are used to create, activate, publish, and update the dedicated
configurator product and exact-price variants.

## Pricing CSV Contract

Pricing imports require these columns:

```text
material_type,product_type,hardware,thickness_key,depth_bucket,width_inches,price_cents,currency,active
```

Canonical product types are:

```text
slab
shelf-with-hardware
```

Exact thickness for range selections is not a pricing key. It is stored as a cart
line item property for order and manufacturing display.

## Useful Commands

```shell
npm run setup
npm run db:create-pricing-table
npm run db:import-pricing-csv
npm test
npm run dev
```
