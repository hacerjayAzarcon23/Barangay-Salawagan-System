# Barangay Salawagan Document Services

The app runs locally with Node.js and SQLite, or can be hosted as a static Netlify site with its API backed by Supabase.

## Run locally
1. Install **Node.js 22.13 or newer**.
2. Run `npm start`.
3. Open http://localhost:3000.

The local server stores data in `database/salawagan.db`; `npm run reset-db` starts a fresh local database. Local SQLite credentials are not used by the Netlify deployment.
Local first-run administrator credentials are `admin / admin123`; use these locally only. The Supabase importer asks you to choose a separate strong administrator password.

## Prepare Netlify and Supabase
1. Create a Supabase project.
2. In the Supabase SQL Editor, run [`supabase/schema.sql`](./supabase/schema.sql).
3. In Netlify, create a site from this project and set these environment variables:
   - `SUPABASE_URL`: the Supabase project URL.
   - `SUPABASE_SERVICE_ROLE_KEY`: the Supabase **service-role** key. Keep it only in Netlify environment variables; never add it to source files or browser code.
   - `APP_SESSION_SECRET`: a newly generated random secret (at least 32 bytes). For example, generate one locally with `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`.
4. Deploy the site after setting the variables. Netlify uses [`netlify.toml`](./netlify.toml) to publish `public/` and route `/api/*` to the serverless function.
5. Stop the local server, then migrate the local records from a terminal on your computer. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in that terminal, then run `npm run migrate:supabase`. The importer reads the SQLite database locally, asks for a new administrator password (without echoing it), hashes passwords locally, and sends only password hashes to Supabase. It asks for confirmation before uploading records.
6. The importer creates `supabase-password-resets.csv` containing temporary passwords for other migrated accounts. Deliver those credentials privately and securely; users can change them after sign-in. Delete the file after delivery. Do not commit or email it in an unprotected message.
7. Redeploy after migration and test the resident, staff, and administrator login flows before public use.

Netlify and Supabase credentials are not needed in this repository. Do not put keys in `public/`, source control, or this README.

## Data and access
- Netlify stores application state in Supabase; the local SQLite database is not automatically uploaded.
- The serverless API uses HTTP-only signed sessions, hashes passwords, restricts resident reads/writes to their own records, and keeps Supabase credentials server-side.
- Supabase tables have row-level security enabled and deny browser roles. The function uses the service-role key; protect that key as a secret.
- Local mode continues to use SQLite and the local app's legacy sign-in flow. Use it for local testing only; do not expose the local Node server directly to the public internet.
- The app syncs state every five seconds and saves the whole state at once. Concurrent edits can overwrite one another; avoid editing the same records at the same time.
- Netlify Functions have request-size limits, and this API currently sends the shared application state in each save. Large attachment-heavy datasets may require moving attachments to Supabase Storage and replacing whole-state sync with narrower writes before production use.
