import { t as tr } from "@/lib/i18n"
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import { HardDrive, Play, Plus, RefreshCw, Trash2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { CollapsibleCard } from "@/components/ui/collapsible-card"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { ErrorState } from "@/components/ui/error-state"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { MultiSelect } from "@/components/ui/multi-select"
import { PageHeader } from "@/components/ui/page-header"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { StatusDot } from "@/components/ui/status-dot"
import { Timestamp } from "@/components/ui/timestamp"
import { Hint } from "@/components/ui/tooltip"
import { api, ApiError, type BackupJob, type ClusterResource, type ConnectionInventory, type ReplicationJob, type ReplicationStatus } from "@/lib/api"
import { ConnectionScope, isAllowed, useAuth } from "@/lib/auth"
import { veOnly } from "@/lib/fleet"

// PVE accepts both systemd-style calendar events ("sat 02:00", "mon-fri 08:00",
// "*:0/15") and classic 5-field cron ("0 2 * * 6"). A full parser lives
// server-side in PVE; this client-side check only catches obvious garbage
// (empty, no digits, too many fields) before it reaches the API, while the
// examples + presets below keep the syntax discoverable.
function scheduleLooksInvalid(s: string): boolean {
  const v = s.trim()
  if (!v) return true
  if (!/\d/.test(v)) return true
  if (v.split(/\s+/).length > 6) return true
  return false
}

const SCHEDULE_PRESETS: { label: string; value: string }[] = [
  { label: tr("Daily 02:00"), value: "02:00" },
  { label: tr("Sat 02:00"), value: "sat 02:00" },
  { label: tr("Mon–Fri 08:00"), value: "mon-fri 08:00" },
  { label: tr("Every 15 min"), value: "*:0/15" },
]

export function BackupsPage() {
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const { data: inventory, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: ["inventory"],
    queryFn: () => api.get<ConnectionInventory[]>("/inventory/"),
    select: veOnly,
    refetchInterval: 30_000,
  })
  const connections = inventory ?? []
  const { user } = useAuth()
  const operable = connections.filter((c) => isAllowed(user, "operator", c.connectionId))
  const manageable = connections.filter((c) => isAllowed(user, "manager", c.connectionId))

  const jobQueries = useQueries({
    queries: connections.map((c) => ({
      queryKey: ["backup-jobs", c.connectionId],
      queryFn: () => api.get<BackupJob[]>(`/connections/${c.connectionId}/cluster/backup-jobs`),
      retry: false,
    })),
  })

  const [form, setForm] = useState({ connId: "", node: "", storage: "", vmid: [] as string[] })
  const runNow = useMutation({
    mutationFn: () =>
      api.post(`/connections/${form.connId}/cluster/backup-jobs/run`, {
        node: form.node,
        storage: form.storage,
        vmids: form.vmid.length ? form.vmid : undefined,
      }),
    onSuccess: () => {
      toast.success(tr("Backup started — watch it in the Task Center"))
      queryClient.invalidateQueries({ queryKey: ["backup-jobs"] })
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Failed to start backup"),
  })

  const [scheduleConnId, setScheduleConnId] = useState("")
  const emptyScheduleForm = {
    schedule: "sat 02:00", storage: "", vmids: [] as string[], mode: "snapshot", compress: "zstd", prune: "",
    notificationMode: "", mailTo: "", mailNotification: "", bwlimit: "", pigz: "",
  }
  const [scheduleForm, setScheduleForm] = useState(emptyScheduleForm)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const pruneInvalid = scheduleForm.prune !== "" && !Number.isFinite(Number(scheduleForm.prune))
  const bwlimitInvalid = scheduleForm.bwlimit !== "" && !Number.isFinite(Number(scheduleForm.bwlimit))
  const pigzInvalid = scheduleForm.pigz !== "" && !Number.isFinite(Number(scheduleForm.pigz))
  const createJob = useMutation({
    mutationFn: () =>
      api.post(`/connections/${scheduleConnId}/cluster/backup-jobs`, {
        schedule: scheduleForm.schedule,
        storage: scheduleForm.storage,
        vmids: scheduleForm.vmids.length ? scheduleForm.vmids.join(",") : undefined,
        mode: scheduleForm.mode,
        compress: scheduleForm.compress,
        enabled: true,
        prune: scheduleForm.prune ? Number(scheduleForm.prune) : undefined,
        notificationMode: scheduleForm.notificationMode || undefined,
        mailTo: scheduleForm.notificationMode === "legacy-sendmail" ? scheduleForm.mailTo || undefined : undefined,
        mailNotification: scheduleForm.notificationMode === "legacy-sendmail" ? scheduleForm.mailNotification || undefined : undefined,
        bandwidthLimitKBps: scheduleForm.bwlimit ? Number(scheduleForm.bwlimit) : undefined,
        pigz: scheduleForm.pigz !== "" ? Number(scheduleForm.pigz) : undefined,
      }),
    onSuccess: () => {
      toast.success(tr("Backup job scheduled"))
      queryClient.invalidateQueries({ queryKey: ["backup-jobs"] })
      setScheduleForm(emptyScheduleForm)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Failed to schedule backup job"),
  })

  const deleteJob = useMutation({
    mutationFn: ({ connId, jobId }: { connId: string; jobId: string }) =>
      api.delete(`/connections/${connId}/cluster/backup-jobs/${encodeURIComponent(jobId)}`),
    onSuccess: () => {
      toast.success(tr("Backup job removed"))
      queryClient.invalidateQueries({ queryKey: ["backup-jobs"] })
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Failed to remove backup job"),
  })

  async function removeJob(connId: string, connName: string, jobId: string) {
    const ok = await confirm({
      title: `Remove job ${jobId}?`,
      description: `Ferrum stops scheduling this vzdump job on ${connName}. Existing backups on the storage are not deleted.`,
      confirmLabel: tr("Remove job"),
    })
    if (ok) deleteJob.mutate({ connId, jobId })
  }

  // Dropdown data from the inventory we already hold — no more guessing
  // node/storage names (PVE rejects unknown ones with a cryptic error).
  const runNodes = form.connId
    ? Array.from(new Set((connections.find((c) => c.connectionId === form.connId)?.resources ?? []).filter((r) => r.type === "node").map((r) => r.node)))
    : []
  const runStorages = form.connId
    ? Array.from(new Set((connections.find((c) => c.connectionId === form.connId)?.resources ?? []).filter((r) => r.type === "storage" && r.storage).map((r) => r.storage!)))
    : []
  const schedStorages = scheduleConnId
    ? Array.from(new Set((connections.find((c) => c.connectionId === scheduleConnId)?.resources ?? []).filter((r) => r.type === "storage" && r.storage).map((r) => r.storage!)))
    : []
  // Guest pick-lists sourced from the inventory already in cache — a typo'd
  // VMID can't reach the Proxmox API, matching the pattern GuestDetailDialog
  // already uses for disk/node/storage fields.
  function guestOptions(connId: string) {
    return (connections.find((c) => c.connectionId === connId)?.resources ?? [])
      .filter((r) => r.type === "qemu" || r.type === "lxc")
      .map((r) => ({ value: String(r.vmid), label: `${r.name ?? `#${r.vmid}`} (#${r.vmid})` }))
  }
  const runGuestOptions = form.connId ? guestOptions(form.connId) : []
  const schedGuestOptions = scheduleConnId ? guestOptions(scheduleConnId) : []

  return (
    <div className="space-y-4">
      <PageHeader
        title={tr("Backups")}
        description={tr("Scheduled vzdump jobs across every connection.")}
        icon={HardDrive}
        onRefresh={() => {
          void queryClient.invalidateQueries({ queryKey: ["inventory"] })
          void queryClient.invalidateQueries({ queryKey: ["backup-jobs"] })
          void queryClient.invalidateQueries({ queryKey: ["replication-jobs"] })
          void queryClient.invalidateQueries({ queryKey: ["replication-status"] })
        }}
        refreshing={isRefetching}
      />

      {isError ? (
        <ErrorState title={tr("Couldn't load connections")} onRetry={refetch} />
      ) : isLoading ? (
        <div className="space-y-3" aria-busy>
          <Skeleton className="h-56" />
          <Skeleton className="h-44" />
        </div>
      ) : connections.length === 0 ? (
        <EmptyState
          icon={HardDrive}
          title={tr("No connections configured yet")}
          description={tr("Add a Proxmox connection first — backup jobs are scheduled per cluster.")}
        />
      ) : (
        <>
          <CollapsibleCard needs="manager" title={tr("Schedule a backup job")}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>{tr("Connection")}</Label>
                  <Select
                    value={scheduleConnId}
                    onValueChange={(v) => {
                      setScheduleConnId(v)
                      setScheduleForm({ ...scheduleForm, vmids: [] })
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={tr("Select...")} />
                    </SelectTrigger>
                    <SelectContent>
                      {manageable.map((c) => (
                        <SelectItem key={c.connectionId} value={c.connectionId}>{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{tr("Schedule")}</Label>
                  <Input
                    value={scheduleForm.schedule}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, schedule: e.target.value })}
                    placeholder="sat 02:00"
                    aria-invalid={scheduleForm.schedule !== "" && scheduleLooksInvalid(scheduleForm.schedule)}
                  />
                  {/* PVE's schedule syntax was previously a guess-the-format
                      text box — the examples and presets make it teachable. */}
                  <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">{tr("Calendar expression or cron: ")}<span className="font-mono">sat 02:00</span>,{" "}
                    <span className="font-mono">mon-fri 08:00</span>, <span className="font-mono">*:0/15</span>{tr(", or")}{" "}
                    <span className="font-mono">0 2 * * 6</span>.
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {SCHEDULE_PRESETS.map((p) => (
                      <button
                        key={p.value}
                        type="button"
                        onClick={() => setScheduleForm({ ...scheduleForm, schedule: p.value })}
                        className="rounded-sm border border-[var(--border)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text)]"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  {scheduleForm.schedule !== "" && scheduleLooksInvalid(scheduleForm.schedule) && (
                    <p className="text-xs text-[var(--status-error)]" role="alert">{tr("Doesn't look like a schedule — it needs a time (e.g. 02:00) and optional days, or a 5-field cron expression.")}</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label>{tr("Storage")}</Label>
                  <Select value={scheduleForm.storage} onValueChange={(v) => setScheduleForm({ ...scheduleForm, storage: v })}>
                    <SelectTrigger>
                      <SelectValue placeholder={schedStorages.length ? "Select storage..." : "Pick a connection first"} />
                    </SelectTrigger>
                    <SelectContent>
                      {schedStorages.map((s) => (
                        <SelectItem key={s} value={s}>{s}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{tr("Guests (blank = all)")}</Label>
                  <MultiSelect
                    options={schedGuestOptions}
                    selected={scheduleForm.vmids}
                    onChange={(v) => setScheduleForm({ ...scheduleForm, vmids: v })}
                    allLabel={scheduleConnId ? "All guests" : "Pick a connection first"}
                    label={tr("Guests")}
                    className="w-full"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{tr("Mode")}</Label>
                  <Select value={scheduleForm.mode} onValueChange={(v) => setScheduleForm({ ...scheduleForm, mode: v })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="snapshot">{tr("Snapshot")}</SelectItem>
                      <SelectItem value="suspend">{tr("Suspend")}</SelectItem>
                      <SelectItem value="stop">{tr("Stop")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{tr("Keep last N (optional)")}</Label>
                  <Input
                    type="number"
                    min={1}
                    value={scheduleForm.prune}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, prune: e.target.value })}
                    placeholder="7"
                    aria-invalid={pruneInvalid}
                  />
                  {pruneInvalid && <p className="text-xs text-[var(--status-error)]">{tr("Must be a number")}</p>}
                </div>
              </div>

              <Button variant="ghost" size="sm" className="mt-2" onClick={() => setShowAdvanced(!showAdvanced)}>
                {showAdvanced ? "Hide" : tr("Show")}{tr(" advanced options")}</Button>
              {showAdvanced && (
                <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>{tr("Notification mode")}</Label>
                    <Select
                      value={scheduleForm.notificationMode || "default"}
                      onValueChange={(v) => setScheduleForm({ ...scheduleForm, notificationMode: v === "default" ? "" : v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="default">{tr("Cluster default")}</SelectItem>
                        <SelectItem value="notification-system">{tr("Notification system")}</SelectItem>
                        <SelectItem value="legacy-sendmail">{tr("Legacy sendmail")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {scheduleForm.notificationMode === "legacy-sendmail" && (
                    <>
                      <div className="space-y-1.5">
                        <Label>{tr("Mail to")}</Label>
                        <Input
                          value={scheduleForm.mailTo}
                          onChange={(e) => setScheduleForm({ ...scheduleForm, mailTo: e.target.value })}
                          placeholder="admin@example.com"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>{tr("Mail on")}</Label>
                        <Select
                          value={scheduleForm.mailNotification || "failure"}
                          onValueChange={(v) => setScheduleForm({ ...scheduleForm, mailNotification: v })}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="failure">{tr("Failure only")}</SelectItem>
                            <SelectItem value="always">{tr("Always")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </>
                  )}
                  <div className="space-y-1.5">
                    <Label>{tr("Bandwidth limit (KB/s, optional)")}</Label>
                    <Input
                      type="number"
                      min={0}
                      value={scheduleForm.bwlimit}
                      onChange={(e) => setScheduleForm({ ...scheduleForm, bwlimit: e.target.value })}
                      placeholder={tr("unlimited")}
                      aria-invalid={bwlimitInvalid}
                    />
                    {bwlimitInvalid && <p className="text-xs text-[var(--status-error)]">{tr("Must be a number")}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label>{tr("Pigz threads (optional)")}</Label>
                    <Input
                      type="number"
                      min={0}
                      value={scheduleForm.pigz}
                      onChange={(e) => setScheduleForm({ ...scheduleForm, pigz: e.target.value })}
                      placeholder={tr("off")}
                      aria-invalid={pigzInvalid}
                    />
                    {pigzInvalid && <p className="text-xs text-[var(--status-error)]">{tr("Must be a number")}</p>}
                  </div>
                </div>
              )}

              <Button
                className="mt-3"
                size="sm"
                loading={createJob.isPending}
                disabled={!scheduleConnId || !scheduleForm.storage || scheduleLooksInvalid(scheduleForm.schedule) || pruneInvalid || bwlimitInvalid || pigzInvalid}
                onClick={() => createJob.mutate()}
              >
                {!createJob.isPending && <Plus className="h-3.5 w-3.5" />}{tr(" Schedule job")}</Button>
          </CollapsibleCard>

          <CollapsibleCard needs="operator" title={tr("Run a backup now")}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label>{tr("Connection")}</Label>
                  <Select value={form.connId} onValueChange={(v) => setForm({ ...form, connId: v, node: "", storage: "", vmid: [] })}>
                    <SelectTrigger>
                      <SelectValue placeholder={tr("Select...")} />
                    </SelectTrigger>
                    <SelectContent>
                      {operable.map((c) => (
                        <SelectItem key={c.connectionId} value={c.connectionId}>{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{tr("Node")}</Label>
                  <Select value={form.node} onValueChange={(v) => setForm({ ...form, node: v })}>
                    <SelectTrigger>
                      <SelectValue placeholder={runNodes.length ? "Select node..." : "Pick a connection first"} />
                    </SelectTrigger>
                    <SelectContent>
                      {runNodes.map((n) => (
                        <SelectItem key={n} value={n}>{n}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{tr("Storage")}</Label>
                  <Select value={form.storage} onValueChange={(v) => setForm({ ...form, storage: v })}>
                    <SelectTrigger>
                      <SelectValue placeholder={runStorages.length ? "Select storage..." : "Pick a connection first"} />
                    </SelectTrigger>
                    <SelectContent>
                      {runStorages.map((s) => (
                        <SelectItem key={s} value={s}>{s}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{tr("Guests (blank = all)")}</Label>
                  <MultiSelect
                    options={runGuestOptions}
                    selected={form.vmid}
                    onChange={(v) => setForm({ ...form, vmid: v })}
                    allLabel={form.connId ? "All guests" : "Pick a connection first"}
                    label={tr("Guests")}
                    className="w-full"
                  />
                </div>
              </div>
              <Button
                className="mt-3"
                size="sm"
                loading={runNow.isPending}
                disabled={!form.connId || !form.node || !form.storage}
                onClick={() => runNow.mutate()}
              >
                {!runNow.isPending && <Play className="h-3.5 w-3.5" />}{tr(" Run backup")}</Button>
          </CollapsibleCard>

          {connections.map((c, i) => {
            const q = jobQueries[i]
            return (
              <ConnectionScope key={c.connectionId} id={c.connectionId}>
              <Card>
                <CardHeader>
                  <CardTitle>{c.name}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {q.isLoading && <Skeleton className="h-14" />}
                  {q.isError && (
                    <ErrorState title={`Couldn't load backup jobs for ${c.name}`} onRetry={q.refetch} />
                  )}
                  {q.data?.length === 0 && (
                    <p className="text-sm text-[var(--text-muted)]">{tr("No scheduled backup jobs.")}</p>
                  )}
                  {q.data?.map((job) => (
                    <div key={job.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border)] px-3 py-2 text-sm">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{job.id}</p>
                        <p className="break-words text-xs text-[var(--text-muted)]">
                          {job.schedule ?? "manual"}{tr(" · storage: ")}{job.storage ?? "-"}{tr(" · guests: ")}{job.vmid ?? "all"}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge variant={job.enabled === 0 ? "default" : "ok"}>{job.enabled === 0 ? tr("Disabled") : tr("Enabled")}</Badge>
                        <Hint label={tr("Remove job")}>
                          <Button needs="manager"
                            size="icon"
                            variant="ghost-danger"
                            aria-label={`Remove job ${job.id}`}
                            onClick={() => removeJob(c.connectionId, c.name, job.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </Hint>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
              </ConnectionScope>
            )
          })}
        </>
      )}

      {connections.length > 0 && (
        <>
          <div className="pt-2">
            <h2 className="font-display text-sm font-semibold">{tr("Replication")}</h2>
            <p className="text-sm text-[var(--text-muted)]">{tr("Storage replication (pvesr) jobs — periodic guest-disk sync to another node.")}</p>
          </div>
          {connections.map((c) => (
            <ReplicationCard key={c.connectionId} connId={c.connectionId} name={c.name} nodes={(c.resources ?? []).filter((r) => r.type === "node")} />
          ))}
        </>
      )}
    </div>
  )
}

function ReplicationCard({ connId, name, nodes }: { connId: string; name: string; nodes: ClusterResource[] }) {
  const queryClient = useQueryClient()
  const jobsQuery = useQuery({
    queryKey: ["replication-jobs", connId],
    queryFn: () => api.get<ReplicationJob[]>(`/connections/${connId}/cluster/replication-jobs`),
    retry: false,
  })

  const statusQueries = useQueries({
    queries: nodes.map((n) => ({
      queryKey: ["replication-status", connId, n.node],
      queryFn: () => api.get<ReplicationStatus[]>(`/connections/${connId}/nodes/${n.node}/replication`),
      retry: false,
    })),
  })
  const statusById = new Map<string, ReplicationStatus>()
  statusQueries.forEach((q) => (q.data ?? []).forEach((s) => statusById.set(s.id, s)))

  const runNow = useMutation({
    mutationFn: (job: ReplicationJob) => {
      const node = job.source || nodes[0]?.node
      return api.post(`/connections/${connId}/nodes/${node}/replication/${encodeURIComponent(job.id)}/run`)
    },
    onSuccess: () => {
      toast.success(tr("Replication started"))
      queryClient.invalidateQueries({ queryKey: ["replication-status", connId] })
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Failed to start replication"),
  })

  if (jobsQuery.isError) return null // replication isn't configured on many clusters — no need for an error card everywhere
  if (jobsQuery.data?.length === 0) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>{name}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {jobsQuery.data?.map((job) => {
          const status = statusById.get(job.id)
          return (
            <div key={job.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[var(--bg-muted)] px-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="flex items-center gap-2 font-medium">
                  {status?.error && <StatusDot status="error" />}{tr("Guest #")}{job.guest} <span className="font-mono text-xs text-[var(--text-muted)]">→ {job.target}</span>
                </p>
                <p className="break-words text-xs text-[var(--text-muted)] tabular">
                  {job.schedule ?? "manual"}
                  {status?.last_sync ? <>{tr(" · last sync ")}<Timestamp iso={new Date(status.last_sync * 1000).toISOString()} /></> : ""}
                  {status?.next_sync ? <>{tr(" · next ")}<Timestamp iso={new Date(status.next_sync * 1000).toISOString()} /></> : ""}
                </p>
                {status?.error && <p className="break-words text-xs text-[var(--status-error)]">{status.error}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {status?.fail_count ? <Badge variant="error">{status.fail_count}{tr(" failures")}</Badge> : null}
                <Badge variant={job.disable === 1 ? "default" : "ok"}>{job.disable === 1 ? tr("Disabled") : tr("Enabled")}</Badge>
                <Hint label={tr("Run now")}>
                  <Button needs="manager" size="icon" variant="ghost" connId={connId} aria-label={tr("Run replication now")} disabled={runNow.isPending} onClick={() => runNow.mutate(job)}>
                    <RefreshCw className="h-3.5 w-3.5" />
                  </Button>
                </Hint>
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
