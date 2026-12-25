# Showcase submit Worker

This Cloudflare Worker accepts anonymous showcase submissions from `ShowcaseSubmitModal`, verifies Cloudflare Turnstile, rejects duplicate URLs against live `apps.md` and `projects.md`, and triggers `.github/workflows/showcase-submission.yml` to open an alphabetically sorted PR.

## Setup

1. Create a Cloudflare Turnstile widget for `nothingarchive.tech` in the Cloudflare dashboard.
   Save the **Site key** and **Secret key**.
2. Create a fine-grained GitHub Personal Access Token scoped only to `spike0en/nothing_archive`:
   - **Contents**: Read and write (required by GitHub for `repository_dispatch` and reading catalog files).
   - **Metadata**: Read.
3. Deploy the Worker from this directory:

```powershell
npx wrangler login
npx wrangler deploy
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put GITHUB_TOKEN
```

4. Add two GitHub repository variables under **Settings -> Secrets and variables -> Actions -> Variables**:
   - `SHOWCASE_SUBMIT_ENDPOINT`: `https://<your-worker>.workers.dev/submit`
   - `SHOWCASE_TURNSTILE_SITE_KEY`: `<your-turnstile-site-key>`
5. Optional: add a free Cloudflare WAF rate-limiting rule for `POST /submit` (for example, 5 requests per 10 minutes per IP).
6. Redeploy the website workflow so Docusaurus embeds the public variables.

When those variables are unset, `ShowcaseSubmitModal` keeps the fallback **Open pre-filled Issue**, **Copy row**, and **Edit on GitHub** buttons with zero external scripts loaded.
