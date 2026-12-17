import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Plus, Trash2, Wand2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { useAuth, hasPermission } from "@/lib/auth";
import type { AcademicYear } from "@/lib/api";

export const Route = createFileRoute("/_authenticated/academic-years")({
  head: () => ({ meta: [{ title: "Academic Years" }] }),
  component: AcademicYearsPage,
});

function fmt(d?: string) {
  return d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";
}

function toISO(d: Date) {
  return d.toISOString().slice(0, 10);
}

// One click instead of typing four fields from scratch: takes the latest configured year
// (by end date) and rolls the whole span forward by exactly one year, incrementing a purely
// numeric name (e.g. "2026" -> "2027"). Pre-fills the same form the admin would fill in by
// hand — nothing is saved until they review and hit Save.
function computeNextYearDefaults(years: AcademicYear[]): { name: string; startDate: string; endDate: string } {
  if (years.length === 0) {
    const y = new Date().getFullYear();
    return { name: String(y), startDate: `${y}-01-01`, endDate: `${y}-12-31` };
  }
  const latest = [...years].sort((a, b) => (b.endDate || "").localeCompare(a.endDate || ""))[0];
  const start = new Date(latest.endDate);
  start.setDate(start.getDate() + 1);
  const end = new Date(start);
  end.setFullYear(end.getFullYear() + 1);
  end.setDate(end.getDate() - 1);
  const trimmed = latest.name.trim();
  const asNumber = Number(trimmed);
  const name = trimmed !== "" && Number.isFinite(asNumber) && String(asNumber) === trimmed
    ? String(asNumber + 1)
    : `${latest.name} (next)`;
  return { name, startDate: toISO(start), endDate: toISO(end) };
}

