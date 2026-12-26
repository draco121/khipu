import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../worker/index.js';
import { BLOG_POSTS } from '../src/lib/blogPosts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexHtml = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');

function createSeoEnv() {
  return {
    ASSETS: {
      async fetch(req) {
        const pathname = new URL(req.url).pathname;
        if (pathname === '/og-card.jpg') {
          return new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
            status: 200,
            headers: {
              'Content-Type': 'image/jpeg',
              'Content-Length': '3',
              ETag: '"img-etag"',
            },
          });
        }
        return new Response(indexHtml, {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            ETag: '"raw-index-etag"',
          },
        });
      },
    },
  };
}

describe('worker edge SEO, dynamic sitemap, RSS/Atom feeds & llms.txt', () => {
  it('redirects http and www traffic to https://vigill.dev in a single 301 hop', async () => {
    const env = createSeoEnv();

    const r1 = await worker.fetch(new Request('http://vigill.dev/'), env, {});
    assert.equal(r1.status, 301);
    assert.equal(r1.headers.get('location'), 'https://vigill.dev/');

    const r2 = await worker.fetch(new Request('http://www.vigill.dev/pricing?ref=x'), env, {});
    assert.equal(r2.status, 301);
    assert.equal(r2.headers.get('location'), 'https://vigill.dev/pricing?ref=x');
  });

  it('serves valid RSS 2.0 (/rss.xml, /feed.xml) and Atom 1.0 (/atom.xml) with all blog posts', async () => {
    const env = createSeoEnv();

    for (const p of ['/rss.xml', '/feed.xml']) {
      const r = await worker.fetch(new Request(`https://vigill.dev${p}`), env, {});
      assert.equal(r.status, 200);
      assert.match(r.headers.get('content-type') || '', /application\/rss\+xml/i);
      const xml = await r.text();
      assert.match(xml, /<rss version="2\.0"/);
      assert.match(xml, /<content:encoded>/);
      for (const post of BLOG_POSTS) {
        assert.ok(xml.includes(`https://vigill.dev/blog/${post.slug}`), `Missing ${post.slug} in ${p}`);
      }
    }

    const atom = await worker.fetch(new Request('https://vigill.dev/atom.xml'), env, {});
    assert.equal(atom.status, 200);
    assert.match(atom.headers.get('content-type') || '', /application\/atom\+xml/i);
    const atomXml = await atom.text();
    assert.match(atomXml, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom">/);
    assert.ok(atomXml.includes(`https://vigill.dev/blog/${BLOG_POSTS[0].slug}`));
  });

  it('serves dynamic /sitemap.xml, /robots.txt, and /llms.txt', async () => {
    const env = createSeoEnv();

    const sm = await worker.fetch(new Request('https://vigill.dev/sitemap.xml'), env, {});
    assert.equal(sm.status, 200);
    assert.match(sm.headers.get('content-type') || '', /application\/xml/i);
    const smXml = await sm.text();
    for (const expected of [
      'https://vigill.dev/',
      'https://vigill.dev/features',
      'https://vigill.dev/benchmarks',
      'https://vigill.dev/pricing',
      'https://vigill.dev/blog',
      'https://vigill.dev/blog/building-vigill-from-context-rot-to-one-memory',
      'https://vigill.dev/docs/quickstart'.replace('/quickstart', ''),
      'https://vigill.dev/docs/mcp-tools',
    ]) {
      assert.ok(smXml.includes(expected), `Missing ${expected} in sitemap.xml`);
    }

    const rb = await worker.fetch(new Request('https://vigill.dev/robots.txt'), env, {});
    assert.equal(rb.status, 200);
    const rbTxt = await rb.text();
    assert.match(rbTxt, /Sitemap: https:\/\/vigill\.dev\/sitemap\.xml/);
    assert.match(rbTxt, /User-agent: Googlebot/);
    assert.match(rbTxt, /User-agent: OAI-SearchBot/);
    assert.match(rbTxt, /User-agent: Twitterbot/);
    assert.match(rbTxt, /User-agent: facebookexternalhit/);
    assert.match(rbTxt, /User-agent: LinkedInBot/);
    assert.match(rbTxt, /User-agent: WhatsApp/);
    assert.match(rbTxt, /Disallow: \/app/);

    const llms = await worker.fetch(new Request('https://vigill.dev/llms.txt'), env, {});
    assert.equal(llms.status, 200);
    const llmsTxt = await llms.text();
    assert.match(llmsTxt, /https:\/\/vigill\.dev\/rss\.xml/);
    assert.match(llmsTxt, /Plus \(\$25\/mo/);
  });

  it('serves social preview images with cross-origin headers and cache control', async () => {
    const env = createSeoEnv();
    const imgRes = await worker.fetch(new Request('https://vigill.dev/og-card.jpg'), env, {});
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get('access-control-allow-origin'), '*');
    assert.equal(imgRes.headers.get('cross-origin-resource-policy'), 'cross-origin');
    assert.match(imgRes.headers.get('cache-control') || '', /max-age=86400/);
    assert.equal(imgRes.headers.get('x-frame-options'), null);
  });

  it('injects route-specific canonical, OG/Twitter preview tags, strips stale ETag, and handles HEAD', async () => {
    const env = createSeoEnv();

    const pricingRes = await worker.fetch(new Request('https://vigill.dev/pricing'), env, {});
    assert.equal(pricingRes.status, 200);
    assert.equal(pricingRes.headers.get('etag'), null);
    assert.match(pricingRes.headers.get('cache-control') || '', /max-age=300/);
    const pricingHtml = await pricingRes.text();
    assert.match(pricingHtml, /<title>Pricing \| Vigill<\/title>/);
    assert.match(pricingHtml, /<link rel="canonical" href="https:\/\/vigill\.dev\/pricing" \/>/);
    assert.match(pricingHtml, /<meta property="og:image" content="https:\/\/vigill\.dev\/og-card\.jpg" \/>/);
    assert.match(pricingHtml, /<meta property="og:image:secure_url" content="https:\/\/vigill\.dev\/og-card\.jpg" \/>/);
    assert.match(pricingHtml, /<meta property="og:image:type" content="image\/jpeg" \/>/);
    assert.match(pricingHtml, /<meta property="og:image:alt" content="Pricing \| Vigill" \/>/);
    assert.match(pricingHtml, /<meta name="twitter:site" content="@Vigilldev" \/>/);
    assert.match(pricingHtml, /<meta name="twitter:url" content="https:\/\/vigill\.dev\/pricing" \/>/);
    assert.match(pricingHtml, /rel="apple-touch-icon"/);
    assert.match(pricingHtml, /"@type":"FAQPage"/);
    assert.match(pricingHtml, /application\/rss\+xml/);

    const headPricing = await worker.fetch(new Request('https://vigill.dev/pricing', { method: 'HEAD' }), env, {});
    assert.equal(headPricing.status, 200);
    assert.equal(headPricing.headers.get('etag'), null);
    assert.equal(headPricing.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(await headPricing.text(), '');

    const postSlug = 'building-vigill-from-context-rot-to-one-memory';
    const postRes = await worker.fetch(new Request(`https://vigill.dev/blog/${postSlug}`), env, {});
    assert.equal(postRes.status, 200);
    const postHtml = await postRes.text();
    assert.match(postHtml, /"@type":"BlogPosting"/);
    assert.match(postHtml, /"image":"https:\/\/vigill\.dev\/og-card\.jpg"/);
    assert.match(postHtml, new RegExp(`<link rel="canonical" href="https://vigill\\.dev/blog/${postSlug}" />`));
    assert.match(postHtml, /<noscript><article><h1>/);

    const docRes = await worker.fetch(new Request('https://vigill.dev/docs/mcp-tools'), env, {});
    assert.equal(docRes.status, 200);
    const docHtml = await docRes.text();
    assert.match(docHtml, /"@type":"TechArticle"/);
    assert.match(docHtml, /<link rel="canonical" href="https:\/\/vigill\.dev\/docs\/mcp-tools" \/>/);

    const appRes = await worker.fetch(new Request('https://vigill.dev/app/devices'), env, {});
    assert.equal(appRes.status, 200);
    assert.equal(appRes.headers.get('cache-control'), 'no-store');
    const appHtml = await appRes.text();
    assert.match(appHtml, /<meta name="robots" content="noindex, nofollow" \/>/);
  });
});
