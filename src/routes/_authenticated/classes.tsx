import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api, type SchoolClass, type Pupil } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Plus, Pencil, Trash2, Users, X, Printer, GraduationCap, DoorOpen, BookOpen } from "lucide-react";
import { toast } from "sonner";
import { PrintOverlay, DocHeader, useSchool } from "@/components/PrintableDoc";
import { useAuth, hasPermission } from "@/lib/auth";
import { useAcademicYear } from "@/lib/academicYear";

export const Route = createFileRoute("/_authenticated/classes")({
  head: () => ({ meta: [{ title: "Classes" }] }),
  component: Classes,
});

function classLabel(c: { name: string; stream?: string }) {
  return `${c.name}${c.stream ? " " + c.stream : ""}`;
}

function Classes() {
  const qc = useQueryClient();
  const { permissions } = useAuth();
  const canManage = hasPermission(permissions, "classes:manage");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<SchoolClass | null>(null);
  const [viewing, setViewing] = useState<SchoolClass | null>(null);
  const { data = [] } = useQuery({
    queryKey: ["classes-list"],
    queryFn: () => api.classes.list(),
  });
  // Only feeds the class-teacher picker (Add/Edit class dialogs, and the reassign Select
  // in the table) — all gated by classes:manage.
  const { data: teachers = [] } = useQuery({
    queryKey: ["teachers"],
    enabled: canManage,
    queryFn: () => api.staff.teachers(),
  });
  const create = useMutation({
    mutationFn: (f: any) => api.classes.create(f),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["classes-list"] }); toast.success("Class added"); setOpen(false); },
    onError: (e: any) => toast.error(e.message),
  });
  const update = useMutation({
    mutationFn: ({ id, ...f }: any) => api.classes.update(id, f),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["classes-list"] }); toast.success("Class updated"); setEditing(null); },
    onError: (e: any) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.classes.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["classes-list"] }); toast.success("Class deleted"); },
    onError: (e: any) => toast.error(e.message),
  });
  const reassign = useMutation({
    mutationFn: ({ id, classTeacherId }: any) => api.classes.update(id, { classTeacherId: classTeacherId || undefined }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["classes-list"] }); toast.success("Teacher updated"); },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <>
      <PageHeader title="Classes & streams" actions={
        canManage ? (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button><Plus className="h-4 w-4 mr-1" /> Add class</Button></DialogTrigger>
            <DialogContent>
              <ClassForm teachers={teachers} onSubmit={(f: any) => create.mutate(f)} />
            </DialogContent>
          </Dialog>
        ) : undefined
      } />
      <div className="p-6">
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Stream</TableHead><TableHead>Grade level</TableHead><TableHead>Class teacher</TableHead><TableHead>Capacity</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.length === 0 ? <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-8">No classes yet.</TableCell></TableRow>
                : data.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">
                      <button type="button" className="hover:underline text-left" onClick={() => setViewing(c)}>{c.name}</button>
                    </TableCell>
                    <TableCell>{c.stream ?? "—"}</TableCell>
                    <TableCell>{c.levelOrder}</TableCell>
                    <TableCell>
                      {canManage ? (
                        <Select value={c.classTeacher?.id ?? "__none"} onValueChange={(v) => reassign.mutate({ id: c.id, classTeacherId: v === "__none" ? null : v })}>
                          <SelectTrigger className="h-8 w-[200px]"><SelectValue placeholder="Assign teacher" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__none">— Unassigned —</SelectItem>
                            {teachers.map((t) => <SelectItem key={t.id} value={t.id}>{t.fullName}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      ) : (c.classTeacher?.fullName ?? "—")}
                    </TableCell>
                    <TableCell>{c.capacity ?? "—"}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="sm" onClick={() => setViewing(c)}><Users className="h-4 w-4" /></Button>
                      {canManage && <Button variant="ghost" size="sm" onClick={() => setEditing(c)}><Pencil className="h-4 w-4" /></Button>}
                      {canManage && <Button variant="ghost" size="sm" onClick={() => { if (confirm(`Delete class "${c.name}"?`)) remove.mutate(c.id); }}><Trash2 className="h-4 w-4 text-destructive" /></Button>}
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </div>
      </div>
      {editing && (
        <Dialog open onOpenChange={() => setEditing(null)}>
          <DialogContent>
            <ClassForm teachers={teachers} initial={editing} onSubmit={(f: any) => update.mutate({ id: editing.id, ...f })} />
          </DialogContent>
        </Dialog>
      )}
      {viewing && (
        <Dialog open onOpenChange={() => setViewing(null)}>
          <ClassDetailDialog schoolClass={viewing} />
        </Dialog>
      )}
    </>
  );
}

