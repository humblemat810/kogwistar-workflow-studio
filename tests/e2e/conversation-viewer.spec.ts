import { expect, test } from '@playwright/test'

const graph = {
  current_version: 1,
  nodes: [{ id: 'start', label: 'Start', x: 100, y: 100, metadata: { wf_start: true } }],
  edges: [],
}

const conversations = {
  conversations: [
    { id: 'conversation-42', status: 'active', turn_count: 3 },
  ],
}

const conversation = {
  conversation_id: 'conversation-42',
  user_id: 'designer@example.test',
  status: 'active',
  turn_count: 3,
}

const turns = {
  conversation_id: 'conversation-42',
  turns: [
    { node_id: 'turn-0', turn_index: 0, role: 'user', content: 'What changed?', entity_type: 'conversation_turn' },
    { node_id: 'turn-1', turn_index: 1, role: 'assistant', content: 'The graph loaded.', entity_type: 'assistant_turn' },
    { node_id: 'turn-2', turn_index: 2, role: 'user', content: 'Thanks.', entity_type: 'conversation_turn' },
  ],
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/graph')) return route.fulfill({ json: graph })
    if (url.pathname.endsWith('/catalog/ops')) return route.fulfill({ json: [{ op: 'noop', label: 'No-op' }] })
    if (url.pathname.endsWith('/history')) return route.fulfill({ json: { can_undo: false, can_redo: false } })
    if (url.pathname.endsWith('/me')) return route.fulfill({ json: { email: 'designer@example.test', role: 'ro', ns: ['conversation'] } })
    if (url.pathname.endsWith('/conversations')) return route.fulfill({ json: conversations })
    if (url.pathname.endsWith('/conversations/conversation-42/turns')) return route.fulfill({ json: turns })
    if (url.pathname.endsWith('/conversations/conversation-42')) return route.fulfill({ json: conversation })
    return route.fulfill({ status: 404, json: { detail: 'mock route missing' } })
  })
})

test('renders the signed-in user conversation in the reusable canvas', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.react-flow__node')).toHaveCount(1)

  await page.getByLabel('Canvas mode').selectOption('conversation')
  await page.getByLabel('Conversation').selectOption('conversation-42')

  await expect(page.getByRole('heading', { name: 'Conversation viewer' })).toBeVisible()
  await expect(page.locator('.react-flow__node')).toHaveCount(3)
  await expect(page.locator('.react-flow__edge')).toHaveCount(2)
  await expect(page.locator('.react-flow__node', { hasText: 'user 0' })).toBeVisible()
  await expect(page.locator('.react-flow__node', { hasText: 'assistant 1' })).toBeVisible()

  await page.locator('.react-flow__node', { hasText: 'user 0' }).click()
  await expect(page.getByText('What changed?')).toBeVisible()
})

test('conversation viewer is read-only but preserves user-defined node positions', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.getByLabel('Canvas mode').selectOption('conversation')
  await page.getByLabel('Conversation').selectOption('conversation-42')
  await expect(page.locator('.react-flow__node')).toHaveCount(3)

  const node = page.locator('.react-flow__node').first()
  const before = await node.boundingBox()
  const initialTransform = await node.evaluate(element => element.style.transform)
  await page.mouse.move(before!.x + before!.width / 2, before!.y + 10)
  await page.mouse.down()
  await page.mouse.move(before!.x + 100, before!.y + 80, { steps: 10 })
  await page.mouse.up()
  await expect.poll(() => node.evaluate(element => element.style.transform)).not.toBe(initialTransform)

  const saved = await page.evaluate(() => {
    return Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.includes('conversation')))
  })
  expect(Object.keys(saved).some(key => key.includes('designer@example.test') && key.includes('conversation-42'))).toBe(true)
})
