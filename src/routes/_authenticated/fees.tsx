import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, type Payment } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Plus, Printer, Trash2, Receipt, Pencil, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/format";
import { downloadCsv } from "@/lib/csv";
import { PrintOverlay, DocHeader, useSchool } from "@/components/PrintableDoc";
import { ReceiptPrint } from "@/components/ReceiptPrint";
import { ExportActions } from "@/components/ExportActions";
import { useAuth, hasAny, hasPermission, ADMIN_ROLES } from "@/lib/auth";
import { useAcademicYear } from "@/lib/academicYear";
import { usePagination } from "@/hooks/use-pagination";
import { PaginationBar } from "@/components/PaginationBar";
import { BalanceBroughtForward } from "@/components/BalanceBroughtForward";

export const Route = createFileRoute("/_authenticated/fees")({
  head: () => ({ meta: [{ title: "Fees & payments" }] }),
  component: Fees,
});

function Fees() {
  const { data: pending = [] } = useQuery({
    queryKey: ["payments-pending"],
    queryFn: () => api.fees.payments.pending(),
  });
  return (
    <>
      <PageHeader
        title="Fees & payments"
        description="Manage invoices, record payments, track balances"
      />
      <div className="p-6">
        <Tabs defaultValue="invoices">
          <TabsList className="no-print">
            <TabsTrigger value="invoices">Invoices</TabsTrigger>
            <TabsTrigger value="payments">Payments</TabsTrigger>
            <TabsTrigger value="pending">
              Pending confirmations
              {pending.length > 0 && (
                <Badge className="ml-1.5" variant="secondary">
                  {pending.length}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="items">Fee items</TabsTrigger>
          </TabsList>
          <TabsContent value="invoices">
            <InvoicesTab />
          </TabsContent>
          <TabsContent value="payments">
            <PaymentsTab />
          </TabsContent>
          <TabsContent value="pending">
            <PendingPaymentsTab />
          </TabsContent>
          <TabsContent value="items">
            <FeeItemsTab />
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}

function InvoicesTab() {
  const qc = useQueryClient();
  const { roles } = useAuth();
  const canReverse = hasAny(roles, ADMIN_ROLES);
  const [open, setOpen] = useState(false);
  const [printId, setPrintId] = useState<string | null>(null);
  const [termFilter, setTermFilter] = useState("");
  const [gradeFilter, setGradeFilter] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [pupilFilter, setPupilFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkCategory, setBulkCategory] = useState("");
  const { selectedYearId: yearFilter } = useAcademicYear();
  const { data: terms = [] } = useQuery({
    queryKey: ["terms-all"],
    queryFn: () => api.academicYears.terms.all(),
  });
  const { data: classes = [] } = useQuery({
    queryKey: ["classes-fee-filter"],
    queryFn: () => api.classes.list(),
  });
  const grades = Array.from(new Map(classes.map((c) => [c.name, c])).values());
  const classesInGrade = gradeFilter ? classes.filter((c) => c.name === gradeFilter) : classes;
  const { data = [] } = useQuery({
    queryKey: ["invoices", termFilter, gradeFilter, classFilter, pupilFilter, yearFilter, categoryFilter],
    queryFn: () =>
      api.fees.invoices.list({
        termId: termFilter || undefined,
        grade: gradeFilter || undefined,
        classId: classFilter || undefined,
        pupilId: pupilFilter || undefined,
        academicYearId: yearFilter || undefined,
        category: categoryFilter || undefined,
      }),
  });
  const { data: pupils = [] } = useQuery({
    queryKey: ["pupils-pick2"],
    queryFn: () => api.pupils.all(),
  });
  // The actual amount charged is whatever "Administrative Late Fee" is set to under Fee
  // items — fetched here purely so the button's own label/tooltip can say the real
  // current amount instead of a hardcoded figure that stops matching reality the moment
  // someone edits it.
  const { data: feeItems = [] } = useQuery({
    queryKey: ["fee_items"],
    queryFn: () => api.fees.items.list(),
  });
  const lateFeeAmount = feeItems.find((i) => i.category === "LATE_FEE")?.amount;
  const {
    pageItems: pagedInvoices,
    page,
    setPage,
    totalPages,
    pageSize,
    total,
  } = usePagination(
    data,
    25,
    `${termFilter}-${gradeFilter}-${classFilter}-${pupilFilter}-${yearFilter}-${categoryFilter}`,
  );
  const create = useMutation({
    mutationFn: (f: any) =>
      api.fees.invoices.create({
        pupilId: f.pupilId,
        description: f.description,
        total: f.total,
        dueDate: f.dueDate || undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["invoices"] });
      toast.success("Invoice created");
      setOpen(false);
    },
    onError: (e: any) => toast.error(e.message),
  });
  const applyLateFees = useMutation({
    mutationFn: () => api.fees.invoices.applyLateFees(),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ["invoices"] });
      qc.invalidateQueries({ queryKey: ["fee_items"] });
      // Report the amount the server actually charged (created[0].total) rather than a
      // hardcoded figure — every created invoice carries the same "Administrative Late
      // Fee" amount that was in effect the moment this ran.
      toast.success(
        created.length === 0
          ? "No overdue invoices needed a late fee"
          : `Charged ${money(created[0].total)} administrative fee on ${created.length} overdue invoice${created.length !== 1 ? "s" : ""}`,
      );
    },
    onError: (e: any) => toast.error(e.message),
  });
  const deleteInvoice = useMutation({
    mutationFn: (id: string) => api.fees.invoices.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["invoices"] });
      toast.success("Invoice deleted");
    },
    onError: (e: any) => toast.error(e.message),
  });
  const recategorize = useMutation({
    mutationFn: ({ id, category }: { id: string; category: string }) => api.fees.invoices.setCategory(id, category),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["invoices"] }),
    onError: (e: any) => toast.error(e.message),
  });
  const recategorizeBulk = useMutation({
    mutationFn: ({ ids, category }: { ids: string[]; category: string }) => api.fees.invoices.setCategoryBulk(ids, category),
    onSuccess: (_, { ids }) => {
      qc.invalidateQueries({ queryKey: ["invoices"] });
      toast.success(`Recategorized ${ids.length} invoice${ids.length !== 1 ? "s" : ""}`);
      setSelected(new Set());
      setBulkCategory("");
    },
    onError: (e: any) => toast.error(e.message),
  });
  const [f, setF] = useState({ pupilId: "", description: "", total: 0, dueDate: "" });

  function exportCsv() {
    downloadCsv(
      `invoices-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Invoice", "Pupil", "Description", "Category", "Total", "Paid", "Balance", "Status"],
      data.map((i) => [
        i.invoiceNo,
        i.pupil?.fullName ?? "",
        i.description ?? "",
        categoryLabel(invoiceCategory(i)),
        Number(i.total),
        Number(i.paid),
        Number(i.total) - Number(i.paid),
        i.status,
      ]),
    );
  }

  return (
    <div className="space-y-3 pt-4">
      {yearFilter && <BalanceBroughtForward academicYearId={yearFilter} />}
      {/* Filters */}
      <div className="no-print flex flex-wrap items-end gap-3">
        <div>
          <Label className="text-sm">Term</Label>
          <Select value={termFilter} onValueChange={setTermFilter}>
            <SelectTrigger className="w-48">
              <SelectValue placeholder="All terms" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All terms</SelectItem>
              {terms.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                  {t.academicYear ? ` — ${t.academicYear.name}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-sm">Grade</Label>
          <Select
            value={gradeFilter}
            onValueChange={(v) => {
              setGradeFilter(v);
              setClassFilter("");
            }}
          >
            <SelectTrigger className="w-40">
              <SelectValue placeholder="All grades" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All grades</SelectItem>
              {grades.map((c) => (
                <SelectItem key={c.name} value={c.name}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-sm">Class</Label>
          <Select value={classFilter} onValueChange={setClassFilter}>
            <SelectTrigger className="w-48">
              <SelectValue placeholder="All classes" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All classes</SelectItem>
              {classesInGrade.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                  {c.stream ? " " + c.stream : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-sm">Pupil</Label>
          <Select value={pupilFilter} onValueChange={setPupilFilter}>
            <SelectTrigger className="w-56">
              <SelectValue placeholder="All pupils" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All pupils</SelectItem>
              {pupils.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.fullName} ({p.admissionNo})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-sm">Category</Label>
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="w-48">
              <SelectValue placeholder="All categories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All categories</SelectItem>
              {FEE_CATEGORIES.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {(termFilter || gradeFilter || classFilter || pupilFilter || categoryFilter) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setTermFilter("");
              setGradeFilter("");
              setClassFilter("");
              setPupilFilter("");
              setCategoryFilter("");
            }}
          >
            Clear filters
          </Button>
        )}
        <span className="ml-auto text-sm text-muted-foreground">
          {data.length} invoice{data.length !== 1 ? "s" : ""}
        </span>
      </div>
      {canReverse && selected.size > 0 && (
        <div className="no-print flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2">
          <span className="text-sm font-medium">{selected.size} selected</span>
          <span className="text-sm text-muted-foreground">
            Useful for invoices created before the category filter existed — set them all at once.
          </span>
          <Select value={bulkCategory} onValueChange={setBulkCategory}>
            <SelectTrigger className="w-48 ml-auto"><SelectValue placeholder="Set category to…" /></SelectTrigger>
            <SelectContent>
              {FEE_CATEGORIES.map((c) => (
                <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            disabled={!bulkCategory || recategorizeBulk.isPending}
            onClick={() => recategorizeBulk.mutate({ ids: Array.from(selected), category: bulkCategory })}
          >
            Apply
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
        </div>
      )}
      <div className="no-print flex justify-end gap-2">
        <ExportActions onDownload={exportCsv} />
        <Button
          variant="outline"
          onClick={() => applyLateFees.mutate()}
          disabled={applyLateFees.isPending}
          title={
            lateFeeAmount != null
              ? `Charges a ${money(lateFeeAmount)} administrative fee (set under Fee items → Administrative Late Fee) on invoices past their due date that haven't been fully paid`
              : "Charges an administrative fee (configurable under Fee items → Administrative Late Fee) on invoices past their due date that haven't been fully paid"
          }
        >
          {applyLateFees.isPending ? "Checking…" : "Apply late fees"}
        </Button>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="h-4 w-4 mr-1" />
              New invoice
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New invoice</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div>
                <Label>Pupil</Label>
                <Select value={f.pupilId} onValueChange={(v) => setF({ ...f, pupilId: v })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    {pupils.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.fullName} ({p.admissionNo})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Description</Label>
                <Input
                  value={f.description}
                  onChange={(e) => setF({ ...f, description: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Amount</Label>
                  <Input
                    type="number"
                    value={f.total}
                    onChange={(e) => setF({ ...f, total: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <Label>Due date</Label>
                  <Input
                    type="date"
                    value={f.dueDate}
                    onChange={(e) => setF({ ...f, dueDate: e.target.value })}
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button
                onClick={() => create.mutate(f)}
                disabled={!f.pupilId || !f.total || create.isPending}
              >
                {create.isPending ? "Creating…" : "Create"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              {canReverse && (
                <TableHead className="no-print w-10">
                  <Checkbox
                    checked={pagedInvoices.length > 0 && pagedInvoices.every((i) => selected.has(i.id))}
                    onCheckedChange={(checked) =>
                      setSelected((prev) => {
                        const next = new Set(prev);
                        pagedInvoices.forEach((i) => (checked === true ? next.add(i.id) : next.delete(i.id)));
                        return next;
                      })
                    }
                  />
                </TableHead>
              )}
              <TableHead>Invoice</TableHead>
              <TableHead>Pupil</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Total</TableHead>
              <TableHead>Paid</TableHead>
              <TableHead>Balance</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="no-print"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.length === 0 ? (
              <TableRow>
                <TableCell colSpan={canReverse ? 10 : 9} className="text-center text-muted-foreground py-8">
                  No invoices.
                </TableCell>
              </TableRow>
            ) : (
              pagedInvoices.map((i) => (
                <TableRow key={i.id}>
                  {canReverse && (
                    <TableCell className="no-print">
                      <Checkbox
                        checked={selected.has(i.id)}
                        onCheckedChange={(checked) =>
                          setSelected((prev) => {
                            const next = new Set(prev);
                            if (checked === true) next.add(i.id); else next.delete(i.id);
                            return next;
                          })
                        }
                      />
                    </TableCell>
                  )}
                  <TableCell className="font-mono text-xs">{i.invoiceNo}</TableCell>
                  <TableCell>{i.pupil?.fullName}</TableCell>
                  <TableCell>{i.description ?? "—"}</TableCell>
                  <TableCell>
                    {canReverse ? (
                      <Select
                        value={invoiceCategory(i)}
                        onValueChange={(v) => recategorize.mutate({ id: i.id, category: v })}
                      >
                        <SelectTrigger className="h-7 w-40 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {FEE_CATEGORIES.map((c) => (
                            <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <Badge variant="outline">{categoryLabel(invoiceCategory(i))}</Badge>
                    )}
                  </TableCell>
                  <TableCell>{money(i.total)}</TableCell>
                  <TableCell>{money(i.paid)}</TableCell>
                  <TableCell>{money(Number(i.total) - Number(i.paid))}</TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        i.status === "PAID"
                          ? "default"
                          : i.status === "PARTIAL"
                            ? "secondary"
                            : "destructive"
                      }
                    >
                      {i.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="no-print flex items-center gap-1">
                    <Button size="icon" variant="ghost" onClick={() => setPrintId(i.id)}>
                      <Printer className="h-4 w-4" />
                    </Button>
                    {canReverse && Number(i.paid) === 0 && (
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Delete invoice (only available while unpaid)"
                        onClick={() => {
                          if (confirm(`Delete invoice ${i.invoiceNo}? This cannot be undone.`))
                            deleteInvoice.mutate(i.id);
                        }}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <PaginationBar
        page={page}
        totalPages={totalPages}
        total={total}
        pageSize={pageSize}
        onPageChange={setPage}
      />
      {printId && <InvoicePrint id={printId} onClose={() => setPrintId(null)} />}
    </div>
  );
}

function InvoicePrint({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: school } = useSchool();
  const { data: inv } = useQuery({
    queryKey: ["invoice-print", id],
    queryFn: () => api.fees.invoices.get(id),
  });
  const { data: payments = [] } = useQuery({
    queryKey: ["invoice-pays", id],
    queryFn: () => api.fees.payments.list({ invoiceId: id }),
  });
  if (!inv) return null;
  const balance = Number(inv.total) - Number(inv.paid);
  return (
    <PrintOverlay onClose={onClose}>
      <div className="p-10 font-sans">
        <DocHeader
          school={{ ...school, logoUrl: school?.logoUrl ?? "/logo.png" }}
          title="Invoice"
        />
        <div className="grid grid-cols-2 gap-8 text-sm mb-8">
          <div>
            <p className="uppercase text-[10px] tracking-widest text-gray-500 mb-1">Billed to</p>
            <p className="font-semibold text-lg">{inv.pupil?.fullName}</p>
            <p className="text-gray-600">Adm #: {inv.pupil?.admissionNo}</p>
            <p className="text-gray-600">
              {inv.pupil?.schoolClass?.name ?? ""} {inv.pupil?.schoolClass?.stream ?? ""}
            </p>
          </div>
          <div className="text-right">
            <p>
              <span className="text-gray-500">Invoice no:</span>{" "}
              <span className="font-mono">{inv.invoiceNo}</span>
            </p>
            {inv.createdAt && (
              <p>
                <span className="text-gray-500">Issued:</span>{" "}
                {new Date(inv.createdAt).toLocaleDateString()}
              </p>
            )}
            {inv.dueDate && (
              <p>
                <span className="text-gray-500">Due:</span> {inv.dueDate}
              </p>
            )}
            <p
              className="mt-2 inline-block px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider"
              style={{
                background:
                  inv.status === "PAID"
                    ? "#dcfce7"
                    : inv.status === "PARTIAL"
                      ? "#fef3c7"
                      : "#fee2e2",
                color:
                  inv.status === "PAID"
                    ? "#166534"
                    : inv.status === "PARTIAL"
                      ? "#92400e"
                      : "#991b1b",
              }}
            >
              {inv.status}
            </p>
          </div>
        </div>
        <table className="w-full text-sm border-collapse mb-8">
          <thead>
            <tr className="border-b-2 border-black text-left">
              <th className="py-2">Description</th>
              <th className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-gray-200">
              <td className="py-3">{inv.description || "School fees"}</td>
              <td className="py-3 text-right">{money(inv.total)}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td className="pt-4 text-right text-gray-500">Subtotal</td>
              <td className="pt-4 text-right">{money(inv.total)}</td>
            </tr>
            <tr>
              <td className="text-right text-gray-500">Paid</td>
              <td className="text-right">{money(inv.paid)}</td>
            </tr>
            <tr className="text-lg font-bold">
              <td className="pt-2 text-right">Balance due</td>
              <td className="pt-2 text-right">{money(balance)}</td>
            </tr>
          </tfoot>
        </table>
        {payments.length > 0 && (
          <div className="mb-8">
            <p className="uppercase text-[10px] tracking-widest text-gray-500 mb-2">
              Payment history
            </p>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-gray-300 text-left text-gray-500">
                  <th className="py-1">Date</th>
                  <th>Receipt</th>
                  <th>Method</th>
                  <th>Reference</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} className="border-b border-gray-100">
                    <td className="py-1">{p.paidOn}</td>
                    <td className="font-mono">{p.receiptNo}</td>
                    <td>{p.method}</td>
                    <td>{p.reference ?? "—"}</td>
                    <td className="text-right">{money(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-gray-300 pt-6 text-xs text-gray-500 flex justify-between">
          <p>Thank you for partnering with us in your child's education.</p>
          <p>Generated {new Date().toLocaleString()}</p>
        </div>
      </div>
    </PrintOverlay>
  );
}

function PaymentsTab() {
  const qc = useQueryClient();
  const { roles } = useAuth();
  // fees:reverse (correcting/deleting a recorded payment) is admin-tier only by default —
  // Accountants keep fees:collect for normal collection but can't rewrite payment history.
  const canReverse = hasAny(roles, ADMIN_ROLES);
  const [open, setOpen] = useState(false);
  const [receiptFor, setReceiptFor] = useState<Payment | null>(null);
  const [editing, setEditing] = useState<Payment | null>(null);
  const [pupilFilter, setPupilFilter] = useState("");
  const [gradeFilter, setGradeFilter] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const { selectedYearId: yearFilter } = useAcademicYear();
  const { data: allPupils = [] } = useQuery({
    queryKey: ["pupils-pay-filter"],
    queryFn: () => api.pupils.all(),
  });
  const { data: classes = [] } = useQuery({
    queryKey: ["classes-fee-filter"],
    queryFn: () => api.classes.list(),
  });
  const grades = Array.from(new Map(classes.map((c) => [c.name, c])).values());
  const classesInGrade = gradeFilter ? classes.filter((c) => c.name === gradeFilter) : classes;
  const { data = [] } = useQuery({
    queryKey: ["payments", pupilFilter, gradeFilter, classFilter, yearFilter],
    queryFn: () =>
      api.fees.payments.list({
        pupilId: pupilFilter || undefined,
        grade: gradeFilter || undefined,
        classId: classFilter || undefined,
        academicYearId: yearFilter || undefined,
      }),
  });
  // Canteen purchases are their own point-of-sale entity, not a Payment against an invoice
  // (a canteen sale can be a walk-in with no pupil at all) — but the money is real, so it
  // belongs in this list alongside fee payments rather than only showing up in the Accounts
  // income total.
  const { data: canteenSales = [] } = useQuery({
    queryKey: ["canteen-sales-payments"],
    queryFn: () => api.canteen.sales.list(),
  });
  // Canteen sales have no term/year tag of their own — when a Year filter narrows this view
  // they're left out rather than shown against the wrong (or every) year, same as Accounts
  // Income does for the same reason.
  const filteredCanteenSales = yearFilter
    ? []
    : canteenSales.filter((s) => {
        if (pupilFilter) return s.pupil?.id === pupilFilter;
        if (classFilter) return s.pupil?.schoolClass?.id === classFilter;
        if (gradeFilter) return s.pupil?.schoolClass?.name === gradeFilter;
        return true;
      });
  type PaymentRow =
    | { source: "fee"; date: string; payment: Payment }
    | { source: "canteen"; date: string; sale: (typeof canteenSales)[number] };
  const combinedRows: PaymentRow[] = [
    ...data.map((p): PaymentRow => ({ source: "fee", date: p.paidOn, payment: p })),
    ...filteredCanteenSales.map((s): PaymentRow => ({
      source: "canteen",
      date: s.servedOn,
      sale: s,
    })),
  ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const { data: invoices = [] } = useQuery({
    queryKey: ["invoices-open"],
    queryFn: () => api.fees.invoices.list(),
  });
  const openInvoices = invoices.filter((i) => i.status !== "PAID" && i.status !== "CANCELLED");
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const filteredInvoices = openInvoices.filter((i) => {
    const s = invoiceSearch.toLowerCase().trim();
    return (
      !s ||
      i.pupil?.fullName?.toLowerCase().includes(s) ||
      i.pupil?.admissionNo?.toLowerCase().includes(s) ||
      i.invoiceNo?.toLowerCase().includes(s)
    );
  });
  const {
    pageItems: pagedPayments,
    page,
    setPage,
    totalPages,
    pageSize,
    total,
  } = usePagination(
    combinedRows,
    25,
    `${pupilFilter}-${gradeFilter}-${classFilter}-${yearFilter}`,
  );
  const create = useMutation({
    mutationFn: (f: any) =>
      api.fees.payments.create({
        invoiceId: f.invoiceId,
        amount: f.amount,
        method: f.method,
        reference: f.reference || undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["payments"] });
      qc.invalidateQueries({ queryKey: ["invoices"] });
      toast.success("Payment recorded");
      setOpen(false);
    },
    onError: (e: any) => toast.error(e.message),
  });
  const update = useMutation({
    mutationFn: ({ id, ...f }: any) => api.fees.payments.update(id, f),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["payments"] });
      qc.invalidateQueries({ queryKey: ["invoices"] });
      toast.success("Payment corrected — invoice balance updated");
      setEditing(null);
    },
    onError: (e: any) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.fees.payments.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["payments"] });
      qc.invalidateQueries({ queryKey: ["invoices"] });
      toast.success("Payment removed — invoice balance updated");
    },
    onError: (e: any) => toast.error(e.message),
  });
  const [f, setF] = useState({ invoiceId: "", amount: 0, method: "CASH", reference: "" });
  const selectedInvoice = openInvoices.find((i) => i.id === f.invoiceId);

  function exportCsv() {
    downloadCsv(
      `payments-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Date", "Pupil", "Invoice / item", "Method", "Amount", "Status"],
      combinedRows.map((row) =>
        row.source === "canteen"
          ? [
              row.sale.servedOn,
              row.sale.pupil?.fullName ?? "Walk-in",
              `Canteen — ${row.sale.itemName} ×${row.sale.quantity}`,
              (row.sale.paymentMethod ?? "cash").toUpperCase(),
              Number(row.sale.total),
              "CANTEEN",
            ]
          : [
              row.payment.paidOn,
              row.payment.pupil?.fullName ?? "",
              row.payment.invoice?.invoiceNo ?? "",
              row.payment.method,
              Number(row.payment.amount),
              row.payment.status,
            ],
      ),
    );
  }

  return (
    <div className="space-y-3 pt-4">
      {yearFilter && <BalanceBroughtForward academicYearId={yearFilter} />}
      {/* Filters */}
      <div className="no-print flex flex-wrap items-end gap-3">
        <div>
          <Label className="text-sm">Grade</Label>
          <Select
            value={gradeFilter}
            onValueChange={(v) => {
              setGradeFilter(v);
              setClassFilter("");
            }}
          >
            <SelectTrigger className="w-40">
              <SelectValue placeholder="All grades" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All grades</SelectItem>
              {grades.map((c) => (
                <SelectItem key={c.name} value={c.name}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-sm">Class</Label>
          <Select value={classFilter} onValueChange={setClassFilter}>
            <SelectTrigger className="w-48">
              <SelectValue placeholder="All classes" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All classes</SelectItem>
              {classesInGrade.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                  {c.stream ? " " + c.stream : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-sm">Pupil</Label>
          <Select value={pupilFilter} onValueChange={setPupilFilter}>
            <SelectTrigger className="w-64">
              <SelectValue placeholder="All pupils" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All pupils</SelectItem>
              {allPupils.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.fullName} ({p.admissionNo})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {(pupilFilter || gradeFilter || classFilter) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setPupilFilter("");
              setGradeFilter("");
              setClassFilter("");
            }}
          >
            Clear filters
          </Button>
        )}
        <span className="ml-auto text-sm text-muted-foreground">
          {combinedRows.length} payment{combinedRows.length !== 1 ? "s" : ""}
        </span>
      </div>
      <div className="no-print flex justify-end gap-2">
        <ExportActions onDownload={exportCsv} />
        <Dialog
          open={open}
          onOpenChange={(o) => {
            setOpen(o);
            if (o) setInvoiceSearch("");
          }}
        >
          <DialogTrigger asChild>
            <Button>
              <Plus className="h-4 w-4 mr-1" />
              Record payment
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New payment</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div>
                <Label>Invoice</Label>
                <Input
                  placeholder="Search pupil name, admission no, or invoice no…"
                  value={invoiceSearch}
                  onChange={(e) => setInvoiceSearch(e.target.value)}
                  className="mb-1.5"
                />
                <div className="rounded border max-h-48 overflow-auto">
                  <Table>
                    <TableBody>
                      {filteredInvoices.length === 0 ? (
                        <TableRow>
                          <TableCell className="text-center text-muted-foreground py-4 text-sm">
                            No matching open invoices.
                          </TableCell>
                        </TableRow>
                      ) : (
                        filteredInvoices.slice(0, 50).map((i) => (
                          <TableRow
                            key={i.id}
                            className={`cursor-pointer ${f.invoiceId === i.id ? "bg-primary/10" : ""}`}
                            onClick={() => setF({ ...f, invoiceId: i.id })}
                          >
                            <TableCell className="py-1.5 font-medium">
                              {i.pupil?.fullName}
                            </TableCell>
                            <TableCell className="py-1.5 text-xs text-muted-foreground font-mono">
                              {i.invoiceNo}
                            </TableCell>
                            <TableCell className="py-1.5 text-xs text-muted-foreground text-right">
                              {money(Number(i.total) - Number(i.paid))} due
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
                {selectedInvoice && (
                  <p className="text-xs text-muted-foreground mt-1">
                    Selected:{" "}
                    <span className="font-medium text-foreground">{selectedInvoice.invoiceNo}</span>{" "}
                    — {selectedInvoice.pupil?.fullName}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Amount</Label>
                  <Input
                    type="number"
                    value={f.amount}
                    onChange={(e) => setF({ ...f, amount: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <Label>Method</Label>
                  <Select value={f.method} onValueChange={(v) => setF({ ...f, method: v })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {["CASH", "BANK", "MOBILE_MONEY", "CARD", "CHEQUE", "ONLINE"].map((m) => (
                        <SelectItem key={m} value={m}>
                          {m.replace("_", " ")}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label>Reference</Label>
                <Input
                  value={f.reference}
                  onChange={(e) => setF({ ...f, reference: e.target.value })}
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                onClick={() => create.mutate(f)}
                disabled={!f.invoiceId || !f.amount || create.isPending}
              >
                {create.isPending ? "Recording…" : "Save"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Receipt</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Pupil</TableHead>
              <TableHead>Invoice</TableHead>
              <TableHead>Method</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="no-print"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {combinedRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center text-muted-foreground py-8">
                  No payments yet.
                </TableCell>
              </TableRow>
            ) : (
              pagedPayments.map((row) =>
                row.source === "canteen" ? (
                  <TableRow key={`canteen-${row.sale.id}`}>
                    <TableCell className="font-mono text-xs text-muted-foreground">—</TableCell>
                    <TableCell>{row.sale.servedOn}</TableCell>
                    <TableCell>{row.sale.pupil?.fullName ?? "Walk-in"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      Canteen — {row.sale.itemName} ×{row.sale.quantity}
                    </TableCell>
                    <TableCell>{(row.sale.paymentMethod ?? "cash").toUpperCase()}</TableCell>
                    <TableCell className="font-semibold">{money(row.sale.total)}</TableCell>
                    <TableCell>
                      <Badge variant="outline">CANTEEN</Badge>
                    </TableCell>
                    <TableCell className="no-print text-right whitespace-nowrap text-xs text-muted-foreground">
                      Manage on Canteen page
                    </TableCell>
                  </TableRow>
                ) : (
                  <TableRow key={row.payment.id}>
                    <TableCell className="font-mono text-xs">{row.payment.receiptNo}</TableCell>
                    <TableCell>{row.payment.paidOn}</TableCell>
                    <TableCell>{row.payment.pupil?.fullName}</TableCell>
                    <TableCell className="font-mono text-xs">
                      {row.payment.invoice?.invoiceNo ?? "—"}
                    </TableCell>
                    <TableCell>{row.payment.method}</TableCell>
                    <TableCell className="font-semibold">{money(row.payment.amount)}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          row.payment.status === "CONFIRMED"
                            ? "default"
                            : row.payment.status === "REJECTED"
                              ? "destructive"
                              : "secondary"
                        }
                      >
                        {row.payment.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="no-print text-right whitespace-nowrap">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setReceiptFor(row.payment)}
                        title="Print receipt"
                      >
                        <Printer className="h-4 w-4" />
                      </Button>
                      {canReverse && (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditing(row.payment)}
                            title="Correct the amount, method or date on this payment"
                          >
                            <Pencil className="h-4 w-4 mr-1" /> Correct
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            onClick={() => {
                              if (
                                confirm(
                                  `Reverse this payment of ${money(row.payment.amount)}? It will be removed and the invoice balance restored to what it was before this payment.`,
                                )
                              )
                                remove.mutate(row.payment.id);
                            }}
                            title="Reverse this payment — removes it and restores the invoice balance"
                          >
                            <RotateCcw className="h-4 w-4 mr-1" /> Reverse
                          </Button>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                ),
              )
            )}
          </TableBody>
        </Table>
      </div>
      <PaginationBar
        page={page}
        totalPages={totalPages}
        total={total}
        pageSize={pageSize}
        onPageChange={setPage}
      />
      {receiptFor && <ReceiptPrint payment={receiptFor} onClose={() => setReceiptFor(null)} />}
      {editing && (
        <Dialog open onOpenChange={() => setEditing(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Correct payment {editing.receiptNo}</DialogTitle>
            </DialogHeader>
            <EditPaymentForm
              payment={editing}
              onSubmit={(f: any) => update.mutate({ id: editing.id, ...f })}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function PendingPaymentsTab() {
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery({
    queryKey: ["payments-pending"],
    queryFn: () => api.fees.payments.pending(),
  });
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["payments-pending"] });
    qc.invalidateQueries({ queryKey: ["payments"] });
    qc.invalidateQueries({ queryKey: ["invoices"] });
  };
  const confirm = useMutation({
    mutationFn: (id: string) => api.fees.payments.confirm(id),
    onSuccess: () => {
      invalidate();
      toast.success("Payment confirmed and applied to invoice");
    },
    onError: (e: any) => toast.error(e.message),
  });
  const reject = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      api.fees.payments.reject(id, reason),
    onSuccess: () => {
      invalidate();
      toast.success("Payment rejected");
    },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <div className="space-y-3 pt-4">
      <p className="text-sm text-muted-foreground">
        Payments parents have submitted from the portal, awaiting confirmation. Confirming applies
        the amount to the invoice; rejecting discards it.
      </p>
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Submitted</TableHead>
              <TableHead>Pupil</TableHead>
              <TableHead>Guardian</TableHead>
              <TableHead>Invoice</TableHead>
              <TableHead>Method</TableHead>
              <TableHead>Reference</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!isLoading && data.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center text-muted-foreground py-8">
                  No pending payment submissions.
                </TableCell>
              </TableRow>
            ) : (
              data.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>{p.paidOn}</TableCell>
                  <TableCell className="font-medium">{p.pupil?.fullName}</TableCell>
                  <TableCell>{p.submittedBy?.fullName ?? "—"}</TableCell>
                  <TableCell className="font-mono text-xs">{p.invoice?.invoiceNo ?? "—"}</TableCell>
                  <TableCell>{p.method.replace("_", " ")}</TableCell>
                  <TableCell>{p.reference ?? "—"}</TableCell>
                  <TableCell className="text-right font-semibold">{money(p.amount)}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      onClick={() => confirm.mutate(p.id)}
                      disabled={confirm.isPending || reject.isPending}
                    >
                      Confirm
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => {
                        const reason = prompt("Reason for rejecting (optional):") ?? undefined;
                        reject.mutate({ id: p.id, reason });
                      }}
                      disabled={confirm.isPending || reject.isPending}
                    >
                      Reject
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function EditPaymentForm({ payment, onSubmit }: { payment: Payment; onSubmit: (f: any) => void }) {
  const [f, setF] = useState({
    amount: payment.amount,
    method: payment.method,
    reference: payment.reference ?? "",
  });
  return (
    <>
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground rounded-md bg-muted/50 p-2.5">
          Changing the amount will automatically adjust the linked invoice's balance to match.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Amount</Label>
            <Input
              type="number"
              value={f.amount}
              onChange={(e) => setF({ ...f, amount: Number(e.target.value) })}
            />
          </div>
          <div>
            <Label>Method</Label>
            <Select value={f.method} onValueChange={(v) => setF({ ...f, method: v })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["CASH", "BANK", "MOBILE_MONEY", "CARD", "CHEQUE", "ONLINE"].map((m) => (
                  <SelectItem key={m} value={m}>
                    {m.replace("_", " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div>
          <Label>Reference</Label>
          <Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
        </div>
      </div>
      <DialogFooter>
        <Button onClick={() => onSubmit(f)} disabled={!f.amount}>
          Save correction
        </Button>
      </DialogFooter>
    </>
  );
}

const FEE_CATEGORIES = [
  { value: "SCHOOL_FEE", label: "School Fee" },
  { value: "TRANSPORT", label: "Transport" },
  { value: "FOOD", label: "Food / Canteen" },
  { value: "UNIFORM", label: "Uniform" },
  { value: "ADMIN_FEE", label: "Administrative Fee" },
  { value: "REGISTRATION", label: "Registration" },
  { value: "LATE_FEE", label: "Late Fee" },
  { value: "EXAM", label: "Examination" },
  { value: "ACTIVITY", label: "Activity / Trips" },
  { value: "OTHER", label: "Other" },
];

// Categories where a due date matters enough to always ask for one — an admin fee or
// registration charge past this date is what makes the existing late-fee sweep apply.
const DUE_DATE_CATEGORIES = new Set(["ADMIN_FEE", "REGISTRATION"]);

function categoryLabel(cat: string) {
  return FEE_CATEGORIES.find((c) => c.value === cat)?.label ?? cat;
}

// An invoice's own `category` (settable directly, including retroactively — see the
// recategorize controls in InvoicesTab) wins; otherwise fall back to its fee item's, same as
// the backend's effectiveCategory(). A combined/free-text invoice with neither reads as School Fee.
function invoiceCategory(i: any): string {
  return i.category ?? i.feeItem?.category ?? "SCHOOL_FEE";
}

function FeeItemsTab() {
  const qc = useQueryClient();
  const { permissions } = useAuth();
  // Every mutation here (create/update/delete) requires fees:configure on the backend —
  // without this check the amount field and buttons looked fully interactive to a role
  // that lacked it (e.g. ACCOUNTANT, HEAD_TEACHER before they were granted it), so every
  // edit attempt silently 403'd and just looked like "nothing happens when I change it."
  const canConfigure = hasPermission(permissions, "fees:configure");
  const [f, setF] = useState<any>({
    name: "",
    category: "SCHOOL_FEE",
    amount: 0,
    classId: "",
    termId: "",
    isRecurring: true,
    dueDate: "",
  });
  const [billOpen, setBillOpen] = useState(false);
  const [filterCat, setFilterCat] = useState("ALL");
  const { selectedYearId: yearFilter } = useAcademicYear();
  const { data = [] } = useQuery({ queryKey: ["fee_items"], queryFn: () => api.fees.items.list() });
  const { data: classes = [] } = useQuery({
    queryKey: ["classes-pick"],
    queryFn: () => api.classes.list(),
  });
  const { data: terms = [] } = useQuery({
    queryKey: ["terms-pick"],
    queryFn: () => api.academicYears.terms.all(),
  });
  const create = useMutation({
    mutationFn: () =>
      api.fees.items.create({
        name: f.name,
        category: f.category,
        amount: f.amount,
        classId: f.classId || undefined,
        termId: f.termId || undefined,
        isRecurring: f.isRecurring,
        dueDate: f.dueDate || undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["fee_items"] });
      toast.success("Fee item added");
      setF({
        name: "",
        category: "SCHOOL_FEE",
        amount: 0,
        classId: "",
        termId: "",
        isRecurring: true,
        dueDate: "",
      });
    },
    onError: (e: any) => toast.error(e.message),
  });
  const update = useMutation({
    mutationFn: ({ id, amount }: any) => api.fees.items.update(id, { amount }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["fee_items"] });
      toast.success("Amount updated");
    },
    onError: (e: any) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.fees.items.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["fee_items"] });
      toast.success("Removed");
    },
    onError: (e: any) => toast.error(e.message),
  });

  const visible = data
    .filter((i) => filterCat === "ALL" || i.category === filterCat)
    // A fee item with no term is reusable across every year, so it always stays visible —
    // only items pinned to a specific (other) year's term are hidden by this filter.
    .filter((i) => !yearFilter || !i.term || i.term.academicYear?.id === yearFilter);

  return (
    <div className="space-y-4 pt-4">
      <div className="rounded-lg border bg-card p-4 space-y-3">
        <p className="font-medium text-sm">Add a fee item</p>
        <div className="grid grid-cols-2 lg:grid-cols-7 gap-2 items-end">
          <div className="lg:col-span-2">
            <Label>Name</Label>
            <Input
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
              placeholder="e.g. Tuition, Transport fee…"
            />
          </div>
          <div>
            <Label>Category</Label>
            <Select value={f.category} onValueChange={(v) => setF({ ...f, category: v })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FEE_CATEGORIES.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Amount</Label>
            <Input
              type="number"
              value={f.amount}
              onChange={(e) => setF({ ...f, amount: Number(e.target.value) })}
            />
          </div>
          <div>
            <Label>Class</Label>
            <Select value={f.classId} onValueChange={(v) => setF({ ...f, classId: v })}>
              <SelectTrigger>
                <SelectValue placeholder="All classes" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">All classes</SelectItem>
                {classes.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                    {c.stream ? " " + c.stream : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Term</Label>
            <Select value={f.termId} onValueChange={(v) => setF({ ...f, termId: v })}>
              <SelectTrigger>
                <SelectValue placeholder="All terms" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">All terms</SelectItem>
                {terms.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                    {t.academicYear ? ` (${t.academicYear.name})` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {DUE_DATE_CATEGORIES.has(f.category) && (
            <div>
              <Label>Due date</Label>
              <Input
                type="date"
                value={f.dueDate}
                onChange={(e) => setF({ ...f, dueDate: e.target.value })}
              />
            </div>
          )}
          <Button
            onClick={() => create.mutate()}
            disabled={!canConfigure || !f.name || !f.amount || create.isPending}
          >
            <Plus className="h-4 w-4 mr-1" /> {create.isPending ? "Adding…" : "Add"}
          </Button>
        </div>
        {DUE_DATE_CATEGORIES.has(f.category) && (
          <p className="text-xs text-muted-foreground">
            Invoices billed from this item become eligible for the administrative late-payment fee
            once their due date passes.
          </p>
        )}
        {!canConfigure && (
          <p className="text-xs text-destructive">
            Your role doesn't have permission to add or edit fee items — ask an administrator to
            grant "fees:configure" under Users &amp; roles → Roles &amp; Permissions.
          </p>
        )}
      </div>

      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex gap-2 flex-wrap">
          {[{ value: "ALL", label: "All" }, ...FEE_CATEGORIES].map((c) => (
            <button
              key={c.value}
              onClick={() => setFilterCat(c.value)}
              className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${filterCat === c.value ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-muted"}`}
            >
              {c.label}
            </button>
          ))}
        </div>
        <Button variant="default" onClick={() => setBillOpen(true)}>
          <Receipt className="h-4 w-4 mr-1" /> Bill a class
        </Button>
      </div>

      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Class</TableHead>
              <TableHead>Term</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                  No fee items.
                </TableCell>
              </TableRow>
            ) : (
              visible.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="font-medium">{i.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{categoryLabel(i.category ?? "OTHER")}</Badge>
                  </TableCell>
                  <TableCell>
                    {i.schoolClass
                      ? `${i.schoolClass.name}${i.schoolClass.stream ? " " + i.schoolClass.stream : ""}`
                      : "All"}
                  </TableCell>
                  <TableCell>{i.term?.name ?? "—"}</TableCell>
                  <TableCell>
                    <Input
                      // Keyed on the server's own amount so this remounts (and its
                      // defaultValue resets) whenever that value actually changes —
                      // otherwise, being uncontrolled, it would keep showing whatever
                      // was last typed even after a refetch, which is exactly what made
                      // an edit look like it hadn't "taken" once you navigated away and
                      // back while this same row stayed mounted.
                      key={`${i.id}-${i.amount}`}
                      type="number"
                      defaultValue={i.amount}
                      className="h-8 w-28"
                      disabled={!canConfigure}
                      title={canConfigure ? undefined : "You don't have permission to edit fee items"}
                      onBlur={(e) => {
                        const v = Number(e.target.value);
                        if (v !== Number(i.amount)) update.mutate({ id: i.id, amount: v });
                      }}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={!canConfigure}
                      title={canConfigure ? undefined : "You don't have permission to delete fee items"}
                      onClick={() => {
                        if (confirm("Delete this fee item?")) remove.mutate(i.id);
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      {billOpen && (
        <BillClassDialog
          onClose={() => {
            setBillOpen(false);
            qc.invalidateQueries({ queryKey: ["invoices"] });
          }}
          feeItems={data}
          classes={classes}
          terms={terms}
        />
      )}
    </div>
  );
}

function BillClassDialog({ onClose, feeItems, classes, terms }: any) {
  const [mode, setMode] = useState<"class" | "pupils">("class");
  const [classId, setClassId] = useState("");
  const [termId, setTermId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [pupilSearch, setPupilSearch] = useState("");
  const [pupilIds, setPupilIds] = useState<Set<string>>(new Set());

  const { data: classPupils = [] } = useQuery({
    queryKey: ["bill-pupils", classId],
    enabled: mode === "class" && !!classId,
    queryFn: () => api.pupils.byClass(classId),
  });
  const { data: allPupils = [] } = useQuery({
    queryKey: ["pupils-pick2"],
    queryFn: () => api.pupils.all(),
  });

  const pupils = mode === "class" ? classPupils : allPupils.filter((p) => pupilIds.has(p.id));
  const eligible =
    mode === "class" ? feeItems.filter((i: any) => !i.classId || i.classId === classId) : feeItems;
  const total = Object.values(selected).reduce((s, v) => s + Number(v || 0), 0);
  const selectedItemIds = Object.keys(selected);
  const [busy, setBusy] = useState(false);

  const filteredPupils = allPupils.filter((p) => {
    const s = pupilSearch.toLowerCase().trim();
    return !s || p.fullName.toLowerCase().includes(s) || p.admissionNo.toLowerCase().includes(s);
  });

  async function bill() {
    if (!pupils.length || total <= 0) return;
    setBusy(true);
    try {
      const desc = eligible
        .filter((i: any) => selected[i.id])
        .map((i: any) => `${i.name}: ${money(selected[i.id])}`)
        .join(" • ");
      // Tag the invoice with the fee item when exactly one is selected, so it carries a
      // clear category (Transport/Food/Uniform/…) for filtering — a combined multi-item
      // bill has no single category and is left untagged (defaults to "School fees").
      const feeItemId = selectedItemIds.length === 1 ? selectedItemIds[0] : undefined;
      const rows = pupils.map((p) => ({
        pupilId: p.id,
        termId: termId || undefined,
        feeItemId,
        description: desc || "School fees",
        total,
        dueDate: dueDate || undefined,
      }));
      await api.fees.invoices.bulkCreate(rows);
      toast.success(`Created ${rows.length} invoices`);
      onClose();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Bill pupils</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setMode("class")}
              className={`px-3 py-1.5 rounded-md text-sm font-medium border transition-colors ${mode === "class" ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-muted"}`}
            >
              By class
            </button>
            <button
              type="button"
              onClick={() => setMode("pupils")}
              className={`px-3 py-1.5 rounded-md text-sm font-medium border transition-colors ${mode === "pupils" ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-muted"}`}
            >
              By individual pupil(s)
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3">
            {mode === "class" ? (
              <div>
                <Label>Class</Label>
                <Select value={classId} onValueChange={setClassId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select class" />
                  </SelectTrigger>
                  <SelectContent>
                    {classes.map((c: any) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                        {c.stream ? " " + c.stream : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="col-span-1">
                <Label>Pupils selected</Label>
                <div className="h-9 flex items-center px-3 rounded-md border bg-muted text-sm font-medium">
                  {pupilIds.size}
                </div>
              </div>
            )}
            <div>
              <Label>Term</Label>
              <Select value={termId} onValueChange={setTermId}>
                <SelectTrigger>
                  <SelectValue placeholder="—" />
                </SelectTrigger>
                <SelectContent>
                  {terms.map((t: any) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Due date</Label>
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          </div>

          {mode === "pupils" && (
            <div>
              <Input
                placeholder="Search name or admission no…"
                value={pupilSearch}
                onChange={(e) => setPupilSearch(e.target.value)}
                className="mb-1.5"
              />
              <div className="rounded border max-h-40 overflow-auto">
                <Table>
                  <TableBody>
                    {filteredPupils.slice(0, 50).map((p) => (
                      <TableRow
                        key={p.id}
                        className="cursor-pointer"
                        onClick={() =>
                          setPupilIds((s) => {
                            const n = new Set(s);
                            if (n.has(p.id)) n.delete(p.id);
                            else n.add(p.id);
                            return n;
                          })
                        }
                      >
                        <TableCell className="w-8 py-1.5">
                          <input type="checkbox" checked={pupilIds.has(p.id)} readOnly />
                        </TableCell>
                        <TableCell className="py-1.5 font-medium">{p.fullName}</TableCell>
                        <TableCell className="py-1.5 text-xs text-muted-foreground">
                          {p.admissionNo}
                        </TableCell>
                        <TableCell className="py-1.5 text-xs text-muted-foreground">
                          {p.schoolClass
                            ? `${p.schoolClass.name}${p.schoolClass.stream ? " " + p.schoolClass.stream : ""}`
                            : "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}

          {(mode === "class" ? !!classId : pupilIds.size > 0) && (
            <div className="rounded border max-h-72 overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10"></TableHead>
                    <TableHead>Fee item</TableHead>
                    <TableHead className="w-40">Amount (editable)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {eligible.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={3} className="text-center text-muted-foreground py-4">
                        No fee items defined.
                      </TableCell>
                    </TableRow>
                  ) : (
                    eligible.map((i: any) => (
                      <TableRow key={i.id}>
                        <TableCell>
                          <input
                            type="checkbox"
                            checked={i.id in selected}
                            onChange={(e) => {
                              setSelected((s) => {
                                const n = { ...s };
                                if (e.target.checked) n[i.id] = Number(i.amount);
                                else delete n[i.id];
                                return n;
                              });
                            }}
                          />
                        </TableCell>
                        <TableCell>
                          {i.name}{" "}
                          <span className="text-xs text-muted-foreground">({i.category})</span>
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            disabled={!(i.id in selected)}
                            value={selected[i.id] ?? i.amount}
                            onChange={(e) =>
                              setSelected((s) => ({ ...s, [i.id]: Number(e.target.value) }))
                            }
                            className="h-8"
                          />
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}
          <div className="flex justify-between text-sm border-t pt-3">
            <span className="text-muted-foreground">
              Pupils to bill: <span className="font-semibold text-foreground">{pupils.length}</span>
            </span>
            <span className="font-semibold">Each invoice total: {money(total)}</span>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={bill} disabled={total <= 0 || pupils.length === 0 || busy}>
            {busy ? "Creating…" : `Create ${pupils.length} invoices`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
