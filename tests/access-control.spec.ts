import { test, expect } from '@playwright/test'

test('visiting /portal without a session redirects to /login', async ({ page }) => {
  await page.goto('/portal')
  await expect(page).toHaveURL(/\/login/)
})

test('the public /apply page stays reachable without a session', async ({ page }) => {
  const res = await page.goto('/apply')
  expect(res?.status()).toBeLessThan(400)
  await expect(page).toHaveURL(/\/apply/)
})
