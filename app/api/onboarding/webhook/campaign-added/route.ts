export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { sendNotificationEmail, emailTemplate } from '@/lib/email'

/**
 * POST /api/onboarding/webhook/campaign-added
 * Called by the backend QA agent's addCampaignsToVendor flow, for an
 * already-onboarded vendor who had new campaign(s) added without a new
 * application. There is no vendor_application row to read here (unlike
 * application-approved) — the new IO itself is the source of truth for
 * which campaigns were just added.
 * Body: { vendor_id: string, io_id: string }
 */
export async function POST(request: NextRequest) {
  const expectedKey = process.env.QA_BACKEND_API_KEY
  if (!expectedKey) {
    return NextResponse.json({ success: false, error: 'Backend authentication is not configured' }, { status: 503 })
  }
  if (request.headers.get('x-api-key') !== expectedKey) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const body = await request.json()
    const { vendor_id, io_id } = body ?? {}

    if (!vendor_id?.trim?.() || !io_id?.trim?.()) {
      return NextResponse.json({ success: false, error: 'vendor_id and io_id are required' }, { status: 400 })
    }

    const vendor = await prisma.vendor_profile.findUnique({ where: { id: vendor_id.trim() } })
    if (!vendor) {
      return NextResponse.json({ success: false, error: 'Vendor not found' }, { status: 404 })
    }

    const io = await prisma.insertion_order.findUnique({ where: { id: io_id.trim() } })
    if (!io) {
      return NextResponse.json({ success: false, error: 'IO not found' }, { status: 404 })
    }

    if (io.vendor_id !== vendor.id) {
      return NextResponse.json({ success: false, error: 'IO does not belong to this vendor' }, { status: 400 })
    }

    let campaignNames: string[] = []
    try {
      const ids = io.campaign_ids ? JSON.parse(io.campaign_ids) : []
      if (Array.isArray(ids) && ids.length > 0) {
        const campaigns = await prisma.campaign.findMany({ where: { id: { in: ids } }, select: { name: true } })
        campaignNames = campaigns.map((c) => c.name)
      }
    } catch {}
    if (campaignNames.length === 0 && io.campaign_id) {
      const c = await prisma.campaign.findUnique({ where: { id: io.campaign_id }, select: { name: true } })
      if (c?.name) campaignNames = [c.name]
    }

    const appUrl = process.env.NEXTAUTH_URL ?? ''
    const campaignRows = campaignNames.map((name) => `<p style="margin: 4px 0; color: #374151;">• ${name}</p>`).join('')

    const content = `
      <p style="color: #374151;">New campaign(s) have been added to your account:</p>
      <div style="background: #f3f4f6; padding: 16px; border-radius: 8px; margin: 16px 0;">
        <p style="margin: 6px 0; color: #374151;"><strong>Company:</strong> ${vendor.company_name}</p>
        <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0 0 4px 0; color: #374151; font-weight: 600;">Campaigns:</p>
          ${campaignRows}
        </div>
      </div>
      <div style="background: #ecfdf5; padding: 16px; border-radius: 8px; margin: 16px 0; border: 1px solid #a7f3d0;">
        <p style="color: #065f46; font-weight: 600; margin: 0 0 8px 0;">📝 Insertion Order Ready</p>
        <p style="color: #374151; margin: 0 0 12px 0;">Please review and sign the new Insertion Order to activate these campaigns. Your existing Lead Purchase Agreement already covers this — no new agreement signature is needed.</p>
        <a href="${appUrl}/sign-io/${io.sign_token}" style="display: inline-block; background: #16a34a; color: #ffffff; padding: 10px 24px; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 14px;">Sign Insertion Order →</a>
      </div>
    `

    const emailResult = await sendNotificationEmail({
      notificationId: process.env.NOTIF_ID_APPLICATION_STATUS_CHANGED ?? '',
      subject: `New Campaign(s) Added - Action Needed - BSBW Inc`,
      body: emailTemplate('New Campaigns Added', content),
      recipientEmail: vendor?.email ?? '',
    })

    if (emailResult?.success === false && !emailResult?.disabled) {
      console.error(
        `[webhook] campaign-added: EMAIL FAILED for ${vendor?.email} — ${emailResult?.message ?? emailResult?.error ?? 'unknown error'}`
      )
      return NextResponse.json(
        {
          success: false,
          error: 'campaign_added_email_failed',
          throttled: emailResult?.throttled === true,
          message: emailResult?.message ?? 'Failed to send campaign-added email',
        },
        { status: 502 }
      )
    }

    console.log(`[webhook] campaign-added: sent IO sign email to ${vendor?.email}`)
    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error('Campaign added webhook error:', error?.message ?? error)
    return NextResponse.json({ success: false, error: 'Internal error' }, { status: 500 })
  }
}
