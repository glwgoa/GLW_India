"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AttendanceRow } from "@/types/attendance";

const STATUSES = ["present", "late", "half day", "absent"];

/** ISO timestamp -> value for <input type="datetime-local"> in local time. */
function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Developer-only add/edit form for any employee's attendance record.
 * Pass `record` to edit, omit it to add. Mount with a `key` so state resets per record.
 */
export function AttendanceFormDialog({
  open,
  onOpenChange,
  record,
  employees,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  record: AttendanceRow | null;
  employees: { id: string; full_name: string }[];
  onSaved: (row: AttendanceRow, isNew: boolean) => void;
}) {
  const [userId, setUserId] = useState(record?.user_id ?? "");
  const [clockIn, setClockIn] = useState(toLocalInput(record?.clock_in ?? null));
  const [clockOut, setClockOut] = useState(toLocalInput(record?.clock_out ?? null));
  const [status, setStatus] = useState(record?.status ?? "present");
  const [task, setTask] = useState(record?.task ?? "");
  const [note, setNote] = useState(record?.note ?? "");
  const [submitting, setSubmitting] = useState(false);

  const isEdit = record !== null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!userId) return toast.error("Choose an employee");
    if (!clockIn) return toast.error("Clock in is required");
    const inDate = new Date(clockIn);
    const outDate = clockOut ? new Date(clockOut) : null;
    if (outDate && outDate <= inDate) return toast.error("Clock out must be after clock in");

    setSubmitting(true);
    const supabase = createClient();
    const values = {
      user_id: userId,
      clock_in: inDate.toISOString(),
      clock_out: outDate ? outDate.toISOString() : null,
      status,
      task: task.trim() || null,
      note: note.trim() || null,
    };

    const query = isEdit
      ? supabase.from("attendance").update(values).eq("id", record.id)
      : supabase.from("attendance").insert(values);
    const { data, error } = await query.select("*, profile:profiles(full_name)").single();
    setSubmitting(false);

    if (error || !data) {
      toast.error(`Could not save: ${error?.message ?? "no row returned (not permitted?)"}`);
      return;
    }
    toast.success(isEdit ? "Attendance updated" : "Attendance added");
    onSaved(data as unknown as AttendanceRow, !isEdit);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit attendance" : "Add attendance"}</DialogTitle>
          <DialogDescription>Developer only. Leave clock out empty for an open shift.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Employee</Label>
            <Select value={userId} onValueChange={(v) => setUserId(v ?? "")}>
              <SelectTrigger>
                <SelectValue placeholder="Select employee">
                  {(value: string) => employees.find((e) => e.id === value)?.full_name ?? value}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {employees.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="att-clock-in">Clock in</Label>
              <Input
                id="att-clock-in"
                type="datetime-local"
                value={clockIn}
                onChange={(e) => setClockIn(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="att-clock-out">Clock out</Label>
              <Input
                id="att-clock-out"
                type="datetime-local"
                value={clockOut}
                onChange={(e) => setClockOut(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Status</Label>
            <Select value={status} onValueChange={(v) => setStatus(v ?? "present")}>
              <SelectTrigger className="capitalize">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUSES.map((s) => (
                  <SelectItem key={s} value={s} className="capitalize">
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="att-task">Task</Label>
            <Input id="att-task" value={task} onChange={(e) => setTask(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="att-note">Note</Label>
            <Input id="att-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="animate-spin" />}
              {submitting ? "Saving..." : isEdit ? "Save changes" : "Add attendance"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
