import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Plus, MapPin, Trash2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/EmptyState";
import { useAuth, hasAny, ADMIN_ROLES } from "@/lib/auth";
import { useAcademicYear } from "@/lib/academicYear";

export const Route = createFileRoute("/_authenticated/calendar")({
  head: () => ({ meta: [{ title: "School calendar" }] }),
  component: CalendarPage,
});

function CalendarPage() {
  const { roles } = useAuth();
  const canManage = hasAny(roles, ADMIN_ROLES);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const { selectedYearId: yearFilter } = useAcademicYear();
  const { data: rawEvents = [] } = useQuery({
    queryKey: ["events", yearFilter],
    queryFn: () => api.events.list(yearFilter || undefined),
  });
  const data = useMemo(
    () => [...rawEvents].sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()),
    [rawEvents],
  );
  // Grouped by month so the list reads as a sequence rather than an unordered grid — each
  // group keeps chronological order, and a past event is visually de-emphasized rather than
  // removed, so the page still works as a record of what already happened this year.
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const groups = useMemo(() => {
    const map = new Map<string, typeof data>();
    for (const e of data) {
      const key = new Date(e.startsAt).toLocaleDateString(undefined, { month: "long", year: "numeric" });
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(e);
    }
    return Array.from(map.entries());
  }, [data]);
  const create = useMutation({
    mutationFn: (f: any) => api.events.create(f),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["events"] }); toast.success("Event added"); setOpen(false); },
    onError: (e: any) => toast.error(e.message),
  });
  const update = useMutation({
    mutationFn: ({ id, data }: any) => api.events.update(id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["events"] }); toast.success("Event updated"); setEditing(null); },
    onError: (e: any) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.events.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["events"] }); toast.success("Deleted"); },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <>
      <PageHeader title="School calendar" description="Term dates, events, meetings and activities"
        actions={
          canManage ? (
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild><Button><Plus className="h-4 w-4 mr-1" /> New event</Button></DialogTrigger>
              <EventForm onSubmit={(f: any) => create.mutate(f)} />
            </Dialog>
          ) : undefined
        } />
      <div className="p-6 max-w-3xl mx-auto space-y-8">
        {data.length === 0 && <EmptyState message="No events scheduled yet." />}
        {groups.map(([month, events]) => (
          <div key={month}>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
              {month}
            </h2>
            <div className="space-y-3">
              {events.map((e) => {
                const start = new Date(e.startsAt);
                const isPast = start < today;
                return (
                  <Card key={e.id} className={isPast ? "opacity-60" : undefined}>
                    <CardContent className="p-4 flex gap-4">
                      <div className="flex flex-col items-center justify-center rounded-lg border bg-muted/50 w-14 h-14 shrink-0">
                        <span className="text-[10px] font-medium uppercase text-muted-foreground">
                          {start.toLocaleDateString(undefined, { month: "short" })}
                        </span>
                        <span className="text-lg font-bold leading-none">{start.getDate()}</span>
                      </div>
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-semibold truncate">{e.title}</h3>
                          <div className="flex items-center gap-1 shrink-0">
                            <Badge variant="secondary">{e.audience}</Badge>
                            {canManage && (
                              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setEditing(e)}><Pencil className="h-3.5 w-3.5" /></Button>
                            )}
                            {canManage && (
                              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => { if (confirm(`Delete ${e.title}?`)) remove.mutate(e.id); }}><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>
                            )}
                          </div>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {start.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}
                          {e.endsAt
                            ? ` → ${new Date(e.endsAt).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}`
                            : ""}
                        </p>
                        {e.location && (
                          <p className="text-xs flex items-center gap-1 text-muted-foreground">
                            <MapPin className="h-3 w-3" />{e.location}
                          </p>
                        )}
                        {e.description && <p className="text-sm">{e.description}</p>}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {editing && (
        <Dialog open onOpenChange={(o) => !o && setEditing(null)}>
          <EventForm initial={editing} onSubmit={(f: any) => update.mutate({ id: editing.id, data: f })} />
        </Dialog>
      )}
    </>
  );
}

// datetime-local inputs need a bare local "YYYY-MM-DDTHH:mm" with no zone/offset; the backend
// returns a zone-bearing ISO instant, so this strips the offset back out for editing.
function toLocalInput(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function EventForm({ onSubmit, initial }: any) {
  const [f, setF] = useState({
    title: initial?.title ?? "",
    description: initial?.description ?? "",
    startsAt: toLocalInput(initial?.startsAt),
    endsAt: toLocalInput(initial?.endsAt),
    location: initial?.location ?? "",
    // The backend returns this canonically upper-cased (e.g. "ALL") regardless of the case
    // it was created with, but the select's options are lower-case — lower-case it here so
    // the edit dialog actually shows the pupil's current audience instead of a blank field.
    audience: (initial?.audience ?? "all").toLowerCase(),
  });
  return (
    <DialogContent>
      <DialogHeader><DialogTitle>{initial ? "Edit event" : "New event"}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div><Label>Title</Label><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Starts</Label><Input type="datetime-local" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} /></div>
          <div><Label>Ends</Label><Input type="datetime-local" value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} /></div>
        </div>
        <div><Label>Location</Label><Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></div>
        <div><Label>Audience</Label>
          <Select value={f.audience} onValueChange={(v) => setF({ ...f, audience: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{["all","staff","parents","pupils","class"].map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label>Description</Label><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
      </div>
      <DialogFooter>
        <Button
          onClick={() =>
            onSubmit({
              ...f,
              // <input type="datetime-local"> yields a bare "YYYY-MM-DDTHH:mm" with no
              // zone/offset, but the backend's Event.startsAt/endsAt are java.time.Instant —
              // Jackson rejects anything without one (400 "request body could not be read").
              // new Date(...) parses the bare string as browser-local time; toISOString()
              // gives back a proper offset-bearing instant the backend can deserialize.
              startsAt: new Date(f.startsAt).toISOString(),
              endsAt: f.endsAt ? new Date(f.endsAt).toISOString() : undefined,
            })
          }
          disabled={!f.title || !f.startsAt}
        >
          Save
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}