// Single individual plan catalog shared by the public Pricing page and in-app Billing.
export const PLANS = [
  {
    id: 'free',
    name: 'Starter',
    tagline: 'Free locally on one device (free Vigill account required, no credit card).',
    monthlyUsd: 0,
    yearlyUsd: 0,
    cta: 'Start free',
    highlights: [
      'Free Vigill account (no credit card)',
      'Up to 100 active memory files (read & edit forever)',
      '1 device · local-only (no cloud sync)',
      'All 6 AI coding tools + Obsidian friendly',
      'Local secret redaction & 39 ms local search',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    popular: true,
    tagline: 'Unlimited memories and post-quantum E2EE sync across your devices.',
    monthlyUsd: 15,
    yearlyUsd: 12,
    cta: 'Choose Pro',
    highlights: [
      'Everything in Starter',
      'Unlimited active memories & encrypted cloud notes',
      'Post-quantum ready E2EE sync across up to 25 devices',
      'Managed Cloud Dreaming (400 runs/mo, zero setup)',
    ],
  },
  {
    id: 'plus',
    name: 'Plus',
    tagline: 'For power builders who want unlimited devices and high-volume Managed Dreaming.',
    monthlyUsd: 25,
    yearlyUsd: 20,
    cta: 'Choose Plus',
    highlights: [
      'Everything in Pro',
      'Unlimited active devices & unlimited memories',
      'High-volume Managed Cloud Dreaming (2,000 runs/mo)',
      'All open-weight Workers AI models (Llama 3.3, Gemma 4, GPT-OSS 120B, Qwen Coder)',
    ],
  },
];

export function priceUnit(plan, interval) {
  if (plan.monthlyUsd === 0) return 'forever';
  return interval === 'yearly' ? '/ mo, billed yearly' : '/ mo';
}
