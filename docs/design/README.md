# MAĞARA design package (MG-013)

Start here, then read in this order:
1. `brand.md` — identity, palette with contrast table, type, logo, imagery, copy tone.
2. `tokens.css` / `tokens.json` — implement tokens first (import `tokens.css`; both files are kept in sync).
3. `components.md`, `motion.md`.
4. `information-architecture.md`, `journeys.md`.
5. `pages/` — storefront: `home`, `listing`, `search`, `discover`, `product`, `gift-box`, `box-builder`, `cart`, `checkout`, `auth`, `account` (incl. tracking), `info-legal`, `errors`. Admin: `admin-shell` (shell, sign-in, dashboard), `admin-patterns`, `admin-catalog`, `admin-boxes-inventory`, `admin-operations`, `admin-content-users-audit`.
6. `research.md` — rationale and open business questions.
7. Revision 2 (MG-023, dark-dominant): `brand.md` (palette, cave-A), `cave-geometry.md` (triangle/pentagon), `interaction-research.md` (hover reveals), `motion.md`, `mockups/` (open `mockups/index.html`; add `?still` to freeze motion). Anywhere an older page spec says "light surface", "arch" or "ember breve", revision 2 overrides it: all surfaces are dark, arches become cave pentagons.

8. Frontend engineer quick map (MG-031/MG-038): tokens in `tokens.css` (mirror `tokens.json`); components and states in `components.md` (see "MG-031 additions": nav, filters, builder tabs); routes az|en, language switcher and 18+ rules in `information-architecture.md`; per-page specs in `pages/*` (`listing.md` covers both Hədiyyələr and Hədiyyə qutuları); visual reference in `mockups/` (`index`, `listing`, `boxes`, `gift-box`, `builder`; `overview.html` shows all three widths). Navigation labels: Hədiyyə qutuları, Hədiyyələr, Qutunu yarat, Hədiyyə tap (no "Kataloq").

Conventions: `[[...]]` marks owner-supplied business facts (never invent them). Azerbaijani strings are proposals that need native review and must live in i18n resources. Hand-computed contrast ratios must be re-verified by QA on the built UI.
