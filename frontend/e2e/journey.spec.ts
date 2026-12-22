/**
 * The core journey against the real API and worker. Works with the backend's
 * mock mode (MOCK_LLM=1, MOCK_APIFY=1), so it needs no third-party keys.
 */
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('sign up, search, track, review, download and see the charge', async ({ page, isMobile }) => {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text()) // includes CSP violations
  })
  page.on('pageerror', (error) => errors.push(error.message))

  await page.goto('/')
  await expect(page).toHaveURL(/\/login$/)
  await page.getByRole('link', { name: 'Create an account' }).click()
  await page.getByLabel('Name').fill('Test Person')
  await page
    .getByLabel('Work email')
    .fill(`e2e-${Date.now()}-${test.info().project.name}@plainclue.dev`)
  await page.getByLabel('Password', { exact: true }).fill('e2e-password')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back, Test' })).toBeVisible()

  await page.goto('/search')
  const balanceValue = page.locator('dt:text("Your balance") + dd')
  await expect(balanceValue).toHaveText(/^[\d,]+$/)
  const balance = Number((await balanceValue.innerText()).replace(/,/g, ''))
  await page.getByLabel('What leads do you need?').fill('Find 10 bakeries in Lahore')
  await expect(page.locator('dt:text("After this search") + dd')).toHaveText(String(balance - 10))
  await page.getByRole('button', { name: 'Start search' }).click()

  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}$/)
  await expect(page.getByRole('heading', { name: '10 qualified leads' })).toBeVisible({
    timeout: 60_000,
  })
  await page.getByRole('link', { name: 'View leads' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '10 leads' })).toBeVisible()

  // Table on wide screens, cards on phones.
  const results = isMobile ? page.getByRole('list', { name: 'Leads' }) : page.getByRole('table')
  const names = isMobile ? results.locator('button p:first-child') : results.locator('tbody button')
  await expect(names).toHaveCount(10)
  if (!isMobile) {
    await page.getByRole('button', { name: 'Reviews', exact: true }).click()
    const reviews = (await results.locator('tbody tr td:nth-child(4)').allInnerTexts()).map(Number)
    expect(reviews).toEqual([...reviews].sort((a, b) => b - a))
  }
  const target = (await names.first().innerText()).trim()
  await page.getByLabel('Search leads').fill(target)
  await expect(page.getByText('1 match of 10 leads.')).toBeVisible()
  await names.first().click()
  await expect(page.getByRole('dialog', { name: target })).toBeVisible()
  await page.getByRole('button', { name: 'Close lead details' }).click()

  for (const format of ['CSV', 'XLSX']) {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: new RegExp(`^Download ${format}`) }).click(),
    ])
    expect(download.suggestedFilename()).toMatch(/^plainclue-find-10-bakeries-in-lahore-.*\.\w+$/)
    const file = await readFile(await download.path())
    if (format === 'CSV') {
      const rows = file.toString('utf8').trim().split('\n')
      expect(rows[0]).toContain('position,name,phone,email')
      expect(rows).toHaveLength(11) // header + every lead, not just the filtered one
    } else {
      expect(file.subarray(0, 2).toString()).toBe('PK') // XLSX is a zip archive
    }
  }

  await page.goto('/billing')
  await expect(page.getByRole('row', { name: /Find 10 bakeries in Lahore.*−10/ })).toBeVisible()
  await expect(
    page.getByRole('main').getByText(String(balance - 10), { exact: true }),
  ).toBeVisible()

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(overflow, 'page must not scroll sideways').toBeLessThanOrEqual(0)
  expect(errors).toEqual([])
})