function ClassDetailDialog({ schoolClass }: { schoolClass: SchoolClass }) {
  const qc = useQueryClient();
  const { permissions } = useAuth();
  const canEditPupils = hasPermission(permissions, "pupils:edit");
  const [addId, setAddId] = useState("");
  const [search, setSearch] = useState("");
  const [printOpen, setPrintOpen] = useState(false);
  const { data: school } = useSchool();
  // Driven by the global year switcher (header/dashboard) now. The current year (or "All
  // years") means this class's live roster (editable); a specific past year reconstructs
  // who was actually in this class that year from enrollment history — read-only.
  const { years, selectedYearId: yearFilter, isHistoricalYear: viewingHistory } = useAcademicYear();

  const { data: inClass = [], isLoading } = useQuery({
    queryKey: ["pupils-by-class", schoolClass.id, yearFilter],
    queryFn: () => api.pupils.byClass(schoolClass.id, yearFilter || undefined),
  });
  // Only feeds the "add pupil to class" picker, which is itself gated by pupils:edit.
  const { data: allPupils = [] } = useQuery({ queryKey: ["pupils-all"], enabled: canEditPupils, queryFn: () => api.pupils.all() });
  const { data: timetable = [] } = useQuery({ queryKey: ["timetable-all"], queryFn: () => api.timetable.list() });

  const subjectsTaught = useMemo(() => {
    const map = new Map<string, { name: string; teachers: Set<string> }>();
    for (const slot of timetable) {
      if (slot.schoolClass?.id !== schoolClass.id || !slot.subject) continue;
      const entry = map.get(slot.subject.id) ?? { name: slot.subject.name, teachers: new Set<string>() };
      if (slot.teacher) entry.teachers.add(slot.teacher.fullName);
      map.set(slot.subject.id, entry);
    }
    return [...map.values()];
  }, [timetable, schoolClass.id]);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["pupils-by-class", schoolClass.id] });
    qc.invalidateQueries({ queryKey: ["pupils-all"] });
  };

  const setClass = useMutation({
    mutationFn: ({ pupil, classId }: { pupil: Pupil; classId: string | null }) =>
      api.pupils.update(pupil.id, { fullName: pupil.fullName, ...({ classId } as any) }),
    onSuccess: invalidate,
    onError: (e: any) => toast.error(e.message),
  });

  const notInClass = allPupils.filter((p) => p.schoolClass?.id !== schoolClass.id);
  const filtered = notInClass.filter((p) => {
    const s = search.toLowerCase().trim();
    return !s || p.fullName.toLowerCase().includes(s) || p.admissionNo.toLowerCase().includes(s);
  });

  const seatsLeft = schoolClass.capacity && schoolClass.capacity > 0 ? schoolClass.capacity - inClass.length : null;

  return (
    <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="flex items-center justify-between gap-2 pr-6">
          <span>{classLabel(schoolClass)}</span>
          <Button variant="outline" size="sm" onClick={() => setPrintOpen(true)} disabled={inClass.length === 0}>
            <Printer className="h-3.5 w-3.5 mr-1.5" />Print register
          </Button>
        </DialogTitle>
      </DialogHeader>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="roster">Roster ({inClass.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4 pt-1">
          <div className="grid gap-3 sm:grid-cols-3">
            <MetaStat icon={GraduationCap} label="Grade level" value={schoolClass.levelOrder} />
            <MetaStat icon={Users} label="Enrolled" value={`${inClass.length}${schoolClass.capacity ? ` / ${schoolClass.capacity}` : ""}`} />
            <MetaStat icon={DoorOpen} label="Seats left" value={seatsLeft != null ? seatsLeft : "Unlimited"} accent={seatsLeft != null && seatsLeft <= 0} />
          </div>
          <div className="rounded-lg border p-3 text-sm">
            <p className="text-muted-foreground">Class teacher</p>
            <p className="font-medium mt-0.5">{schoolClass.classTeacher?.fullName ?? "— Unassigned —"}</p>
          </div>
          <div>
            <Label className="mb-1.5 flex items-center gap-1.5"><BookOpen className="h-3.5 w-3.5" /> Subjects taught</Label>
            {subjectsTaught.length === 0 ? (
              <p className="text-sm text-muted-foreground">No subjects scheduled for this class on the timetable yet.</p>
            ) : (
              <div className="rounded-lg border">
                <Table>
                  <TableHeader><TableRow><TableHead>Subject</TableHead><TableHead>Teacher(s)</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {subjectsTaught.map((s) => (
                      <TableRow key={s.name}>
                        <TableCell className="font-medium">{s.name}</TableCell>
                        <TableCell className="text-muted-foreground">{s.teachers.size ? [...s.teachers].join(", ") : "— Unassigned —"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="roster" className="space-y-4 pt-1">
          {viewingHistory && (
            <p className="text-xs text-muted-foreground rounded-lg bg-muted/50 px-3 py-2">
              Showing who was in this class during {years.find((y) => y.id === yearFilter)?.name} — read-only.
              Change the year from the switcher in the header to view a different one.
            </p>
          )}
          {canEditPupils && !viewingHistory && (
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Label>Add pupil to class</Label>
                <Input placeholder="Search name or admission no…" value={search} onChange={(e) => setSearch(e.target.value)} className="mb-1.5" />
                <Select value={addId} onValueChange={setAddId}>
                  <SelectTrigger><SelectValue placeholder={`Pick from ${filtered.length} pupils…`} /></SelectTrigger>
                  <SelectContent>
                    {filtered.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.fullName}{p.schoolClass ? ` (currently ${classLabel(p.schoolClass)})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                disabled={!addId || setClass.isPending}
                onClick={() => {
                  const pupil = allPupils.find((p) => p.id === addId);
                  if (pupil) setClass.mutate({ pupil, classId: schoolClass.id });
                  setAddId("");
                }}
              >
                Add
              </Button>
            </div>
          )}

          <div>
            <Label className="mb-1.5 block">{viewingHistory ? "Enrolled that year" : "Currently enrolled"} ({inClass.length})</Label>
            <div className="rounded-lg border bg-card">
              <Table>
                <TableBody>
                  {isLoading ? (
                    <TableRow><TableCell className="text-center text-muted-foreground py-6">Loading…</TableCell></TableRow>
                  ) : inClass.length === 0 ? (
                    <TableRow><TableCell className="text-center text-muted-foreground py-6">No pupils in this class yet.</TableCell></TableRow>
                  ) : (
                    inClass.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="font-medium py-2">{p.fullName}</TableCell>
                        <TableCell className="font-mono text-[11.5px] text-muted-foreground py-2">{p.admissionNo}</TableCell>
                        <TableCell className="text-right py-2">
                          {canEditPupils && !viewingHistory && (
                            <Button
                              variant="ghost" size="sm"
                              disabled={setClass.isPending}
                              onClick={() => setClass.mutate({ pupil: p, classId: null })}
                            >
                              <X className="h-4 w-4 text-destructive" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {printOpen && (
        <PrintOverlay onClose={() => setPrintOpen(false)}>
          <ClassRegisterPrint school={school} schoolClass={schoolClass} pupils={inClass} />
        </PrintOverlay>
      )}
    </DialogContent>
  );
}

function MetaStat({ icon: Icon, label, value, accent }: { icon: any; label: string; value: any; accent?: boolean }) {
  return (
    <div className="rounded-lg border p-3 flex items-center gap-3">
      <div className={`rounded-lg p-2 ${accent ? "bg-destructive text-destructive-foreground" : "bg-secondary text-secondary-foreground"}`}>
        <Icon className="h-4 w-4" />
      </div>
      <div>
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="font-display text-lg leading-none mt-0.5">{value}</p>
      </div>
    </div>
  );
}

function ClassRegisterPrint({ school, schoolClass, pupils }: any) {
  return (
    <div className="p-8 bg-white text-black" style={{ minWidth: 700 }}>
      <DocHeader school={{ ...school, logoUrl: school?.logoUrl ?? "/logo.png" }} title="Class Register" />
      <p className="text-sm mb-4">
        Class: <span className="font-medium">{classLabel(schoolClass)}</span>
        {"   "}Class teacher: <span className="font-medium">{schoolClass.classTeacher?.fullName ?? "—"}</span>
        {"   "}Total pupils: <span className="font-medium">{pupils.length}</span>
      </p>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr>
            <th className="border border-gray-300 p-1.5 w-8 text-left">#</th>
            <th className="border border-gray-300 p-1.5 text-left">Admission No.</th>
            <th className="border border-gray-300 p-1.5 text-left">Full name</th>
            <th className="border border-gray-300 p-1.5 text-left w-16">Gender</th>
            <th className="border border-gray-300 p-1.5 text-left w-24">Date of birth</th>
            <th className="border border-gray-300 p-1.5 text-left w-20">Status</th>
          </tr>
        </thead>
        <tbody>
          {pupils.map((p: Pupil, idx: number) => (
            <tr key={p.id}>
              <td className="border border-gray-300 p-1.5">{idx + 1}</td>
              <td className="border border-gray-300 p-1.5 font-mono">{p.admissionNo}</td>
              <td className="border border-gray-300 p-1.5">{p.fullName}</td>
              <td className="border border-gray-300 p-1.5">{p.gender ?? "—"}</td>
              <td className="border border-gray-300 p-1.5">{p.dob ?? "—"}</td>
              <td className="border border-gray-300 p-1.5">{p.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid grid-cols-2 gap-16 mt-10">
        <div className="border-t border-black pt-2"><p className="text-xs">Class Teacher signature</p></div>
        <div className="border-t border-black pt-2"><p className="text-xs">Head Teacher signature</p></div>
      </div>
    </div>
  );
}

function ClassForm({ teachers, onSubmit, initial }: any) {
  const [f, setF] = useState({
    name: initial?.name ?? "",
    stream: initial?.stream ?? "",
    levelOrder: initial?.levelOrder ?? 1,
    capacity: initial?.capacity ?? 30,
    classTeacherId: initial?.classTeacher?.id ?? "",
  });
  return (
    <>
      <DialogHeader><DialogTitle>{initial ? "Edit class" : "New class"}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Name</Label><Input placeholder="Grade 1" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div><Label>Stream</Label><Input placeholder="A (optional)" value={f.stream} onChange={(e) => setF({ ...f, stream: e.target.value })} /></div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Grade level</Label><Input type="number" min={1} value={f.levelOrder} onChange={(e) => setF({ ...f, levelOrder: Number(e.target.value) })} />
            <p className="text-xs text-muted-foreground mt-1">1 for Grade 1, 2 for Grade 2… Streams of the same grade share a number. Promotions move pupils to the next number.</p></div>
          <div><Label>Capacity</Label><Input type="number" value={f.capacity} onChange={(e) => setF({ ...f, capacity: Number(e.target.value) })} /></div>
        </div>
        <div><Label>Class teacher</Label>
          <Select value={f.classTeacherId || "__none"} onValueChange={(v) => setF({ ...f, classTeacherId: v === "__none" ? "" : v })}>
            <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__none">— None —</SelectItem>
              {teachers.map((t: any) => <SelectItem key={t.id} value={t.id}>{t.fullName}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      <DialogFooter><Button onClick={() => onSubmit({ ...f, stream: f.stream || null, classTeacherId: f.classTeacherId || null })} disabled={!f.name}>Save</Button></DialogFooter>
    </>
  );
}
