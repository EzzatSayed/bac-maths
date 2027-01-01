# Maths Bac

The site served at https://bac-maths-95c.pages.dev (Cloudflare Pages, direct upload) and at
https://ezzatsayed.github.io/bac-maths/ (GitHub Pages, from this repo's root `index.html`).

- `index.html` — the whole app in one file: content, maths engine, question generators, quiz,
  exercise sets, tutor client, accounts. Edit it directly; the two hosts must always carry the
  identical file.
- `cloudflare/` — the deploy source: `_worker.js` (the /api/* worker for student accounts and the
  teacher dashboard), `admin.html`, and `bundle.zip` (the complete deployable bundle).
  A Cloudflare deployment replaces the whole bundle, so the upload must always contain `_worker.js`
  or `/api/*` stops answering. See `cloudflare/README.md`.
- `board-test/` — the handwriting board test page.

Built and maintained by Instinct for Ezzat Sayed.
