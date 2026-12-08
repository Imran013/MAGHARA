# MAĞARA design package (MG-013)

Start here, then read in this order:
1. `brand.md` — identity, palette with contrast table, type, logo, imagery, copy tone.
2. `tokens.css` / `tokens.json` — implement tokens first (import `tokens.css`; both files are kept in sync).
3. `components.md`, `motion.md`.
4. `information-architecture.md`, `journeys.md`.
5. `pages/` — storefront: `home`, `listing`, `search`, `discover`, `product`, `gift-box`, `box-builder`, `cart`, `checkout`, `auth`, `account` (incl. tracking), `info-legal`, `errors`. Admin: `admin-shell` (shell, sign-in, dashboard), `admin-patterns`, `admin-catalog`, `admin-boxes-inventory`, `admin-operations`, `admin-content-users-audit`.
6. `research.md` — rationale and open business questions.

Conventions: `[[...]]` marks owner-supplied business facts (never invent them). Azerbaijani strings are proposals that need native review and must live in i18n resources. Hand-computed contrast ratios must be re-verified by QA on the built UI.
