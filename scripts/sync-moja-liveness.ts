/**
 * Standalone Moja liveness sync.
 *
 * Refreshes the moja_live flag on every local campaign against Moja's current
 * live, vendor-facing campaign list. Safe to run on a schedule: if Moja cannot
 * be reached, NOTHING is changed (the dashboard keeps serving last-known state).
 *
 * Run with:
 *   yarn tsx --require dotenv/config scripts/sync-moja-liveness.ts
 */
import { syncMojaLiveness } from '@/lib/moja'
import { prisma } from '@/lib/db'

async function main() {
  const startedAt = new Date().toISOString()
  const result = await syncMojaLiveness()

  if (!result.ok) {
    console.error(
      `[${startedAt}] Moja sync FAILED (nothing changed): ${result.error ?? 'unknown error'}`
    )
    process.exitCode = 1
    return
  }

  const active = await prisma.campaign.findMany({
    where: { is_active: true },
    select: { name: true, moja_live: true },
    orderBy: { name: 'asc' },
  })
  const visible = active.filter((c) => c.moja_live).map((c) => c.name)
  const hidden = active.filter((c) => !c.moja_live).map((c) => c.name)

  console.log(
    `[${startedAt}] Moja sync OK — live on Moja: ${result.liveMojaCount}, ` +
      `marked live: ${result.campaignsMarkedLive}, marked offline: ${result.campaignsMarkedOffline}`
  )
  console.log(`  Visible to vendors (${visible.length}): ${visible.join(', ') || '(none)'}`)
  console.log(`  Hidden (${hidden.length}): ${hidden.join(', ') || '(none)'}`)
}

main()
  .catch((e) => {
    console.error('Moja sync crashed:', e?.message ?? e)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
