export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { getMojaBillingCallsForPeriod } from '@/lib/moja'

// Resolves which vendor_profile a session is allowed to see call data for.
// 'vendor' role is hard-locked to their own id; 'admin' role may pass ?vendor_id=
// to look at any single vendor (never an unscoped "all vendors" merge here — the
// portal is a per-vendor view, not a second copy of the admin scorecard).
async function resolveVendorId(session: any, url: URL): Promise<string | { error: string; status: number }> {
  const role = session?.user?.role
  if (role === 'admin') {
    const requested = url.searchParams.get('vendor_id')
    if (!requested) return { error: 'vendor_id is required for admin role', status: 400 }
    return requested
  }
  return session.user.id as string
}

export async function GET(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const url = new URL(req.url)
    const vendorId = await resolveVendorId(session, url)
    if (typeof vendorId !== 'string') return NextResponse.json({ error: vendorId.error }, { status: vendorId.status })

    const dateFrom = url.searchParams.get('from')
    const dateTo = url.searchParams.get('to')
    const to = dateTo ? new Date(dateTo + 'T23:59:59.999Z') : new Date()
    const from = dateFrom ? new Date(dateFrom + 'T00:00:00.000Z') : new Date(to.getTime() - 29 * 24 * 60 * 60 * 1000)

    const vendor = await prisma.vendor_profile.findUnique({
      where: { id: vendorId },
      select: { id: true, company_name: true, moja_publisher_id: true, td_source_id: true },
    })
    if (!vendor) return NextResponse.json({ error: 'Vendor not found' }, { status: 404 })

    const affiliateKeys = [vendor.moja_publisher_id, vendor.td_source_id].filter((v): v is string => !!v)
    const affiliates = affiliateKeys.length
      ? await prisma.affiliate.findMany({ where: { trackdrive_id: { in: affiliateKeys } }, select: { id: true } })
      : []
    const affiliateIds = affiliates.map((a) => a.id)

    const calls = affiliateIds.length
      ? await prisma.call.findMany({
          where: { affiliate_id: { in: affiliateIds }, created_at: { gte: from, lte: to } },
          orderBy: { created_at: 'desc' },
          take: 2000,
          select: {
            id: true,
            trackdrive_call_id: true,
            campaign_name: true,
            caller_number: true,
            duration: true,
            status: true,
            created_at: true,
            // Only admin-confirmed flags are vendor-visible — the QA system's raw
            // is_flagged is a potential issue (e.g. name/word-matching false positives),
            // not a confirmed one, so it's deliberately not used here.
            flags: { where: { vendor_confirmed: true }, select: { flag_type: true } },
          },
        })
      : []

    // Payout only comes from Moja billing — never stored on `call` itself. A call
    // with no matching billing row is simply unpaid/not-yet-converted, not an error.
    //
    // Live-vendor spot check (2026-11-30, Call Sync Media LLC) found the exact
    // trackdrive_call_id -> billing-row-id join below essentially never hits in
    // practice (0 of 79 genuinely-billable calls matched) — whatever id Moja's webhook
    // sends doesn't line up with the id its reporting API returns for the same call.
    // Falls back to phone+same-day for per-row display (tolerates rare same-day,
    // same-number repeat calls). The dollar totals below no longer depend on this join
    // at all, for the same reason.
    let vendorBillingRows: Awaited<ReturnType<typeof getMojaBillingCallsForPeriod>> = []
    if (vendor.moja_publisher_id) {
      const billingRows = await getMojaBillingCallsForPeriod(from, to).catch(() => [])
      vendorBillingRows = billingRows.filter((r) => r.traffic_source_id === vendor.moja_publisher_id)
    }
    const payoutByCallId = new Map(vendorBillingRows.map((r) => [r.id.replace(/^moja_/, ''), r.payout]))
    const phoneLast10 = (s: string | null) => (s || '').replace(/\D/g, '').slice(-10)
    const payoutByPhoneDay = new Map<string, number>()
    for (const r of vendorBillingRows) {
      const key = `${phoneLast10(r.caller_number)}|${(r.created_at || '').slice(0, 10)}`
      if (!payoutByPhoneDay.has(key)) payoutByPhoneDay.set(key, r.payout)
    }

    const rows = calls.map((c) => {
      const idMatch = payoutByCallId.get(c.trackdrive_call_id)
      const fallbackKey = `${phoneLast10(c.caller_number)}|${c.created_at.toISOString().slice(0, 10)}`
      const payout = idMatch ?? payoutByPhoneDay.get(fallbackKey) ?? null
      const payable = payout != null && payout > 0
      return {
        id: c.id,
        date: c.created_at,
        campaign: c.campaign_name,
        caller_number: c.caller_number,
        duration: c.duration,
        status: c.status,
        flagged: c.flags.length > 0,
        flag_types: c.flags.map((f) => f.flag_type),
        payable,
        payout,
      }
    })

    // These totals come straight from Moja's billing data for this vendor+period —
    // not from summing the locally-matched rows above — so the dollar figures are
    // right even for a call that's missing from our own `call` table entirely (a
    // separate, still-open sync-completeness gap: confirmed 2026-11-30, ~half of this
    // vendor's real 30-day call volume never made it into this database at all).
    const payableVendorRows = vendorBillingRows.filter((r) => r.payout > 0)
    const payableCalls = payableVendorRows.length
    const totalPayout = Math.round(payableVendorRows.reduce((sum, r) => sum + r.payout, 0) * 100) / 100

    return NextResponse.json({
      vendor: { id: vendor.id, company_name: vendor.company_name },
      range: { from: from.toISOString(), to: to.toISOString() },
      summary: {
        totalCalls: rows.length,
        payableCalls,
        totalPayout,
        avgPayout: payableCalls > 0 ? Math.round((totalPayout / payableCalls) * 100) / 100 : 0,
      },
      calls: rows,
    })
  } catch (error: any) {
    console.error('Portal calls error:', error?.message ?? error)
    return NextResponse.json({ error: 'Failed to load calls' }, { status: 500 })
  }
}
