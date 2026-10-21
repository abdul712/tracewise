# Website

Static pages for https://tracewise.app: home, pricing, download, license, refunds and privacy.
There is no build step. Publish the folder to any static host.

- Prices and the refund window must match `PLANS` and `REFUND_DAYS` in `src/shared/editions.ts`. `tests/website.test.ts` checks this.
- The "Buy" links point to the payment provider's checkout (`buy.tracewise.app`). Set them up in Paddle or Lemon Squeezy, and send the webhook to the license server (`pro/server`).
- A lawyer must review the license, refund and privacy pages before launch.
