export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { syncMojaLiveness } from '@/lib/moja'
import { prisma } from '@/lib/db'

function checkAuth(request: NextRequest): boolean {
  const pw = request.headers.get('x-admin-password') ?? ''
  return pw === (process.env.ADMIN_PASSWORD ?? '')
}

// POST - Re-sync local campaign liveness against Moja's live campaign list
export async function POST(request: NextRequest) {
  if (!checkAuth(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await syncMojaLiveness()

    if (!result.ok) {
      // Moja fetch failed: nothing was changed, surface the error clearly.
      return NextResponse.json(
        {
          success: false,
          error: `Could not reach Moja: ${result.error ?? 'unknown error'}. No campaigns were changed.`,
        },
        { status: 502 }
      )
    }

    // Build a breakdown of what vendors will now see vs. what is hidden.
    const activeCampaigns = await prisma.campaign.findMany({
      where: { is_active: true },
      select: { name: true, moja_live: true, moja_campaign_id: true },
      orderBy: { name: 'asc' },
    })

    const visible = activeCampaigns.filter((c) => c.moja_live).map((c) => c.name)
    const hidden = activeCampaigns
      .filter((c) => !c.moja_live)
      .map((c) => ({ name: c.name, mapped: !!c.moja_campaign_id }))

    return NextResponse.json({
      success: true,
      liveMojaCount: result.liveMojaCount,
      campaignsMarkedLive: result.campaignsMarkedLive,
      campaignsMarkedOffline: result.campaignsMarkedOffline,
      campaignsCreated: result.campaignsCreated,
      visibleCount: visible.length,
      hiddenCount: hidden.length,
      visible,
      hidden,
    })
  } catch (error: any) {
    console.error('Admin sync-moja error:', error?.message ?? error)
    return NextResponse.json(
      { success: false, error: 'Failed to sync with Moja' },
      { status: 500 }
    )
  }
}
