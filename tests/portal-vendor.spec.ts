import { test, expect } from '@playwright/test'
import { addSessionCookie } from './helpers/auth'
import { callsFixture, billingFixture } from './helpers/fixtures'

test.beforeEach(async ({ context, baseURL }) => {
  await addSessionCookie(context, baseURL!, {
    id: 'vendor-1',
    role: 'vendor',
    name: 'Acme Leads Co',
    email: 'vendor@acme.com',
  })
})

test('vendor sees only their own data, no vendor picker, and both tabs', async ({ page }) => {
  await page.route('**/api/portal/calls*', (route) => route.fulfill({ json: callsFixture }))
  await page.route('**/api/portal/billing*', (route) => route.fulfill({ json: billingFixture }))

  await page.goto('/portal')

  // No admin vendor-picker for a vendor-role session
  await expect(page.getByPlaceholder('Select a vendor to view…')).toHaveCount(0)

  await expect(page.getByRole('tab', { name: 'Call Log' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Billing' })).toBeVisible()

  // Stat tiles reflect the fixture summary
  await expect(page.getByText('42.50', { exact: false }).first()).toBeVisible()

  // One flagged, one not — flagged call shows its flag_type badge, the other a dash
  await expect(page.getByText('cold_transfer')).toBeVisible()
  await expect(page.getByText('Not Payable')).toBeVisible()
})

test('billing tab shows paid/unpaid totals and records', async ({ page }) => {
  await page.route('**/api/portal/calls*', (route) => route.fulfill({ json: callsFixture }))
  await page.route('**/api/portal/billing*', (route) => route.fulfill({ json: billingFixture }))

  await page.goto('/portal')
  await page.getByRole('tab', { name: 'Billing' }).click()

  await expect(page.getByText('$1200.00', { exact: false }).first()).toBeVisible()
  await expect(page.getByText('REF-1001')).toBeVisible()
  await expect(page.getByText('ACH')).toBeVisible()
})

test('CSV export downloads the call log', async ({ page }) => {
  await page.route('**/api/portal/calls*', (route) => route.fulfill({ json: callsFixture }))
  await page.route('**/api/portal/billing*', (route) => route.fulfill({ json: billingFixture }))

  await page.goto('/portal')
  await expect(page.getByText('cold_transfer')).toBeVisible()

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).first().click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^calls_.*\.csv$/)
})
