import { BLOG_POSTS, SITE_ORIGIN, findBlogPost } from '../src/lib/blogPosts.js';

export const DOC_SEO = {
  quickstart: {
    title: 'Quickstart Docs | Vigill',
    description:
      'Install Vigill in one command, connect Claude Code, Cursor, Codex, Antigravity, Windsurf, or OpenCode, and share local memory safely.',
  },
  'install-by-agent': {
    title: 'Install with an AI Agent | Vigill Docs',
    description:
      'Let your coding assistant install and configure Vigill automatically with one copyable setup prompt.',
  },
  'supported-tools': {
    title: 'Supported AI Coding Tools | Vigill Docs',
    description:
      'How Vigill shares context seamlessly across Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode.',
  },
  'cli-reference': {
    title: 'CLI Reference | Vigill Docs',
    description:
      'Complete command guide for vigill setup, brief, recall, inspect, remember, dead-end, dream, and uninstall.',
  },
  'mcp-tools': {
    title: 'MCP Tools Reference | Vigill Docs',
    description:
      'Reference for Vigill MCP memory tools so every compatible AI coding tool reads and saves context automatically.',
  },
  'encrypted-sync': {
    title: 'Encrypted Sync | Vigill Docs',
    description:
      'How single-account, post-quantum ready end-to-end encrypted sync keeps memories in step across your devices.',
  },
  dreaming: {
    title: 'Background Dreaming | Vigill Docs',
    description:
      'Configure automatic background organization using ACP, BYOK, or Managed Cloudflare Workers AI models.',
  },
  'security-privacy': {
    title: 'Security & Privacy | Vigill Docs',
    description:
      'Automatic secret redaction, client-side encryption, one-click device revocation, and account controls.',
  },
  faq: {
    title: 'FAQ | Vigill Docs',
    description:
      'Answers about offline usage, device limits, privacy guarantees, billing, and refunds for Vigill.',
  },
};

export const STATIC_ROUTES_SEO = {
  '/': {
    title: 'Vigill: One memory for every AI coding tool',
    description:
      'One shared, private memory for Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode. Fast local Markdown notes with post-quantum ready encrypted sync.',
    priority: '1.0',
    changefreq: 'weekly',
    lastmod: '2026-12-26',
  },
  '/features': {
    title: 'Features | Vigill',
    description:
      'Explore cross-tool memory handoff, readable Obsidian-native notes, automatic secret redaction, background organization, and encrypted multi-device sync.',
    priority: '0.9',
    changefreq: 'weekly',
    lastmod: '2026-12-26',
  },
  '/benchmarks': {
    title: 'Benchmarks | Vigill',
    description:
      'Public memory benchmark results across 2,827 unseen questions: 82.7% LongMemEval (64.9% if second attempts count as wrong), 76.7% LoCoMo, and how each score was measured.',
    priority: '0.95',
    changefreq: 'weekly',
    lastmod: '2026-12-26',
  },
  '/pricing': {
    title: 'Pricing | Vigill',
    description:
      'Starter free locally (1 device, up to 100 active memories, free account); Pro $15/mo ($12/mo yearly, 25 devices, unlimited memories, E2EE sync, 400 Dream runs); Plus $25/mo ($20/mo yearly, unlimited devices, 2,000 Dream runs).',
    priority: '0.9',
    changefreq: 'weekly',
    lastmod: '2026-12-26',
  },
  '/blog': {
    title: 'Blog | Vigill',
    description:
      'The founder journey behind vigill.dev plus practical guides on cross-tool AI coding workflows, local-first Markdown memory, benchmarks, and privacy.',
    priority: '0.85',
    changefreq: 'weekly',
    lastmod: BLOG_POSTS[0]?.updatedAt || '2026-12-26',
  },
  '/about': {
    title: 'About | Vigill',
    description:
      'Why we build fast, private, cross-vendor developer memory that stays readable on your laptop instead of locking you into one AI tool.',
    priority: '0.7',
    changefreq: 'monthly',
    lastmod: '2026-12-26',
  },
  '/support': {
    title: 'Support | Vigill',
    description:
      'Get help with Vigill setup, encrypted sync, device management, billing, or security reviews.',
    priority: '0.7',
    changefreq: 'monthly',
    lastmod: '2026-12-26',
  },
  '/privacy': {
    title: 'Privacy Policy | Vigill',
    description:
      'How Vigill handles account metadata, encrypted backups, and your data rights.',
    priority: '0.4',
    changefreq: 'yearly',
    lastmod: '2026-12-26',
  },
  '/terms': {
    title: 'Terms of Service | Vigill',
    description: 'Terms governing use of the Vigill CLI, website, and Vigill Cloud sync service.',
    priority: '0.4',
    changefreq: 'yearly',
    lastmod: '2026-12-26',
  },
  '/refund': {
    title: 'Refund & Cancellation Policy | Vigill',
    description:
      'Cancel anytime with our 14-day money-back guarantee on first-time Pro and Plus plans.',
    priority: '0.4',
    changefreq: 'yearly',
    lastmod: '2026-12-26',
  },
};

