// Plays one full 3-player round in three browser contexts and checks the flow:
// lobby -> deal -> pitch -> reveal -> results -> round 2 deal.
//
// Usage: `npm run dev` in one terminal (no API keys needed), then
//   npx -y -p playwright@1 node scripts/smoke-round.cjs      (or: node scripts/smoke-round.cjs
//   if Playwright is already installed globally). WIDTH=390 for a phone-width run.
// Exits non-zero on the first failed check.
const { chromium } = require('playwright')

const WEB = process.env.WEB_URL ?? 'http://localhost:5173'
const API = process.env.API_URL ?? 'http://localhost:3001'
const WIDTH = Number(process.env.WIDTH ?? 1280)
const NAMES = ['Ava', 'Ben', 'Cai']

const check = (ok, label) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
  if (!ok) process.exitCode = 1
  return ok
}
const getJson = async (path, init) => (await fetch(API + path, init)).json()

;(async () => {
  const browser = await chromium.launch()
  const pages = {}
  const consoleErrors = []
  for (const name of NAMES) {
    const ctx = await browser.newContext({ viewport: { width: WIDTH, height: 900 } })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => consoleErrors.push(`${name}: ${e.message}`))
    page.on('console', (m) => {
      // /api/tts returns 500 without a DEAPI key; that's expected locally.
      if (m.type() === 'error' && !m.text().includes('Failed to load resource')) {
        consoleErrors.push(`${name}: ${m.text().slice(0, 120)}`)
      }
    })
    pages[name] = page
  }
  const host = pages.Ava
  const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)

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
    check(true, `room ${code}: 3 players in lobby`)
    await host.getByRole('button', { name: /Start Game/ }).click()
    await Promise.all(NAMES.map((n) => pages[n].waitForURL(/\/deal/)))
    check(true, 'everyone moved to deal')

    const game = await getJson(`/api/room/${code}/game`)
    const penguin = game.room.penguin
    const pp = pages[penguin]
    const pitchers = NAMES.filter((n) => n !== penguin)
    await pp.locator('input[type=radio]').first().check()
    await pp.getByRole('button', { name: 'Lock This PROBLEM' }).click()
    await Promise.all(NAMES.map((n) => pages[n].waitForURL(/\/pitch/)))
    check(true, `penguin ${penguin} locked a problem; everyone moved to pitch`)

    for (const name of pitchers) {
      const page = pages[name]
      await page.fill('input[placeholder^="Pitch title"]', `${name}Co`)
      await page.fill('textarea[placeholder^="Sell the dream"]', `${name}Co fixes it with a subscription penguin.`)
      await page.locator('input[type=checkbox]').first().check()
      await page.getByRole('button', { name: 'Mark Ready' }).click()
    }
    check(await noOverflow(pages[pitchers[0]]), 'pitch page fits the viewport')
    await Promise.all(NAMES.map((n) => pages[n].waitForURL(/\/reveal/, { timeout: 15000 })))
    check(true, 'both pitches submitted; everyone moved to reveal')

    const next = pp.getByRole('button', { name: 'Next', exact: true })
    while (await next.count()) {
      await next.click()
      await pp.waitForTimeout(500)
    }
    await pp.getByRole('button', { name: 'Select Winner' }).click()
    await pp.getByRole('button', { name: 'Complete Judging' }).click()
    await pp.waitForTimeout(500)
    const blocked = await pp.getByText('Review all pitches before completing judging.').count()
    if (!check(blocked === 0, 'Complete Judging opens after stepping through pitches with Next')) return
    check(await noOverflow(pp), 'confirm-winner modal fits the viewport')
    await pp.getByRole('button', { name: 'Confirm Winner' }).click()
    await Promise.all(NAMES.map((n) => pages[n].waitForURL(/\/results/)))
    const after = await getJson(`/api/room/${code}/game`)
    const scores = after.room.playerScores
    const total = Object.values(scores).reduce((a, b) => a + b, 0)
    check(total >= 1, `results: scores ${JSON.stringify(scores)}`)

    const { pitches } = await getJson(`/api/room/${code}/pitches`)
    const replay = await getJson(`/api/room/${code}/judge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ winnerPitchId: pitches[0].id }),
    })
    const again = (await getJson(`/api/room/${code}/game`)).room.playerScores
    check(!replay.ok && JSON.stringify(again) === JSON.stringify(scores), 'replayed judge request is rejected, scores unchanged')

    await host.getByRole('button', { name: 'Start Next Round' }).click()
    await Promise.all(NAMES.map((n) => pages[n].waitForURL(/\/deal/)))
    const round2 = await getJson(`/api/room/${code}/game`)
    check(round2.room.penguin !== penguin, `round 2 dealt; new penguin ${round2.room.penguin}`)
    check(consoleErrors.length === 0, `no console errors${consoleErrors.length ? ': ' + consoleErrors.slice(0, 3).join(' | ') : ''}`)
  } catch (error) {
    check(false, error.message.split('\n')[0])
  } finally {
    await browser.close()
  }
})()
