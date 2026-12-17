import { test, expect } from '@playwright/test'
import { encode } from 'next-auth/jwt'

test('shows an error on invalid credentials and stays on the login page', async ({ page }) => {
  await page.route('**/api/auth/callback/credentials*', async (route) => {
    const url = new URL(route.request().url())
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ url: `${url.origin}/login?error=CredentialsSignin` }),
    })
  })

  await page.goto('/login')
  await page.getByLabel('Email').fill('wrong@vendor.com')
  await page.getByLabel('Password').fill('wrongpassword')
  await page.getByRole('button', { name: 'Sign In' }).click()

  await expect(page.getByText('Invalid email or password')).toBeVisible()
  await expect(page).toHaveURL(/\/login/)
})

test('redirects to /portal on valid credentials', async ({ page }) => {
  await page.route('**/api/auth/callback/credentials*', async (route) => {
    const url = new URL(route.request().url())
    // A real sign-in also sets the session cookie — replicate that here so the
    // post-redirect middleware check on /portal actually lets the request through.
    const token = await encode({
      token: { sub: 'vendor-1', id: 'vendor-1', role: 'vendor', name: 'Acme Leads Co', email: 'vendor@acme.com' },
      secret: process.env.NEXTAUTH_SECRET!,
      maxAge: 30 * 24 * 60 * 60,
    })
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'set-cookie': `next-auth.session-token=${token}; Path=/; HttpOnly; SameSite=Lax` },
      body: JSON.stringify({ url: `${url.origin}/portal` }),
    })
  })
  // The portal page immediately calls these on mount — short-circuit them so the
  // redirect-success assertion doesn't depend on the full dashboard loading.
  await page.route('**/api/portal/calls*', (route) => route.fulfill({ status: 401, body: '{}' }))
  await page.route('**/api/portal/billing*', (route) => route.fulfill({ status: 401, body: '{}' }))

  await page.goto('/login')
  await page.getByLabel('Email').fill('vendor@acme.com')
  await page.getByLabel('Password').fill('correctpassword')
  await page.getByRole('button', { name: 'Sign In' }).click()

  await expect(page).toHaveURL(/\/portal/)
})

test('requires both fields before submitting', async ({ page }) => {
  let submitted = false
  await page.route('**/api/auth/callback/credentials*', async (route) => {
    submitted = true
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  })

  await page.goto('/login')
  await page.getByRole('button', { name: 'Sign In' }).click()

  await expect(page).toHaveURL(/\/login/)
  expect(submitted).toBe(false)
})
