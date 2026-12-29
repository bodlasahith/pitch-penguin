// Reload checks for the pitch screen: what a pitcher has typed and drawn
// survives a page reload (phone locks, tab discards, pull-to-refresh), a
// player who already marked Ready sees their submitted pitch after a reload,
// and the sketch survives a height-only resize (mobile address bar / keyboard).
//
// Usage: `npm run dev` in one terminal, then `node scripts/smoke-reload.cjs`
// (same one-time Playwright install as smoke-round.cjs; WIDTH=390 for phones).
// Exits non-zero on the first failed check.
const { chromium } = require('playwright')

const WEB = process.env.WEB_URL ?? 'http://localhost:5173'
const API = process.env.API_URL ?? 'http://localhost:3001'
const WIDTH = Number(process.env.WIDTH ?? 390)
const NAMES = ['Ava', 'Ben', 'Cai']

const check = (ok, label) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
  if (!ok) process.exitCode = 1
  return ok
}
const getJson = async (path) => (await fetch(API + path)).json()
const TITLE = 'input[placeholder^="Pitch title"]'
const BODY = 'textarea[placeholder^="Sell the dream"]'
const hasInk = (page) =>
  page.evaluate(() => {
    const c = document.querySelector('canvas')
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] !== 255 || d[i + 1] !== 250 || d[i + 2] !== 241) return true
    }
    return false
  })
const scribble = async (page) => {
  await page.locator('canvas').scrollIntoViewIfNeeded()
  const box = await page.locator('canvas').boundingBox()
  await page.mouse.move(box.x + 40, box.y + 60)
  await page.mouse.down()
  await page.mouse.move(box.x + 160, box.y + 140, { steps: 8 })
  await page.mouse.up()
}

;(async () => {
  const browser = await chromium.launch()
  const pages = {}
  for (const name of NAMES) {
    const ctx = await browser.newContext({ viewport: { width: WIDTH, height: 844 } })
    pages[name] = await ctx.newPage()
  }
  const host = pages.Ava
  try {
    await host.goto(WEB)
    await host.fill('input[placeholder="Your name"]', 'Ava')
    await host.getByRole('button', { name: 'Create new room' }).click()
    await host.waitForURL(/\/lobby\//)
    const code = host.url().split('/').pop()
    for (const name of ['Ben', 'Cai']) {
      const page = pages[name]
      await page.goto(`${WEB}/join`)
      await page.fill('input[placeholder="Your name"]', name)
      await page.fill('input[placeholder="PPG-123"]', code)
      await page.click('button[type=submit]')
      await page.waitForURL(/\/lobby\//)
    }
    await host.getByRole('button', { name: /Start Game/ }).click()
    await Promise.all(NAMES.map((n) => pages[n].waitForURL(/\/deal/)))
    const { room } = await getJson(`/api/room/${code}/game`)
    const penguin = pages[room.penguin]
    const [drafter, submitter] = NAMES.filter((n) => n !== room.penguin).map((n) => pages[n])
    await penguin.locator('input[type=radio]').first().check()
    await penguin.getByRole('button', { name: 'Lock This PROBLEM' }).click()
    await Promise.all(NAMES.map((n) => pages[n].waitForURL(/\/pitch/)))

    // 1. Half-written pitch, then a reload.
    await drafter.fill(TITLE, 'DraftCo')
    await drafter.fill(BODY, 'Half a pitch, typed before the phone locked.')
    await drafter.locator('input[type=checkbox]').nth(1).check()
    await scribble(drafter)
    await drafter.waitForTimeout(300)
    await drafter.reload()
    await drafter.waitForTimeout(2500)
    check((await drafter.inputValue(TITLE)) === 'DraftCo', 'draft title survives a reload')
    check((await drafter.inputValue(BODY)).startsWith('Half a pitch'), 'draft text survives a reload')
    check(await drafter.locator('input[type=checkbox]').nth(1).isChecked(), 'chosen constraint survives a reload')
    check(await hasInk(drafter), 'sketch survives a reload')

    // 2. Address bar / keyboard: height-only resize keeps the sketch.
    await drafter.setViewportSize({ width: WIDTH, height: 600 })
    await drafter.waitForTimeout(300)
    check(await hasInk(drafter), 'sketch survives a height-only resize')

    // 3. Submitted pitch, then a reload: the form shows what was submitted.
    await submitter.fill(TITLE, 'ReadyCo')
    await submitter.fill(BODY, 'Already submitted.')
    await submitter.locator('input[type=checkbox]').first().check()
    await submitter.getByRole('button', { name: 'Mark Ready' }).click()
    await submitter.waitForTimeout(800)
    await submitter.reload()
    await submitter.waitForTimeout(2500)
    check((await submitter.inputValue(TITLE)) === 'ReadyCo', 'submitted title shown after a reload')
    check(await submitter.locator(TITLE).isDisabled(), 'submitted pitch stays locked after a reload')

    // 4. The restored draft is what gets submitted.
    await drafter.getByRole('button', { name: 'Mark Ready' }).click()
    await Promise.all(NAMES.map((n) => pages[n].waitForURL(/\/reveal/, { timeout: 15000 })))
    const { pitches } = await getJson(`/api/room/${code}/pitches`)
    const mine = pitches.find((p) => p.title === 'DraftCo')
    check(Boolean(mine && mine.summary.startsWith('Half a pitch') && mine.sketchData), 'restored draft is submitted with its sketch')
  } catch (error) {
    check(false, error.message.split('\n')[0])
  } finally {
    await browser.close()
  }
})()