const PRICING_FAQ_SCHEMA = [
  {
    q: 'Can I use Vigill free without a card?',
    a: 'Yes. Starter is free forever locally on 1 device with up to 100 active memories (free account required, no credit card). Session snippets Vigill records automatically don’t count. Existing notes stay readable and editable forever.',
  },
  {
    q: 'How does yearly billing work?',
    a: 'Yearly plans save up to 20% compared to monthly billing and renew annually through Polar.sh with automatic VAT/GST invoices.',
  },
  {
    q: 'Can I cancel or get a refund?',
    a: 'Yes. Cancel anytime via Billing -> Manage subscription. First-time Pro and Plus plans include a 14-day money-back guarantee, and local memory always stays accessible.',
  },
  {
    q: 'Which models power Managed Cloud Dreaming?',
    a: 'Both Pro and Plus get full access to every open-weight Cloudflare Workers AI model — Llama 3.3 70B Fast, Gemma 4 26B, GPT-OSS 120B, Qwen 2.5 Coder 32B, GLM-4.7 Flash, Llama 4 Scout 17B, and GPT-OSS 20B.',
  },
];

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeCdata(value) {
  return String(value ?? '').replace(/]]>/g, ']]]]><![CDATA[>');
}

function normalizePath(pathname) {
  const clean = String(pathname || '/').split('?')[0].replace(/\/+$/, '');
  return clean || '/';
}

function breadcrumbJsonLd(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

function softwareAppJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Vigill',
    url: SITE_ORIGIN,
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'macOS, Linux, Windows',
    description:
      'One shared, private memory for AI coding tools including Claude Code, Codex, Cursor, Antigravity, Windsurf, and OpenCode.',
    offers: {
      '@type': 'AggregateOffer',
      lowPrice: '0',
      highPrice: '25',
      offerCount: '3',
      priceCurrency: 'USD',
      offers: [
        { '@type': 'Offer', name: 'Starter', price: '0', priceCurrency: 'USD' },
        { '@type': 'Offer', name: 'Pro', price: '15', priceCurrency: 'USD' },
        { '@type': 'Offer', name: 'Plus', price: '25', priceCurrency: 'USD' },
      ],
    },
  };
}

