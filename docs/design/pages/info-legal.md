> Superseded by revision 2 (`brand.md`, `cave-geometry.md`) wherever this page says light surface, arch or breve: all surfaces are dark, arches are cave pentagons.

# Info and legal template (`/haqqimizda`, `/elaqe`, `/catdirilma`, `/odenis`, `/qaytarma-ve-deyisme`, `/tez-tez-verilen-suallar`, legal pages)

## Layout
Light surface. Breadcrumb, H1 (2xl) , optional "Son yenilənmə: {date}" for legal pages. Body in a single 62ch serif column (`md`, line-height 1.65), left-aligned in `--mg-container-narrow`; on desktop >=1024 an in-page contents list (`nav`, sticky, links to H2s) sits to the right for pages with 4+ H2s. Tablet/mobile: contents list collapses into a disclosure at the top.
Content blocks available to admin editors: headings H2/H3, paragraph, list, table (responsive scroll with caption), callout (inline alert), image, FAQ accordion (question = button, answer region).

## Specific pages
- **Əlaqə**: contact details block (`[[phone]]`, `[[email]]`, `[[address]]`, `[[hours]]`) and a message form (Ad, E-poçt, Mövzu, Mesaj, consent) with success "Mesajınız göndərildi. Tezliklə cavab veririk." only if the backend supports it; otherwise show details only.
- **Çatdırılma / Ödəniş / Qaytarma**: placeholders `[[policy text from owner]]`; never invent fees, times, or conditions. A "Məlumat tezliklə əlavə olunacaq." state is shown for unpublished pages in staging only; unpublished pages are 404 in production.
- **FAQ**: accordion list grouped by admin headings; first group open.
- **Legal**: plain headings, no accordions, print stylesheet (hide header/footer, black on white).

## SEO/A11y
One H1, ordered headings, canonical, meta description editable; tables have captions; links descriptive (no "bura basın").
