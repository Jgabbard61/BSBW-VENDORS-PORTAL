/**
 * Server-side helper to generate a PDF from HTML, rendered by a real headless
 * Chrome (same engine any HTML-to-PDF service uses) instead of Abacus's API.
 * Returns the raw PDF buffer.
 */

import puppeteer from 'puppeteer-core'
import chromium from '@sparticuz/chromium'

async function launchBrowser() {
  // PUPPETEER_EXECUTABLE_PATH lets local dev point at a system Chrome install;
  // production (Vercel) always uses the bundled serverless Chromium below.
  const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || (await chromium.executablePath())
  return puppeteer.launch({
    args: chromium.args,
    executablePath,
  })
}

export async function generatePdfFromHtml(html: string): Promise<Buffer> {
  const browser = await launchBrowser()
  try {
    const page = await browser.newPage()
    await page.setContent(html, { waitUntil: 'load' })
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
    })
    return Buffer.from(pdf)
  } finally {
    await browser.close()
  }
}
