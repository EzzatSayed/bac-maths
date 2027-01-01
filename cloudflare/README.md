# Maths Bac — deploy source (Cloudflare Pages)

This folder is the source of the site that runs at **https://bac-maths-95c.pages.dev**.
The repo root (`index.html`) is what GitHub Pages serves at https://ezzatsayed.github.io/bac-maths/;
this folder is not served anywhere, it exists so the deployable files are never lost.

## What is here

| File | What it is |
| --- | --- |
| `_worker.js` | The API. Cloudflare Pages "advanced mode" worker: `/api/*` goes to student accounts and the teacher dashboard, everything else is served as a static asset. This is the only readable copy of the API source outside the deployment. |
| `admin.html` | The teacher dashboard page, served at `/admin`. |
| `bundle.zip` | The complete deployable bundle: `index.html`, `admin.html`, `katex/` (KaTeX + fonts), the icons, `site.webmanifest`, `_worker.js`. |

## How it is deployed

The Pages project `bac-maths` is a **direct-upload** project (no git connection). A deployment replaces
the whole bundle, so the upload must always contain `_worker.js` — without it `/api/*` stops answering.

1. Cloudflare dashboard → Workers & Pages → `bac-maths` → Create deployment → Production.
2. Upload `bundle.zip` (or the same files as a folder) and click **Save and deploy**.
3. Check after deploying:
   - `GET /api/progress?token=x` → `401 {"error":"token"}`
   - `GET /api/admin?key=<admin key>` → JSON with `students`, `chapters`, `roster`
   - `GET /admin` and `GET /katex/katex.min.css` → 200

The D1 database is `bac_accounts` (binding `DB`), tables `students`, `progress`, `settings`.
The dashboard key is stored only as a SHA-256 hash in `settings.admin_key_hash`; it is not in this repo.

## To rebuild `index.html`

`index.html` is the whole app in one file (content, engine, generators, tutor client). Edit it directly,
then replace it in `bundle.zip` and redeploy. Keep the copy at the repo root identical to the one in the
bundle so the two hosts do not diverge again.
