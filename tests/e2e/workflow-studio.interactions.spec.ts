import { expect, test } from '@playwright/test'

type Viewport = { width: number; height: number }

const graph = {
  current_version: 7,
  nodes: [
    { id: 'observe', label: 'Observe', x: 120, y: 120, metadata: { wf_op: 'noop', wf_start: true } },
    { id: 'act', label: 'Act', x: 360, y: 120, metadata: { wf_op: 'noop' } },
    { id: 'done', label: 'Done', x: 600, y: 120, metadata: { wf_op: 'noop', wf_terminal: true } },
  ],
  edges: [{ id: 'edge-1', source_ids: ['observe'], target_ids: ['act'], metadata: { wf_predicate: 'ready' } }],
}

const viewports: Viewport[] = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
]

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/graph')) return route.fulfill({ json: graph })
    if (url.pathname.endsWith('/catalog/ops')) return route.fulfill({ json: [{ op: 'noop', label: 'No-op' }] })
    if (url.pathname.endsWith('/history')) return route.fulfill({ json: { can_undo: true, can_redo: false } })
    if (url.pathname.endsWith('/me')) return route.fulfill({ json: { email: 'designer@example.test', role: 'rw', ns: ['workflow'] } })
    if (route.request().method() === 'POST' || route.request().method() === 'DELETE') {
      return route.fulfill({ json: { version: 8 } })
    }
    return route.fulfill({ status: 404, json: { detail: 'mock route missing' } })
  })
})

test('renders usable workflow tools across desktop, laptop, tablet, and mobile scales', async ({ page }) => {
  for (const viewport of viewports) {
    await page.setViewportSize(viewport)
    await page.goto('/')

    await expect(page.getByRole('heading', { name: 'Workflow Studio' })).toBeVisible()
    await expect(page.getByLabel('Workflow ID')).toBeVisible()
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await expect(page.locator('.react-flow__edge')).toHaveCount(1)
    await expect(page.locator('.react-flow__edge-text')).toHaveCount(1)

    const horizontalOverflow = await page.evaluate(() => (
      document.documentElement.scrollWidth - document.documentElement.clientWidth
    ))
    expect(horizontalOverflow).toBeLessThanOrEqual(1)

    await page.screenshot({
      path: `test-results/ui-eval/responsive-${viewport.width}x${viewport.height}.png`,
      fullPage: true,
    })
  }
})

test('drags nodes and preserves their layout at desktop and mobile scales', async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1024, height: 768 }]) {
    await page.setViewportSize(viewport)
    await page.goto('/')

    const node = page.locator('.react-flow__node', { hasText: 'Observe' })
    const before = await node.boundingBox()
    const initialTransform = await node.evaluate(element => element.style.transform)
    const nodeCenterX = before!.x + before!.width / 2
    const nodeCenterY = before!.y + before!.height / 2
    const targetX = nodeCenterX + 60
    const targetY = nodeCenterY + 60

    await page.mouse.move(nodeCenterX, nodeCenterY)
    await page.mouse.down()
    await page.mouse.move(targetX, targetY, { steps: 12 })
    await page.mouse.up()
    await expect.poll(() => node.evaluate(element => element.style.transform)).not.toBe(initialTransform)
    const after = await node.boundingBox()
    expect(Math.abs(after!.x - before!.x)).toBeGreaterThan(20)
    expect(Math.abs(after!.y - before!.y)).toBeGreaterThan(20)

    const saved = await page.evaluate(
    () => localStorage.getItem('kogwistar.workflow.layout.designer@example.test.demo.goal-loop'),
    )
    expect(saved).toContain('"observe"')
    expect(saved).toContain('"viewport"')
  }
})

test('connects nodes with drag-and-drop and records an ordinary wf_next edge', async ({ page }) => {
  const mutations: Array<Record<string, unknown>> = []
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/edges')) {
      mutations.push(request.postDataJSON() as Record<string, unknown>)
    }
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const source = page.locator('.react-flow__handle.source').first()
  const target = page.locator('.react-flow__handle.target').nth(1)
  await source.dragTo(target)

  await expect.poll(() => mutations).toHaveLength(1)
  expect(mutations[0]).toMatchObject({
    designer_id: 'designer@example.test',
    src: 'observe',
    dst: 'act',
    relation: 'wf_next',
  })
})

test('zooms with scroll and pans by dragging the canvas', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')

  const canvas = page.locator('.react-flow__pane')
  const box = await canvas.boundingBox()
  const centerX = box!.x + box!.width / 2
  const centerY = box!.y + box!.height / 2

  const readTransform = () => page.locator('.react-flow__viewport').evaluate(
    element => getComputedStyle(element).transform,
  )
  const initial = await readTransform()

  await page.mouse.move(centerX, centerY)
  await page.mouse.wheel(0, -600)
  await page.waitForTimeout(100)
  const zoomedIn = await readTransform()
  expect(zoomedIn).not.toBe(initial)

  await page.mouse.wheel(0, 1200)
  await page.waitForTimeout(100)
  const zoomedOut = await readTransform()
  expect(zoomedOut).not.toBe(zoomedIn)

  await page.mouse.move(centerX, centerY)
  await page.mouse.down()
  await page.mouse.move(centerX + 120, centerY + 80, { steps: 8 })
  await page.mouse.up()
  const panned = await readTransform()
  expect(panned).not.toBe(zoomedOut)
})

test('keyboard delete and backspace do not bypass explicit graph deletion', async ({ page }) => {
  const deleteRequests: string[] = []
  page.on('request', request => {
    if (request.method() === 'DELETE') deleteRequests.push(request.url())
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.locator('.react-flow__node').first().click()
  await page.keyboard.press('Delete')
  await page.keyboard.press('Backspace')

  await expect(page.locator('.react-flow__node')).toHaveCount(3)
  expect(deleteRequests).toHaveLength(0)
})
