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
