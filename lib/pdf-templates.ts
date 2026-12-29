/**
 * Generates branded HTML for signed documents (IO and Lead Purchase Agreement) to be
 * rendered to PDF via generatePdfFromHtml. Both templates share the same header/footer style.
 */

// The PDF renderer fetches this image over the internet, so it needs an absolute URL -
// a relative path wouldn't resolve on their servers.
const LOGO_URL = `${process.env.NEXT_PUBLIC_APP_URL || 'https://bsbw-vendors-portal.vercel.app'}/bsbw-logo.png`

function signatureBlock(params: {
  vendorName: string
  vendorSignName: string
  vendorSignedAt: Date | string | null
  counterSignBy: string
  counterSignedAt: Date | string | null
}) {
  const vendorDate = params.vendorSignedAt
    ? new Date(params.vendorSignedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
    : '—'
  const counterDate = params.counterSignedAt
    ? new Date(params.counterSignedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
    : '—'

  return `
    <div style="display: flex; gap: 40px; margin-top: 40px; page-break-inside: avoid;">
      <div style="flex: 1; border-top: 2px solid #7c3aed; padding-top: 16px;">
        <p style="margin: 0 0 4px 0; font-size: 11px; color: #6b7280; text-transform: uppercase; letter-spacing: 0.05em;">Vendor</p>
        <p style="margin: 0 0 4px 0; font-size: 15px; font-weight: 700; color: #111827;">${escapeHtml(params.vendorName)}</p>
        <p style="margin: 0 0 2px 0; font-size: 13px; color: #374151;">Signed by: <strong>${escapeHtml(params.vendorSignName)}</strong></p>
        <p style="margin: 0; font-size: 12px; color: #6b7280;">Date: ${vendorDate}</p>
      </div>
      <div style="flex: 1; border-top: 2px solid #7c3aed; padding-top: 16px;">
        <p style="margin: 0 0 4px 0; font-size: 11px; color: #6b7280; text-transform: uppercase; letter-spacing: 0.05em;">BSBW Inc</p>
        <p style="margin: 0 0 4px 0; font-size: 15px; font-weight: 700; color: #111827;">BSBW Inc</p>
        <p style="margin: 0 0 2px 0; font-size: 13px; color: #374151;">Countersigned by: <strong>${escapeHtml(params.counterSignBy)}</strong></p>
        <p style="margin: 0; font-size: 12px; color: #6b7280;">Date: ${counterDate}</p>
      </div>
    </div>
  `
}

function pageWrapper(title: string, content: string) {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: 'Inter', 'Helvetica Neue', Arial, sans-serif; color: #1f2937; font-size: 13px; line-height: 1.6; }
    .page { padding: 48px; }
    .header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 32px; border-bottom: 3px solid #7c3aed; padding-bottom: 16px; }
    .header img { height: 40px; }
    .header-title { font-size: 20px; font-weight: 700; color: #7c3aed; }
    .badge { display: inline-block; background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; border-radius: 6px; padding: 4px 12px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; }
    .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 24px; margin-bottom: 24px; background: #f9fafb; padding: 20px; border-radius: 8px; border: 1px solid #e5e7eb; }
    .info-label { font-size: 10px; color: #6b7280; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 2px; }
    .info-value { font-size: 13px; font-weight: 600; color: #111827; }
    .section-title { font-size: 14px; font-weight: 700; color: #374151; margin: 24px 0 8px 0; padding-bottom: 6px; border-bottom: 1px solid #e5e7eb; }
    .terms-box { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 20px; white-space: pre-wrap; font-size: 12px; line-height: 1.7; color: #374151; }
    .footer { margin-top: 40px; padding-top: 16px; border-top: 1px solid #e5e7eb; text-align: center; font-size: 10px; color: #9ca3af; }
  </style>
</head>
<body>
  <div class="page">
    <div class="header">
      <img src="${LOGO_URL}" alt="BSBW Inc" />
      <div class="header-title">${escapeHtml(title)}</div>
    </div>
    ${content}
    <div class="footer">
      <p>BSBW Inc — Vendor Portal &nbsp;|&nbsp; This document is electronically signed and constitutes a legally binding agreement.</p>
    </div>
  </div>
</body>
</html>
  `
}

function escapeHtml(text: string): string {
  return (text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// ─────── IO PDF ───────

export function generateIOHtml(params: {
  ioNumber: string
  companyName: string
  campaigns: { name: string; payout: string; payoutType: string; minDuration: number | null }[]
  billingCycle: string
  terms: string
  specialTerms: string | null
  vendorSignName: string
  vendorSignedAt: Date | string | null
  counterSignBy: string
  counterSignedAt: Date | string | null
}) {
  const formatPayoutType = (t: string) => {
    const map: Record<string, string> = { per_conversion: 'Per Conversion', per_call: 'Per Call', per_qualified_call: 'Per Qualified Call' }
    return map[t] ?? t ?? ''
  }

  const campaignRows = params.campaigns.map((c) => `
    <tr>
      <td style="padding: 8px 12px; border-bottom: 1px solid #e5e7eb; font-weight: 500;">${escapeHtml(c.name)}</td>
      <td style="padding: 8px 12px; border-bottom: 1px solid #e5e7eb; text-align: right; color: #059669; font-weight: 600;">${escapeHtml(c.payout)}</td>
      <td style="padding: 8px 12px; border-bottom: 1px solid #e5e7eb; text-align: right; color: #6b7280;">${formatPayoutType(c.payoutType)}</td>
      <td style="padding: 8px 12px; border-bottom: 1px solid #e5e7eb; text-align: right; color: #6b7280;">${(c.minDuration ?? 0) > 0 ? c.minDuration + 's' : '—'}</td>
    </tr>
  `).join('')

  const content = `
    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 24px;">
      <div>
        <h1 style="font-size: 22px; font-weight: 700; color: #111827; margin: 0;">Insertion Order</h1>
        <p style="font-size: 12px; color: #6b7280; margin: 4px 0 0 0;">Fully Executed Copy</p>
      </div>
      <span class="badge">✓ Fully Executed</span>
    </div>

    <div class="info-grid">
      <div><div class="info-label">IO Number</div><div class="info-value" style="font-family: monospace;">${escapeHtml(params.ioNumber)}</div></div>
      <div><div class="info-label">Vendor</div><div class="info-value">${escapeHtml(params.companyName)}</div></div>
      <div><div class="info-label">Payment Terms</div><div class="info-value">Monthly Net 30</div></div>
      <div><div class="info-label">Status</div><div class="info-value" style="color: #059669;">Active</div></div>
    </div>

    <div class="section-title">Campaign Details</div>
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 12px;">
      <thead>
        <tr style="background: #f3f4f6;">
          <th style="padding: 8px 12px; text-align: left; font-weight: 600; color: #374151; border-bottom: 2px solid #e5e7eb;">Campaign</th>
          <th style="padding: 8px 12px; text-align: right; font-weight: 600; color: #374151; border-bottom: 2px solid #e5e7eb;">Payout</th>
          <th style="padding: 8px 12px; text-align: right; font-weight: 600; color: #374151; border-bottom: 2px solid #e5e7eb;">Type</th>
          <th style="padding: 8px 12px; text-align: right; font-weight: 600; color: #374151; border-bottom: 2px solid #e5e7eb;">Min Duration</th>
        </tr>
      </thead>
      <tbody>
        ${campaignRows}
      </tbody>
    </table>

    <div class="section-title">Terms & Conditions</div>
    <div class="terms-box">${escapeHtml(params.terms)}</div>

    ${params.specialTerms ? `<div class="section-title">Special Terms</div><div class="terms-box" style="border-color: #fcd34d; background: #fffbeb;">${escapeHtml(params.specialTerms)}</div>` : ''}

    ${signatureBlock({
      vendorName: params.companyName,
      vendorSignName: params.vendorSignName,
      vendorSignedAt: params.vendorSignedAt,
      counterSignBy: params.counterSignBy,
      counterSignedAt: params.counterSignedAt,
    })}
  `

  return pageWrapper('Insertion Order', content)
}

// ─────── LP Agreement PDF ───────

export function generateAgreementHtml(params: {
  ioNumber: string
  companyName: string
  campaign: string
  agreementText: string
  vendorSignName: string
  vendorSignedAt: Date | string | null
  counterSignBy: string
  counterSignedAt: Date | string | null
}) {
  const content = `
    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 24px;">
      <div>
        <h1 style="font-size: 22px; font-weight: 700; color: #111827; margin: 0;">Lead Purchase Agreement</h1>
        <p style="font-size: 12px; color: #6b7280; margin: 4px 0 0 0;">Fully Executed Copy</p>
      </div>
      <span class="badge">✓ Fully Executed</span>
    </div>

    <div class="info-grid">
      <div><div class="info-label">IO Number</div><div class="info-value" style="font-family: monospace;">${escapeHtml(params.ioNumber)}</div></div>
      <div><div class="info-label">Vendor</div><div class="info-value">${escapeHtml(params.companyName)}</div></div>
      ${params.campaign ? `<div style="grid-column: span 2;"><div class="info-label">Campaign</div><div class="info-value">${escapeHtml(params.campaign)}</div></div>` : ''}
    </div>

    <div class="section-title">Agreement Terms</div>
    <div class="terms-box">${escapeHtml(params.agreementText)}</div>

    ${signatureBlock({
      vendorName: params.companyName,
      vendorSignName: params.vendorSignName,
      vendorSignedAt: params.vendorSignedAt,
      counterSignBy: params.counterSignBy,
      counterSignedAt: params.counterSignedAt,
    })}
  `

  return pageWrapper('Lead Purchase Agreement', content)
}
