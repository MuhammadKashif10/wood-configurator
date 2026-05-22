# Phase 9 QA and Deployment Readiness

## Automated Checks

Run these before deployment:

```bash
npm run lint
npm run typecheck
npm run build
npm run qa:phase9
```

## Required Environment

- `SHOPIFY_API_KEY`
- `SHOPIFY_API_SECRET`
- `SHOPIFY_APP_URL`
- `SCOPES`
- `DATABASE_URL`
- `MYSQL_HOST`
- `MYSQL_PORT`
- `MYSQL_DATABASE`
- `MYSQL_USER`
- `MYSQL_PASSWORD`
- `MYSQL_SSL`
- `MYSQL_PRICING_TABLE`
- `CONFIGURATOR_ADMIN_PASSWORD`

## Shopify Setup

- App remains linked to the existing `Wood Configurator` app in `shopify.app.toml`.
- App proxy must route the storefront pricing path to `/api/configurator/price`.
- Theme app extension must be deployed and enabled on product templates.
- The product block `Price endpoint` setting must match the app proxy path.

## Database Readiness

- Railway MySQL table exists using the contract in `app/configurator/pricing/README.md`.
- Pricing rows are imported through `/app/pricing-import`.
- CSV import validates all rows before replacing the table.
- Duplicate configurations are rejected.

## Storefront QA

- Material changes disable invalid finishes.
- Product type changes restrict thickness, width, and depth.
- Boundary fractions are disabled at maximum dimensions.
- Custom thickness ranges require exact measurements.
- Price lookup only displays server-returned prices.
- Add to cart is blocked until a valid server price exists.
- Add to cart creates or reuses the exact-price configurator variant.
- Cart line item price matches the server-returned configured price.
- Cart line properties include manufacturing dimensions and signed price token.

## Known Checkout Constraint

Phase 10 uses the controlled variant strategy for non-Plus compatibility. The app creates or reuses
one variant per unique configured price on the dedicated configurator product, then adds that variant
to cart.

The dedicated product must remain available to the Online Store sales channel, and Shopify product
variant limits apply.