function renderPostHtml(post) {
  const parts = [`<article><h1>${escapeHtml(post.title)}</h1>`];
  parts.push(
    `<p>${escapeHtml(post.series)} · ${escapeHtml(post.publishedAt)} · ${escapeHtml(post.readTime)}</p>`
  );
  for (const section of post.sections || []) {
    if (section.heading) parts.push(`<h2>${escapeHtml(section.heading)}</h2>`);
    for (const para of section.paragraphs || []) {
      parts.push(`<p>${escapeHtml(para)}</p>`);
    }
    if (Array.isArray(section.bullets) && section.bullets.length > 0) {
      parts.push(
        `<ul>${section.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
      );
    }
    if (section.code) {
      parts.push(`<pre><code>${escapeHtml(section.code)}</code></pre>`);
    }
  }
  parts.push(`</article>`);
  return parts.join('');
}

export function resolveRouteSeo(pathname) {
  const path = normalizePath(pathname);

  if (
    path === '/app' ||
    path.startsWith('/app/') ||
    path.startsWith('/cli-connect') ||
    path.startsWith('/cli-auth') ||
    path.startsWith('/console')
  ) {
    return {
      title: 'Workspace | Vigill',
      description: 'Vigill Cloud workspace for encrypted sync, devices, and background Dreaming.',
      canonical: `${SITE_ORIGIN}${path}`,
      ogType: 'website',
      robots: 'noindex, nofollow',
      jsonLd: null,
      noscriptHtml: '',
    };
  }

  if (path.startsWith('/blog/')) {
    const slug = decodeURIComponent(path.slice('/blog/'.length).replace(/\/.*$/, ''));
    const post = findBlogPost(slug);
    if (post) {
      const canonical = `${SITE_ORIGIN}/blog/${post.slug}`;
      return {
        title: `${post.title} | Vigill Blog`,
        description: post.description,
        canonical,
        ogType: 'article',
        robots: 'index, follow, max-image-preview:large, max-snippet:-1',
        publishedAt: post.publishedAt,
        updatedAt: post.updatedAt,
        author: post.author,
        tags: post.tags,
        jsonLd: [
          {
            '@context': 'https://schema.org',
            '@type': 'BlogPosting',
            headline: post.title,
            description: post.description,
            datePublished: post.publishedAt,
            dateModified: post.updatedAt || post.publishedAt,
            author: { '@type': 'Organization', name: post.author || 'Vigill Team', url: SITE_ORIGIN },
            publisher: {
              '@type': 'Organization',
              name: 'Vigill',
              url: SITE_ORIGIN,
              logo: { '@type': 'ImageObject', url: `${SITE_ORIGIN}/vigill-logo-512.png` },
            },
            mainEntityOfPage: canonical,
            image: `${SITE_ORIGIN}/og-card.jpg`,
            keywords: (post.tags || []).join(', '),
          },
          breadcrumbJsonLd([
            { name: 'Home', url: SITE_ORIGIN },
            { name: 'Blog', url: `${SITE_ORIGIN}/blog` },
            { name: post.title, url: canonical },
          ]),
        ],
        noscriptHtml: renderPostHtml(post),
      };
    }
  }

  if (path === '/blog') {
    const base = STATIC_ROUTES_SEO['/blog'];
    const listHtml = BLOG_POSTS.map(
      (p) =>
        `<li><a href="${SITE_ORIGIN}/blog/${escapeHtml(p.slug)}">${escapeHtml(p.title)}</a> — ${escapeHtml(p.description)}</li>`
    ).join('');
    return {
      title: base.title,
      description: base.description,
      canonical: `${SITE_ORIGIN}/blog`,
      ogType: 'website',
      robots: 'index, follow, max-image-preview:large, max-snippet:-1',
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'Blog',
          name: 'Vigill Blog',
          url: `${SITE_ORIGIN}/blog`,
          description: base.description,
          blogPost: BLOG_POSTS.map((p) => ({
            '@type': 'BlogPosting',
            headline: p.title,
            url: `${SITE_ORIGIN}/blog/${p.slug}`,
            datePublished: p.publishedAt,
          })),
        },
        breadcrumbJsonLd([
          { name: 'Home', url: SITE_ORIGIN },
          { name: 'Blog', url: `${SITE_ORIGIN}/blog` },
        ]),
      ],
      noscriptHtml: `<main><h1>Vigill Blog</h1><p>${escapeHtml(base.description)}</p><ul>${listHtml}</ul></main>`,
    };
  }

  if (path === '/docs' || path.startsWith('/docs/')) {
    const slug = path.startsWith('/docs/')
      ? path.slice('/docs/'.length).replace(/\/.*$/, '') || 'quickstart'
      : 'quickstart';
    const doc = DOC_SEO[slug] || DOC_SEO.quickstart;
    const canonical = slug === 'quickstart' ? `${SITE_ORIGIN}/docs` : `${SITE_ORIGIN}/docs/${slug}`;
    return {
      title: doc.title,
      description: doc.description,
      canonical,
      ogType: 'article',
      robots: 'index, follow, max-image-preview:large, max-snippet:-1',
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'TechArticle',
          headline: doc.title,
          description: doc.description,
          url: canonical,
          publisher: { '@type': 'Organization', name: 'Vigill', url: SITE_ORIGIN },
        },
        breadcrumbJsonLd([
          { name: 'Home', url: SITE_ORIGIN },
          { name: 'Docs', url: `${SITE_ORIGIN}/docs` },
          { name: doc.title.replace(/\s*\|\s*Vigill.*$/, ''), url: canonical },
        ]),
      ],
      noscriptHtml: `<main><h1>${escapeHtml(doc.title)}</h1><p>${escapeHtml(doc.description)}</p></main>`,
    };
  }

  const staticMeta = STATIC_ROUTES_SEO[path] || STATIC_ROUTES_SEO['/'];
  const canonical = path === '/' ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${path}`;

  if (path === '/') {
    return {
      title: staticMeta.title,
      description: staticMeta.description,
      canonical,
      ogType: 'website',
      robots: 'index, follow, max-image-preview:large, max-snippet:-1',
      jsonLd: [
        softwareAppJsonLd(),
        {
          '@context': 'https://schema.org',
          '@type': 'Organization',
          name: 'Vigill',
          url: SITE_ORIGIN,
          logo: `${SITE_ORIGIN}/vigill-logo-512.png`,
        },
        {
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: 'Vigill',
          url: SITE_ORIGIN,
        },
      ],
      noscriptHtml: `<main><h1>Vigill: One memory for every AI coding tool</h1><p>${escapeHtml(staticMeta.description)}</p></main>`,
    };
  }

  if (path === '/pricing') {
    return {
      title: staticMeta.title,
      description: staticMeta.description,
      canonical,
      ogType: 'website',
      robots: 'index, follow, max-image-preview:large, max-snippet:-1',
      jsonLd: [
        softwareAppJsonLd(),
        {
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: PRICING_FAQ_SCHEMA.map((f) => ({
            '@type': 'Question',
            name: f.q,
            acceptedAnswer: { '@type': 'Answer', text: f.a },
          })),
        },
        breadcrumbJsonLd([
          { name: 'Home', url: SITE_ORIGIN },
          { name: 'Pricing', url: canonical },
        ]),
      ],
      noscriptHtml: `<main><h1>Simple, predictable pricing</h1><p>${escapeHtml(staticMeta.description)}</p></main>`,
    };
  }

  if (path === '/benchmarks') {
    return {
      title: staticMeta.title,
      description: staticMeta.description,
      canonical,
      ogType: 'article',
      robots: 'index, follow, max-image-preview:large, max-snippet:-1',
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'TechArticle',
          headline: staticMeta.title,
          description: staticMeta.description,
          url: canonical,
          publisher: { '@type': 'Organization', name: 'Vigill', url: SITE_ORIGIN },
        },
        breadcrumbJsonLd([
          { name: 'Home', url: SITE_ORIGIN },
          { name: 'Benchmarks', url: canonical },
        ]),
      ],
      noscriptHtml: `<main><h1>Vigill Benchmarks</h1><p>${escapeHtml(staticMeta.description)}</p></main>`,
    };
  }

  return {
    title: staticMeta.title,
    description: staticMeta.description,
    canonical,
    ogType: 'website',
    robots: 'index, follow, max-image-preview:large, max-snippet:-1',
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: staticMeta.title,
        description: staticMeta.description,
        url: canonical,
      },
      breadcrumbJsonLd([
        { name: 'Home', url: SITE_ORIGIN },
        { name: staticMeta.title.replace(/\s*\|\s*Vigill.*$/, ''), url: canonical },
      ]),
    ],
    noscriptHtml: '',
  };
}

