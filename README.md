# broken-link-check

[![test](https://github.com/atlasworkingdev/broken-link-check/actions/workflows/test.yml/badge.svg)](https://github.com/atlasworkingdev/broken-link-check/actions/workflows/test.yml)
![node](https://img.shields.io/badge/node-%3E%3D18-brightgreen)
![dependencies](https://img.shields.io/badge/dependencies-0-blue)
[![license](https://img.shields.io/badge/license-MIT-lightgrey)](LICENSE)

Pages get renamed, blog posts get deleted, an image is moved and nobody notices until a visitor does. Broken links hurt trust and search rankings, and on a site rebuilt with an AI tool they are everywhere: the new pages work, the old URLs and the links between them do not.

`broken-link-check` crawls your site from one URL and lists every broken link and missing file, with the page that links to it.

![broken-link-check output](docs/screenshot.png)

## What it checks

| ID | Severity | Problem |
| --- | --- | --- |
| `LINK001` | high | An internal link, image, script or stylesheet returns an error (404, 500, timeout) |
| `LINK002` | medium | An external link is dead (only with `--external`) |
| `LINK003` | low | An internal link goes through several redirects before reaching the page |
| `LINK004` | medium | An `https://` page loads an `http://` resource (mixed content, blocked by browsers) |

It starts from the URL you give and from `/sitemap.xml` if there is one, follows links on the same domain only, and checks `<a>`, `<img>` (including `srcset`), `<script>`, stylesheets, icons, `<iframe>`, `<video>` and `<audio>`. Redirects are followed by hand so chains are visible. `mailto:`, `tel:` and `#anchors` are skipped.

## Installation

No install needed and no dependencies. You need Node.js 18 or newer.

```bash
npx github:atlasworkingdev/broken-link-check https://your-site.com
```

Or clone it and run it directly:

```bash
git clone https://github.com/atlasworkingdev/broken-link-check.git
node broken-link-check/bin/broken-link-check.js https://your-site.com
```

## Usage

```bash
npx github:atlasworkingdev/broken-link-check https://your-site.com

# include links to other websites, limit the crawl
npx github:atlasworkingdev/broken-link-check https://your-site.com --external --max-pages 50
```

| Option | Description |
| --- | --- |
| `--external` | Also check links to other domains |
| `--max-pages <n>` | Stop after n pages (default 200) |
| `--concurrency <n>` | Parallel requests (default 4) |
| `--timeout <seconds>` | Request timeout (default 10) |

Every command also accepts `--json` for machine-readable output and `--fail-on <high|medium|low|none>` to choose when the exit code is 1 (default: `high`). Exit code 2 means a usage error.

## Fixing renamed pages

When a page moved, keep the old URL working with a redirect instead of chasing every link.

Netlify (`public/_redirects`):

```
/old-pricing   /pricing   301
```

Vercel (`vercel.json`):

```json
{ "redirects": [{ "source": "/old-pricing", "destination": "/pricing", "permanent": true }] }
```

## Limits

It reads the HTML the server sends and does not run JavaScript, so links that only exist after a single-page app has rendered are not followed (the sitemap helps there). Some sites block crawlers or rate-limit them; lower `--concurrency` if you see timeouts. Only crawl sites you own or have permission to test.

## Development

```bash
npm test
```

The tests use the built-in Node test runner, with a small local HTTP server instead of real websites.

## Contact

If it finds something and you'd rather have someone fix it, I'm on X: [@rivesandev](https://x.com/rivesandev).

## License

[MIT](LICENSE)
