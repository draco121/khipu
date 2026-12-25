// Single individual plan catalog shared by the public Pricing page and in-app Billing.
export const PLANS = [
  {
    id: 'free',
    name: 'Starter',
    tagline: 'For solo developers getting started across two devices.',
    monthlyUsd: 0,
    yearlyUsd: 0,
    cta: 'Start free',
    highlights: [
      'Unlimited encrypted memories & local notes',
      'All 6 AI coding tools + Obsidian friendly',
      'Post-quantum ready end-to-end encrypted sync',
      'Up to 2 active devices',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    popular: true,
    tagline: 'For daily work across laptops, desktops, and devboxes.',
    monthlyUsd: 15,
    yearlyUsd: 12,
    cta: 'Choose Pro',
    highlights: [
      'Everything in Starter',
      'Unlimited encrypted memories',
      'Up to 25 active synced devices',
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
