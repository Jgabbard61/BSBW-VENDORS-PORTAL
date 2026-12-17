export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getSignedFileUrl } from '@/lib/s3'

/**
 * GET /api/documents/download?io_id=xxx&type=io|agreement
 *
 * Generates a short-lived signed S3 URL for downloading a signed IO or LP Agreement PDF.
 * Access is gated by a simple token: the IO's sign_token is passed as a Bearer header.
 * This ensures only the vendor who has their signing link can download.
 */
export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url)
    const ioId = url.searchParams.get('io_id')?.trim?.()
    const docType = url.searchParams.get('type')?.trim?.()

    if (!ioId || !docType || !['io', 'agreement'].includes(docType)) {
      return NextResponse.json({ success: false, error: 'io_id and type (io|agreement) are required' }, { status: 400 })
    }

    // Verify access via Bearer token (io sign_token) or direct token param
    const authHeader = request.headers.get('authorization') ?? ''
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
    const queryToken = url.searchParams.get('token')?.trim?.() ?? ''
    const accessToken = bearerToken || queryToken

    if (!accessToken) {
      return NextResponse.json({ success: false, error: 'Access token is required' }, { status: 401 })
    }

    // Look up IO and verify token
    const io = await prisma.insertion_order.findUnique({
      where: { id: ioId },
      select: {
        id: true,
        sign_token: true,
        io_pdf_path: true,
        io_number: true,
        lead_purchase_agreements: {
          select: { id: true, agreement_pdf_path: true },
          take: 1,
          orderBy: { created_at: 'desc' },
        },
      },
    })

    if (!io || io.sign_token !== accessToken) {
      return NextResponse.json({ success: false, error: 'Invalid or expired token' }, { status: 403 })
    }

    let cloudPath: string | null = null
    let filename = ''

    if (docType === 'io') {
      cloudPath = (io as any).io_pdf_path ?? null
      filename = `BSBW_IO_${io.io_number ?? 'document'}.pdf`
    } else {
      const agreement = io.lead_purchase_agreements?.[0]
      cloudPath = agreement ? (agreement as any).agreement_pdf_path ?? null : null
      filename = `BSBW_Agreement_${io.io_number ?? 'document'}.pdf`
    }

    if (!cloudPath) {
      return NextResponse.json({ success: false, error: 'Document PDF not yet generated' }, { status: 404 })
    }

    // Generate signed URL (24 hour expiry). The signed URL is created with
    // response-content-disposition=attachment so the browser downloads the PDF.
    const signedUrl = await getSignedFileUrl(cloudPath, 'application/pdf', 86400)

    // Redirect the browser straight to the file so clicking the email button
    // downloads the PDF instead of showing raw JSON.
    return NextResponse.redirect(signedUrl, { status: 302 })
  } catch (error: any) {
    console.error('Document download error:', error?.message ?? error)
    return NextResponse.json({ success: false, error: 'Failed to generate download link' }, { status: 500 })
  }
}