function AcademicYearsPage() {
  const qc = useQueryClient();
  const { permissions } = useAuth();
  const canManage = hasPermission(permissions, "academic_years:manage");
  const [yearOpen, setYearOpen] = useState(false);
  const [yearPrefill, setYearPrefill] = useState<{ name: string; startDate: string; endDate: string } | null>(null);
  const [editingYear, setEditingYear] = useState<AcademicYear | null>(null);
  const [termOpen, setTermOpen] = useState(false);
  const [editingTerm, setEditingTerm] = useState<any | null>(null);

  const { data: years = [], isLoading: yearsLoading } = useQuery({
    queryKey: ["academic-years"],
    queryFn: () => api.academicYears.list(),
  });
  const { data: terms = [], isLoading: termsLoading } = useQuery({
    queryKey: ["academic-years-terms"],
    queryFn: () => api.academicYears.terms.all(),
  });

  const createYear = useMutation({
    mutationFn: (f: any) => api.academicYears.create({ name: f.name, startDate: f.startDate, endDate: f.endDate, ...({ isCurrent: f.isCurrent } as any) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["academic-years"] }); toast.success("Academic year added"); setYearOpen(false); },
    onError: (e: any) => toast.error(e.message),
  });
  const deleteYear = useMutation({
    mutationFn: (id: string) => api.academicYears.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["academic-years"] }); qc.invalidateQueries({ queryKey: ["academic-years-terms"] }); toast.success("Academic year deleted"); },
    onError: (e: any) => toast.error(e.message),
  });
  const updateYear = useMutation({
    mutationFn: ({ id, data }: any) => api.academicYears.update(id, { name: data.name, startDate: data.startDate, endDate: data.endDate, ...({ isCurrent: data.isCurrent } as any) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["academic-years"] }); toast.success("Academic year updated"); setEditingYear(null); },
    onError: (e: any) => toast.error(e.message),
  });

  const createTerm = useMutation({
    mutationFn: (f: any) => api.academicYears.terms.create(f.yearId, { name: f.name, startDate: f.startDate, endDate: f.endDate, ...({ isCurrent: f.isCurrent } as any) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["academic-years-terms"] }); toast.success("Term added"); setTermOpen(false); },
    onError: (e: any) => toast.error(e.message),
  });
  const deleteTerm = useMutation({
    mutationFn: (id: string) => api.academicYears.terms.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["academic-years-terms"] }); toast.success("Term deleted"); },
    onError: (e: any) => toast.error(e.message),
  });
  const updateTerm = useMutation({
    mutationFn: ({ id, data }: any) => api.academicYears.terms.update(id, { name: data.name, startDate: data.startDate, endDate: data.endDate, ...({ isCurrent: data.isCurrent } as any) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["academic-years-terms"] }); toast.success("Term updated"); setEditingTerm(null); },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <>
      <PageHeader title="Academic years & terms" description="Manage the school calendar's years and terms" />
      <div className="p-6 space-y-8">
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Academic years</h2>
            {canManage && (
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => { setYearPrefill(computeNextYearDefaults(years)); setYearOpen(true); }}>
                  <Wand2 className="h-4 w-4 mr-1" /> Auto-create next year
                </Button>
                <Button size="sm" onClick={() => { setYearPrefill(null); setYearOpen(true); }}>
                  <Plus className="h-4 w-4 mr-1" /> Add year
                </Button>
                <Dialog open={yearOpen} onOpenChange={(o) => { setYearOpen(o); if (!o) setYearPrefill(null); }}>
                  <DialogContent>
                    <YearForm key={yearPrefill ? "auto" : "manual"} initial={yearPrefill} onSubmit={(f: any) => createYear.mutate(f)} />
                  </DialogContent>
                </Dialog>
              </div>
            )}
          </div>
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Name</TableHead><TableHead>Start</TableHead><TableHead>End</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {!yearsLoading && years.length === 0 ? (
                  <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground py-8">No academic years yet.</TableCell></TableRow>
                ) : (
                  years.map((y) => (
                    <TableRow key={y.id}>
                      <TableCell className="font-medium">{y.name}</TableCell>
                      <TableCell>{fmt(y.startDate)}</TableCell>
                      <TableCell>{fmt(y.endDate)}</TableCell>
                      <TableCell>{y.isCurrent && <Badge>Current</Badge>}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {canManage && (
                          <Button variant="ghost" size="sm" onClick={() => setEditingYear(y)}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                        )}
                        {canManage && (
                          <Button variant="ghost" size="sm" onClick={() => { if (confirm(`Delete academic year "${y.name}"? This also removes its terms.`)) deleteYear.mutate(y.id); }}>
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
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Terms</h2>
            {canManage && (
              <Dialog open={termOpen} onOpenChange={setTermOpen}>
                <DialogTrigger asChild><Button size="sm" disabled={years.length === 0}><Plus className="h-4 w-4 mr-1" /> Add term</Button></DialogTrigger>
                <TermForm years={years} onSubmit={(f: any) => createTerm.mutate(f)} />
              </Dialog>
            )}
          </div>
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Name</TableHead><TableHead>Academic year</TableHead><TableHead>Start</TableHead><TableHead>End</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {!termsLoading && terms.length === 0 ? (
                  <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-8">No terms yet.</TableCell></TableRow>
                ) : (
                  terms.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="font-medium">{t.name}</TableCell>
                      <TableCell>{t.academicYear?.name ?? "—"}</TableCell>
                      <TableCell>{fmt(t.startDate)}</TableCell>
                      <TableCell>{fmt(t.endDate)}</TableCell>
                      <TableCell>{t.isCurrent && <Badge>Current</Badge>}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {canManage && (
                          <Button variant="ghost" size="sm" onClick={() => setEditingTerm(t)}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                        )}
                        {canManage && (
                          <Button variant="ghost" size="sm" onClick={() => { if (confirm(`Delete term "${t.name}"?`)) deleteTerm.mutate(t.id); }}>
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
        </section>
      </div>
      {editingYear && (
        <Dialog open onOpenChange={(o) => !o && setEditingYear(null)}>
          <DialogContent>
            <YearForm
              mode="edit"
              initial={{ name: editingYear.name, startDate: editingYear.startDate, endDate: editingYear.endDate, isCurrent: editingYear.isCurrent }}
              onSubmit={(f: any) => updateYear.mutate({ id: editingYear.id, data: f })}
            />
          </DialogContent>
        </Dialog>
      )}
      {editingTerm && (
        <Dialog open onOpenChange={(o) => !o && setEditingTerm(null)}>
          <TermForm
            years={years}
            mode="edit"
            initial={{ yearId: editingTerm.academicYear?.id, name: editingTerm.name, startDate: editingTerm.startDate, endDate: editingTerm.endDate, isCurrent: editingTerm.isCurrent }}
            onSubmit={(f: any) => updateTerm.mutate({ id: editingTerm.id, data: f })}
          />
        </Dialog>
      )}
    </>
  );
}

function YearForm({ onSubmit, initial, mode }: { onSubmit: (f: any) => void; initial?: { name: string; startDate: string; endDate: string; isCurrent?: boolean } | null; mode?: "auto" | "edit" }) {
  const [f, setF] = useState({ name: initial?.name ?? "", startDate: initial?.startDate ?? "", endDate: initial?.endDate ?? "", isCurrent: initial?.isCurrent ?? false });
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  return (
    <>
      <DialogHeader><DialogTitle>{mode === "edit" ? "Edit academic year" : initial ? "Auto-filled next academic year" : "New academic year"}</DialogTitle></DialogHeader>
      {initial && mode !== "edit" && (
        <p className="text-xs text-muted-foreground -mt-1">
          Dates computed from the latest configured year — review and adjust before saving.
        </p>
      )}
      <div className="space-y-3">
        <div><Label>Name</Label><Input placeholder="2026" value={f.name} onChange={(e) => set("name", e.target.value)} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Start date</Label><Input type="date" value={f.startDate} onChange={(e) => set("startDate", e.target.value)} /></div>
          <div><Label>End date</Label><Input type="date" value={f.endDate} onChange={(e) => set("endDate", e.target.value)} /></div>
        </div>
        <div className="flex items-center gap-2 pt-1"><Switch checked={f.isCurrent} onCheckedChange={(v) => set("isCurrent", v)} /><Label>Set as current academic year</Label></div>
      </div>
      <DialogFooter><Button onClick={() => onSubmit(f)} disabled={!f.name || !f.startDate || !f.endDate}>Save</Button></DialogFooter>
    </>
  );
}

function TermForm({ years, onSubmit, initial, mode }: any) {
  const [f, setF] = useState({
    yearId: initial?.yearId ?? years[0]?.id ?? "",
    name: initial?.name ?? "",
    startDate: initial?.startDate ?? "",
    endDate: initial?.endDate ?? "",
    isCurrent: initial?.isCurrent ?? false,
  });
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  return (
    <DialogContent>
      <DialogHeader><DialogTitle>{mode === "edit" ? "Edit term" : "New term"}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div><Label>Academic year</Label>
          <Select value={f.yearId} onValueChange={(v) => set("yearId", v)}>
            <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
            <SelectContent>{years.map((y: any) => <SelectItem key={y.id} value={y.id}>{y.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label>Name</Label><Input placeholder="Term 1" value={f.name} onChange={(e) => set("name", e.target.value)} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Start date</Label><Input type="date" value={f.startDate} onChange={(e) => set("startDate", e.target.value)} /></div>
          <div><Label>End date</Label><Input type="date" value={f.endDate} onChange={(e) => set("endDate", e.target.value)} /></div>
        </div>
        <div className="flex items-center gap-2 pt-1"><Switch checked={f.isCurrent} onCheckedChange={(v) => set("isCurrent", v)} /><Label>Set as current term</Label></div>
      </div>
      <DialogFooter><Button onClick={() => onSubmit(f)} disabled={!f.yearId || !f.name || !f.startDate || !f.endDate}>Save</Button></DialogFooter>
    </DialogContent>
  );
}
