import { t as tr } from "@/lib/i18n"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { ColumnDef } from "@tanstack/react-table"
import { Plus, Trash2 } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { DataTable } from "@/components/ui/data-table"
import { ErrorState } from "@/components/ui/error-state"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Hint } from "@/components/ui/tooltip"
import { api, ApiError, type FirewallRule } from "@/lib/api"
import { useAllowed } from "@/lib/auth"

const emptyForm = { type: "in", action: "ACCEPT", source: "", dest: "", proto: "", dport: "", macro: "", comment: "" }

/** Add/list/delete firewall rules for one scope (cluster, a node, or a
 * guest) — the rule shape and API surface are identical at every scope, so
 * this is written once and reused for all three instead of copy-pasted. */
export function FirewallRulesPanel({ basePath, queryKey }: { basePath: string; queryKey: unknown[] }) {
  const queryClient = useQueryClient()
  const canManage = useAllowed("manager")
  const confirm = useConfirm()
  const rulesQuery = useQuery({
    queryKey,
    queryFn: () => api.get<FirewallRule[]>(`${basePath}/rules`),
    retry: false,
  })

  const [form, setForm] = useState(emptyForm)
  const [showForm, setShowForm] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  // An unscoped rule (no source, dest, or macro) matches everything — almost
  // never what someone meant to create by leaving every field blank, and
  // every sibling create-form in this feature (aliases, IP sets) already
  // guards its required fields the same way.
  const addRuleInvalid = !form.source.trim() && !form.dest.trim() && !form.macro.trim()

  function invalidate() {
    queryClient.invalidateQueries({ queryKey })
  }

  const addRule = useMutation({
    mutationFn: () => api.post(`${basePath}/rules`, { ...form, enable: true }),
    onSuccess: () => {
      toast.success(tr("Rule added"))
      setForm(emptyForm)
      setShowForm(false)
      invalidate()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Failed to add rule"),
  })

  const deleteRule = useMutation({
    mutationFn: (pos: number) => api.delete(`${basePath}/rules/${pos}`),
    onSuccess: () => {
      toast.success(tr("Rule deleted"))
      invalidate()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Failed to delete rule"),
  })

  const bulkDelete = useMutation({
    mutationFn: async (positions: string[]) => {
      // Positions shift down after each delete — go highest-first so a
      // batch delete doesn't remove the wrong rules partway through.
      const sorted = positions.map(Number).sort((a, b) => b - a)
      for (const pos of sorted) await api.delete(`${basePath}/rules/${pos}`)
      return sorted.length
    },
    onSuccess: (count) => {
      toast.success(`${count} rule${count === 1 ? "" : "s"} deleted`)
      setSelected(new Set())
      invalidate()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Failed to delete some rules"),
  })

  async function removeRule(rule: FirewallRule) {
    const ok = await confirm({
      title: `Delete rule #${rule.pos}?`,
      description: rule.action === "ACCEPT"
        ? "Traffic this rule allowed falls through to the next matching rule or the default policy."
        : `Traffic that was ${rule.action === "DROP" ? "blocked" : "rejected"} by this rule may get through.`,
      confirmLabel: tr("Delete rule"),
    })
    if (ok) deleteRule.mutate(rule.pos)
  }

  async function bulkRemove(ids: string[]) {
    const ok = await confirm({
      title: `Delete ${ids.length} rule${ids.length === 1 ? "" : "s"}?`,
      description: tr("All selected rules are removed at once. Traffic they matched falls through to the remaining rules and the default policy."),
      confirmLabel: tr("Delete rules"),
    })
    if (ok) bulkDelete.mutate(ids)
  }

  const columns = useMemo<ColumnDef<FirewallRule>[]>(
    () => [
      { accessorKey: "pos", header: "#", cell: (c) => <span className="font-mono text-xs tabular">{c.getValue<number>()}</span> },
      { accessorKey: "type", header: tr("Type") },
      {
        accessorKey: "action",
        header: tr("Action"),
        cell: (c) => {
          const v = c.getValue<string>()
          return <Badge variant={v === "ACCEPT" ? "ok" : v === "DROP" || v === "REJECT" ? "error" : "default"}>{v}</Badge>
        },
      },
      {
        accessorKey: "macro",
        header: tr("Macro"),
        cell: (c) => (c.getValue<string>() ? <Badge>{c.getValue<string>()}</Badge> : <span className="text-[var(--text-muted)]">-</span>),
      },
      { accessorKey: "source", header: tr("Source"), cell: (c) => <span className="font-mono text-xs">{c.getValue<string>() ?? "-"}</span> },
      { accessorKey: "dest", header: tr("Dest"), cell: (c) => <span className="font-mono text-xs">{c.getValue<string>() ?? "-"}</span> },
      {
        id: "protoPort",
        header: tr("Proto/Port"),
        cell: (c) => <span className="font-mono text-xs">{[c.row.original.proto, c.row.original.dport].filter(Boolean).join(":") || "-"}</span>,
      },
      { accessorKey: "enable", header: tr("Enabled"), cell: (c) => (c.getValue<number>() === 0 ? "No" : "Yes") },
      { accessorKey: "comment", header: tr("Comment"), cell: (c) => <span className="text-xs text-[var(--text-muted)]">{c.getValue<string>()}</span> },
      {
        id: "actions",
        header: "",
        cell: (c) => (
          <Hint label={tr("Delete rule")}>
            <Button needs="manager"
              size="icon"
              variant="ghost"
              aria-label={`Delete rule ${c.row.original.pos}`}
              className="hover:bg-[color-mix(in_oklab,var(--status-error)_12%,transparent)] hover:text-[var(--status-error)]"
              onClick={() => removeRule(c.row.original)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </Hint>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deleteRule],
  )

  return (
    <div className="space-y-3">
      <Button needs="manager" size="sm" variant="secondary" onClick={() => setShowForm((s) => !s)}>
        <Plus className="h-3.5 w-3.5" />{tr(" Add rule")}</Button>
      {showForm && (
        <div className="grid grid-cols-2 gap-3 rounded-md border border-[var(--border)] p-3 sm:grid-cols-4">
          <div className="space-y-1.5">
            <Label>{tr("Direction")}</Label>
            <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="in">{tr("Inbound")}</SelectItem>
                <SelectItem value="out">{tr("Outbound")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{tr("Action")}</Label>
            <Select value={form.action} onValueChange={(v) => setForm({ ...form, action: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ACCEPT">{tr("Accept")}</SelectItem>
                <SelectItem value="DROP">{tr("Drop")}</SelectItem>
                <SelectItem value="REJECT">{tr("Reject")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{tr("Source")}</Label>
            <Input value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} placeholder="10.0.0.0/24" />
          </div>
          <div className="space-y-1.5">
            <Label>{tr("Dest")}</Label>
            <Input value={form.dest} onChange={(e) => setForm({ ...form, dest: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>{tr("Macro (optional)")}</Label>
            <Input value={form.macro} onChange={(e) => setForm({ ...form, macro: e.target.value })} placeholder="SSH" />
          </div>
          <div className="space-y-1.5">
            <Label>{tr("Proto")}</Label>
            <Input value={form.proto} onChange={(e) => setForm({ ...form, proto: e.target.value })} placeholder="tcp" />
          </div>
          <div className="space-y-1.5">
            <Label>{tr("Port")}</Label>
            <Input value={form.dport} onChange={(e) => setForm({ ...form, dport: e.target.value })} placeholder="443" />
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label>{tr("Comment")}</Label>
            <Input value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} />
          </div>
          <div className="col-span-2 flex items-end gap-2">
            <Button size="sm" disabled={addRuleInvalid} loading={addRule.isPending} onClick={() => addRule.mutate()}>{tr("Add rule")}</Button>
            {addRuleInvalid && <p className="text-xs text-[var(--text-muted)]">{tr("Set at least a source, dest, or macro.")}</p>}
          </div>
        </div>
      )}
      {rulesQuery.isError ? (
        <ErrorState title={tr("Couldn't load firewall rules")} onRetry={() => void rulesQuery.refetch()} />
      ) : (
        <DataTable
          storageKey="firewallrules-1"
          columns={columns}
          data={rulesQuery.data ?? []}
          loading={rulesQuery.isLoading}
          searchPlaceholder="Search rules..."
          emptyMessage={tr("No rules configured — add one to start filtering traffic.")}
          selection={!canManage ? undefined : {
            rowId: (r) => String(r.pos),
            selected,
            onSelectedChange: setSelected,
            bulkActions: (ids) => (
              <Button
                size="sm"
                variant="destructive"
                loading={bulkDelete.isPending}
                onClick={() => bulkRemove(ids)}
              >
                <Trash2 className="h-3.5 w-3.5" />{tr(" Delete selected")}</Button>
            ),
          }}
        />
      )}
    </div>
  )
}
