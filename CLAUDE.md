# CuH store — notes for Claude

Shopify theme (Horizon base, CuH brand). Agents live in `.claude/agents/` (`shopify-frontend`, `shopify-qa`).

## Mobile-first is a hard requirement

All CuH storefront UI must be mobile-first and responsive from 320px to 1920px+.

- Write base CSS for the smallest screen and enhance with `min-width` queries (750px / 990px). Never write desktop-first `max-width` overrides.
- Before reporting a change, verify it at 320, 375, 390, 430, 768, 1024, 1280, 1440 and 1920px, plus the Android sizes 360×800, 393×852 and 412×915. There must be no horizontal scroll and no clipped text.
- Standard mobile sizing:
  - Body text at least 16px; nothing under 12px.
  - Form inputs at least 16px, so iOS doesn't zoom on focus.
  - Tap targets at least 44×44 with 8px spacing; primary actions ideally 48.
  - 16–20px gutters.
  - Respect safe-area insets.
  - Don't block zoom in the viewport meta.
- The product gallery caps the main image at about 70svh so the thumbnails stay visible. Phones and tablets sitting below 70% is accepted.

## Theme dev server and the store password

The store is password-protected until launch.

- If `shopify theme dev` (127.0.0.1:9292) returns `{"error":"unauthorized"}` (401) or redirects to `/password`, the storefront session has expired. It isn't a theme bug. Check `curl -s http://127.0.0.1:9292/` before debugging theme code, then restart theme dev with `--store-password`.
- Root cause: the privacy/cookie banner sends `POST /api/unstable/graphql.json`. While the store is locked, that returns 400 "Online Store channel is locked" and sets a new `_shopify_essential` cookie, which replaces the proxy's logged-in session. This should stop once the password is removed at launch.
- For Playwright/QA:
  - Log in at `https://<store>/password` in the browser context.
  - Test on the real store domain with `?preview_theme_id=<theme id>`, not the local proxy.
  - Stub the banner call with `context.route('**/api/unstable/graphql.json*', ...)`, fulfilling it with 200 `{"data":{}}`.
  - Test checkout through the preview link.
- Ask the user for the storefront password. Never commit it.

## Shopify CLI

The CLI is pinned to 5.0.2 with auto-upgrade off (`shopify config autoupgrade off`). Don't upgrade it without asking.
