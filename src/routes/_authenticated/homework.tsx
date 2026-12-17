import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { api } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { EmptyState } from "@/components/EmptyState";
import { PaginationBar } from "@/components/PaginationBar";
import { usePagination } from "@/hooks/use-pagination";
import { Plus, BookMarked, Trash2, Pencil, Search, CalendarClock, AlertTriangle, GraduationCap } from "lucide-react";
import { toast } from "sonner";
import { useAuth, hasAny, ADMIN_ROLES } from "@/lib/auth";
import { FileUploadField } from "@/components/FileUploadField";
import { AttachmentPreview } from "@/components/AttachmentPreview";

export const Route = createFileRoute("/_authenticated/homework")({
  head: () => ({ meta: [{ title: "Homework" }] }),
  component: Homework,
});

function dueStatus(dueDate?: string | null): { label: string; variant: BadgeProps["variant"] } {
  if (!dueDate) return { label: "No due date", variant: "secondary" };
  const days = differenceInCalendarDays(parseISO(dueDate), new Date());
  if (days < 0) return { label: `Overdue ${Math.abs(days)}d`, variant: "destructive" };
  if (days === 0) return { label: "Due today", variant: "warning" };
  if (days <= 3) return { label: `Due in ${days}d`, variant: "warning" };
  return { label: `Due ${format(parseISO(dueDate), "EEE, d MMM")}`, variant: "outline" };
}

