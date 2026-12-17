import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api, type Subject } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Plus, Pencil, Trash2, School, Users, BookMarked } from "lucide-react";
import { toast } from "sonner";
import { useAuth, hasPermission } from "@/lib/auth";

export const Route = createFileRoute("/_authenticated/subjects")({
  head: () => ({ meta: [{ title: "Subjects" }] }),
  component: Subjects,
});

function Subjects() {
  const qc = useQueryClient();
  const { permissions } = useAuth();
  const canManage = hasPermission(permissions, "subjects:manage");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Subject | null>(null);
  const [viewing, setViewing] = useState<Subject | null>(null);
  const { data = [] } = useQuery({ queryKey: ["subjects"], queryFn: () => api.subjects.list() });
  const create = useMutation({
    mutationFn: (f: { name: string; code?: string }) => api.subjects.create({ name: f.name, code: f.code || undefined }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["subjects"] }); toast.success("Subject added"); setOpen(false); },
    onError: (e: any) => toast.error(e.message),
  });
  const update = useMutation({
    mutationFn: ({ id, ...f }: { id: string; name: string; code?: string }) => api.subjects.update(id, { name: f.name, code: f.code || undefined }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["subjects"] }); toast.success("Subject updated"); setEditing(null); },
    onError: (e: any) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.subjects.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["subjects"] }); toast.success("Deleted"); },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <>
      <PageHeader title="Subjects" actions={
        canManage ? (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button><Plus className="h-4 w-4 mr-1" /> Add subject</Button></DialogTrigger>
            <DialogContent>
              <SubjectForm onSubmit={(f) => create.mutate(f)} />
            </DialogContent>
          </Dialog>
        ) : undefined
      } />
      <div className="p-6">
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Code</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.length === 0 ? <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground py-8">No subjects yet.</TableCell></TableRow>
                : data.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium">
                      <button type="button" className="hover:underline text-left" onClick={() => setViewing(s)}>{s.name}</button>
                    </TableCell>
                    <TableCell>{s.code ?? "—"}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" onClick={() => setViewing(s)}><BookMarked className="h-4 w-4" /></Button>
                      {canManage && <Button variant="ghost" size="icon" onClick={() => setEditing(s)}><Pencil className="h-4 w-4" /></Button>}
                      {canManage && <Button variant="ghost" size="icon" onClick={() => { if (confirm(`Delete ${s.name}?`)) remove.mutate(s.id); }}><Trash2 className="h-4 w-4 text-destructive" /></Button>}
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
            <SubjectForm initial={editing} onSubmit={(f) => update.mutate({ id: editing.id, ...f })} />
          </DialogContent>
        </Dialog>
      )}

      {viewing && (
        <Dialog open onOpenChange={() => setViewing(null)}>
          <SubjectDetailDialog
            subject={viewing}
            onEdit={canManage ? () => { setEditing(viewing); setViewing(null); } : undefined}
          />
        </Dialog>
      )}
    </>
  );
}

function SubjectDetailDialog({ subject, onEdit }: { subject: Subject; onEdit?: () => void }) {
  const { data: timetable = [] } = useQuery({ queryKey: ["timetable-all"], queryFn: () => api.timetable.list() });
  const { data: homework = [] } = useQuery({ queryKey: ["homework"], queryFn: () => api.homework.list() });

  const classesTaught = useMemo(() => {
    const map = new Map<string, { name: string; teachers: Set<string> }>();
    for (const slot of timetable) {
      if (slot.subject?.id !== subject.id || !slot.schoolClass) continue;
      const label = `${slot.schoolClass.name}${slot.schoolClass.stream ? " " + slot.schoolClass.stream : ""}`;
      const entry = map.get(slot.schoolClass.id) ?? { name: label, teachers: new Set<string>() };
      if (slot.teacher) entry.teachers.add(slot.teacher.fullName);
      map.set(slot.schoolClass.id, entry);
    }
    return [...map.values()];
  }, [timetable, subject.id]);

  const teacherCount = useMemo(() => {
    const names = new Set<string>();
    classesTaught.forEach((c) => c.teachers.forEach((t) => names.add(t)));
    return names.size;
  }, [classesTaught]);

  const homeworkCount = homework.filter((h) => h.subject?.id === subject.id).length;

  return (
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle className="flex items-center justify-between gap-2 pr-6">
          <span className="flex items-center gap-2">
            {subject.name}
            {subject.code && <Badge variant="outline">{subject.code}</Badge>}
          </span>
          {onEdit && <Button variant="outline" size="sm" onClick={onEdit}><Pencil className="h-3.5 w-3.5 mr-1.5" />Edit</Button>}
        </DialogTitle>
      </DialogHeader>

      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <MetaStat icon={School} label="Classes taught" value={classesTaught.length} />
          <MetaStat icon={Users} label="Teachers assigned" value={teacherCount} />
          <MetaStat icon={BookMarked} label="Homework posted" value={homeworkCount} />
        </div>
        <div>
          <Label className="mb-1.5 block">Classes &amp; teachers</Label>
          {classesTaught.length === 0 ? (
            <p className="text-sm text-muted-foreground">Not yet scheduled for any class on the timetable.</p>
          ) : (
            <div className="rounded-lg border">
              <Table>
                <TableHeader><TableRow><TableHead>Class</TableHead><TableHead>Teacher(s)</TableHead></TableRow></TableHeader>
                <TableBody>
                  {classesTaught.map((c) => (
                    <TableRow key={c.name}>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell className="text-muted-foreground">{c.teachers.size ? [...c.teachers].join(", ") : "— Unassigned —"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </div>
    </DialogContent>
  );
}

function MetaStat({ icon: Icon, label, value }: { icon: any; label: string; value: any }) {
  return (
    <div className="rounded-lg border p-3 flex items-center gap-3">
      <div className="rounded-lg p-2 bg-secondary text-secondary-foreground">
        <Icon className="h-4 w-4" />
      </div>
      <div>
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="font-display text-lg leading-none mt-0.5">{value}</p>
      </div>
    </div>
  );
}

function SubjectForm({ onSubmit, initial }: { onSubmit: (f: { name: string; code?: string }) => void; initial?: Subject }) {
  const [f, setF] = useState({ name: initial?.name ?? "", code: initial?.code ?? "" });
  return (
    <>
      <DialogHeader><DialogTitle>{initial ? "Edit subject" : "New subject"}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div><Label>Name</Label><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div><Label>Code</Label><Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></div>
      </div>
      <DialogFooter><Button onClick={() => onSubmit(f)} disabled={!f.name}>Save</Button></DialogFooter>
    </>
  );
}
