# Chiehark Website

[![Verify](https://github.com/Chiehark/Chiehark-Website/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/Chiehark/Chiehark-Website/actions/workflows/verify.yml) [![MIT](https://img.shields.io/badge/license-MIT-91335b)](LICENSE)

[中文](README.md) · [Verification notes](verification/REPORT.md) · [Deployment checklist](verification/DEPLOY.md)

A bilingual blog, invite-only account center and the native EmDash dashboard share a Better Auth session across two hosts.

## Appearance and social links

Blog and Account share typography, controls and light, dark and system themes. Decorative motion respects the device's reduced motion setting. The dashboard keeps the native EmDash routes, permissions and data.

Enter handles or HTTPS profile URLs in the EmDash site settings. Both footers show configured profiles for X, GitHub, Facebook, Instagram, YouTube and LinkedIn. Empty fields, invalid URLs and unrelated hosts are skipped. The source link opens the repository separately from the personal GitHub profile.

## Run locally

Use Node.js 26 and npm 11. No cloud account is needed for the local preview.

```sh
git clone https://github.com/Chiehark/Chiehark-Website.git
cd Chiehark-Website
npm ci
npm run check
npm run local:preview
```

Open [the English blog](http://localhost:4321/en/) or [Chiehark Account](http://localhost:4321/account?lang=en). Request a sign-in link for `admin@example.test`. Run `npm run mailbox` locally and open the latest link within 15 minutes. Treat its output as a secret. The local mailbox sends no real email.

Use the account center to invite a second `@example.test` address and choose its role. In a separate browser profile request a link and run `npm run mailbox -- writer@example.test` to read the latest message for that address. Use [EmDash](http://localhost:4321/_emdash/admin/) for content and publishing.

Stop with `npx astro preview stop`. For live editing run `npm run dev`, then `npm run setup` in another terminal on first use. Keep the generated `.dev.vars`, local state and test mail on your machine.

## Access and publishing

Visitors can read published posts and discussions. Members share bookmarks and comments across both versions of an article. Contributors submit a specific revision for review. Further edits require resubmission. Authors can publish their own work. Editors handle reviews and site content. Administrators also manage roles, invitations and site tasks. Sensitive account operations require fresh verification.

The scheduled worker can translate published content when Workers AI is enabled. Readers see the source until a translation is ready. Published human translations take priority. Account deletion offers separate retention choices for published work and comments.

## Development

This project builds on the [EmDash Cloudflare blog template](https://github.com/emdash-cms/emdash/tree/9787470108ded8a82d9a10b15e5953044ea48c46/templates/blog-cloudflare), Astro, React, Better Auth, Workers, D1 and R2. The install and build hooks adapt the pinned EmDash packages for external authentication, query isolation and native dashboard extensions. They stop when the expected upstream code changes. Review these integration points before upgrading.

After building, run `npm run scheduled` to exercise the Worker in an isolated Miniflare instance. Use a disposable, seeded local preview for `npm run integration`, `npm run e2e` and the seven-workflow benchmark. These commands write test data. The default browser is Chrome. For Playwright Chromium, run `npx playwright install chromium` followed by `CI=1 npm run e2e`. Install the other engines with `npx playwright install firefox webkit` and run `npm run e2e:cross`. The virtual passkey test relies on Chrome DevTools Protocol and runs in Chrome or Chromium only.

Run `node --test benchmarks/catalog.mjs` after building to check search and pagination over 1,200 bilingual articles in temporary databases. Run `node benchmarks/run.mjs --load 5 2,6,12 2` for a fixed-arrival pilot across seven workflows. The [verification report](verification/REPORT.md) records the test conditions and missed requests. Review the [deployment checklist](verification/DEPLOY.md) before connecting any real services.

## Sign-in and profile photos

- English and Chinese pages start with `/en/` and `/zh/`. Legacy links redirect. API endpoints and OAuth callbacks retain their original paths.
- Production email link requests require a Turnstile check. Reading and passkey sign-in stay independent. Google and GitHub buttons appear when the deployment has the relevant credentials. Existing members can link identities under **Sign-in & security**.
- In **Personal info**, choose a JPEG, PNG or WebP up to 8 MB. Crop and zoom locally. The browser sends only the 160 × 160 pixels and the server encodes a PNG. Uploaded photos appear on public comments. Changing or removing one retires its former URL.

## Production sites

[Chiehark Blog](https://chiehark.com/en/) and [Chiehark Account](https://account.chiehark.com/en/) share a Worker. The [EmDash dashboard](https://chiehark.com/en/admin/) requires publishing workspace access. The interface uses self-hosted Google Sans, Noto Sans SC and Material Symbols.

Run `npm run build:live` and `node --test tests/domains.mjs` to verify both hostnames and draft isolation locally. The production build targets the domains above. Forks must change the domains and cookie scope before deployment. See the [deployment guide](verification/DEPLOY.md). Use `npm run build` for normal local development.

## License

The source is available under the [MIT License](LICENSE). See the [font and icon licenses](public/licenses) for third-party assets. The public build includes an original flower mark. The site's separately licensed artwork is excluded from the repository and from the MIT grant. To supply your own authorized artwork, place it at the ignored path `public/brand/logo.png` before building.
