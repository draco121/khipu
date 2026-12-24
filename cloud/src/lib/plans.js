// Single plan catalog shared by the public Pricing page and in-app Billing.
export const PLANS = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'For solo developers on two laptops.',
    monthlyUsd: 0,
    yearlyUsd: 0,
    cta: 'Start free',
    highlights: [
      'Unlimited local memory',
      'All 6 AI coding tools',
      '1 encrypted vault (ML-KEM-768 PQC)',
      'Sync across 2 devices',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    popular: true,
    tagline: 'For daily work across many devices.',
    monthlyUsd: 12,
    yearlyUsd: 10,
    cta: 'Choose Pro',
    highlights: [
      'Everything in Free',
      'Up to 10 isolated vaults (ML-KEM-768 PQC)',
      'Managed Cloud Dreaming (zero setup)',
      'Sync across 10 devices & 5,000 backups',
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
      'Up to 50 shared & org vaults',
      'Private drafts stay local',
      'GitHub PR and CI updates',
    ],
  },
];

export function priceUnit(plan, interval) {
  if (plan.monthlyUsd === 0) return 'forever';
  const base = plan.perSeat ? '/ seat / mo' : '/ mo';
  return interval === 'yearly' ? `${base}, billed yearly` : base;
}
