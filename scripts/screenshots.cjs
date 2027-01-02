// Plays one 4-player round with believable pitches and saves README
// screenshots of each phase to docs/ (deal, pitch, reveal, results, plus a
// phone-width pitch screen).
//
// Usage: `npm run dev` in one terminal (no API keys needed), then
//   npm i --no-save playwright && npx playwright install chromium   (once)
//   node scripts/screenshots.cjs
const path = require('path')
const { chromium } = require('playwright')

const WEB = process.env.WEB_URL ?? 'http://localhost:5173'
const API = process.env.API_URL ?? 'http://localhost:3001'
const OUT = path.join(__dirname, '..', 'docs')
const NAMES = ['Ava', 'Ben', 'Cai', 'Dee']
// The problem card is random, so the pitches are generic on purpose.
const PITCHES = [
  ['Penguin-as-a-Service', 'A subscription penguin waddles over and solves it for you. Annual plan includes a second penguin for emotional support.'],
  ['FixIt Fridays', 'We batch everyone\'s version of this problem and solve them all at once, every Friday, live on a stage, with a fog machine.'],
  ['Problem Insurance', 'You pay us $4 a month and if this ever happens to you, we send a very apologetic text and a coupon.'],
]
const getJson = async (p) => (await fetch(API + p)).json()

;(async () => {
  const browser = await chromium.launch()
  const pages = {}
  for (const name of NAMES) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    pages[name] = await ctx.newPage()
  }
  const shot = async (page, file) => {
    // Wait out the "Up next: ..." phase-transition overlay, then scroll to top.
    await page.getByText(/^Up next:/).waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {})
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(600) // let entrance animations settle
    await page.screenshot({ path: path.join(OUT, file) })
    console.log(`saved docs/${file}`)
  }
  try {
    const host = pages.Ava
    await host.goto(WEB)
    await host.fill('input[placeholder="Your name"]', 'Ava')
    await host.getByRole('button', { name: 'Create new room' }).click()
    await host.waitForURL(/\/lobby\//)
    const code = host.url().split('/').pop()
    for (const name of NAMES.slice(1)) {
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
    const pp = pages[room.penguin]
    const pitchers = NAMES.filter((n) => n !== room.penguin)
    await pp.locator('input[type=radio]').first().check()
    await shot(pp, 'deal.png')
    await pp.getByRole('button', { name: 'Lock This PROBLEM' }).click()
    await Promise.all(NAMES.map((n) => pages[n].waitForURL(/\/pitch/)))

    for (const [i, name] of pitchers.entries()) {
      const page = pages[name]
      await page.fill('input[placeholder^="Pitch title"]', PITCHES[i][0])
      await page.fill('textarea[placeholder^="Sell the dream"]', PITCHES[i][1])
      await page.locator('input[type=checkbox]').first().check()
      if (i === 0) {
        await shot(page, 'pitch.png')
        await page.setViewportSize({ width: 390, height: 844 })
        await shot(page, 'pitch-phone.png')
        await page.setViewportSize({ width: 1280, height: 800 })
      }
      await page.getByRole('button', { name: 'Mark Ready' }).click()
    }
    await Promise.all(NAMES.map((n) => pages[n].waitForURL(/\/reveal/, { timeout: 15000 })))
    await shot(pp, 'reveal.png')

    const next = pp.getByRole('button', { name: 'Next', exact: true })
    while (await next.count()) {
      await next.click()
      await pp.waitForTimeout(400)
    }
    await pp.getByRole('button', { name: 'Select Winner' }).click()
    await pp.getByRole('button', { name: 'Complete Judging' }).click()
    await pp.getByRole('button', { name: 'Confirm Winner' }).click()
    await Promise.all(NAMES.map((n) => pages[n].waitForURL(/\/results/)))
    await pages[pitchers[0]].waitForTimeout(5000) // confetti + balance count-up
    await shot(pages[pitchers[0]], 'results.png')
  } catch (error) {
    console.error(error.message.split('\n')[0])
    process.exitCode = 1
  } finally {
    await browser.close()
  }
})()
