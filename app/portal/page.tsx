'use client'

import { useEffect, useMemo, useState } from 'react'
import { useSession, signOut } from 'next-auth/react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { downloadCsv } from './csv'

export const dynamic = 'force-dynamic'

interface CallRow {
  id: string
  date: string
  campaign: string | null
  caller_number: string | null
  duration: number
  status: string
  flagged: boolean
  flag_types: string[]
  payable: boolean
  payout: number | null
}

interface BillingRow {
  id: string
  period_start: string
  period_end: string
  amount: number
  status: string
  paid_at: string | null
  paid_method: string | null
  paid_reference: string | null
  live?: boolean
}

function todayIso() {
  return new Date().toISOString().slice(0, 10)
}
function daysAgoIso(n: number) {
  return new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}
function money(n: number | null) {
  return n == null ? '—' : `$${n.toFixed(2)}`
}

function VendorPicker({ onSelect }: { onSelect: (id: string, name: string) => void }) {
  const [vendors, setVendors] = useState<{ id: string; company_name: string }[]>([])
  useEffect(() => {
    fetch('/api/portal/vendors').then((r) => r.json()).then((d) => setVendors(d.vendors ?? []))
  }, [])
  return (
    <Select onValueChange={(id) => { const v = vendors.find((x) => x.id === id); if (v) onSelect(v.id, v.company_name) }}>
      <SelectTrigger className="w-64">
        <SelectValue placeholder="Select a vendor to view…" />
      </SelectTrigger>
      <SelectContent>
        {vendors.map((v) => (
          <SelectItem key={v.id} value={v.id}>{v.company_name}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function CallLogTab({ vendorId }: { vendorId: string | null }) {
  const [from, setFrom] = useState(daysAgoIso(29))
  const [to, setTo] = useState(todayIso())
  const [data, setData] = useState<{ summary: any; calls: CallRow[] } | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!vendorId) return
    setLoading(true)
    const params = new URLSearchParams({ from, to, vendor_id: vendorId })
    fetch(`/api/portal/calls?${params}`)
      .then((r) => r.json())
      .then((d) => setData(d))
      .finally(() => setLoading(false))
  }, [vendorId, from, to])

  if (!vendorId) return null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="text-xs text-muted-foreground block mb-1">From</label>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        </div>
        <div>
          <label className="text-xs text-muted-foreground block mb-1">To</label>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
        </div>
        <Button
          variant="outline"
          disabled={!data?.calls?.length}
          onClick={() => data && downloadCsv(`calls_${from}_to_${to}.csv`, data.calls)}
        >
          Export CSV
        </Button>
      </div>

      {data?.summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Card><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Total Calls</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{data.summary.totalCalls}</CardContent></Card>
          <Card><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Payable Calls</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{data.summary.payableCalls}</CardContent></Card>
          <Card><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Total Payout</CardTitle></CardHeader><CardContent className="text-2xl font-bold text-green-600">{money(data.summary.totalPayout)}</CardContent></Card>
          <Card><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Avg per Payable Call</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{money(data.summary.avgPayout)}</CardContent></Card>
        </div>
      )}

      <Card>
        <CardContent className="pt-4 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Caller</TableHead>
                <TableHead>Campaign</TableHead>
                <TableHead>Duration</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Flagged</TableHead>
                <TableHead>Payout</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Loading…</TableCell></TableRow>}
              {!loading && data?.calls?.length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">No calls in this range</TableCell></TableRow>}
              {data?.calls?.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>{new Date(c.date).toLocaleString()}</TableCell>
                  <TableCell>{c.caller_number ?? '—'}</TableCell>
                  <TableCell>{c.campaign ?? '—'}</TableCell>
                  <TableCell>{c.duration}s</TableCell>
                  <TableCell><Badge variant="outline">{c.status}</Badge></TableCell>
                  <TableCell>{c.flagged ? <Badge variant="destructive">{c.flag_types.join(', ') || 'Flagged'}</Badge> : <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell className={c.payable ? 'text-green-600 font-medium' : 'text-muted-foreground'}>{c.payable ? money(c.payout) : 'Not Payable'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}

function BillingTab({ vendorId }: { vendorId: string | null }) {
  const [data, setData] = useState<{ summary: any; records: BillingRow[] } | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!vendorId) return
    setLoading(true)
    const params = new URLSearchParams({ vendor_id: vendorId })
    fetch(`/api/portal/billing?${params}`)
      .then((r) => r.json())
      .then((d) => setData(d))
      .finally(() => setLoading(false))
  }, [vendorId])

  if (!vendorId) return null

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button
          variant="outline"
          disabled={!data?.records?.length}
          onClick={() => data && downloadCsv('billing.csv', data.records)}
        >
          Export CSV
        </Button>
      </div>

      {data?.summary && (
        <div className="grid grid-cols-2 gap-3">
          <Card><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Total Paid</CardTitle></CardHeader><CardContent className="text-2xl font-bold text-green-600">{money(data.summary.totalPaid)}</CardContent></Card>
          <Card><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Total Unpaid / Billable</CardTitle></CardHeader><CardContent className="text-2xl font-bold text-amber-600">{money(data.summary.totalUnpaid)}</CardContent></Card>
        </div>
      )}

      <Card>
        <CardContent className="pt-4 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Paid At</TableHead>
                <TableHead>Method</TableHead>
                <TableHead>Reference</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Loading…</TableCell></TableRow>}
              {!loading && data?.records?.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">No billing periods yet</TableCell></TableRow>}
              {data?.records?.map((r) => (
                <TableRow key={r.id} className={r.live ? 'bg-amber-50' : undefined}>
                  <TableCell>
                    {new Date(r.period_start).toLocaleDateString()} – {new Date(r.period_end).toLocaleDateString()}
                    {r.live && <span className="block text-xs text-amber-600">Current — not yet logged by admin</span>}
                  </TableCell>
                  <TableCell>{money(r.amount)}</TableCell>
                  <TableCell><Badge variant={r.status === 'paid' ? 'default' : 'secondary'}>{r.live ? 'pending' : r.status}</Badge></TableCell>
                  <TableCell>{r.paid_at ? new Date(r.paid_at).toLocaleDateString() : '—'}</TableCell>
                  <TableCell>{r.paid_method ?? '—'}</TableCell>
                  <TableCell>{r.paid_reference ?? '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}

export default function PortalPage() {
  const { data: session, status } = useSession()
  const isAdmin = session?.user?.role === 'admin'
  const [adminVendorId, setAdminVendorId] = useState<string | null>(null)
  const [adminVendorName, setAdminVendorName] = useState<string>('')

  const vendorId = useMemo(
    () => (isAdmin ? adminVendorId : (session?.user?.id as string | undefined) ?? null),
    [isAdmin, adminVendorId, session],
  )

  if (status === 'loading') return <div className="p-8 text-muted-foreground">Loading…</div>

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold">
              {isAdmin ? (adminVendorName || 'Vendor Portal') : session?.user?.name}
            </h1>
            <p className="text-sm text-muted-foreground">Your calls and billing, at a glance.</p>
          </div>
          <Button variant="ghost" onClick={() => signOut({ callbackUrl: '/login' })}>Log out</Button>
        </div>

        {isAdmin && (
          <VendorPicker onSelect={(id, name) => { setAdminVendorId(id); setAdminVendorName(name) }} />
        )}

        {(!isAdmin || adminVendorId) && (
          <Tabs defaultValue="calls">
            <TabsList>
              <TabsTrigger value="calls">Call Log</TabsTrigger>
              <TabsTrigger value="billing">Billing</TabsTrigger>
            </TabsList>
            <TabsContent value="calls"><CallLogTab vendorId={vendorId} /></TabsContent>
            <TabsContent value="billing"><BillingTab vendorId={vendorId} /></TabsContent>
          </Tabs>
        )}
      </div>
    </div>
  )
}
