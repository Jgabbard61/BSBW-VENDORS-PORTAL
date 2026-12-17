import { prisma } from '@/lib/db'

const MOJA_BASE_URL = process.env.MOJA_BASE_URL || 'https://external-api.moja-ai.com/api/v1'
const MOJA_API_KEY = process.env.MOJA_API_KEY || ''

export interface MojaCampaign {
  id: string
  name: string
  is_active: boolean
  payout: number | null
}

/**
 * A Moja campaign is "internal" (must never be shown to vendors) when its name,
 * case-insensitively, contains the word "internal". This catches both
 * "HVAC RTB (INTERNAL)" and "Pest Control Internal".
 */
export function isInternalMojaCampaign(name: string | null | undefined): boolean {
  if (!name) return false
  return /internal/i.test(name)
}

/**
 * Fetch the raw campaign list from Moja. Throws on any non-OK response or
 * network failure so callers can decide how to handle an outage (we never
 * silently treat a failed fetch as "no campaigns are live").
 */
export async function fetchMojaCampaigns(): Promise<MojaCampaign[]> {
  if (!MOJA_API_KEY) {
    throw new Error('MOJA_API_KEY is not configured')
  }
  const res = await fetch(`${MOJA_BASE_URL}/campaigns`, {
    headers: { Authorization: `Bearer ${MOJA_API_KEY}` },
    cache: 'no-store',
    // guard against a hung connection
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) {
    throw new Error(`Moja /campaigns returned HTTP ${res.status}`)
  }
  const data: any = await res.json()
  const items: any[] = Array.isArray(data)
    ? data
    : data?.campaigns ?? data?.data ?? []
  return items.map((c: any) => ({
    id: String(c?.id ?? ''),
    name: String(c?.name ?? ''),
    is_active: Boolean(c?.is_active),
    payout: typeof c?.payout === 'number' ? c.payout : c?.payout != null ? Number(c.payout) || null : null,
  }))
}

export interface MojaSyncResult {
  ok: boolean
  liveMojaCount: number
  campaignsMarkedLive: number
  campaignsMarkedOffline: number
  campaignsCreated: number
  error?: string
}

/**
 * Full sync against Moja's current campaign list — not just a liveness flag
 * flip. For every non-internal Moja campaign:
 *  - If a local row is already linked (moja_campaign_id), refresh moja_live and
 *    payout from Moja (Moja is the source of truth for payout going forward).
 *    industry/call_type/description/etc are NEVER touched here — those are
 *    admin-owned (set via admin-dashboard's Campaigns tab) and would otherwise
 *    get silently clobbered on every sync.
 *  - If no local row is linked but one already exists with a matching name
 *    (e.g. a campaign set up locally before this sync existed), link it by
 *    name instead of creating a duplicate.
 *  - Otherwise, create a new local row from Moja's own fields only (name,
 *    payout, is_active) so a brand-new Moja campaign shows up to vendors
 *    immediately with whatever Moja provides — industry/call_type/payout_type/
 *    concurrency_cap/hours_of_operation/zip_codes are left null until an admin
 *    fills them in. Vendor-facing views must only render a field once it's set.
 *
 * Local campaigns with no Moja mapping at all are always marked offline
 * (hidden), which is the correct, conservative default.
 *
 * If the Moja fetch fails we DO NOT touch any flags or create anything, so a
 * transient Moja outage never blanks (or duplicates into) the vendor dashboard.
 */
export async function syncMojaLiveness(): Promise<MojaSyncResult> {
  let mojaCampaigns: MojaCampaign[]
  try {
    mojaCampaigns = (await fetchMojaCampaigns()).filter((c) => c.id && !isInternalMojaCampaign(c.name))
  } catch (e: any) {
    return {
      ok: false,
      liveMojaCount: 0,
      campaignsMarkedLive: 0,
      campaignsMarkedOffline: 0,
      campaignsCreated: 0,
      error: e?.message ?? String(e),
    }
  }

  const liveIds = new Set(mojaCampaigns.filter((c) => c.is_active).map((c) => c.id))
  const mojaById = new Map(mojaCampaigns.map((c) => [c.id, c]))

  const localCampaigns = await prisma.campaign.findMany({
    select: { id: true, name: true, moja_campaign_id: true, moja_live: true },
  })
  const localByMojaId = new Map(localCampaigns.filter((c) => c.moja_campaign_id).map((c) => [c.moja_campaign_id as string, c]))
  const localByNameLower = new Map(localCampaigns.filter((c) => !c.moja_campaign_id).map((c) => [c.name.toLowerCase(), c]))

  const now = new Date()
  let markedLive = 0
  let markedOffline = 0
  let created = 0

  // 1. Existing local campaigns (whether or not they're Moja-linked yet).
  for (const c of localCampaigns) {
    const shouldBeLive = !!c.moja_campaign_id && liveIds.has(c.moja_campaign_id)
    if (shouldBeLive && !c.moja_live) markedLive++
    if (!shouldBeLive && c.moja_live) markedOffline++
    const mojaRow = c.moja_campaign_id ? mojaById.get(c.moja_campaign_id) : undefined
    await prisma.campaign.update({
      where: { id: c.id },
      data: {
        moja_live: shouldBeLive,
        moja_synced_at: now,
        ...(mojaRow?.payout != null ? { payout: mojaRow.payout } : {}),
      },
    })
  }

  // 2. Moja campaigns with no local row at all — link by name if one already
  // exists unlinked, otherwise create fresh from Moja's own fields only.
  for (const mc of mojaCampaigns) {
    if (localByMojaId.has(mc.id)) continue // already handled above

    const unlinkedMatch = localByNameLower.get(mc.name.toLowerCase())
    if (unlinkedMatch) {
      await prisma.campaign.update({
        where: { id: unlinkedMatch.id },
        data: {
          moja_campaign_id: mc.id,
          moja_live: mc.is_active,
          moja_synced_at: now,
          ...(mc.payout != null ? { payout: mc.payout } : {}),
        },
      })
      if (mc.is_active) markedLive++
      continue
    }

    await prisma.campaign.create({
      data: {
        name: mc.name,
        payout: mc.payout ?? 0,
        is_active: true,
        moja_campaign_id: mc.id,
        moja_live: mc.is_active,
        moja_synced_at: now,
      },
    })
    created++
    if (mc.is_active) markedLive++
  }

  return {
    ok: true,
    liveMojaCount: liveIds.size,
    campaignsMarkedLive: markedLive,
    campaignsMarkedOffline: markedOffline,
    campaignsCreated: created,
  }
}

// Longest a vendor-facing page load will WAIT for an in-progress sync before it
// proceeds with the last-known liveness state. The sync itself keeps running in
// the background and its result is applied for the next read, so a slow Moja
// never blocks the dashboard.
const SYNC_WAIT_CAP_MS = 4000

// Shared in-flight sync. While one sync is running, every other caller in this
// server process (homepage + apply page + campaigns API during the same page
// load) reuses this single promise instead of firing its own Moja request.
let inFlightSync: Promise<MojaSyncResult> | null = null

function runDedupedSync(): Promise<MojaSyncResult> {
  if (inFlightSync) return inFlightSync
  inFlightSync = syncMojaLiveness().finally(() => {
    inFlightSync = null
  })
  return inFlightSync
}

/**
 * Refresh of moja_live used by vendor-facing reads. Every page load / refresh
 * triggers a sync (there is no staleness window), but:
 *  - concurrent calls during the same page load share ONE Moja request
 *    (homepage, apply page and the campaigns API will not each hit Moja), and
 *  - the caller waits at most SYNC_WAIT_CAP_MS; if Moja is slower than that the
 *    page proceeds with the last-known state while the sync finishes in the
 *    background and is applied to the next read.
 *
 * Any failure is swallowed and no flags are touched (see syncMojaLiveness), so
 * the dashboard keeps serving the last-known liveness state and never blanks
 * out on a Moja outage.
 */
export async function ensureFreshMojaLiveness(): Promise<void> {
  try {
    const sync = runDedupedSync()
    // Keep a handler on the promise so an eventual rejection never surfaces as
    // an unhandled rejection when we stop waiting on it below.
    sync.catch(() => {})
    let timer: ReturnType<typeof setTimeout> | undefined
    const cap = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, SYNC_WAIT_CAP_MS)
    })
    await Promise.race([sync.then(() => undefined), cap])
    if (timer) clearTimeout(timer)
  } catch {
    // best-effort only
  }
}

