#!/usr/bin/env node
import { main } from '../src/cli.js';
import { crawl } from '../src/crawl.js';

await main({
  name: 'broken-link-check',
  usage: 'broken-link-check <url> [options]',
  description: 'Crawls a site from the given URL (same domain only, plus sitemap.xml) and reports\nbroken links, missing files, redirect chains and mixed content.',
  positional: 'url',
  flags: {
    '--external': { key: 'external', help: 'Also check links to other websites' },
    '--max-pages': { key: 'maxPages', value: true, metavar: 'n', parse: Number, help: 'Stop after n pages (default: 200)' },
    '--concurrency': { key: 'concurrency', value: true, metavar: 'n', parse: Number, help: 'Parallel requests (default: 4)' },
    '--timeout': { key: 'timeout', value: true, metavar: 'seconds', parse: Number, help: 'Request timeout (default: 10)' },
  },
  run: (o) => crawl(o.url, { external: Boolean(o.external), maxPages: o.maxPages ?? 200, concurrency: o.concurrency ?? 4, timeoutMs: (o.timeout ?? 10) * 1000 }),
});