function Homework() {
  const { roles } = useAuth();
  const isAdmin = hasAny(roles, ADMIN_ROLES);
  const isTeacher = roles.includes("TEACHER") && !isAdmin;
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [f, setF] = useState({ title: "", description: "", classId: "", subjectId: "", dueDate: "", attachmentUrl: "" });
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("");
  // The backend already scopes GET /homework to the caller's assigned class(es) for a
  // TEACHER-tier role (see ClassScopeService), so this list is never re-filtered client-side.
  const { data = [] } = useQuery({ queryKey: ["homework"], queryFn: () => api.homework.list() });
  const { data: myClasses = [] } = useQuery({ queryKey: ["my-classes"], enabled: isTeacher, queryFn: () => api.classes.myClasses() });
  const { data: allClasses = [] } = useQuery({ queryKey: ["classes-hw"], enabled: !isTeacher, queryFn: () => api.classes.list() });
  const classes = isTeacher ? myClasses : allClasses;
  const { data: subjects = [] } = useQuery({ queryKey: ["subjects-hw"], queryFn: () => api.subjects.list() });

  const create = useMutation({
    mutationFn: () => api.homework.create({ title: f.title, description: f.description || undefined, classId: f.classId || undefined, subjectId: f.subjectId || undefined, dueDate: f.dueDate || undefined, attachmentUrl: f.attachmentUrl || undefined }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["homework"] }); toast.success("Homework posted"); setOpen(false); },
    onError: (e: any) => toast.error(e.message),
  });
  const update = useMutation({
    mutationFn: () => api.homework.update(editing.id, { title: f.title, description: f.description || undefined, classId: f.classId || undefined, subjectId: f.subjectId || undefined, dueDate: f.dueDate || undefined, attachmentUrl: f.attachmentUrl || undefined }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["homework"] }); toast.success("Homework updated"); setEditing(null); },
    onError: (e: any) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.homework.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["homework"] }); toast.success("Deleted"); },
    onError: (e: any) => toast.error(e.message),
  });
  function openEdit(h: any) {
    setEditing(h);
    setF({ title: h.title, description: h.description ?? "", classId: h.schoolClass?.id ?? "", subjectId: h.subject?.id ?? "", dueDate: h.dueDate ?? "", attachmentUrl: h.attachmentUrl ?? "" });
  }

  const now = new Date();
  const dueThisWeek = data.filter((h) => h.dueDate && differenceInCalendarDays(parseISO(h.dueDate), now) >= 0 && differenceInCalendarDays(parseISO(h.dueDate), now) <= 7).length;
  const overdueCount = data.filter((h) => h.dueDate && differenceInCalendarDays(parseISO(h.dueDate), now) < 0).length;
  const classesCovered = new Set(data.map((h) => h.schoolClass?.id).filter(Boolean)).size;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data
      .filter((h) => !q || h.title.toLowerCase().includes(q) || h.description?.toLowerCase().includes(q))
      .filter((h) => !classFilter || h.schoolClass?.id === classFilter)
      .filter((h) => !subjectFilter || h.subject?.id === subjectFilter)
      .sort((a, b) => {
        if (!a.dueDate && !b.dueDate) return 0;
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return a.dueDate.localeCompare(b.dueDate);
      });
  }, [data, search, classFilter, subjectFilter]);

  const { pageItems, page, setPage, totalPages, pageSize, total } = usePagination(
    filtered,
    12,
    `${search}-${classFilter}-${subjectFilter}`,
  );

  return (
    <>
      <PageHeader title="Homework" description="Assignments posted to classes, with what's due and what's overdue." actions={
        <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setF({ title: "", description: "", classId: "", subjectId: "", dueDate: "", attachmentUrl: "" }); }}>
          <DialogTrigger asChild><Button><Plus className="h-4 w-4 mr-1" /> Assign</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>New homework</DialogTitle></DialogHeader>
            <HomeworkFormFields f={f} setF={setF} classes={classes} subjects={subjects} />
            <DialogFooter><Button onClick={() => create.mutate()} disabled={!f.title}>Post</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      } />

      <div className="p-6 space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard icon={BookMarked} label="Assigned" value={data.length} />
          <StatCard icon={CalendarClock} label="Due this week" value={dueThisWeek} />
          <StatCard icon={AlertTriangle} label="Overdue" value={overdueCount} accent={overdueCount > 0} />
          <StatCard icon={GraduationCap} label="Classes covered" value={classesCovered} />
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:flex-wrap">
          <div className="relative flex-1 min-w-[200px]">
            <Label className="text-sm">Search</Label>
            <Search className="absolute left-2.5 top-[34px] h-4 w-4 text-muted-foreground" />
            <Input className="pl-8" placeholder="Search by title or instructions…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div>
            <Label className="text-sm">Class</Label>
            <Select value={classFilter} onValueChange={setClassFilter}>
              <SelectTrigger className="w-48"><SelectValue placeholder="All classes" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="">All classes</SelectItem>
                {classes.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}{c.stream ? " " + c.stream : ""}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-sm">Subject</Label>
            <Select value={subjectFilter} onValueChange={setSubjectFilter}>
              <SelectTrigger className="w-44"><SelectValue placeholder="All subjects" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="">All subjects</SelectItem>
                {subjects.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        {data.length === 0 ? (
          <Card><CardContent className="p-10">
            <EmptyState icon={BookMarked} message="No homework assigned yet." description="Use Assign to post the first piece of homework to a class." />
          </CardContent></Card>
        ) : filtered.length === 0 ? (
          <Card><CardContent className="p-10">
            <EmptyState icon={Search} message="No homework matches your filters." description="Try clearing the search or filters above." />
          </CardContent></Card>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {pageItems.map((h) => {
                const status = dueStatus(h.dueDate);
                return (
                  <Card key={h.id} className="flex flex-col">
                    <CardHeader className="pb-3">
                      <CardTitle className="flex items-start justify-between gap-2 text-base">
                        <span className="flex items-start gap-2 min-w-0">
                          <BookMarked className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                          <span className="break-words">{h.title}</span>
                        </span>
                        <span className="flex items-center gap-1 shrink-0">
                          <Button variant="ghost" size="icon" onClick={() => openEdit(h)}><Pencil className="h-4 w-4" /></Button>
                          <Button variant="ghost" size="icon" onClick={() => { if (confirm("Delete this homework?")) remove.mutate(h.id); }}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                        </span>
                      </CardTitle>
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <Badge variant="outline">{h.schoolClass?.name ?? "All classes"}{h.schoolClass?.stream ? ` ${h.schoolClass.stream}` : ""}</Badge>
                        {h.subject?.name && <Badge variant="outline">{h.subject.name}</Badge>}
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-2 text-sm flex-1">
                      {h.description && <p className="whitespace-pre-wrap text-muted-foreground">{h.description}</p>}
                      {h.attachmentUrl && <AttachmentPreview url={h.attachmentUrl} />}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
            <PaginationBar page={page} totalPages={totalPages} total={total} pageSize={pageSize} onPageChange={setPage} />
          </>
        )}
      </div>

      <Dialog open={!!editing} onOpenChange={(o) => { if (!o) setEditing(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Edit homework</DialogTitle></DialogHeader>
          <HomeworkFormFields f={f} setF={setF} classes={classes} subjects={subjects} />
          <DialogFooter><Button onClick={() => update.mutate()} disabled={!f.title || update.isPending}>{update.isPending ? "Saving…" : "Save"}</Button></DialogFooter>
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

function HomeworkFormFields({ f, setF, classes, subjects }: { f: any; setF: (f: any) => void; classes: any[]; subjects: any[] }) {
  return (
    <div className="space-y-3">
      <div><Label>Title</Label><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
      <div><Label>Instructions</Label><Textarea rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
      <div className="grid grid-cols-3 gap-3">
        <div><Label>Class</Label>
          <Select value={f.classId} onValueChange={(v) => setF({ ...f, classId: v })}>
            <SelectTrigger><SelectValue placeholder="Class" /></SelectTrigger>
            <SelectContent>{classes.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}{c.stream ? " " + c.stream : ""}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label>Subject</Label>
          <Select value={f.subjectId} onValueChange={(v) => setF({ ...f, subjectId: v })}>
            <SelectTrigger><SelectValue placeholder="Subject" /></SelectTrigger>
            <SelectContent>{subjects.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label>Due</Label><Input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></div>
      </div>
      <div><Label>Attachment</Label><FileUploadField value={f.attachmentUrl} onChange={(url) => setF({ ...f, attachmentUrl: url })} /></div>
    </div>
  );
}
