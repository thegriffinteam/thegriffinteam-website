# Testimonial form: one-time setup (for Griffin)

Kelley sends clients **https://thegriffinteam.com/share-your-experience**. The form emails her the
testimonial through FormSubmit (same address and service as the contact form). The email includes a
**Publish on your website** link. That link opens a preview. Opening it changes nothing, so email
link scanners are safe. When she presses **Publish**, `netlify/functions/testimonial.mjs` adds the
testimonial to the end of `content/testimonials.json` on `main`. Netlify then rebuilds the site,
and each approval uses one deploy.

New entries go at the end on purpose: the home page quotes the first four testimonials by position.

## Two environment variables (Netlify → Site configuration → Environment variables)

| Name | Value |
|---|---|
| `APPROVAL_SECRET` | A long random string, e.g. the output of `openssl rand -hex 32`. Signs the Publish links; changing it voids links already sent. |
| `GITHUB_TOKEN` | A fine-grained GitHub token, **only** for `thegriffinteam/thegriffinteam-website`, permission **Contents: Read and write**. Commits land as the token's owner. |

Optional: `GITHUB_REPO` (default `thegriffinteam/thegriffinteam-website`) and `GITHUB_BRANCH` (default `main`).

`netlify.toml` needs no change, because Netlify finds functions in `netlify/functions/` by default.

## Until it's set up

The form still works and Kelley still gets every testimonial by email, just without the Publish
link (with `GITHUB_TOKEN` missing, the Publish button says publishing isn't switched on yet). She
can ask Claude to add one by hand, following the recipe in `CLAUDE.md`.

## Safeguards

- Publish links are signed and expire after 90 days. A changed or cut-off link is refused.
- The preview flags testimonials that name a brokerage (house rule: drop those sentences).
- Pressing Publish twice, or two links for the same words, adds the testimonial only once.
- The client must tick the permission box; the form has a honeypot field for bots.