// ============================================================
// Per-call billing data for the vendor portal's Call Log tab. Ported from
// bsbw-admin-dashboard's lib/moja.ts getMojaBillingCallsForPeriod — same endpoint,
// same field mapping, same "only revenue_paid_out > 0 is billable" rule — so a
// payout number shown here always matches what the admin side (and Moja's own
// invoice) would show for the same call. Note the `X-API-Key` header here (not the
// `Bearer` token used by fetchMojaCampaigns above): this is the reporting API,
// which authenticates differently from the campaigns API.
// ============================================================

export interface MojaBillingCallRow {
  id: string // "moja_<raw moja call id>" — strip the prefix to match call.trackdrive_call_id
  created_at: string
  offer: string
  offer_id: string
  buyer: string
  traffic_source: string
  traffic_source_id: string // publisher_id — matches vendor_profile.moja_publisher_id
  caller_number: string
  total_duration: number
  payout: number // publisher_paid_out
  revenue: number // revenue_paid_out
}

const MOJA_PAGE_LIMIT = 200
const MOJA_MAX_PAGES = 50
const MOJA_MAX_CONCURRENT = 8
const BILLING_CACHE_TTL_MS = 60_000

let mojaActive = 0
const mojaQueue: (() => void)[] = []
async function withMojaSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (mojaActive >= MOJA_MAX_CONCURRENT) await new Promise<void>((resolve) => mojaQueue.push(resolve))
  mojaActive++
  try {
    return await fn()
  } finally {
    mojaActive--
    mojaQueue.shift()?.()
  }
}

