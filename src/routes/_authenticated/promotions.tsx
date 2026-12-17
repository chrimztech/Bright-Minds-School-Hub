import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api, type PromotionResult } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/EmptyState";
import { money } from "@/lib/format";
import { ArrowUpCircle, CheckCircle2, Search, Users, DoorOpen, Wallet, AlertTriangle, X, ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { useAuth, hasPermission } from "@/lib/auth";

export const Route = createFileRoute("/_authenticated/promotions")({
  head: () => ({ meta: [{ title: "Pupil promotions" }] }),
  component: PromotionsPage,
});

function PromotionsPage() {
  const qc = useQueryClient();
  const { permissions } = useAuth();
  const canManage = hasPermission(permissions, "promotions:manage");
  const [sourceClassId, setSourceClassId] = useState("");
  const [targetClassId, setTargetClassId] = useState("");
  const [academicYearId, setAcademicYearId] = useState("");
  const [promotedOn, setPromotedOn] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [lastResult, setLastResult] = useState<PromotionResult | null>(null);

  const { data: classes = [] } = useQuery({ queryKey: ["classes-promotions"], queryFn: () => api.classes.list() });
  const { data: years = [] } = useQuery({ queryKey: ["years-promotions"], queryFn: () => api.academicYears.list() });
  const { data: pupils = [], isLoading } = useQuery({
    queryKey: ["promotion-pupils", sourceClassId],
    enabled: !!sourceClassId,
    queryFn: () => api.pupils.byClass(sourceClassId),
  });
  const { data: classInvoices = [] } = useQuery({
    queryKey: ["promotion-class-invoices", sourceClassId],
    enabled: !!sourceClassId,
    queryFn: () => api.fees.invoices.list({ classId: sourceClassId }),
  });
  const { data: targetPupils = [] } = useQuery({
    queryKey: ["promotion-target-pupils", targetClassId],
    enabled: !!targetClassId,
    queryFn: () => api.pupils.byClass(targetClassId),
  });

  const balanceByPupil = useMemo(() => {
    const map = new Map<string, number>();
    for (const inv of classInvoices) {
      const pupilId = inv.pupil?.id ?? inv.pupilId;
      if (!pupilId) continue;
      const bal = Number(inv.total) - Number(inv.paid);
      map.set(pupilId, (map.get(pupilId) ?? 0) + bal);
    }
    return map;
  }, [classInvoices]);

  const sourceClass = classes.find((item) => item.id === sourceClassId);
  const nextLevel = useMemo(() => {
    if (!sourceClass) return null;
    const levels = classes.map((item) => item.levelOrder).filter((level) => level > sourceClass.levelOrder);
    return levels.length ? Math.min(...levels) : null;
  }, [classes, sourceClass]);
  const targetClasses = classes.filter((item) => nextLevel != null && item.levelOrder === nextLevel);
  const targetClass = classes.find((item) => item.id === targetClassId);
  const seatsLeft = targetClass?.capacity && targetClass.capacity > 0 ? targetClass.capacity - targetPupils.length : null;

  const activePupils = useMemo(() => pupils.filter((p) => p.status === "ACTIVE"), [pupils]);
  const filteredPupils = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return pupils;
    return pupils.filter((p) => p.fullName.toLowerCase().includes(q) || p.admissionNo?.toLowerCase().includes(q));
  }, [pupils, search]);
  const filteredActiveIds = filteredPupils.filter((p) => p.status === "ACTIVE").map((p) => p.id);
  const selectedWithBalance = selected.filter((id) => (balanceByPupil.get(id) ?? 0) > 0);
  const selectedBalanceTotal = selected.reduce((sum, id) => sum + (balanceByPupil.get(id) ?? 0), 0);
  const selectedPupils = pupils.filter((p) => selected.includes(p.id));

  const promote = useMutation({
    mutationFn: () => api.promotions.create({
      pupilIds: selected,
      targetClassId,
      academicYearId: academicYearId || undefined,
      promotedOn,
      notes: notes || undefined,
    }),
    onSuccess: (result) => {
      toast.success(`${result.promotedCount} pupil${result.promotedCount === 1 ? "" : "s"} promoted successfully`);
      setLastResult(result);
      setReviewOpen(false);
      setSelected([]);
      setTargetClassId("");
      setNotes("");
      qc.invalidateQueries({ queryKey: ["promotion-pupils"] });
      qc.invalidateQueries({ queryKey: ["promotion-class-invoices"] });
      qc.invalidateQueries({ queryKey: ["promotion-target-pupils"] });
      qc.invalidateQueries({ queryKey: ["pupils-all"] });
    },
    onError: (error: any) => toast.error(error.message),
  });

  function changeSource(value: string) {
    setSourceClassId(value);
    setTargetClassId("");
    setSelected([]);
    setSearch("");
    setLastResult(null);
  }

  function toggleAll(checked: boolean) {
    setSelected(checked ? [...new Set([...selected, ...filteredActiveIds])] : selected.filter((id) => !filteredActiveIds.includes(id)));
  }

  function togglePupil(id: string, checked: boolean) {
    setSelected((current) => checked ? [...new Set([...current, id])] : current.filter((item) => item !== id));
  }

  function promoteNextBatch() {
    if (!lastResult?.promotions.length) return;
    changeSource(lastResult.promotions[0].toClassId);
  }

  const allFilteredSelected = filteredActiveIds.length > 0 && filteredActiveIds.every((id) => selected.includes(id));

  return (
    <>
      <PageHeader title="Pupil promotions" description="Move pupils to the next configured grade while preserving their academic history" />
      <div className="p-6 space-y-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard icon={Users} label="Class size" value={sourceClassId ? pupils.length : "—"} />
          <StatCard icon={CheckCircle2} label="Active pupils" value={sourceClassId ? activePupils.length : "—"} />
          <StatCard icon={Wallet} label="With unpaid balance" value={sourceClassId ? [...balanceByPupil.values()].filter((b) => b > 0).length : "—"} accent={!!sourceClassId && [...balanceByPupil.values()].some((b) => b > 0)} />
          <StatCard
            icon={DoorOpen}
            label="Destination seats left"
            value={!targetClassId ? "—" : seatsLeft != null ? seatsLeft : "Unlimited"}
            accent={seatsLeft != null && seatsLeft <= 0}
          />
        </div>

        {lastResult && (
          <Card className="border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/20">
            <CardHeader className="flex-row items-start justify-between space-y-0 pb-2">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" /> Promotion complete
                </CardTitle>
                <p className="text-sm text-muted-foreground mt-1">
                  {lastResult.promotedCount} pupil{lastResult.promotedCount === 1 ? "" : "s"} moved to{" "}
                  {lastResult.promotions[0]?.toClassName}.
                </p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setLastResult(null)}><X className="h-4 w-4" /></Button>
            </CardHeader>
            <CardContent className="space-y-3">
              <ul className="text-sm space-y-1 max-h-40 overflow-y-auto">
                {lastResult.promotions.map((rec) => (
                  <li key={rec.id} className="flex items-center gap-2 text-muted-foreground">
                    <span className="text-foreground">{rec.pupilName}</span>
                    <span>{rec.fromClassName}</span>
                    <ArrowRight className="h-3 w-3" />
                    <span>{rec.toClassName}</span>
                  </li>
                ))}
              </ul>
              <Button variant="outline" size="sm" onClick={promoteNextBatch}>
                Continue promoting from {lastResult.promotions[0]?.toClassName} <ArrowRight className="h-4 w-4 ml-1" />
              </Button>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><ArrowUpCircle className="h-5 w-5" /> Promotion setup</CardTitle></CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <div><Label>Current class</Label>
              <Select value={sourceClassId} onValueChange={changeSource}>
                <SelectTrigger><SelectValue placeholder="Select class" /></SelectTrigger>
                <SelectContent>{classes.map((item) => <SelectItem key={item.id} value={item.id}>{classLabel(item)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label>Next grade / class</Label>
              <Select value={targetClassId} onValueChange={setTargetClassId} disabled={!targetClasses.length}>
                <SelectTrigger><SelectValue placeholder={sourceClass && nextLevel == null ? "Highest grade" : "Select destination"} /></SelectTrigger>
                <SelectContent>{targetClasses.map((item) => <SelectItem key={item.id} value={item.id}>{classLabel(item)}</SelectItem>)}</SelectContent>
              </Select>
              {sourceClass && nextLevel == null && (
                <p className="text-xs text-muted-foreground mt-1">No class has a higher grade level than {classLabel(sourceClass)} (level {sourceClass.levelOrder}). Set each class's grade level on the Classes page.</p>
              )}
              {targetClassId && seatsLeft != null && (
                <p className={`text-xs mt-1 ${seatsLeft <= 0 ? "text-destructive" : "text-muted-foreground"}`}>
                  {seatsLeft > 0 ? `${seatsLeft} seat${seatsLeft === 1 ? "" : "s"} left` : "Class is at capacity"}
                </p>
              )}
            </div>
            <div><Label>Academic year</Label>
              <Select value={academicYearId || "__current"} onValueChange={(value) => setAcademicYearId(value === "__current" ? "" : value)}>
                <SelectTrigger><SelectValue placeholder="Current year" /></SelectTrigger>
                <SelectContent><SelectItem value="__current">Current academic year</SelectItem>{years.map((year) => <SelectItem key={year.id} value={year.id}>{year.name}{year.isCurrent ? " (current)" : ""}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label>Promotion date</Label><Input type="date" value={promotedOn} onChange={(event) => setPromotedOn(event.target.value)} /></div>
            <div className="md:col-span-2 lg:col-span-4"><Label>Notes</Label><Textarea rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional promotion notes" /></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0 flex-wrap gap-3">
            <div><CardTitle className="text-base">Select pupils</CardTitle><p className="text-sm text-muted-foreground mt-1">Only active pupils can be promoted.</p></div>
            <div className="flex items-center gap-3">
              {sourceClassId && activePupils.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSelected(activePupils.map((p) => p.id))}
                  disabled={activePupils.every((p) => selected.includes(p.id))}
                >
                  <Users className="h-4 w-4 mr-1.5" /> Promote entire class ({activePupils.length})
                </Button>
              )}
              {sourceClassId && (
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input className="pl-8 w-56" placeholder="Search name or admission no." value={search} onChange={(e) => setSearch(e.target.value)} />
                </div>
              )}
              <Badge variant="secondary">{selected.length} selected</Badge>
            </div>
          </CardHeader>
          <CardContent>
            {!sourceClassId ? <EmptyState message="Select a current class to view its pupils." /> : isLoading ? <p className="text-center text-sm text-muted-foreground py-8">Loading pupils…</p> : pupils.length === 0 ? <EmptyState message="This class has no pupils." /> : filteredPupils.length === 0 ? <EmptyState icon={Search} message="No pupils match your search." /> : (
              <div className="rounded-lg border overflow-hidden">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead className="w-12"><Checkbox checked={allFilteredSelected} onCheckedChange={(value) => toggleAll(value === true)} /></TableHead>
                    <TableHead>Pupil</TableHead>
                    <TableHead>Admission number</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Current class</TableHead>
                    <TableHead className="text-right">Outstanding balance</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>{filteredPupils.map((pupil) => {
                    const bal = balanceByPupil.get(pupil.id) ?? 0;
                    return (
                      <TableRow key={pupil.id}>
                        <TableCell><Checkbox disabled={pupil.status !== "ACTIVE"} checked={selected.includes(pupil.id)} onCheckedChange={(value) => togglePupil(pupil.id, value === true)} /></TableCell>
                        <TableCell className="font-medium">{pupil.fullName}</TableCell>
                        <TableCell className="font-mono text-xs">{pupil.admissionNo}</TableCell>
                        <TableCell><Badge variant={pupil.status === "ACTIVE" ? "default" : "secondary"}>{pupil.status}</Badge></TableCell>
                        <TableCell>{sourceClass ? classLabel(sourceClass) : "—"}</TableCell>
                        <TableCell className="text-right">
                          {bal > 0 ? <Badge variant="warning">{money(bal)}</Badge> : <span className="text-muted-foreground">—</span>}
                        </TableCell>
                      </TableRow>
                    );
                  })}</TableBody>
                </Table>
              </div>
            )}
            {canManage && (
              <div className="flex justify-end mt-4">
                <Button onClick={() => setReviewOpen(true)} disabled={!selected.length || !targetClassId || !promotedOn}>
                  <CheckCircle2 className="h-4 w-4 mr-1.5" /> Review & promote {selected.length || ""}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Confirm promotion</DialogTitle>
            <DialogDescription>
              {selected.length} pupil{selected.length === 1 ? "" : "s"} will move from{" "}
              <span className="font-medium text-foreground">{sourceClass ? classLabel(sourceClass) : "—"}</span> to{" "}
              <span className="font-medium text-foreground">{targetClass ? classLabel(targetClass) : "—"}</span>
              {promotedOn ? `, effective ${promotedOn}` : ""}.
            </DialogDescription>
          </DialogHeader>

          {selectedWithBalance.length > 0 && (
            <div className="flex gap-2 rounded-md border border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30 p-3 text-sm">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <p>
                {selectedWithBalance.length} of these pupil{selectedWithBalance.length === 1 ? "" : "s"} still owe{" "}
                <span className="font-semibold">{money(selectedBalanceTotal)}</span> in total. Balances carry forward
                with the pupil and remain payable after promotion — this won't block the move.
              </p>
            </div>
          )}

          <ul className="max-h-56 overflow-y-auto text-sm divide-y rounded-md border">
            {selectedPupils.map((p) => {
              const bal = balanceByPupil.get(p.id) ?? 0;
              return (
                <li key={p.id} className="flex items-center justify-between px-3 py-2">
                  <span>{p.fullName}</span>
                  {bal > 0 && <Badge variant="warning">{money(bal)} owing</Badge>}
                </li>
              );
            })}
          </ul>

          {notes && <p className="text-sm text-muted-foreground">Note: {notes}</p>}

          <DialogFooter>
            <Button variant="outline" onClick={() => setReviewOpen(false)}>Cancel</Button>
            <Button onClick={() => promote.mutate()} disabled={promote.isPending}>
              {promote.isPending ? "Promoting…" : `Confirm promotion of ${selected.length}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function StatCard({ icon: Icon, label, value, accent }: { icon: any; label: string; value: any; accent?: boolean }) {
  return (
    <Card>
      <CardContent className="p-5 flex items-center gap-4">
        <div className={`rounded-xl p-3 ${accent ? "bg-destructive text-destructive-foreground" : "bg-secondary text-secondary-foreground"}`}>
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="font-display text-2xl leading-none mt-0.5">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function classLabel(item: { name: string; stream?: string }) {
  return `${item.name}${item.stream ? ` ${item.stream}` : ""}`;
}
