import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { crawl, extractRefs } from '../src/crawl.js';
import { serve } from './helpers.js';

const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'broken-link-check.js');

const SITE = {
  '/': '<a href="/about">About</a> <a href="/blog/">Blog</a> <a href="/old-pricing">Pricing</a> <a href="mailto:a@b.c">mail</a> <a href="#top">top</a> <img src="/logo.png"> <img src="/hero.jpg" srcset="/hero-2x.jpg 2x">',
  '/about': '<a href="/">Home</a> <a href="/team">Team</a> <script src="/app.js"></script>',
  '/blog/': '<a href="/blog/first-post">First</a> <link rel="stylesheet" href="/style.css">',
  '/blog/first-post': '<a href="/blog/">Back</a> <a href="/contact">Contact</a>',
  '/pricing': '<h1>Pricing</h1>',
  '/from-sitemap': '<a href="/gone">old</a>',
};
const FILES = ['/logo.png', '/hero.jpg', '/app.js', '/style.css'];

function site() {
  return serve((req, res) => {
    const path = req.url.split('?')[0];
    if (path === '/sitemap.xml') {
      res.setHeader('Content-Type', 'application/xml');
      return res.end(`<urlset><url><loc>http://${req.headers.host}/from-sitemap</loc></url></urlset>`);
    }
    if (path === '/old-pricing') {
      res.writeHead(301, { Location: '/pricing-v2' });
      return res.end();
    }
    if (path === '/pricing-v2') {
      res.writeHead(302, { Location: '/pricing' });
      return res.end();
    }
    if (SITE[path]) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(`<html><body>${SITE[path]}</body></html>`);
    }
    if (FILES.includes(path)) return res.end('x');
    res.statusCode = 404;
    res.end('not found');
  });
}

test('extracts links and resources, skips mailto, anchors and javascript', () => {
  const refs = extractRefs('<a href="/a?x=1&amp;y=2">a</a><a href="mailto:x@y.z">m</a><a href="#s">s</a><img src="i.png" srcset="i2.png 2x, i3.png 3x"><link rel="stylesheet" href="/s.css"><link rel="canonical" href="/c">');
  assert.deepEqual(refs.map((r) => `${r.kind}:${r.url}`), ['link:/a?x=1&y=2', 'resource:i.png', 'resource:i2.png', 'resource:i3.png', 'resource:/s.css']);
});

test('crawls the site, follows the sitemap and reports every problem with its source page', async () => {
  const s = await site();
  try {
    const r = await crawl(s.url + '/');
    const titles = r.findings.map((f) => `${f.id} ${f.title}`).sort();
    assert.deepEqual(titles, [
      'LINK001 HTTP 404: /contact',
      'LINK001 HTTP 404: /gone',
      'LINK001 HTTP 404: /hero-2x.jpg',
      'LINK001 HTTP 404: /team',
      'LINK003 Redirect chain (301 > 302): /old-pricing',
    ]);
    assert.equal(r.findings.find((f) => f.title.endsWith('/team')).location, 'linked from /about');
    assert.ok(r.pagesCrawled.some((p) => p.endsWith('/from-sitemap')));
  } finally {
    await s.close();
  }
});

test('respects --max-pages', async () => {
  const s = await site();
  try {
    const r = await crawl(s.url + '/', { maxPages: 2 });
    assert.equal(r.pagesCrawled.length, 2);
  } finally {
    await s.close();
  }
});

test('CLI exit code', async () => {
  const s = await site();
  try {
    const child = spawn(process.execPath, [cli, s.url, '--concurrency', '2']);
    const code = await new Promise((done) => child.on('close', done));
    assert.equal(code, 1);
  } finally {
    await s.close();
  }
});
