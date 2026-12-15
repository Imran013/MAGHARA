# Archived from HANDOFF.md (2026-12-15, M2 close)

- MG-139 boxes shell S2.8: QA-verified, e2e 16/16; `/hediyye-qutulari` + `/en/gift-boxes` empty state, list slot `BoxListItem[]`=[] until M4; no `/oz-qutunu-yarat` page yet.
- MG-138 PDP S2.7: QA-verified, e2e 28/28; gaps: no cart so no qty/add-to-cart, variant radio is one flat group, no stock qty/delivery/Qulluq, no box/similar shelves.
- MG-137 leftovers: pages call route handlers in-process (a typed service export from `src/server/catalog-public` would be cleaner); numbered pages cost N queries (keyset only); unknown category returns 200 + not-found UI because of `loading.tsx`; no "Daha çox göstər", no price slider.
- MG-135 public API gaps: no attribute facets (no `category_facets` table), `position` sort = newest, no stock qty, no public cache (no-store).
- Backend slices (through `f446edd`): categories/brands MG-094, attributes MG-095, media MG-112/115, inventory MG-120, products/variants MG-121. Admin UI F0-F5 done. Demo seed MG-136.
- M2 close-out verification (MG-141): test:pg 1624, npm test 1581, lint/tsc clean, full e2e 293 passed.