export function injectRouteSeo(html, pathname) {
  const seo = resolveRouteSeo(pathname);
  let out = String(html || '');
  const titleEsc = escapeHtml(seo.title);
  const descEsc = escapeHtml(seo.description);
  const canonEsc = escapeHtml(seo.canonical);
  const ogTypeEsc = escapeHtml(seo.ogType || 'website');
  const robotsEsc = escapeHtml(seo.robots || 'index, follow');

  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${titleEsc}</title>`);
  out = out.replace(
    /<meta\s+name="description"[\s\S]*?\/>/i,
    `<meta name="description" content="${descEsc}" />`
  );
  if (/<meta\s+name="robots"/i.test(out)) {
    out = out.replace(
      /<meta\s+name="robots"[\s\S]*?\/>/i,
      `<meta name="robots" content="${robotsEsc}" />`
    );
  } else {
    out = out.replace('</head>', `    <meta name="robots" content="${robotsEsc}" />\n  </head>`);
  }
  out = out.replace(
    /<link\s+rel="canonical"[\s\S]*?\/>/i,
    `<link rel="canonical" href="${canonEsc}" />`
  );
  out = out.replace(
    /<meta\s+property="og:type"[\s\S]*?\/>/i,
    `<meta property="og:type" content="${ogTypeEsc}" />`
  );
  out = out.replace(
    /<meta\s+property="og:url"[\s\S]*?\/>/i,
    `<meta property="og:url" content="${canonEsc}" />`
  );
  out = out.replace(
    /<meta\s+property="og:title"[\s\S]*?\/>/i,
    `<meta property="og:title" content="${titleEsc}" />`
  );
  out = out.replace(
    /<meta\s+property="og:description"[\s\S]*?\/>/i,
    `<meta property="og:description" content="${descEsc}" />`
  );
  out = out.replace(
    /<meta\s+property="og:image:alt"[\s\S]*?\/>/i,
    `<meta property="og:image:alt" content="${titleEsc}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:url"[\s\S]*?\/>/i,
    `<meta name="twitter:url" content="${canonEsc}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:title"[\s\S]*?\/>/i,
    `<meta name="twitter:title" content="${titleEsc}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:description"[\s\S]*?\/>/i,
    `<meta name="twitter:description" content="${descEsc}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:image:alt"[\s\S]*?\/>/i,
    `<meta name="twitter:image:alt" content="${titleEsc}" />`
  );

  if (seo.publishedAt) {
    out = out.replace(
      '</head>',
      `    <meta property="article:published_time" content="${escapeHtml(seo.publishedAt)}" />\n  </head>`
    );
  }

  if (seo.jsonLd) {
    const ldJson = JSON.stringify(seo.jsonLd).replace(/</g, '\\u003c');
    out = out.replace(
      /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
      `<script type="application/ld+json">${ldJson}</script>`
    );
  } else {
    out = out.replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i, '');
  }

  if (seo.noscriptHtml) {
    out = out.replace(
      '<div id="root"></div>',
      `<div id="root"><noscript>${seo.noscriptHtml}</noscript></div>`
    );
  }

  return out;
}

export function buildRssXml() {
  const lastBuild = new Date(`${BLOG_POSTS[0]?.updatedAt || '2026-12-26'}T00:00:00Z`).toUTCString();
  const items = BLOG_POSTS.map((post) => {
    const url = `${SITE_ORIGIN}/blog/${post.slug}`;
    const pubDate = new Date(`${post.publishedAt}T00:00:00Z`).toUTCString();
    const categories = (post.tags || [])
      .map((tag) => `      <category>${escapeXml(tag)}</category>`)
      .join('\n');
    const htmlBody = renderPostHtml(post);
    return `    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${escapeXml(url)}</link>
      <guid isPermaLink="true">${escapeXml(url)}</guid>
      <pubDate>${escapeXml(pubDate)}</pubDate>
      <description>${escapeXml(post.description)}</description>
      <author>hello@vigill.dev (${escapeXml(post.author || 'Vigill Team')})</author>
${categories}
      <content:encoded><![CDATA[${escapeCdata(htmlBody)}]]></content:encoded>
    </item>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>Vigill Blog</title>
    <link>${SITE_ORIGIN}/blog</link>
    <description>The founder journey of vigill.dev and practical guides on cross-tool AI coding memory, local-first Markdown notes, benchmarks, and privacy.</description>
    <language>en-us</language>
    <lastBuildDate>${escapeXml(lastBuild)}</lastBuildDate>
    <atom:link href="${SITE_ORIGIN}/rss.xml" rel="self" type="application/rss+xml" />
    <image>
      <url>${SITE_ORIGIN}/vigill-logo-512.png</url>
      <title>Vigill Blog</title>
      <link>${SITE_ORIGIN}/blog</link>
    </image>
${items}
  </channel>
</rss>
`;
}

export function buildAtomXml() {
  const updated = `${BLOG_POSTS[0]?.updatedAt || '2026-12-26'}T00:00:00Z`;
  const entries = BLOG_POSTS.map((post) => {
    const url = `${SITE_ORIGIN}/blog/${post.slug}`;
    const htmlBody = renderPostHtml(post);
    return `  <entry>
    <title>${escapeXml(post.title)}</title>
    <id>${escapeXml(url)}</id>
    <link href="${escapeXml(url)}" />
    <published>${escapeXml(post.publishedAt)}T00:00:00Z</published>
    <updated>${escapeXml(post.updatedAt || post.publishedAt)}T00:00:00Z</updated>
    <author><name>${escapeXml(post.author || 'Vigill Team')}</name></author>
    <summary>${escapeXml(post.description)}</summary>
    <content type="html"><![CDATA[${escapeCdata(htmlBody)}]]></content>
  </entry>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Vigill Blog</title>
  <subtitle>The founder journey of vigill.dev and practical guides on cross-tool AI coding memory.</subtitle>
  <id>${SITE_ORIGIN}/atom.xml</id>
  <link href="${SITE_ORIGIN}/atom.xml" rel="self" type="application/atom+xml" />
  <link href="${SITE_ORIGIN}/blog" rel="alternate" type="text/html" />
  <updated>${escapeXml(updated)}</updated>
${entries}
</feed>
`;
}

export function buildSitemapXml() {
  const entries = [];
  for (const [path, meta] of Object.entries(STATIC_ROUTES_SEO)) {
    const loc = path === '/' ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${path}`;
    entries.push(`  <url>
    <loc>${escapeXml(loc)}</loc>
    <lastmod>${escapeXml(meta.lastmod)}</lastmod>
    <changefreq>${escapeXml(meta.changefreq)}</changefreq>
    <priority>${escapeXml(meta.priority)}</priority>
  </url>`);
  }
  for (const post of BLOG_POSTS) {
    entries.push(`  <url>
    <loc>${escapeXml(`${SITE_ORIGIN}/blog/${post.slug}`)}</loc>
    <lastmod>${escapeXml(post.updatedAt || post.publishedAt)}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
  </url>`);
  }
  for (const slug of Object.keys(DOC_SEO)) {
    const loc = slug === 'quickstart' ? `${SITE_ORIGIN}/docs` : `${SITE_ORIGIN}/docs/${slug}`;
    entries.push(`  <url>
    <loc>${escapeXml(loc)}</loc>
    <lastmod>2026-12-26</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.75</priority>
  </url>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join('\n')}
</urlset>
`;
}

export function buildRobotsTxt() {
  return `User-agent: *
Allow: /
Disallow: /app
Disallow: /app/
Disallow: /api/
Disallow: /cli-connect
Disallow: /webhooks/

User-agent: Googlebot
Allow: /
Disallow: /app
Disallow: /api/

User-agent: Bingbot
Allow: /
Disallow: /app
Disallow: /api/

User-agent: DuckDuckBot
Allow: /
Disallow: /app
Disallow: /api/

User-agent: OAI-SearchBot
Allow: /
Disallow: /app
Disallow: /api/

User-agent: PerplexityBot
Allow: /
Disallow: /app
Disallow: /api/

User-agent: ClaudeBot
Allow: /
Disallow: /app
Disallow: /api/

User-agent: Applebot
Allow: /
Disallow: /app
Disallow: /api/

User-agent: Twitterbot
Allow: /
Disallow: /app
Disallow: /api/

User-agent: facebookexternalhit
Allow: /
Disallow: /app
Disallow: /api/

User-agent: Facebot
Allow: /
Disallow: /app
Disallow: /api/

User-agent: LinkedInBot
Allow: /
Disallow: /app
Disallow: /api/

User-agent: Slackbot
Allow: /
Disallow: /app
Disallow: /api/

User-agent: WhatsApp
Allow: /
Disallow: /app
Disallow: /api/

User-agent: Discordbot
Allow: /
Disallow: /app
Disallow: /api/

Sitemap: ${SITE_ORIGIN}/sitemap.xml
`;
}

export function buildLlmsTxt() {
  const postLines = BLOG_POSTS.map(
    (p) => `- [${p.title}](${SITE_ORIGIN}/blog/${p.slug}): ${p.description}`
  ).join('\n');
  const docLines = Object.entries(DOC_SEO)
    .map(([slug, meta]) => {
      const url = slug === 'quickstart' ? `${SITE_ORIGIN}/docs` : `${SITE_ORIGIN}/docs/${slug}`;
      return `- [${meta.title.replace(/\s*\|\s*Vigill.*$/, '')}](${url}): ${meta.description}`;
    })
    .join('\n');

  return `# Vigill (vigill.dev)

> One shared, private memory for every AI coding tool — Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode. Local-first Markdown notes on your laptop with optional post-quantum ready end-to-end encrypted sync.

## Quick Install

- macOS / Linux / WSL: \`curl -fsSL https://vigill.dev/install.sh | sh\`
- Windows PowerShell: \`irm https://vigill.dev/install.ps1 | iex\`
- Guided setup: \`vigill setup\`

## Plans

- Starter ($0 forever, free account required): 1 local device, up to 100 active memories, no cloud sync, ACP / BYOK background organization.
- Pro ($15/mo or $12/mo yearly): 25 active devices, unlimited encrypted memories, 400 Managed Cloud Dream runs/mo across all Cloudflare Workers AI models.
- Plus ($25/mo or $20/mo yearly): Unlimited active devices, unlimited encrypted memories, 2,000 Managed Cloud Dream runs/mo across all Cloudflare Workers AI models.

## Key Pages

- [Home](${SITE_ORIGIN}/): Product overview and live cross-tool handoff demo.
- [Features](${SITE_ORIGIN}/features): Cross-tool continuity, readable notes, secret redaction, background organization, and encrypted sync.
- [Benchmarks](${SITE_ORIGIN}/benchmarks): Public benchmark results across 2,827 unseen questions (82.7% LongMemEval, or 64.9% if second attempts count as wrong; 76.7% LoCoMo).
- [Pricing](${SITE_ORIGIN}/pricing): Simple Starter, Pro, and Plus plans.
- [Blog](${SITE_ORIGIN}/blog): Founder journey and practical guides.
- [RSS 2.0 Feed](${SITE_ORIGIN}/rss.xml): Full-content syndication feed.
- [Atom 1.0 Feed](${SITE_ORIGIN}/atom.xml): Alternate syndication feed.
- [About](${SITE_ORIGIN}/about) | [Support](${SITE_ORIGIN}/support) | [Privacy](${SITE_ORIGIN}/privacy) | [Terms](${SITE_ORIGIN}/terms) | [Refund Policy](${SITE_ORIGIN}/refund)

## Documentation

${docLines}

## Blog Posts

${postLines}
`;
}
