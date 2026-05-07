import { finalize } from './report.js';

const UA = 'Mozilla/5.0 (compatible; broken-link-check; +https://github.com/atlasworkingdev/broken-link-check)';
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/').replace(/&quot;/g, '"');

/** Links and resources referenced by an HTML page. */
export function extractRefs(html) {
  const refs = [];
  const tagRe = /<(a|img|script|link|iframe|source|video|audio)\b([^>]*)>/gi;
  for (const m of html.matchAll(tagRe)) {
    const tag = m[1].toLowerCase();
    const attrs = m[2];
    const get = (name) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs)?.slice(1).find((v) => v !== undefined);
    if (tag === 'a') {
      const href = get('href');
      if (href) refs.push({ url: decode(href), kind: 'link' });
    } else if (tag === 'link') {
      const rel = (get('rel') ?? '').toLowerCase();
      const href = get('href');
      if (href && /stylesheet|icon|preload|manifest/.test(rel)) refs.push({ url: decode(href), kind: 'resource' });
    } else {
      const src = get('src');
      if (src) refs.push({ url: decode(src), kind: 'resource' });
      const srcset = get('srcset');
      if (srcset) for (const part of srcset.split(',')) refs.push({ url: decode(part.trim().split(/\s+/)[0]), kind: 'resource' });
    }
  }
  return refs.filter((r) => r.url && !/^(mailto:|tel:|javascript:|data:|#|sms:|whatsapp:)/i.test(r.url));
}

async function request(url, timeoutMs, method = 'GET') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method, redirect: 'manual', signal: controller.signal, headers: { 'User-Agent': UA, Accept: 'text/html,*/*' } });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

/** Follows redirects by hand so the chain can be reported. */
async function resolve(url, timeoutMs, readBody) {
  const chain = [];
  let current = url;
  for (let hop = 0; hop < 6; hop++) {
    let res;
    try {
      res = await request(current, timeoutMs);
    } catch (err) {
      return { url, final: current, status: 0, error: err.cause?.code ?? err.name, chain };
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      chain.push(res.status);
      current = new URL(res.headers.get('location'), current).href;
      await res.body?.cancel();
      continue;
    }
    const type = res.headers.get('content-type') ?? '';
    const body = readBody && type.includes('text/html') ? await res.text() : (await res.body?.cancel(), null);
    return { url, final: current, status: res.status, type, chain, body };
  }
  return { url, final: current, status: 0, error: 'too many redirects', chain };
}

async function pool(items, size, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(size, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift());
  }));
}

export async function crawl(start, { maxPages = 200, external = false, concurrency = 4, timeoutMs = 10000 } = {}) {
  const origin = new URL(start).origin;
  const startHttps = start.startsWith('https://');
  const pages = new Map(); // url -> result
  const targets = new Map(); // url -> { refs: Set(page), kind }
  const mixed = [];
  let frontier = [new URL(start).href];

  // Seed from sitemap.xml when there is one.
  try {
    const sm = await request(`${origin}/sitemap.xml`, timeoutMs);
    if (sm.ok) {
      for (const m of (await sm.text()).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
        if (m[1].startsWith(origin)) frontier.push(m[1]);
      }
    }
  } catch {
    // no sitemap
  }

  while (frontier.length && pages.size < maxPages) {
    const batch = [...new Set(frontier)].filter((u) => !pages.has(u)).slice(0, maxPages - pages.size);
    frontier = [];
    await pool(batch, concurrency, async (pageUrl) => {
      pages.set(pageUrl, null);
      const r = await resolve(pageUrl, timeoutMs, true);
      pages.set(pageUrl, r);
      if (!r.body) return;
      for (const ref of extractRefs(r.body)) {
        let abs;
        try {
          abs = new URL(ref.url, r.final);
        } catch {
          continue;
        }
        abs.hash = '';
        const href = abs.href;
        if (startHttps && abs.protocol === 'http:' && ref.kind === 'resource') mixed.push({ page: pageUrl, url: href });
        if (!/^https?:$/.test(abs.protocol)) continue;
        const internal = abs.origin === origin;
        if (!internal && !external) continue;
        if (!targets.has(href)) targets.set(href, { refs: new Set(), kind: ref.kind, internal });
        targets.get(href).refs.add(pageUrl);
        if (internal && ref.kind === 'link' && !pages.has(href)) frontier.push(href);
      }
    });
  }

  // Check every target that was not crawled as a page.
  const results = new Map([...pages].filter(([, v]) => v).map(([k, v]) => [k, v]));
  await pool([...targets.keys()].filter((u) => !results.has(u)), concurrency, async (u) => results.set(u, await resolve(u, timeoutMs, false)));

  const findings = [];
  const where = (u) => {
    const refs = [...(targets.get(u)?.refs ?? [])];
    return refs.length ? `linked from ${refs.slice(0, 3).map((p) => p.replace(origin, '') || '/').join(', ')}${refs.length > 3 ? ` and ${refs.length - 3} more` : ''}` : 'start page';
  };
  let broken = 0;
  for (const [u, r] of results) {
    const t = targets.get(u);
    const internal = t ? t.internal : true;
    const isBroken = r.status === 0 || r.status >= 400;
    if (isBroken) {
      broken++;
      findings.push({
        id: internal ? 'LINK001' : 'LINK002',
        severity: internal ? 'high' : 'medium',
        title: `${r.status ? `HTTP ${r.status}` : r.error}: ${u.replace(origin, '') || '/'}`,
        location: where(u),
        detail: internal ? (t?.kind === 'resource' ? 'A file your pages load is missing (image, script or stylesheet).' : 'Visitors and search engines land on an error page.') : 'An external link is dead.',
        fix: internal ? 'Fix the link or restore the page, or add a redirect from the old URL.' : 'Update or remove the link.',
      });
    } else if (internal && r.chain.length > 1) {
      findings.push({ id: 'LINK003', severity: 'low', title: `Redirect chain (${r.chain.join(' > ')}): ${u.replace(origin, '')}`, location: where(u), detail: `Ends at ${r.final}. Each hop slows the page and loses some SEO value.`, fix: `Link straight to ${r.final}.` });
    }
  }
  const seenMixed = new Set();
  for (const m of mixed) {
    if (seenMixed.has(m.url)) continue;
    seenMixed.add(m.url);
    findings.push({ id: 'LINK004', severity: 'medium', title: `Insecure http:// resource on an https page`, location: `${m.page.replace(origin, '') || '/'}`, detail: `${m.url} is blocked or flagged by browsers (mixed content).`, fix: 'Load it over https:// or host it yourself.' });
  }

  return finalize({
    tool: 'broken-link-check',
    header: [`${origin}: ${[...pages.values()].filter(Boolean).length} page(s) crawled, ${results.size} URL(s) checked${external ? ' (external links included)' : ''}`],
    rows: [{ label: broken ? 'BROKEN' : 'OK', tone: broken ? 'bad' : 'ok', text: `${broken} broken URL(s)` }],
    pagesCrawled: [...pages.keys()],
    findings,
    okMessage: 'No broken links found.',
  });
}
