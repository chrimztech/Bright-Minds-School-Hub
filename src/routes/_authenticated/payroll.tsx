import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, parsePayLineItems, type PayLineItem } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Plus, Printer, Pencil, Trash2, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/format";
import { EmptyState } from "@/components/EmptyState";
import { PrintOverlay, DocHeader, useSchool } from "@/components/PrintableDoc";
import { useAuth, hasAny, ADMIN_ROLES } from "@/lib/auth";
import { useAcademicYear } from "@/lib/academicYear";

export const Route = createFileRoute("/_authenticated/payroll")({
  head: () => ({ meta: [{ title: "Payroll" }] }),
  component: PayrollPage,
});

function PayrollPage() {
  const qc = useQueryClient();
  const { roles } = useAuth();
  // payroll:reverse (correcting/deleting a recorded payslip) is admin-tier only by default.
  const canReverse = hasAny(roles, ADMIN_ROLES);
  const [periodId, setPeriodId] = useState<string>("");
  const { selectedYear } = useAcademicYear();
  const [openP, setOpenP] = useState(false);
  const [openS, setOpenS] = useState(false);
  const [printSlip, setPrintSlip] = useState<any | null>(null);
  const [editingSlip, setEditingSlip] = useState<any | null>(null);

  const { data: periods = [] } = useQuery({
    queryKey: ["periods"],
    queryFn: () => api.payroll.periods.list(),
  });
  const filteredPeriods = selectedYear
    ? periods.filter((p) => p.periodStart <= selectedYear.endDate && p.periodEnd >= selectedYear.startDate)
    : periods;

  useEffect(() => {
    if (filteredPeriods.length && !filteredPeriods.some((p) => p.id === periodId)) {
      setPeriodId(filteredPeriods[0].id);
    } else if (!filteredPeriods.length) {
      setPeriodId("");
    }
  }, [filteredPeriods]);
  const { data: staff = [] } = useQuery({ queryKey: ["staff-min"], queryFn: () => api.staff.all() });
  const { data: slips = [] } = useQuery({
    queryKey: ["payslips", periodId],
    enabled: !!periodId,
    queryFn: () => api.payroll.payslips.list(periodId),
  });

  const newPeriod = useMutation({
    mutationFn: (f: any) => api.payroll.periods.create(f),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["periods"] }); toast.success("Period added"); setOpenP(false); },
    onError: (e: any) => toast.error(e.message),
  });
  const addSlip = useMutation({
    mutationFn: (f: any) => api.payroll.payslips.create({ ...f, periodId }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["payslips"] }); toast.success("Payslip added"); setOpenS(false); },
    onError: (e: any) => toast.error(e.message),
  });
  const updateSlip = useMutation({
    mutationFn: ({ id, ...f }: any) => api.payroll.payslips.update(id, f),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["payslips"] }); toast.success("Payslip corrected"); setEditingSlip(null); },
    onError: (e: any) => toast.error(e.message),
  });
  const removeSlip = useMutation({
    mutationFn: (id: string) => api.payroll.payslips.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["payslips"] }); toast.success("Payslip deleted"); },
    onError: (e: any) => toast.error(e.message),
  });
  const approvePeriod = useMutation({
    mutationFn: () => api.payroll.periods.approve(periodId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["periods"] }),
  });
  const markPaid = useMutation({
    mutationFn: () => api.payroll.periods.markPaid(periodId),
    // Marking a period paid now also records a Salaries expense — keep Accounts in sync
    // if it's already mounted elsewhere in the app.
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["periods"] }); qc.invalidateQueries({ queryKey: ["expenses"] }); },
  });
  const deletePeriod = useMutation({
    mutationFn: () => api.payroll.periods.delete(periodId),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["periods"] }); setPeriodId(""); toast.success("Period deleted"); },
    onError: (e: any) => toast.error(e.message),
  });

  const totalNet = slips.reduce((a, s) => a + Number(s.netPay), 0);
  const period = periods.find((p) => p.id === periodId);

  return (
    <>
      <PageHeader title="Payroll" description="Staff salaries, allowances and payslips"
        actions={
          <Dialog open={openP} onOpenChange={setOpenP}>
            <DialogTrigger asChild><Button variant="outline"><Plus className="h-4 w-4 mr-1" /> New period</Button></DialogTrigger>
            <PeriodForm onSubmit={(f: any) => newPeriod.mutate(f)} />
          </Dialog>
        } />
      <div className="p-6 space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label>Period</Label>
            <Select value={periodId} onValueChange={setPeriodId}>
              <SelectTrigger className="w-56"><SelectValue placeholder="Select period" /></SelectTrigger>
              <SelectContent>{filteredPeriods.map((p) => <SelectItem key={p.id} value={p.id}>{p.periodLabel}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {period && <Badge variant={period.status === "PAID" ? "default" : "secondary"}>{period.status.toLowerCase()}</Badge>}
          <div className="ml-auto flex gap-2">
            <Dialog open={openS} onOpenChange={setOpenS}>
              <DialogTrigger asChild><Button disabled={!periodId}><Plus className="h-4 w-4 mr-1" /> Add payslip</Button></DialogTrigger>
              <SlipForm staff={staff} onSubmit={(f: any) => addSlip.mutate(f)} />
            </Dialog>
            {period?.status === "DRAFT" && <Button variant="secondary" onClick={() => approvePeriod.mutate()}>Approve</Button>}
            {period?.status === "APPROVED" && <Button onClick={() => markPaid.mutate()}>Mark paid</Button>}
            {canReverse && period?.status === "DRAFT" && slips.length === 0 && (
              <Button size="icon" variant="ghost" title="Delete this draft period"
                onClick={() => { if (confirm(`Delete period "${period.periodLabel}"? This cannot be undone.`)) deletePeriod.mutate(); }}>
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            )}
          </div>
        </div>
        <div className="rounded-lg border bg-card"><Table>
          <TableHeader><TableRow><TableHead>Staff</TableHead><TableHead className="text-right">Basic</TableHead><TableHead className="text-right">Allowances</TableHead><TableHead className="text-right">Deductions</TableHead><TableHead className="text-right">Tax</TableHead><TableHead className="text-right">Net</TableHead><TableHead></TableHead></TableRow></TableHeader>
          <TableBody>
            {slips.length === 0 ? <TableRow><TableCell colSpan={7}><EmptyState message="No payslips for this period." /></TableCell></TableRow> : slips.map((s) => (
              <TableRow key={s.id}>
                <TableCell>{s.staff?.fullName}</TableCell>
                <TableCell className="text-right">{money(s.basic)}</TableCell>
                <TableCell className="text-right">{money(s.allowances)}</TableCell>
                <TableCell className="text-right">{money(s.deductions)}</TableCell>
                <TableCell className="text-right">{money(s.tax)}</TableCell>
                <TableCell className="text-right font-semibold">{money(s.netPay)}</TableCell>
                <TableCell className="whitespace-nowrap">
                  <Button size="icon" variant="ghost" onClick={() => setPrintSlip({ ...s, period })} title="Print"><Printer className="h-4 w-4" /></Button>
                  {canReverse && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setEditingSlip(s)} title="Correct this payslip"><Pencil className="h-4 w-4 mr-1" /> Correct</Button>
                      <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive"
                        onClick={() => { if (confirm(`Reverse the payslip for ${s.staff?.fullName}? It will be removed from this period.`)) removeSlip.mutate(s.id); }}
                        title="Reverse — remove this payslip">
                        <RotateCcw className="h-4 w-4 mr-1" /> Reverse
                      </Button>
                    </>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {slips.length > 0 && <TableRow><TableCell colSpan={5} className="text-right font-semibold">Total net</TableCell><TableCell className="text-right font-bold">{money(totalNet)}</TableCell><TableCell /></TableRow>}
          </TableBody>
        </Table></div>
      </div>
      {printSlip && <PayslipPrint slip={printSlip} onClose={() => setPrintSlip(null)} />}
      {editingSlip && (
        <Dialog open onOpenChange={() => setEditingSlip(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Correct payslip — {editingSlip.staff?.fullName}</DialogTitle></DialogHeader>
            <EditSlipForm slip={editingSlip} onSubmit={(f: any) => updateSlip.mutate({ id: editingSlip.id, ...f })} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function PayslipPrint({ slip, onClose }: { slip: any; onClose: () => void }) {
  const { data: school } = useSchool();
  const allowanceItems = parsePayLineItems(slip.allowanceItems);
  const deductionItems = parsePayLineItems(slip.deductionItems);
  const hasAllowanceItems = allowanceItems.length > 0;
  const hasDeductionItems = deductionItems.length > 0;
  const gross = Number(slip.basic) + Number(slip.allowances);
  const totalDeductions = Number(slip.tax) + Number(slip.deductions);
  const staff = slip.staff ?? {};
  return (
    <PrintOverlay onClose={onClose}>
      <div className="p-10 font-sans">
        <DocHeader school={{ ...school, logoUrl: school?.logoUrl ?? "/logo.png" }} title="Payslip" />
        <div className="grid grid-cols-2 gap-8 text-sm mb-6 rounded-lg bg-gray-50 border border-gray-200 p-5">
          <div className="space-y-0.5">
            <p className="uppercase text-[10px] tracking-widest text-gray-500 mb-1">Employee</p>
            <p className="font-semibold text-lg leading-tight">{staff.fullName}</p>
            {staff.staffNo && <p className="text-xs text-gray-600">Staff No: {staff.staffNo}</p>}
            {staff.roleCategory && <p className="text-xs text-gray-600">{staff.roleCategory}</p>}
            {(staff.bankName || staff.bankAccount) && (
              <p className="text-xs text-gray-600">{[staff.bankName, staff.bankAccount].filter(Boolean).join(" · ")}</p>
            )}
          </div>
          <div className="text-right space-y-0.5 text-xs text-gray-600">
            <p className="text-sm font-semibold text-gray-800">{slip.period?.periodLabel}</p>
            <p><span className="text-gray-500">Pay period:</span> {slip.period?.periodStart} to {slip.period?.periodEnd}</p>
            <p><span className="text-gray-500">Payslip no:</span> {slip.id?.slice(0, 8).toUpperCase()}</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-6 mb-6">
          <div>
            <p className="uppercase text-[10px] tracking-widest text-gray-500 mb-2 border-b-2 border-gray-800 pb-1">Earnings</p>
            <table className="w-full text-sm">
              <tbody>
                <tr className="border-b border-gray-200"><td className="py-2">Basic salary</td><td className="py-2 text-right">{money(slip.basic)}</td></tr>
                {hasAllowanceItems ? (
                  allowanceItems.map((it, i) => (
                    <tr key={i} className="border-b border-gray-200"><td className="py-2">{it.label || "Allowance"}</td><td className="py-2 text-right">{money(it.amount)}</td></tr>
                  ))
                ) : Number(slip.allowances) > 0 ? (
                  <tr className="border-b border-gray-200"><td className="py-2">Allowances</td><td className="py-2 text-right">{money(slip.allowances)}</td></tr>
                ) : null}
                <tr className="font-semibold"><td className="py-2">Gross pay</td><td className="py-2 text-right">{money(gross)}</td></tr>
              </tbody>
            </table>
          </div>
          <div>
            <p className="uppercase text-[10px] tracking-widest text-gray-500 mb-2 border-b-2 border-gray-800 pb-1">Deductions</p>
            <table className="w-full text-sm">
              <tbody>
                <tr className="border-b border-gray-200"><td className="py-2">Tax (PAYE)</td><td className="py-2 text-right">{money(slip.tax)}</td></tr>
                {hasDeductionItems ? (
                  deductionItems.map((it, i) => (
                    <tr key={i} className="border-b border-gray-200"><td className="py-2">{it.label || "Deduction"}</td><td className="py-2 text-right">{money(it.amount)}</td></tr>
                  ))
                ) : Number(slip.deductions) > 0 ? (
                  <tr className="border-b border-gray-200"><td className="py-2">Other</td><td className="py-2 text-right">{money(slip.deductions)}</td></tr>
                ) : null}
                <tr className="font-semibold"><td className="py-2">Total deductions</td><td className="py-2 text-right">{money(totalDeductions)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
        <div className="rounded-lg bg-gray-900 text-white px-6 py-4 flex justify-between items-end">
          <div>
            <p className="uppercase text-[10px] tracking-widest text-gray-300">Net pay</p>
            <p className="font-display text-4xl">{money(slip.netPay)}</p>
          </div>
          <div className="text-xs text-gray-300 text-right">
            <p>Computer-generated payslip.</p>
            <p>Generated {new Date().toLocaleString()}</p>
          </div>
        </div>
      </div>
    </PrintOverlay>
  );
}

function LineItemsEditor({ items, onChange, addLabel }: { items: PayLineItem[]; onChange: (items: PayLineItem[]) => void; addLabel: string }) {
  function update(i: number, patch: Partial<PayLineItem>) {
    onChange(items.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));
  }
  function remove(i: number) {
    onChange(items.filter((_, idx) => idx !== i));
  }
  const total = items.reduce((s, i) => s + Number(i.amount || 0), 0);
  return (
    <div className="space-y-2">
      {items.map((it, i) => (
        <div key={i} className="flex gap-2 items-center">
          <Input
            placeholder="Label (e.g. Transport)"
            value={it.label}
            onChange={(e) => update(i, { label: e.target.value })}
            className="flex-1"
          />
          <Input
            type="number"
            placeholder="Amount"
            value={it.amount}
            onChange={(e) => update(i, { amount: Number(e.target.value) })}
            className="w-28"
          />
          <Button type="button" size="icon" variant="ghost" onClick={() => remove(i)}><X className="h-4 w-4" /></Button>
        </div>
      ))}
      <div className="flex items-center justify-between">
        <Button type="button" size="sm" variant="outline" onClick={() => onChange([...items, { label: "", amount: 0 }])}>
          <Plus className="h-3.5 w-3.5 mr-1" /> {addLabel}
        </Button>
        <span className="text-sm text-muted-foreground">Total: {money(total)}</span>
      </div>
    </div>
  );
}

function PeriodForm({ onSubmit }: any) {
  const [f, setF] = useState({ periodLabel: "", periodStart: "", periodEnd: "" });
  return (
    <DialogContent><DialogHeader><DialogTitle>New payroll period</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div><Label>Label</Label><Input placeholder="e.g. Jun 2026" value={f.periodLabel} onChange={(e) => setF({ ...f, periodLabel: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Start</Label><Input type="date" value={f.periodStart} onChange={(e) => setF({ ...f, periodStart: e.target.value })} /></div>
          <div><Label>End</Label><Input type="date" value={f.periodEnd} onChange={(e) => setF({ ...f, periodEnd: e.target.value })} /></div>
        </div>
      </div>
      <DialogFooter><Button onClick={() => onSubmit(f)} disabled={!f.periodLabel || !f.periodStart || !f.periodEnd}>Save</Button></DialogFooter>
    </DialogContent>
  );
}

function SlipForm({ staff, onSubmit }: any) {
  const [f, setF] = useState({
    staffId: "",
    basic: 0,
    allowanceItems: [{ label: "Allowance", amount: 0 }] as PayLineItem[],
    deductionItems: [] as PayLineItem[],
    tax: 0,
  });
  const totalAllowances = f.allowanceItems.reduce((s, i) => s + Number(i.amount || 0), 0);
  const totalDeductions = f.deductionItems.reduce((s, i) => s + Number(i.amount || 0), 0);
  const net = Number(f.basic) + totalAllowances - totalDeductions - Number(f.tax);
  function submit() {
    const allowanceItems = f.allowanceItems.filter((i) => i.label.trim() || Number(i.amount));
    const deductionItems = f.deductionItems.filter((i) => i.label.trim() || Number(i.amount));
    onSubmit({
      staffId: f.staffId,
      basic: f.basic,
      allowances: allowanceItems.reduce((s, i) => s + Number(i.amount || 0), 0),
      allowanceItems,
      deductions: deductionItems.reduce((s, i) => s + Number(i.amount || 0), 0),
      deductionItems,
      tax: f.tax,
    });
  }
  return (
    <DialogContent className="max-w-lg"><DialogHeader><DialogTitle>Add payslip</DialogTitle></DialogHeader>
      <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
        <div><Label>Staff</Label>
          <Select value={f.staffId} onValueChange={(v) => {
            const s = staff.find((x: any) => x.id === v);
            setF({ ...f, staffId: v, basic: Number(s?.basicSalary ?? 0) });
          }}>
            <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
            <SelectContent>{staff.map((s: any) => <SelectItem key={s.id} value={s.id}>{s.fullName}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Basic salary</Label><Input type="number" value={f.basic} onChange={(e) => setF({ ...f, basic: Number(e.target.value) })} /></div>
          <div><Label>Tax (PAYE)</Label><Input type="number" value={f.tax} onChange={(e) => setF({ ...f, tax: Number(e.target.value) })} /></div>
        </div>
        <div>
          <Label className="mb-1.5 block">Allowances</Label>
          <LineItemsEditor items={f.allowanceItems} onChange={(items) => setF({ ...f, allowanceItems: items })} addLabel="Add allowance" />
        </div>
        <div>
          <Label className="mb-1.5 block">Other deductions</Label>
          <LineItemsEditor items={f.deductionItems} onChange={(items) => setF({ ...f, deductionItems: items })} addLabel="Add deduction" />
        </div>
        <p className="text-sm font-medium border-t pt-3">Net pay: {money(net)}</p>
      </div>
      <DialogFooter><Button onClick={submit} disabled={!f.staffId}>Save</Button></DialogFooter>
    </DialogContent>
  );
}

function EditSlipForm({ slip, onSubmit }: any) {
  const savedAllowanceItems = parsePayLineItems(slip.allowanceItems);
  const savedDeductionItems = parsePayLineItems(slip.deductionItems);
  const [f, setF] = useState({
    basic: slip.basic,
    allowanceItems: savedAllowanceItems.length
      ? savedAllowanceItems
      : Number(slip.allowances) > 0 ? [{ label: "Allowance", amount: Number(slip.allowances) }] : [],
    deductionItems: savedDeductionItems.length
      ? savedDeductionItems
      : Number(slip.deductions) > 0 ? [{ label: "Other", amount: Number(slip.deductions) }] : [],
    tax: slip.tax,
  });
  const totalAllowances = f.allowanceItems.reduce((s, i) => s + Number(i.amount || 0), 0);
  const totalDeductions = f.deductionItems.reduce((s, i) => s + Number(i.amount || 0), 0);
  const net = Number(f.basic) + totalAllowances - totalDeductions - Number(f.tax);
  function submit() {
    const allowanceItems = f.allowanceItems.filter((i) => i.label.trim() || Number(i.amount));
    const deductionItems = f.deductionItems.filter((i) => i.label.trim() || Number(i.amount));
    onSubmit({
      basic: f.basic,
      allowances: allowanceItems.reduce((s, i) => s + Number(i.amount || 0), 0),
      allowanceItems,
      deductions: deductionItems.reduce((s, i) => s + Number(i.amount || 0), 0),
      deductionItems,
      tax: f.tax,
    });
  }
  return (
    <>
      <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Basic salary</Label><Input type="number" value={f.basic} onChange={(e) => setF({ ...f, basic: Number(e.target.value) })} /></div>
          <div><Label>Tax (PAYE)</Label><Input type="number" value={f.tax} onChange={(e) => setF({ ...f, tax: Number(e.target.value) })} /></div>
        </div>
        <div>
          <Label className="mb-1.5 block">Allowances</Label>
          <LineItemsEditor items={f.allowanceItems} onChange={(items) => setF({ ...f, allowanceItems: items })} addLabel="Add allowance" />
        </div>
        <div>
          <Label className="mb-1.5 block">Other deductions</Label>
          <LineItemsEditor items={f.deductionItems} onChange={(items) => setF({ ...f, deductionItems: items })} addLabel="Add deduction" />
        </div>
        <p className="text-sm font-medium border-t pt-3">Net pay: {money(net)}</p>
      </div>
      <DialogFooter><Button onClick={submit}>Save correction</Button></DialogFooter>
    </>
  );
}
