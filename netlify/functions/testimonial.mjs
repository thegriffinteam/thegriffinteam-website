// Client testimonials: the "Share your experience" form, and Kelley's one-click approval.
//
// 1. POST /api/testimonial-link   The form on /share-your-experience asks for a signed approval link,
//                                 then sends the testimonial and that link to Kelley by FormSubmit (same as the contact form).
// 2. GET  /approve-testimonial    The link in Kelley's email opens a preview of exactly what will be published.
//                                 Opening it changes nothing (email scanners open links on their own).
// 3. POST /approve-testimonial    Kelley presses "Publish". The testimonial is added to the end of
//                                 content/testimonials.json on main, and Netlify publishes it about a minute later.
//
// Needs two Netlify environment variables (see docs/testimonial-form.md):
//   APPROVAL_SECRET  a long random string that signs approval links
//   GITHUB_TOKEN     a fine-grained token with Contents: read and write on this repository only
// Without APPROVAL_SECRET the form still emails Kelley; the email just has no Publish link.

import crypto from "node:crypto";

export const config = { path: ["/api/testimonial-link", "/approve-testimonial"] };

const REPO = process.env.GITHUB_REPO || "thegriffinteam/thegriffinteam-website";
const BRANCH = process.env.GITHUB_BRANCH || "main";
const FILE = "content/testimonials.json";
const SITE = (process.env.URL || "https://thegriffinteam.com").replace(/\/$/, "");
const LINK_DAYS = 90;
const MAX_WORDS = 4000;
// Sentences naming another brokerage are dropped from testimonials; the preview flags them.
const BROKERAGE = /chesnick|keller\s*williams|re\/?max|century\s*21|berkshire|exp\s+realty|compass|sotheby|realty|brokerage/i;

const b64u = (buf) => Buffer.from(buf).toString("base64url");
const sign = (data, secret) => b64u(crypto.createHmac("sha256", secret).update(data).digest());
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const tidy = (s) => String(s || "").replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();

export function displayName(first, last) {
  first = tidy(first).split(/\s+/)[0] || "";
  last = tidy(last);
  if (!first) return "";
  first = first[0].toUpperCase() + first.slice(1);
  return last ? `${first} ${last[0].toUpperCase()}.` : first;
}

export function makeToken(entry, secret, now = Date.now()) {
  const body = b64u(JSON.stringify({ n: entry.name, w: entry.words, d: now }));
  return `${body}.${sign(body, secret)}`;
}

