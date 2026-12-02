import { getSettings, saveSettings } from "../src/services/settings.service";
import { DEFAULT_FREE_PLAN, type FreeResponderPlan, UNLIMITED } from "../src/lib/responderLimits";

/** Sets what an account with no plan gets (the free plan), for the tests of one file. Put it back with [restoreFreePlan]. */
export async function setFreePlan(patch: Partial<FreeResponderPlan>) {
  const current = (await getSettings()).responder.free;
  await saveSettings({ responder: { free: { ...current, ...patch, limits: { ...current.limits, ...(patch.limits ?? {}) } } } as any });
}

/** The free plan the way the code ships it. */
export const restoreFreePlan = () => saveSettings({ responder: { free: DEFAULT_FREE_PLAN } as any });

/** No free plan at all: an account with no plan is not answered (how it was before the free plan). */
export const noFreePlan = () => setFreePlan({ enabled: false });

/** A free plan that limits nothing, for tests of other things. */
export const unlimitedFreePlan = () => setFreePlan({ enabled: true, maxConnections: null, limits: UNLIMITED });
