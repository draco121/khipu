// Single client-side source of truth matching PLAN_LIMITS in cloud/worker/index.js.
// maxDevices === 0 and maxBundles === 0 mean unlimited.
export const PLAN_ENTITLEMENTS = {
  free: {
    plan: 'free',
    label: 'Starter',
    maxDevices: 1,
    unlimitedDevices: false,
    maxBundles: 100,
    unlimitedMemories: false,
    cloudSync: false,
    managedDream: false,
    teams: false,
    nextPlan: 'pro',
    nextPlanLabel: 'Pro',
  },
  pro: {
    plan: 'pro',
    label: 'Pro',
    maxDevices: 25,
    unlimitedDevices: false,
    maxBundles: 0,
    unlimitedMemories: true,
    cloudSync: true,
    managedDream: true,
    teams: false,
    nextPlan: 'plus',
    nextPlanLabel: 'Plus',
  },
  plus: {
    plan: 'plus',
    label: 'Plus',
    maxDevices: 0,
    unlimitedDevices: true,
    maxBundles: 0,
    unlimitedMemories: true,
    cloudSync: true,
    managedDream: true,
    teams: false,
    nextPlan: null,
    nextPlanLabel: null,
  },
  team: {
    plan: 'team',
    label: 'Team',
    maxDevices: 50,
    unlimitedDevices: false,
    maxBundles: 0,
    unlimitedMemories: true,
    cloudSync: true,
    managedDream: true,
    teams: true,
    nextPlan: null,
    nextPlanLabel: null,
  },
};

export function getEntitlements(account) {
  const rawInput = String(account?.plan || 'free').trim().toLowerCase();
  const rawPlan = rawInput === 'starter' ? 'free' : rawInput;
  const base = PLAN_ENTITLEMENTS[rawPlan] || PLAN_ENTITLEMENTS.free;

  const hasMaxDevices = account?.maxDevices !== undefined && account?.maxDevices !== null;
  const parsedMaxDevices = hasMaxDevices ? Number(account.maxDevices) : base.maxDevices;
  const unlimitedDevices =
    base.unlimitedDevices || (hasMaxDevices && Number.isFinite(parsedMaxDevices) && parsedMaxDevices === 0);

  const hasMaxBundles = account?.maxBundles !== undefined && account?.maxBundles !== null;
  const parsedMaxBundles = hasMaxBundles ? Number(account.maxBundles) : base.maxBundles;
  const unlimitedMemories =
    !Number.isFinite(parsedMaxBundles) || parsedMaxBundles <= 0;

  const cloudSync =
    typeof account?.cloudSync === 'boolean' ? account.cloudSync : base.cloudSync;

  return {
    ...base,
    maxDevices: unlimitedDevices
      ? 0
      : Number.isFinite(parsedMaxDevices) && parsedMaxDevices > 0
        ? parsedMaxDevices
        : base.maxDevices,
    unlimitedDevices,
    maxBundles: unlimitedMemories ? 0 : parsedMaxBundles,
    unlimitedMemories,
    cloudSync,
  };
}
