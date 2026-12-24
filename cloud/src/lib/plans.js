// Single plan catalog shared by the public Pricing page and in-app Billing.
export const PLANS = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'For solo developers across two devices.',
    monthlyUsd: 0,
    yearlyUsd: 0,
    cta: 'Start free',
    highlights: [
      'Unlimited local Markdown + YAML brain',
      'All 6 AI coding tools + Obsidian native',
      'Single-account ML-KEM-768 PQC sync',
      'Up to 2 active devices & 1,000 brain files',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    popular: true,
    tagline: 'For daily work across laptops and devboxes.',
    monthlyUsd: 12,
    yearlyUsd: 10,
    cta: 'Choose Pro',
    highlights: [
      'Everything in Free',
      'Up to 10 active synced devices',
      'Managed Cloud Dreaming (zero setup)',
      'Up to 25,000 encrypted brain files',
    ],
  },
  {
    id: 'team',
    name: 'Team',
    perSeat: true,
    tagline: 'For teams sharing project decisions.',
    monthlyUsd: 25,
    yearlyUsd: 20,
    cta: 'Choose Team',
    highlights: [
      'Everything in Pro, per seat',
      'Up to 50 active devices & 100,000 files',
      'Shared RBAC repo vaults & private local WIP',
      'GitHub PR and CI updates',
    ],
  },
];

export function priceUnit(plan, interval) {
  if (plan.monthlyUsd === 0) return 'forever';
  const base = plan.perSeat ? '/ seat / mo' : '/ mo';
  return interval === 'yearly' ? `${base}, billed yearly` : base;
}
