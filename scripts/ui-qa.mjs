import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const [, , origin, output, executablePath] = process.argv
if (!origin || !output || !executablePath) {
  throw new Error('Usage: npm run qa:ui -- <workbench URL> <existing output directory> <Chrome executable>')
}

const viewports = [
  { width: 1440, height: 900, artifact: 'ui-qa-desktop.png' },
  { width: 1920, height: 1080, artifact: 'ui-qa-desktop-wide.png' },
  { width: 390, height: 844, artifact: 'ui-qa-mobile.png' },
]

const browser = await chromium.launch({ executablePath, headless: true })
console.log('Chromium ' + browser.version())

async function assertFit(page) {
  const dimensions = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }))
  assert.equal(dimensions.document, dimensions.viewport, JSON.stringify(dimensions))
}

async function assertReady(page) {
  await page.getByRole('heading', { name: /^Subnet \d+/ }).waitFor()
  await page.getByRole('heading', { name: 'Validator weights' }).waitFor()
  await page.evaluate(() => document.fonts.ready)
}

try {
  for (const { width, height, artifact } of viewports) {
    const mobile = width < 500
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1,
      isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' })
    const browserErrors = []
    const external = []
    page.on('pageerror', error => browserErrors.push(error.message))
    page.on('request', request => {
      if (new URL(request.url()).origin !== new URL(origin).origin) external.push(request.url())
    })
    await page.goto(origin, { waitUntil: 'networkidle' })
    await assertReady(page)
    await assertFit(page)
    const colors = await page.evaluate(() => {
      const css = getComputedStyle(document.documentElement)
      return ['--ink', '--muted', '--panel', '--navy'].map(name => css.getPropertyValue(name).trim())
    })
    const luminance = hex => {
      const rgb = hex.slice(1).match(/../g).map(byte => parseInt(byte, 16) / 255)
      return rgb.map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
        .reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0)
    }
    const contrast = (a, b) => {
      const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
      return (high + 0.05) / (low + 0.05)
    }
    assert.ok(contrast(colors[0], colors[2]) >= 4.5)
    assert.ok(contrast(colors[1], colors[2]) >= 4.5)
    assert.ok(contrast('#d8e4ed', colors[3]) >= 4.5)

    const matrix = page.getByRole('group', { name: 'Pairwise cosine matrix' })
    await matrix.waitFor()
    assert.ok(await matrix.getByRole('button', { name: /and UID/ }).count() > 0)
    if (mobile) {
      for (const target of [page.getByRole('button', { name: 'Export Markdown incident report' }),
        matrix.getByRole('button', { name: /and UID/ }).first()]) {
        const box = await target.boundingBox()
        assert.ok(box.width >= 24 && box.height >= 24, JSON.stringify(box))
      }
    }
    await page.screenshot({ path: join(output, artifact), animations: 'disabled' })

    if (width === 1440) {
      await page.keyboard.press('Tab')
      const tab = await page.evaluate(() => ({
        name: document.activeElement.textContent,
        outline: getComputedStyle(document.activeElement).outlineStyle,
      }))
      assert.deepEqual(tab, { name: 'Skip to workbench', outline: 'solid' })
      await page.keyboard.press('Tab')
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'SubtensorDiff overview')

      const firstCell = matrix.getByRole('button', { name: /and UID/ }).first()
      await firstCell.click()
      assert.equal(await firstCell.getAttribute('aria-pressed'), 'true')
      assert.match(await page.locator('.matrix-readout').innerText(), /UID \d+[\s\S]*0\.\d+|UID \d+[\s\S]*1\.00000/)
      const axis = matrix.getByRole('button', { name: /Inspect row validator UID/ }).last()
      const rowUid = (await axis.getAttribute('aria-label')).match(/\d+$/)[0]
      await axis.click()
      assert.ok((await page.getByRole('combobox', { name: 'Inspect validator' }).locator('option:checked').innerText()).includes('UID ' + rowUid))
      await page.getByRole('heading', { name: 'Highest-similarity peers' }).waitFor()
      const cluster = page.getByRole('combobox', { name: 'Matrix validator cluster' })
      if (await cluster.locator('option').count() > 1) {
        await cluster.selectOption('0')
        assert.match(await cluster.locator('option:checked').textContent(), /Cluster 1/)
        await cluster.selectOption('all')
      }

      await page.getByText('Consensus & liveness details', { exact: true }).click()
      await page.getByRole('rowheader', { name: 'Emission Gini' }).waitFor()

      await page.getByRole('link', { name: 'UID movers' }).click()
      const search = page.getByRole('textbox', { name: 'Search UID or hotkey' })
      await search.fill('999999')
      await page.getByText('No UIDs match these filters').waitFor()
      await page.getByRole('button', { name: 'Clear filters' }).click()
      assert.equal(await search.inputValue(), '')
      await page.getByRole('combobox', { name: 'Score metric' }).selectOption('trust')
      await page.getByText('Miner trust has no comparable values').waitFor()
      await page.getByRole('combobox', { name: 'Score metric' }).selectOption('incentive')
      const uidSort = page.getByRole('button', { name: 'UID / Hotkey' })
      await uidSort.click()
      assert.equal(await uidSort.locator('..').getAttribute('aria-sort'), 'ascending')

      for (const [format, pattern] of [['md', /^# SubtensorDiff incident report/], ['json', /"schemaVersion": 1/], ['csv', /^section,network,netuid/]]) {
        if (format !== 'md') await page.getByLabel('More report formats').click()
        const control = format === 'md' ? page.getByRole('button', { name: 'Export Markdown incident report' })
          : page.getByRole('button', { name: format === 'json' ? 'JSON evidence' : 'CSV ledger' })
        const [download] = await Promise.all([page.waitForEvent('download'), control.click()])
        assert.ok(download.suggestedFilename().endsWith('.' + format))
        assert.match(await readFile(await download.path(), 'utf8'), pattern)
      }
    }

    if (mobile) {
      await page.getByRole('link', { name: 'Validator weights' }).tap()
      await page.getByRole('combobox', { name: 'Inspect validator' }).scrollIntoViewIfNeeded()
      await assertFit(page)
      const original = await (await page.request.get(new URL('/api/replay', origin).href)).json()
      const partial = structuredClone(original)
      partial.source = 'live'
      partial.comparison.weights = null
      partial.comparison.after.weights = { status: 'unavailable', reason: 'Archive weight rows did not respond.' }
      partial.comparison.after.subnetName = 'LongSubnetName'.repeat(5)
      let mode = 'pending'
      let release
      await page.route('**/api/compare?**', async route => {
        if (mode === 'pending') {
          await new Promise(resolve => { release = resolve })
          await route.abort().catch(() => undefined)
        } else if (mode === 'error') {
          await route.fulfill({ status: 422, json: { error: 'Block B is above the finalized head.' } })
        } else {
          await route.fulfill({ status: 200, json: partial })
        }
      })
      await page.getByRole('button', { name: 'Live RPC' }).tap()
      const query = page.getByRole('button', { name: 'Compare finalized blocks' })
      await query.tap()
      await page.getByText('Reading finalized blocks from Subtensor').waitFor()
      assert.equal(await page.locator('.spinner').evaluate(node => getComputedStyle(node).animationName), 'none')
      await page.getByRole('button', { name: 'Cancel' }).tap()
      if (release) release()
      await assertReady(page)
      mode = 'error'
      await query.tap()
      await page.getByRole('alert').getByText('Block B is above the finalized head.').waitFor()
      await assertFit(page)
      await page.getByRole('button', { name: 'Open replay' }).tap()
      await page.getByRole('button', { name: 'Live RPC' }).tap()
      mode = 'partial'
      await query.tap()
      await page.getByText('Weight analysis unavailable', { exact: true }).waitFor()
      await page.getByRole('heading', { name: 'UID movers' }).waitFor()
      await assertFit(page)
    }

    assert.deepEqual(browserErrors, [])
    assert.deepEqual(external, [])
    console.log(width + 'x' + height + ' ' + artifact + ' passed')
    await page.close()
  }
} finally {
  await browser.close()
}
