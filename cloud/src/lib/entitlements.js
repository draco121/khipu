// Single client-side source of truth matching PLAN_LIMITS in cloud/worker/index.js.
export const PLAN_ENTITLEMENTS = {
  free: {
    plan: 'free',
    label: 'Free',
    maxDevices: 2,
    maxBundles: 100,
    maxVaults: 1,
    managedDream: false,
    multiVault: false,
    teams: false,
    nextPlan: 'pro',
    nextPlanLabel: 'Pro',
  },
  pro: {
    plan: 'pro',
    label: 'Pro',
    maxDevices: 10,
    maxBundles: 5000,
    maxVaults: 10,
    managedDream: true,
    multiVault: true,
    teams: false,
    nextPlan: 'team',
    nextPlanLabel: 'Team',
  },
  team: {
    plan: 'team',
    label: 'Team',
    maxDevices: 50,
    maxBundles: 25000,
    maxVaults: 50,
    managedDream: true,
    multiVault: true,
    teams: true,
    nextPlan: null,
    nextPlanLabel: null,
  },
};

export function getEntitlements(account) {
  const rawPlan = String(account?.plan || 'free').trim().toLowerCase();
  const base = PLAN_ENTITLEMENTS[rawPlan] || PLAN_ENTITLEMENTS.free;

  const maxDevices = Number(account?.maxDevices);
  const maxBundles = Number(account?.maxBundles);
  const maxVaults = Number(account?.maxVaults);

  return {
    ...base,
    maxDevices: Number.isFinite(maxDevices) && maxDevices > 0 ? maxDevices : base.maxDevices,
    maxBundles: Number.isFinite(maxBundles) && maxBundles > 0 ? maxBundles : base.maxBundles,
    maxVaults: Number.isFinite(maxVaults) && maxVaults > 0 ? maxVaults : base.maxVaults,
  };
}