export function readToken(token, secret, now = Date.now()) {
  const [body, mac] = String(token || "").split(".");
  if (!body || !mac) return null;
  const want = Buffer.from(sign(body, secret));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  let p;
  try { p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch { return null; }
  if (!p || typeof p.n !== "string" || typeof p.w !== "string") return null;
  if (now - p.d > LINK_DAYS * 864e5) return { expired: true };
  return { name: p.n, words: p.w, date: p.d };
}

const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const page = (status, title, inner) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${esc(title)}</title>
<style>
body{margin:0;font:16px/1.6 Poppins,system-ui,sans-serif;color:#1c2333;background:#f6f3ee}
main{max-width:40rem;margin:0 auto;padding:2.5rem 1.25rem 4rem}
h1{font-family:"Noto Serif Display",Georgia,serif;font-weight:500;color:#012169;font-size:1.9rem;line-height:1.2;margin:0 0 1rem}
label{display:block;font-size:.75rem;letter-spacing:.12em;text-transform:uppercase;color:#4a5368;margin:1.25rem 0 .4rem}
input,textarea{font:inherit;width:100%;box-sizing:border-box;padding:.8rem 1rem;border:1px solid #b9bfcc;border-radius:2px;background:#fff}
textarea{min-height:14rem}
button,.btn{display:inline-block;margin-top:1.5rem;font:inherit;font-weight:500;background:#012169;color:#fff;border:0;padding:.9rem 1.6rem;border-radius:2px;cursor:pointer;text-decoration:none}
.note{font-size:.9rem;color:#4a5368}.warn{background:#fff4d6;border-left:3px solid #CCB091;padding:.8rem 1rem;margin:1rem 0}
blockquote{margin:1rem 0;background:#fff;border-top:2px solid #CCB091;padding:1.25rem 1.5rem;white-space:pre-line}
</style></head><body><main>${inner}</main></body></html>`, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });

// ---- GitHub: add one entry to the end of content/testimonials.json on main ----
// New entries go at the END: the home page quotes the first four by position.
async function gh(path, init = {}) {
  const r = await fetch(`https://api.github.com/repos/${REPO}/${path}`, {
    ...init,
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "griffin-testimonials", ...(init.headers || {}) },
  });
  return r;
}

export async function publish(entry) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await gh(`contents/${FILE}?ref=${BRANCH}`);
    if (!r.ok) throw new Error(`read ${r.status}`);
    const file = await r.json();
    const list = JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
    if (list.some((t) => tidy(t.words) === tidy(entry.words))) return "already";
    list.push({ name: entry.name, words: entry.words });
    const put = await gh(`contents/${FILE}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: `Add client testimonial: ${entry.name}`, content: Buffer.from(JSON.stringify(list, null, 2), "utf8").toString("base64"), sha: file.sha, branch: BRANCH }),
    });
    if (put.ok) return "published";
    if (put.status !== 409 && put.status !== 422) throw new Error(`write ${put.status}`);
    // someone else changed the file a moment ago: read it again and retry
  }
  throw new Error("write conflict");
}

function previewForm(token, name, words, msg = "") {
  const flag = BROKERAGE.test(words) ? `<p class="warn">This mentions a brokerage. Testimonials on your site leave out sentences that name another brokerage; please take that part out before publishing.</p>` : "";
  return `<h1>Publish this testimonial?</h1>
${msg}<p class="note">This is exactly what will appear on your Client words page. You can fix an obvious typo, but keep their own words.</p>${flag}
<form method="POST" action="/approve-testimonial">
<input type="hidden" name="t" value="${esc(token)}">
<label for="n">Name as shown</label><input id="n" name="name" value="${esc(name)}" maxlength="60" required>
<label for="w">Their words</label><textarea id="w" name="words" maxlength="${MAX_WORDS}" required>${esc(words)}</textarea>
<button type="submit">Publish on my website</button>
</form>
<p class="note" style="margin-top:2rem">Not this one? Just close this page. Nothing is published unless you press the button.</p>`;
}

export default async (req) => {
  const url = new URL(req.url);
  const secret = process.env.APPROVAL_SECRET;

  // ---- 1. the form asks for a signed approval link ----
  if (url.pathname === "/api/testimonial-link") {
    if (req.method !== "POST") return json(405, { ok: false });
    if (!secret) return json(503, { ok: false, message: "approval links not set up" });
    let d;
    try { d = await req.json(); } catch { return json(400, { ok: false }); }
    if (d._honey) return json(400, { ok: false });
    const name = displayName(d.first_name, d.last_name);
    const words = tidy(d.testimonial);
    if (!name || name.length > 60 || words.length < 10 || words.length > MAX_WORDS || !d.permission) return json(400, { ok: false, message: "missing or too long" });
    return json(200, { ok: true, link: `${SITE}/approve-testimonial?t=${makeToken({ name, words }, secret)}` });
  }

  // ---- 2 and 3. Kelley's approval page ----
  if (!secret) return page(503, "Not set up yet", `<h1>Approval links aren’t switched on yet.</h1><p>Ask Griffin to finish the setup in docs/testimonial-form.md.</p>`);

  if (req.method === "GET") {
    const tok = readToken(url.searchParams.get("t"), secret);
    if (!tok) return page(400, "Link not recognised", `<h1>This link isn’t valid.</h1><p>It may have been cut off in the email. Try copying the whole link from the email into your browser.</p>`);
    if (tok.expired) return page(410, "Link expired", `<h1>This link has expired.</h1><p>Links work for ${LINK_DAYS} days. You can still add this testimonial by asking Claude to add it.</p>`);
    return page(200, "Publish this testimonial?", previewForm(url.searchParams.get("t"), tok.name, tok.words));
  }

  if (req.method === "POST") {
    const f = await req.formData();
    const token = f.get("t");
    const tok = readToken(token, secret);
    if (!tok || tok.expired) return page(400, "Link not recognised", `<h1>This link isn’t valid any more.</h1><p>Open the link from the email again.</p>`);
    const name = tidy(f.get("name")).slice(0, 60);
    const words = tidy(f.get("words"));
    if (!name || words.length < 10 || words.length > MAX_WORDS) return page(400, "Missing words", previewForm(token, name || tok.name, words || tok.words, `<p class="warn">The name and their words both need to be filled in.</p>`));
    if (!process.env.GITHUB_TOKEN) return page(503, "Not set up yet", `<h1>Publishing isn’t switched on yet.</h1><p>Ask Griffin to finish the setup in docs/testimonial-form.md. Nothing was published.</p>`);
    let result;
    try { result = await publish({ name, words }); } catch (e) {
      console.error("testimonial publish failed:", e.message);
      return page(502, "Didn’t publish", `<h1>That didn’t go through.</h1><p>Nothing was published. Please try the button again in a minute; if it still fails, ask Griffin.</p>`);
    }
    if (result === "already") return page(200, "Already published", `<h1>This one is already on your site.</h1><p><a class="btn" href="/testimonials">See Client words</a></p>`);
    return page(200, "Published", `<h1>Published. Thank you!</h1><p>${esc(name)}’s words will be on your Client words page in about a minute.</p><p><a class="btn" href="/testimonials">See Client words</a></p>`);
  }

  return page(405, "Not allowed", "<h1>Not allowed.</h1>");
};
