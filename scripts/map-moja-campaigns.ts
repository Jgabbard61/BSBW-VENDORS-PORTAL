/**
 * Idempotent mapping of local campaigns -> Moja campaign IDs.
 *
 * This ONLY sets moja_campaign_id on existing rows matched by their current
 * name. It never creates, deletes, or otherwise mutates campaigns. Re-running
 * it is safe. Local campaigns not listed here (or whose Moja campaign is not
 * live) will simply be hidden from the vendor dashboard by the liveness sync.
 *
 * Moja IDs captured from GET https://external-api.moja-ai.com/api/v1/campaigns.
 */
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

// localCampaignName -> Moja campaign id
const MAPPING: Record<string, string> = {
  'Final Expense RTB': 'campaign_fda1fd8363d443219c6277e675fc7551',
  'Medicare Inbounds': 'campaign_b8c1a58c9e964410944a4b1fc3c4b0dd', // Moja: Medicare RTB
  'Auto Insurance Inbound RTB': 'campaign_ecaac1cc0b9e4fe8b3ad3f9c0296bb19', // Moja: Auto Insurance RTB
  'Home Insurance Inbound RTB': 'campaign_e9a2359bb1c14212b79d6450c65dccc1', // Moja: Home Insurance RTB
  'Roofing Inbounds RTB': 'campaign_5b42b593d2f34bfea50bf33ce22fff96', // Moja: Roofing RTB
  'Pest Control Inbounds RTB': 'campaign_4f031c021fb54e6482dbd6c5cec5f364', // Moja: Pest Control RTB
  'Plumbing Inbounds RTB': 'campaign_da14af6caf804f7f9f091b42a8b66dca', // Moja: Plumbing RTB
  'HVAC Inbounds RTB': 'campaign_def11d9743e1443c95ffb7a0339333d7', // Moja: HVAC RTB
}

async function main() {
  for (const [name, mojaId] of Object.entries(MAPPING)) {
    const res = await prisma.campaign.updateMany({
      where: { name },
      data: { moja_campaign_id: mojaId },
    })
    console.log(`${res.count === 1 ? 'OK  ' : 'MISS'} ${name} -> ${mojaId} (rows=${res.count})`)
  }
  await prisma.$disconnect()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
