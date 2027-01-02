// Resume checks: a player who opens the site root (or /join, /rules) while
// still seated in a room sees a "You're still in room …" banner with a way
// back; the banner is absent for someone who isn't in a room, and it goes
// away after "Leave room".
//
// Usage: `npm run dev` in one terminal, then `node scripts/smoke-resume.cjs`
// (same one-time Playwright install as smoke-round.cjs; WIDTH=1280 for desktop).
// Exits non-zero if any check fails.
const { chromium } = require('playwright')

const WEB = process.env.WEB_URL ?? 'http://localhost:5173'
const API = process.env.API_URL ?? 'http://localhost:3001'
const WIDTH = Number(process.env.WIDTH ?? 390)
const NAMES = ['Ava', 'Ben', 'Cai']
const BANNER = '[data-testid="resume-banner"]'

const check = (ok, label) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
  if (!ok) process.exitCode = 1
  return ok
}
const getJson = async (path) => (await fetch(API + path)).json()
const bannerText = async (page) => {
  try {
    await page.waitForSelector(BANNER, { timeout: 5000 })
    return (await page.textContent(BANNER)) ?? ''
  } catch {
    return ''
  }
}

;(async () => {
  const browser = await chromium.launch()
  const pages = {}
  for (const name of [...NAMES, 'Dee']) {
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

    // 1. In the lobby, open the home page: banner offers the lobby.
    const ben = pages.Ben
    await ben.goto(WEB)
    let text = await bannerText(ben)
    check(text.includes(code) && text.includes('Lobby'), `lobby: banner names room ${code} and Lobby ("${text}")`)
    check((await ben.getByRole('button', { name: 'Back to lobby' }).count()) === 1, 'lobby: "Back to lobby" button')
    await ben.getByRole('button', { name: 'Back to lobby' }).click()
    await ben.waitForURL(/\/lobby\//, { timeout: 5000 })
    check(ben.url().endsWith(`/lobby/${code}`), 'lobby: button returns to the lobby')

    // 2. Mid-game (deal), the home page shows the phase and round; the button goes back.
    await host.getByRole('button', { name: /Start Game/ }).click()
    await Promise.all(NAMES.map((n) => pages[n].waitForURL(/\/deal/)))
    const { room } = await getJson(`/api/room/${code}/game`)
    const player = pages[NAMES.find((n) => n !== room.penguin)]
    await player.goto(WEB)
    text = await bannerText(player)
    check(text.includes('The Deal') && text.includes('round 1'), `deal: banner shows "The Deal, round 1" ("${text}")`)
    await player.getByRole('button', { name: 'Back to game' }).click()
    await player.waitForURL(/\/deal/, { timeout: 8000 })
    check(player.url().endsWith('/deal'), 'deal: "Back to game" returns to /deal')

    // 3. Also on /rules.
    await player.goto(`${WEB}/rules`)
    check((await bannerText(player)).includes(code), 'rules page: banner shown')

    // 4. Someone who never joined sees no banner.
    await pages.Dee.goto(WEB)
    await pages.Dee.waitForTimeout(3000)
    check((await pages.Dee.locator(BANNER).count()) === 0, 'not in a room: no banner')

    // 5. Leave room from the banner: confirm, removed from the room, banner gone.
    await player.goto(WEB)
    await bannerText(player)
    await player.getByRole('button', { name: 'Leave room' }).click()
    await player.getByRole('button', { name: 'Leave Game' }).click()
    await player.waitForTimeout(3000)
    check((await player.locator(BANNER).count()) === 0, 'after leaving: no banner')
    const after = await getJson(`/api/room/${code}/game`)
    const leaverName = NAMES.find((n) => pages[n] === player)
    check(!after.players.some((p) => p.name === leaverName), `after leaving: ${leaverName} no longer in the room`)
  } catch (err) {
    check(false, `unexpected error: ${err.message}`)
  } finally {
    await browser.close()
  }
})()
