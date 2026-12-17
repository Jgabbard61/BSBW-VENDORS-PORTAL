// Fixtures shaped exactly like the real /api/portal/* responses
// (see app/api/portal/calls, billing, vendors route.ts).

export const callsFixture = {
  vendor: { id: 'vendor-1', company_name: 'Acme Leads Co' },
  range: { from: '2026-10-29T00:00:00.000Z', to: '2026-11-27T23:59:59.999Z' },
  summary: { totalCalls: 2, payableCalls: 1, totalPayout: 42.5, avgPayout: 42.5 },
  calls: [
    {
      id: 'call-1',
      date: '2026-11-20T15:04:00.000Z',
      campaign: 'Roofing RTB',
      buyer: 'BuyerCo',
      caller_number: '+15551234567',
      duration: 185,
      status: 'completed',
      flagged: false,
      flag_types: [],
      payable: true,
      payout: 42.5,
    },
    {
      id: 'call-2',
      date: '2026-11-21T09:30:00.000Z',
      campaign: 'Roofing RTB',
      buyer: 'BuyerCo',
      caller_number: '+15559876543',
      duration: 12,
      status: 'completed',
      flagged: true,
      flag_types: ['cold_transfer'],
      payable: false,
      payout: null,
    },
  ],
}

export const billingFixture = {
  vendor: { id: 'vendor-1', company_name: 'Acme Leads Co' },
  summary: { totalPaid: 1200, totalUnpaid: 300 },
  records: [
    {
      id: 'rec-1',
      period_start: '2026-10-01T00:00:00.000Z',
      period_end: '2026-10-31T00:00:00.000Z',
      amount: 1200,
      status: 'paid',
      paid_at: '2026-11-05T00:00:00.000Z',
      paid_method: 'ACH',
      paid_reference: 'REF-1001',
    },
    {
      id: 'rec-2',
      period_start: '2026-11-01T00:00:00.000Z',
      period_end: '2026-11-30T00:00:00.000Z',
      amount: 300,
      status: 'unpaid',
      paid_at: null,
      paid_method: null,
      paid_reference: null,
    },
  ],
}

export const vendorsFixture = {
  vendors: [
    { id: 'vendor-1', company_name: 'Acme Leads Co' },
    { id: 'vendor-2', company_name: 'Second Vendor LLC' },
  ],
}
