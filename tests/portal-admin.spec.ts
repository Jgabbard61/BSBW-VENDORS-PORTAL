import { test, expect } from '@playwright/test'
import { addSessionCookie } from './helpers/auth'
import { callsFixture, billingFixture, vendorsFixture } from './helpers/fixtures'

test.beforeEach(async ({ context, baseURL }) => {
  await addSessionCookie(context, baseURL!, {
    id: 'admin-1',
    role: 'admin',
    name: 'Jake',
    email: 'jake@bsbwinc.com',
  })
})

test('admin sees a vendor picker and nothing loads until a vendor is chosen', async ({ page }) => {
  await page.route('**/api/portal/vendors*', (route) => route.fulfill({ json: vendorsFixture }))
  let callsRequested = false
  await page.route('**/api/portal/calls*', (route) => {
    callsRequested = true
    return route.fulfill({ json: callsFixture })
  })

  await page.goto('/portal')
  await expect(page.getByRole('combobox')).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Call Log' })).toHaveCount(0)
  expect(callsRequested).toBe(false)
})

test('admin can pick a vendor and see that vendor\'s dashboard', async ({ page }) => {
  await page.route('**/api/portal/vendors*', (route) => route.fulfill({ json: vendorsFixture }))
  await page.route('**/api/portal/calls*', (route) => route.fulfill({ json: callsFixture }))
  await page.route('**/api/portal/billing*', (route) => route.fulfill({ json: billingFixture }))

  await page.goto('/portal')
  await page.getByRole('combobox').click()
  await page.getByRole('option', { name: 'Acme Leads Co' }).click()

  await expect(page.getByRole('tab', { name: 'Call Log' })).toBeVisible()
  await expect(page.getByText('cold_transfer')).toBeVisible()
})
