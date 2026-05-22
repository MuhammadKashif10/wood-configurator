# Stable ngrok local development

Use this flow when the existing Shopify app needs a stable public URL for the App URL and App Proxy.

## Local app port

The React Router/Vite dev server uses `PORT` when set, otherwise it defaults to `3000` in `vite.config.js`.

For stable ngrok development, use local port `3000` unless you intentionally run Shopify CLI with a different `--localhost-port`.

## Commands

Terminal 1:

```bash
ngrok http 3000
```

Copy the HTTPS forwarding URL from ngrok, for example:

```text
https://your-stable-domain.ngrok-free.app
```

Terminal 2:

```bash
npm run dev:shopify -- --tunnel-url=https://your-stable-domain.ngrok-free.app:3000
```

The installed Shopify CLI expects the custom tunnel format to include the local app port:

```text
https://my-tunnel-url:port
```

If you change the local port, keep the ngrok command and Shopify CLI tunnel URL port in sync.

## Shopify URLs to set manually

Do not use the random Shopify Cloudflare URL for these fields when using this flow.

Use the ngrok HTTPS origin without a trailing slash:

```text
https://your-stable-domain.ngrok-free.app
```

Place that origin in:

- `.env` `SHOPIFY_APP_URL`
- Shopify app `App URL`

Use these redirect URLs:

```text
https://your-stable-domain.ngrok-free.app/auth/callback
https://your-stable-domain.ngrok-free.app/auth/shopify/callback
https://your-stable-domain.ngrok-free.app/api/auth/callback
```

For App Proxy, the storefront path used by the theme block is:

```text
/apps/wood-configurator/api/configurator/price
```

Configure the existing Shopify app proxy so:

- Subpath prefix: `apps`
- Subpath: `wood-configurator`
- Proxy URL/base destination: `https://your-stable-domain.ngrok-free.app`

The effective proxied pricing request must resolve to:

```text
https://your-stable-domain.ngrok-free.app/api/configurator/price
```

The cart variant proxy request must resolve to:

```text
https://your-stable-domain.ngrok-free.app/api/configurator/cart-variant
```

## Notes

- Keep `wood-configurator.liquid` endpoint settings as `/apps/wood-configurator/api/configurator/price` and `/apps/wood-configurator/api/configurator/cart-variant`.
- Start ngrok before running `shopify app dev -- --tunnel-url=...`.
- This file documents the setup only; it does not relink, initialize, or update Shopify app configuration automatically.
