/**
 * Server-side helper to generate a PDF from HTML using the Abacus HTML2PDF API.
 * Returns the raw PDF buffer. Polls for completion (max ~60s).
 */

const API_BASE = 'https://apps.abacus.ai/api'

export async function generatePdfFromHtml(html: string): Promise<Buffer> {
  const apiKey = process.env.ABACUSAI_API_KEY ?? ''

  // Step 1: Create the PDF request
  const createRes = await fetch(`${API_BASE}/createConvertHtmlToPdfRequest`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      html_content: html,
      pdf_options: {
        format: 'A4',
        print_background: true,
        margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
      },
    }),
  })

  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '')
    throw new Error(`HTML2PDF create failed (${createRes.status}): ${errText}`)
  }

  const { request_id } = await createRes.json()
  if (!request_id) {
    throw new Error('HTML2PDF returned no request_id')
  }

  // Step 2: Poll for completion (max ~60s, 2s intervals)
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2000))

    const statusRes = await fetch(`${API_BASE}/getConvertHtmlToPdfStatus`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ request_id }),
    })

    const statusData = await statusRes.json()
    const status = statusData?.status ?? 'FAILED'

    if (status === 'SUCCESS') {
      const base64 = statusData?.result?.result
      if (!base64) throw new Error('PDF generation succeeded but no data returned')
      return Buffer.from(base64, 'base64')
    }

    if (status === 'FAILED') {
      throw new Error(`PDF generation failed: ${statusData?.result?.error ?? 'Unknown error'}`)
    }

    // 'PROCESSING' — continue polling
  }

  throw new Error('PDF generation timed out after 60 seconds')
}
