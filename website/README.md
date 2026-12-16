# Website

Static pages for the project website: home, download, license and privacy. `.github/workflows/pages.yml` publishes this folder to GitHub Pages on every push to `main` that changes it.
There is no build step. Publish the folder to any static host.

- `tests/website.test.ts` checks that every link points to a page that exists and that no page offers paid plans or pricing.
- A lawyer should review the license and privacy pages before launch.
