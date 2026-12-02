TOULI STORE — VERCEL DEPLOYMENT

This is a static HTML site. The deploy-ready structure is:
  index.html
  assets/ (all product photos and logo)

IMPORTANT: Upload the CONTENTS of this folder to the ROOT of your GitHub repository.
Do not upload the ZIP as a single file and do not put index.html inside another nested folder.

Vercel settings:
  Framework Preset: Other
  Root Directory: ./
  Build Command: leave empty
  Output Directory: .
  Install Command: leave empty

Then Save and Redeploy. In Vercel, make sure the latest successful deployment is assigned to the domain toulistore.vercel.app.

Images are referenced with relative paths such as assets/mug.jpg. Keep the assets folder beside index.html and preserve filenames/capitalization.


ADMIN / SUPABASE SETUP:
- Fill config.js with the Supabase Project URL and anon/publishable key. Do not put service_role or R2 secrets in this public file.
- Run SUPABASE-ADMIN-SETUP.sql in Supabase SQL Editor after replacing the example email with the exact admin user's email.
- ADMIN-SETUP-HT.txt contains the setup steps in Haitian Creole.
- The SQL file creates/verifies only public.admins and public.is_admin(); it does not create products, orders, carriers, page_views, or settings tables.

R2 IMAGE STORAGE:
Admin product-image uploads use /api/r2-upload-url and do not use Supabase Storage. Add R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL, SUPABASE_URL, and SUPABASE_ANON_KEY as Vercel Environment Variables.


ADMIN V5 — PRODUCT GALLERY / PERSONALIZATION:
- Run SUPABASE-UPDATE-V5.sql in Supabase SQL Editor. This adds the product gallery and personalization columns without deleting existing data.
- The Admin > Products screen includes a live product preview, multiple image uploads, choosing the main image, removing images, and customer photo/text personalization toggles.
- Admin > Page includes the real storefront preview (phone/desktop), page text and hero image editing, colors, fonts, animations, trust badges, and the online-agent switch with automatic online/offline messages.
- Orders and customer details are available in Admin > Orders. Keep the existing Vercel environment variables and R2 setup.


ADMIN V6 — COMPACT MANAGEMENT TOOLS:
- Admin-only update. The public storefront index.html is unchanged from V5.
- Page editor groups are collapsed by default to reduce vertical space; open only the section you need.
- Products now have Visible / Hidden / Low stock filters, broader search (name, category, bonus, description), a visible result count, and CSV export.
- Order search now also matches customer phone, shipping address, item names/options, payment method, and current delivery location.
- No new database migration or environment variable is required for V6. Keep the V5 SQL migration and existing Supabase / R2 / Vercel configuration.

ADMIN V7 — NOUVEAUTÉS
- Dans Produits, bouton « Full product preview / Aperçu complet » pou louvri paj pwodwi a jan kliyan wè li. Sove chanjman yo anvan ou verifye aperçu a.
- Galri foto pwodwi a toujou pèmèt ajoute plizyè foto, chwazi foto prensipal la, retire foto, epi klike sou ti foto yo pou chanje aperçu a.
- Nan Edit Site, aperçu reyèl sit la parèt otomatikman sou ekran telefòn ak òdinatè; ou ka kache/afiche li ak bouton Preview.
- V7 modifye admin.html sèlman; index.html ak fichye fonksyònman storefront yo pa chanje.
