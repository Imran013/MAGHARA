import { test as setup } from '@playwright/test';
import { OWNER_STATE, SUPPORT_STATE, signIn, state } from './helpers';

// One real password + TOTP sign-in per role; specs reuse the saved session (a TOTP step is single-use).
setup('owner session', async ({ page }) => {
  await signIn(page, state().owner);
  await page.context().storageState({ path: OWNER_STATE });
});

setup('support session', async ({ page }) => {
  await signIn(page, state().support);
  await page.context().storageState({ path: SUPPORT_STATE });
});
