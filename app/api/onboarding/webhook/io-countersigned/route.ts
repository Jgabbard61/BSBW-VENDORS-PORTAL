export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/db'
import { sendNotificationEmail, emailTemplate } from '@/lib/email'
import { generatePdfFromHtml } from '@/lib/generate-pdf'
import { generateIOHtml, generateAgreementHtml } from '@/lib/pdf-templates'
import { uploadBuffer, getPublicUrl } from '@/lib/s3'
import { requireBackendApiKey } from '@/lib/webhook-auth'
import { getAppUrl } from '@/lib/app-url'

/**
 * POST /api/onboarding/webhook/io-countersigned
 * Called by the backend QA agent after the admin countersigns the IO.
 * Body: { io_id: string }
 *
 * 1. Updates IO + agreement to active status.
 * 2. Sends the vendor a welcome email.
 * 3. Generates signed PDF copies of IO + LP Agreement, uploads to S3.
 * 4. Sends the vendor a second email with download links for both signed documents.
 */
export async function POST(request: NextRequest) {
  const authError = requireBackendApiKey(request)
  if (authError) return authError
  try {
    const body = await request.json()
    const { io_id } = body ?? {}

    if (!io_id?.trim?.()) {
      return NextResponse.json({ success: false, error: 'io_id is required' }, { status: 400 })
    }

    // ── Find the IO with all related data ──
    const io = await prisma.insertion_order.findUnique({
      where: { id: io_id.trim() },
      include: {
        vendor: { select: { id: true, company_name: true, email: true, contact_name: true, moja_publisher_id: true } },
        campaign: { select: { id: true, name: true, payout: true, payout_display: true, payout_type: true, min_duration: true } },
        lead_purchase_agreements: {
          orderBy: { created_at: 'desc' },
          take: 1,
        },
      },
    })

    if (!io) {
      return NextResponse.json({ success: false, error: 'IO not found' }, { status: 404 })
    }

    if (!io.vendor?.moja_publisher_id) {
      return NextResponse.json({ success: false, error: 'Moja publisher is not provisioned; welcome package is on hold' }, { status: 409 })
    }

    const counterSignedAt = new Date()

    // ── Update IO to active ──
    await prisma.insertion_order.update({
      where: { id: io_id.trim() },
      data: {
        status: 'active',
        counter_signed_at: counterSignedAt,
        counter_sign_by: 'BSBW Inc Admin',
      },
    })

    // ── Update the LP agreement to active too ──
    const agreement = io.lead_purchase_agreements?.[0]
    if (agreement) {
      await prisma.lead_purchase_agreement.update({
        where: { id: agreement.id },
        data: {
          status: 'active',
          counter_signed_at: counterSignedAt,
          counter_sign_by: 'BSBW Inc Admin',
        },
      })
    }

    // ── Resolve display names ──
    let displayCompanyName = io?.vendor?.company_name ?? ''
    const latestApp = await prisma.vendor_application.findFirst({
      where: { vendor_id: io?.vendor?.id ?? io?.vendor_id ?? '' },
      orderBy: { created_at: 'desc' },
      select: { company_name: true, contact_name: true },
    })
    if (latestApp?.company_name) {
      displayCompanyName = latestApp.company_name
    }
    const displayContactName = latestApp?.contact_name ?? io?.vendor?.contact_name ?? ''

    // ── Campaign details ──
    let campaignDetails: any[] = []
    if (io?.campaign_ids) {
      try {
        const campaignIdArr = JSON.parse(io.campaign_ids)
        if (Array.isArray(campaignIdArr) && campaignIdArr.length > 0) {
          campaignDetails = await prisma.campaign.findMany({
            where: { id: { in: campaignIdArr } },
            select: { name: true, payout: true, payout_display: true, payout_type: true, min_duration: true },
          })
        }
      } catch {}
    }
    if (campaignDetails.length === 0 && io?.campaign) {
      campaignDetails = [io.campaign]
    }

    const campaignRows = campaignDetails.map((c: any) => {
      const isRTB = (c?.name ?? '').toLowerCase().includes('rtb')
      const payoutStr = isRTB ? 'Variable' : (c?.payout_display ?? `$${c?.payout?.toString() ?? '0'}`)
      return `<p style="margin: 4px 0; color: #065f46;">\u2022 ${c?.name ?? ''} \u2014 ${payoutStr}</p>`
    }).join('')

    // ── 1. Send welcome email immediately ──
    const welcomeContent = `
      <p style="color: #374151;">Welcome to the BSBW Inc vendor network, ${displayContactName || displayCompanyName}! \ud83c\udf89</p>
      <p style="color: #374151;">Your Insertion Order has been <strong style="color: #16a34a;">fully executed</strong>. You are now an active vendor partner.</p>
      
      <div style="background: #ecfdf5; padding: 20px; border-radius: 8px; margin: 16px 0; border: 1px solid #a7f3d0;">
        <p style="margin: 6px 0; color: #065f46;"><strong>IO Number:</strong> ${io?.io_number ?? ''}</p>
        <p style="margin: 6px 0; color: #065f46;"><strong>Vendor:</strong> ${displayCompanyName}</p>
        <p style="margin: 6px 0; color: #065f46;"><strong>Payment Terms:</strong> Monthly Net 30</p>
        <p style="margin: 6px 0; color: #065f46;"><strong>Status:</strong> \u2705 Active</p>
        <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #a7f3d0;">
          <p style="margin: 0 0 4px 0; color: #065f46; font-weight: 600;">Campaigns:</p>
          ${campaignRows}
        </div>
      </div>

      <h3 style="color: #1f2937; margin: 24px 0 12px 0;">What's Next?</h3>
      <p style="color: #374151;">Please add us on the platforms below so we can get your campaigns set up and provide you with DIDs and posting specs:</p>
      
      <div style="background: #f0f9ff; padding: 20px; border-radius: 8px; margin: 16px 0; border: 1px solid #bae6fd;">
        <p style="margin: 0 0 12px 0; color: #0c4a6e; font-weight: 700; font-size: 15px;">\ud83d\udcde Contact Information</p>
        <table style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="padding: 6px 0; color: #374151; vertical-align: top; width: 40%;"><strong>Jake Gabbard</strong></td>
            <td style="padding: 6px 0; color: #374151;">Owner / Campaign Manager</td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #6b7280;">Microsoft Teams:</td>
            <td style="padding: 4px 0; color: #374151; font-weight: 600;">jgabbard61@gmail.com</td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #6b7280;">WhatsApp:</td>
            <td style="padding: 4px 0; color: #374151; font-weight: 600;">+1 (714) 904-4104</td>
          </tr>
        </table>
      </div>

      <p style="color: #374151; margin-top: 16px;">We look forward to a successful partnership!</p>
      <p style="color: #6b7280; margin-top: 8px; font-size: 13px;">\ud83d\udcc4 You will receive a separate email shortly with your signed copies of the Insertion Order and Lead Purchase Agreement.</p>
    `

    await sendNotificationEmail({
      notificationId: process.env.NOTIF_ID_IO_FULLY_EXECUTED ?? '',
      subject: `Welcome to BSBW Inc! IO ${io?.io_number ?? ''} Fully Executed`,
      body: emailTemplate('Welcome to BSBW Inc! \ud83c\udf89', welcomeContent),
      recipientEmail: io?.vendor?.email ?? '',
    })

    console.log(`[webhook] io-countersigned: sent welcome email to ${io?.vendor?.email}`)

    // ── 2. Provision vendor portal login (best-effort, idempotent) ──
    // Only the FIRST fully-executed IO for a vendor issues credentials — a vendor
    // signing a second/third IO later already has a portal account. The where:
    // password_hash: null guard makes this an atomic claim, so a retried webhook
    // delivery (or two IOs countersigned at nearly the same moment) can't send the
    // vendor two different passwords or overwrite one they've already changed.
    try {
      const vendorId = io.vendor?.id ?? io.vendor_id
      if (vendorId) {
        const plainPassword = crypto.randomBytes(9).toString('base64url')
        const passwordHash = await bcrypt.hash(plainPassword, 10)
        const claim = await prisma.vendor_profile.updateMany({
          where: { id: vendorId, password_hash: null },
          data: { password_hash: passwordHash, portal_invited_at: new Date() },
        })
        if (claim.count === 1) {
          const portalUrl = `${getAppUrl()}/login`
          const inviteContent = `
            <p style="color: #374151;">Hi ${displayContactName || displayCompanyName},</p>
            <p style="color: #374151;">You now have access to the BSBW Inc vendor portal, where you can see all your calls, their payout status, and your billing history any time.</p>
            <div style="background: #f9fafb; padding: 20px; border-radius: 8px; margin: 16px 0; border: 1px solid #e5e7eb;">
              <p style="margin: 6px 0; color: #374151;"><strong>Portal:</strong> <a href="${portalUrl}">${portalUrl}</a></p>
              <p style="margin: 6px 0; color: #374151;"><strong>Email:</strong> ${io?.vendor?.email ?? ''}</p>
              <p style="margin: 6px 0; color: #374151;"><strong>Password:</strong> ${plainPassword}</p>
            </div>
            <p style="color: #6b7280; font-size: 12px;">We'd recommend keeping this password somewhere safe. If you ever lose access, just reach out and we'll issue a new one.</p>
          `
          await sendNotificationEmail({
            notificationId: process.env.NOTIF_ID_VENDOR_PORTAL_INVITE ?? '',
            subject: 'Your BSBW Inc Vendor Portal Login',
            body: emailTemplate('Your Vendor Portal Access', inviteContent),
            recipientEmail: io?.vendor?.email ?? '',
          })
          console.log(`[webhook] io-countersigned: provisioned portal login and sent invite to ${io?.vendor?.email}`)
        }
      }
    } catch (portalError: any) {
      // Never block IO execution on portal provisioning — the vendor already has
      // their signed documents either way, and this can be retried manually.
      console.error('[webhook] vendor portal provisioning error (non-fatal):', portalError?.message ?? portalError)
    }

    // ── 3. Generate PDFs and send documents email (best-effort) ──
    try {
      // Build campaign data for PDF
      const pdfCampaigns = campaignDetails.map((c: any) => {
        const isRTB = (c?.name ?? '').toLowerCase().includes('rtb')
        return {
          name: c?.name ?? '',
          payout: isRTB ? 'Variable' : (c?.payout_display ?? `$${c?.payout?.toString() ?? '0'}`),
          payoutType: c?.payout_type ?? '',
          minDuration: c?.min_duration ?? null,
        }
      })

      // Generate IO PDF HTML
      const ioHtml = generateIOHtml({
        ioNumber: io?.io_number ?? '',
        companyName: displayCompanyName,
        campaigns: pdfCampaigns,
        billingCycle: io?.billing_cycle ?? '',
        terms: io?.terms ?? '',
        specialTerms: io?.special_terms ?? null,
        vendorSignName: io?.vendor_sign_name ?? '',
        vendorSignedAt: io?.vendor_signed_at,
        counterSignBy: 'BSBW Inc Admin',
        counterSignedAt: counterSignedAt,
      })

      // Generate IO PDF
      console.log(`[webhook] generating IO PDF for ${io?.io_number}...`)
      const ioPdfBuffer = await generatePdfFromHtml(ioHtml)
      const ioPdfPath = await uploadBuffer(
        `IO_${io?.io_number ?? 'unknown'}.pdf`,
        ioPdfBuffer,
        'application/pdf',
        false // private
      )

      // Update IO with PDF path
      await prisma.insertion_order.update({
        where: { id: io_id.trim() },
        data: { io_pdf_path: ioPdfPath },
      })

      console.log(`[webhook] IO PDF uploaded: ${ioPdfPath}`)

      // Generate Agreement PDF (if exists)
      let agreementPdfPath: string | null = null
      if (agreement) {
        const agreementHtml = generateAgreementHtml({
          ioNumber: io?.io_number ?? '',
          companyName: displayCompanyName,
          campaign: campaignDetails.map((c: any) => c?.name ?? '').join(', '),
          agreementText: agreement?.agreement_text ?? '',
          vendorSignName: agreement?.vendor_sign_name ?? '',
          vendorSignedAt: agreement?.vendor_signed_at,
          counterSignBy: 'BSBW Inc Admin',
          counterSignedAt: counterSignedAt,
        })

        console.log(`[webhook] generating Agreement PDF for ${io?.io_number}...`)
        const agreementPdfBuffer = await generatePdfFromHtml(agreementHtml)
        agreementPdfPath = await uploadBuffer(
          `Agreement_${io?.io_number ?? 'unknown'}.pdf`,
          agreementPdfBuffer,
          'application/pdf',
          false // private
        )

        await prisma.lead_purchase_agreement.update({
          where: { id: agreement.id },
          data: { agreement_pdf_path: agreementPdfPath },
        })

        console.log(`[webhook] Agreement PDF uploaded: ${agreementPdfPath}`)
      }

      // Build download URLs
      const appUrl = getAppUrl()
      const ioDownloadUrl = `${appUrl}/api/documents/download?io_id=${encodeURIComponent(io_id.trim())}&type=io&token=${encodeURIComponent(io?.sign_token ?? '')}`
      const agreementDownloadUrl = agreement
        ? `${appUrl}/api/documents/download?io_id=${encodeURIComponent(io_id.trim())}&type=agreement&token=${encodeURIComponent(io?.sign_token ?? '')}`
        : null

      // Send documents email
      const docsContent = `
        <p style="color: #374151;">Hi ${displayContactName || displayCompanyName},</p>
        <p style="color: #374151;">Please find your fully executed copies of the signed documents for IO <strong>${io?.io_number ?? ''}</strong> below.</p>

        <div style="background: #f9fafb; padding: 24px; border-radius: 8px; margin: 20px 0; border: 1px solid #e5e7eb;">
          <p style="margin: 0 0 16px 0; font-weight: 700; color: #1f2937; font-size: 15px;">\ud83d\udcc4 Your Signed Documents</p>
          
          <div style="margin-bottom: 12px;">
            <a href="${ioDownloadUrl}" style="display: inline-block; background: #7c3aed; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 14px;">\u2b07 Download Signed Insertion Order</a>
          </div>

          ${agreementDownloadUrl ? `
          <div>
            <a href="${agreementDownloadUrl}" style="display: inline-block; background: #7c3aed; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 14px;">\u2b07 Download Signed Lead Purchase Agreement</a>
          </div>
          ` : ''}
        </div>

        <p style="color: #6b7280; font-size: 12px;">These download links are valid for 24 hours. If you need copies after that, please contact us and we will resend them.</p>
        <p style="color: #374151; margin-top: 16px;">Thank you for partnering with BSBW Inc!</p>
      `

      await sendNotificationEmail({
        notificationId: process.env.NOTIF_ID_SIGNED_DOCUMENTS_IO_AGREEMENT ?? '',
        subject: `Your Signed Documents - IO ${io?.io_number ?? ''} | BSBW Inc`,
        body: emailTemplate('Your Signed Documents', docsContent),
        recipientEmail: io?.vendor?.email ?? '',
      })

      console.log(`[webhook] io-countersigned: sent documents email to ${io?.vendor?.email}`)
    } catch (pdfError: any) {
      // PDF generation is best-effort — don't fail the webhook if it errors
      console.error('[webhook] PDF generation/email error (non-fatal):', pdfError?.message ?? pdfError)
    }

    console.log(`[webhook] io-countersigned: completed for IO ${io?.io_number}`)
    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error('IO countersigned webhook error:', error?.message ?? error)
    return NextResponse.json({ success: false, error: 'Internal error' }, { status: 500 })
  }
}