async function mojaReportingPost<T = any>(endpoint: string, body: Record<string, any>): Promise<T> {
  const res = await fetch(`${MOJA_BASE_URL}/${endpoint}`, {
    method: 'POST',
    headers: { 'X-API-Key': MOJA_API_KEY, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    console.error(`Moja API error: ${res.status} ${res.statusText} (POST ${endpoint})`, text.slice(0, 300))
    throw new Error(`Moja API error: ${res.status}`)
  }
  return res.json()
}

const mojaNum = (v: any): number => {
  const n = typeof v === 'number' ? v : parseFloat(v)
  return Number.isFinite(n) ? n : 0
}
const round2 = (n: number) => Math.round(n * 100) / 100

// Moja accepts 'YYYY-MM-DD HH:MM:SS'; UTC bounds + timezone=UTC.
function mojaDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
}

const billingCache = new Map<string, { at: number; promise: Promise<MojaBillingCallRow[]> }>()

export async function getMojaBillingCallsForPeriod(from: Date, to: Date): Promise<MojaBillingCallRow[]> {
  const key = `${from.toISOString()}|${to.toISOString()}`
  const now = Date.now()
  for (const [k, v] of billingCache) if (now - v.at > BILLING_CACHE_TTL_MS) billingCache.delete(k)
  const hit = billingCache.get(key)
  if (hit) return hit.promise

  const promise = fetchMojaBillingCalls(from, to)
  billingCache.set(key, { at: now, promise })
  promise.catch(() => billingCache.delete(key))
  return promise
}

async function fetchMojaBillingCalls(from: Date, to: Date): Promise<MojaBillingCallRow[]> {
  const fetchPage = (offset: number) =>
    withMojaSlot(() =>
      mojaReportingPost<any>('reporting/calls/query', {
        start_date: mojaDateTime(from),
        end_date: mojaDateTime(to),
        timezone: 'UTC',
        limit: MOJA_PAGE_LIMIT,
        offset,
      })
    )

  const first = await fetchPage(0)
  const pages: any[] = [first]
  const total = Number(first?.meta?.total)
  if (first?.meta?.has_more) {
    if (Number.isFinite(total) && total > 0) {
      const offsets: number[] = []
      for (let off = MOJA_PAGE_LIMIT; off < total && offsets.length < MOJA_MAX_PAGES - 1; off += MOJA_PAGE_LIMIT) offsets.push(off)
      pages.push(...(await Promise.all(offsets.map(fetchPage))))
    } else {
      let res = first
      while (res?.meta?.has_more && pages.length < MOJA_MAX_PAGES) {
        res = await fetchPage(res.meta.next_offset ?? pages.length * MOJA_PAGE_LIMIT)
        pages.push(res)
      }
    }
  }

  const out: MojaBillingCallRow[] = []
  const seen = new Set<string>()
  for (const res of pages) {
    const rows: any[] = res?.data ?? []
    for (const call of rows) {
      if (seen.has(String(call.id))) continue
      seen.add(String(call.id))
      const rev = mojaNum(call.revenue_paid_out)
      if (rev <= 0) continue
      const pay = mojaNum(call.publisher_paid_out)
      out.push({
        id: `moja_${call.id}`,
        created_at: call.effective_call_time_utc || call.effective_call_time || '',
        offer: call.campaign_name || 'Unknown',
        offer_id: String(call.campaign_id ?? ''),
        buyer: call.buyer_name || 'Unknown',
        traffic_source: call.publisher_name || 'Unknown Vendor',
        traffic_source_id: call.publisher_id != null ? String(call.publisher_id) : '',
        caller_number: call.inbound_from || '',
        total_duration: mojaNum(call.inbound_duration),
        payout: round2(pay),
        revenue: round2(rev),
      })
    }
  }

  return out
}
