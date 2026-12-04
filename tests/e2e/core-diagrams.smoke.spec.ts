import { existsSync, readdirSync } from 'fs'
import { join } from 'path'
import { expect, test } from '@playwright/test'

const fixtureDir = join(process.cwd(), 'tests/e2e/fixtures/core-diagrams')
const workflowIds = readdirSync(fixtureDir).map(file => file.replace(/\.json$/, ''))

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.clear())
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    const graphMatch = url.pathname.match(/\/api\/workflow\/design\/(.+)\/graph$/)
    if (graphMatch) {
      const graphId = decodeURIComponent(graphMatch[1])
      if (existsSync(join(fixtureDir, `${graphId}.json`))) {
        return route.fulfill({ path: join(fixtureDir, `${graphId}.json`) })
      }
      return route.fulfill({ json: { current_version: 1, nodes: [], edges: [] } })
    }
    if (url.pathname.endsWith('/catalog/ops')) return route.fulfill({ json: [{ op: 'noop', label: 'No-op' }] })
    if (url.pathname.endsWith('/history')) return route.fulfill({ json: { can_undo: false, can_redo: false } })
    if (url.pathname.endsWith('/me')) return route.fulfill({ json: { email: 'smoke@example.test', role: 'rw', ns: ['workflow'] } })
    if (route.request().method() === 'POST' || route.request().method() === 'DELETE') {
      return route.fulfill({ json: { version: 2 } })
    }
    return route.fulfill({ status: 404, json: { detail: 'mock route missing' } })
  })
})

test('renders representative built-in core workflow diagrams', async ({ page }) => {
  for (const workflowId of workflowIds) {
    await page.goto('/')
    await page.getByLabel('Workflow ID').fill(workflowId)
    await page.getByRole('button', { name: 'Load design' }).click()
    await expect(page.locator('.react-flow__node').first()).toBeVisible()
    await page.getByRole('button', { name: 'Fit', exact: true }).click()
    await expect(page.locator('.react-flow__edge').first()).toBeVisible()
    await page.screenshot({
      path: join(process.cwd(), 'test-results/ui-eval/core-diagrams', `${workflowId}.png`),
      fullPage: true,
    })
  }
})
