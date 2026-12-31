// Shared blog content catalog used by both the React SPA (PublicPages.jsx / App.jsx)
// and the Cloudflare Worker edge SEO / RSS 2.0 / Atom 1.0 / sitemap generator (worker/seo.js).
// Pure ESM with zero React/DOM dependencies.

export const SITE_ORIGIN = 'https://vigill.dev';
export const BLOG_AUTHOR = 'Vigill Team';

export const BLOG_POSTS = [
  {
    slug: 'building-vigill-from-context-rot-to-one-memory',
    title: 'Building vigill.dev: Why I built one private memory for every AI coding tool',
    description:
      'The founder journey behind Vigill — how constant context loss across Claude Code, Cursor, Codex, and Antigravity turned into a fast, local-first shared memory plane.',
    publishedAt: '2026-12-26',
    updatedAt: '2026-12-31',
    readTime: '5 min read',
    author: BLOG_AUTHOR,
    series: 'Building Vigill #1',
    tags: ['founder-story', 'ai-coding', 'local-first', 'developer-tools'],
    sections: [
      {
        paragraphs: [
          'Every serious builder I know stopped relying on a single AI coding tool months ago. You plan an architecture in Claude Code, refactor a tricky UI inside Cursor, run tests in Codex, and debug edge cases in Antigravity or Windsurf.',
          'The models kept getting smarter, yet my daily workflow kept hitting the same frustrating wall: every time I switched tools — or closed my laptop to move to another machine — my assistant woke up with amnesia.',
        ],
      },
      {
        heading: 'The hidden tax of repeating yourself',
        paragraphs: [
          'I did not mind pasting a snippet once in a while. What drained real momentum was explaining the same decisions, constraints, and failed attempts five times a day.',
          'Worse, when a fresh session did not know what had already failed an hour earlier, it cheerfully suggested the exact dead end we had just ruled out. I started keeping manual handoff markdown files, which helped for a day and went stale by the next morning.',
        ],
      },
      {
        heading: 'What I wanted Vigill to be',
        paragraphs: [
          'The goal behind vigill.dev was simple: one lightweight, private memory that quietly follows you across every tool and device without turning your laptop into an ops project.',
        ],
        bullets: [
          'Zero extra servers or containers to run locally — just one fast binary.',
          'Readable plain-text notes on your own computer that work naturally with Obsidian and VS Code.',
          'Automatic capture of decisions, verified facts, and dead ends — with secrets hidden before anything is saved.',
          'Optional end-to-end encrypted sync across laptops so your context moves with you and is stored encrypted.',
        ],
      },
      {
        heading: 'Where vigill.dev is today',
        paragraphs: [
          'Vigill runs locally in milliseconds, connects across six AI coding tools via one guided setup command, organizes notes in the background without touching your pinned rules, and syncs privately across up to 25 devices on Pro or unlimited devices on Plus.',
          'This blog documents the journey of building Vigill in the open — the design trade-offs, privacy choices, benchmarks, and lessons from turning everyday developer friction into a calmer workflow.',
        ],
        code: 'curl -fsSL https://vigill.dev/install.sh | sh\nvigill setup',
      },
    ],
  },
  {
    slug: 'why-plain-markdown-files-beat-heavy-memory-servers',
    title: 'Why plain Markdown notes on your laptop beat heavy memory servers',
    description:
      'Why we chose readable, folder-organized Markdown notes over heavyweight database containers — and how that makes AI coding memory easier to trust, edit, and back up.',
    publishedAt: '2026-12-24',
    updatedAt: '2026-12-24',
    readTime: '4 min read',
    author: BLOG_AUTHOR,
    series: 'Building Vigill #2',
    tags: ['markdown', 'obsidian', 'local-first', 'architecture'],
    sections: [
      {
        paragraphs: [
          'Most AI memory solutions start with a heavyweight stack: spin up a container, provision a vector database, wire an external API key, and watch token bills tick up every time you save a note.',
          'When we started designing Vigill, we asked a simpler question: what format have both developers and AI assistants already proven they love reading and editing?',
        ],
      },
      {
        heading: 'Files you can actually open and trust',
        paragraphs: [
          'Plain Markdown files organized into clear folders — decisions, facts, preferences, procedures, dead ends, and milestones — give you total ownership of your memory.',
          'If a note is slightly off or outdated, you do not have to pray a black-box cleanup job fixes it. You can open it right in Obsidian or VS Code, edit a line, pin a rule so it is never altered, or delete it completely.',
        ],
      },
      {
        heading: 'Organization without extra noise',
        paragraphs: [
          'Storing notes as clean, interconnected files also keeps recall fast and predictable. Instead of stuffing huge chat transcripts into every prompt, your coding assistant starts with a tiny map of what matters and opens only the exact notes relevant to the task in front of it.',
          'Periodic background organization merges duplicates, flags potential conflicts, and archives stale scratch work automatically — while leaving your pinned decisions untouched.',
        ],
      },
      {
        heading: 'Zero maintenance beats clever complexity',
        paragraphs: [
          'A developer tool only earns a permanent place on your machine if you forget it is running. Local Markdown files survive editor switches, backup tools, OS reinstalls, and even deciding to stop using the app altogether.',
        ],
      },
    ],
  },
  {
    slug: 'designing-zero-knowledge-sync-for-coding-memory',
    title: 'How we designed encrypted sync for coding memory',
    description:
      'A plain-English look at how Vigill protects API keys, locks memories on your laptop with post-quantum ready encryption, and revokes lost devices in one click.',
    publishedAt: '2026-12-22',
    updatedAt: '2026-12-22',
    readTime: '4 min read',
    author: BLOG_AUTHOR,
    series: 'Building Vigill #3',
    tags: ['security', 'privacy', 'encryption', 'sync'],
    sections: [
      {
        paragraphs: [
          'Your coding memory contains the most valuable context in your workday: architecture trade-offs, internal workflows, incident notes, and occasionally a terminal line that accidentally had a token in it.',
          'If we asked developers to upload that in plaintext to a cloud service, they would rightly walk away.',
        ],
      },
      {
        heading: 'Protection starts before a note is saved',
        paragraphs: [
          'Every piece of text passes through automatic secret redaction on your laptop before it is stored locally or synced anywhere. API keys, tokens, and credentials it recognizes are masked out before the note is saved.',
        ],
      },
      {
        heading: 'Encrypted on your device',
        paragraphs: [
          'When you sign in to sync across your work laptop, home desktop, or cloud devbox, your notes are encrypted client-side on your computer using post-quantum ready encryption before touching our relay.',
          'Vigill Cloud stores the encrypted copies. We do not search them or train any AI model on them.',
          'Two limits are worth knowing. A new device you sign in on receives your key automatically, so you are trusting our service to list only your own devices. And if you turn on Managed Dreaming, the notes being organized are sent to our servers as text, with recognized secrets removed.',
        ],
      },
      {
        heading: 'Simple device control when things change',
        paragraphs: [
          'Lost a laptop or finished with a temporary devbox? Open your workspace Devices page and click Revoke — or run vigill uninstall on the machine to clean up local files and free the device slot automatically.',
        ],
      },
    ],
  },
  {
    slug: 'lightweight-local-memory',
    title: 'Strong long-term AI memory that runs on your laptop',
    description:
      'Across 2,827 unseen questions from four public memory benchmarks, Vigill reached 82.7% on LongMemEval (64.9% if second attempts count as wrong) and 76.7% on LoCoMo, with search running locally.',
    publishedAt: '2026-12-20',
    updatedAt: '2026-12-31',
    readTime: '3 min read',
    author: BLOG_AUTHOR,
    series: 'Benchmarks',
    tags: ['benchmarks', 'longmemeval', 'locomo', 'performance'],
    sections: [
      {
        paragraphs: [
          'Most memory tools for AI ask you to set up containers, dedicated databases, and extra AI calls every time a note is saved. That works well for large central platforms, but feels heavy for everyday coding.',
          'We built Vigill to stay light and self-contained — readable notes on your computer, fast local search (39 to 136 ms median across the four benchmarks), and automatic cleanup of old notes.',
          'Across 2,827 unseen questions from four public benchmarks, Vigill reached 82.7% combined on LongMemEval, where the answering model declined all 30 unanswerable questions, and 76.7% on LoCoMo with automatic Dreaming using Gemini Flash to answer and grade. Search ran on a laptop. On LongMemEval, 30 answers came from a second attempt; if all 30 count as wrong, the score is 64.9%.',
        ],
      },
      {
        heading: 'Why abstention matters as much as recall',
        paragraphs: [
          'Remembering the right decision is only half the job. Knowing when you do not have an answer — instead of guessing a plausible-sounding detail from last month — is what keeps coding agents trustworthy.',
          'You can explore every public benchmark chart, and latency breakdown on our Benchmarks page.',
        ],
      },
    ],
  },
  {
    slug: 'why-ai-forgets',
    title: 'Why your AI coding tool keeps forgetting yesterday',
    description:
      'Every AI coding assistant keeps its own isolated chat history. Here is why switching tools wipes out context — and how a shared local memory fixes it.',
    publishedAt: '2026-12-18',
    updatedAt: '2026-12-18',
    readTime: '3 min read',
    author: BLOG_AUTHOR,
    series: 'Guides',
    tags: ['ai-workflow', 'productivity', 'claude-code', 'cursor'],
    sections: [
      {
        paragraphs: [
          'Most developers now use more than one AI coding tool. You might plan in Claude Code, edit in Cursor, and test in Codex.',
          'Each tool stores its own chat history in a separate silo. Switching tools means repeating what already failed, what already works, and why you chose a specific approach.',
          'Vigill keeps one small, self-cleaning memory linked to the work you are doing today — so every tool starts with context instead of a blank slate.',
        ],
      },
    ],
  },
  {
    slug: 'switch-mid-task',
    title: 'Switch between Claude Code, Cursor, and Codex mid-task without losing momentum',
    description:
      'Hit a rate limit or prefer a different editor? Carry your live objective, verified decisions, and dead ends cleanly between AI coding tools.',
    publishedAt: '2026-12-16',
    updatedAt: '2026-12-16',
    readTime: '3 min read',
    author: BLOG_AUTHOR,
    series: 'Guides',
    tags: ['handoff', 'cursor', 'codex', 'antigravity'],
    sections: [
      {
        paragraphs: [
          'Different models handle different jobs best. Changing tools mid-task — or hitting a usage cap — should not wipe out an afternoon of progress.',
          'Vigill tracks your current goal, verified decisions, and dead ends automatically. When you open the next tool, it picks up right where the last one stopped.',
        ],
        code: 'vigill brief\nvigill recall "webhook retry policy"',
      },
    ],
  },
];

export function findBlogPost(slug) {
  const clean = String(slug || '').trim().toLowerCase();
  if (!clean) return null;
  return (
    BLOG_POSTS.find(
      (post) =>
        post.slug.toLowerCase() === clean ||
        (Array.isArray(post.legacySlugs) &&
          post.legacySlugs.some((s) => String(s).toLowerCase() === clean))
    ) || null
  );
}
