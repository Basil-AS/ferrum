import { formatLocale, t as tr } from "@/lib/i18n"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { ColumnDef } from "@tanstack/react-table"
import { Pencil, Plus, ShieldOff, Trash2, Users } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { useFormDirty } from "@/components/settings/use-form-dirty"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DataTable } from "@/components/ui/data-table"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { ErrorState } from "@/components/ui/error-state"
import { FormError } from "@/components/ui/form-error"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PageHeader } from "@/components/ui/page-header"
import { Switch } from "@/components/ui/switch"
import { Hint } from "@/components/ui/tooltip"
import { AccessEditor } from "@/components/users/AccessEditor"
import { AllApiKeysCard } from "@/components/users/AllApiKeysCard"
import { ACCESS_LABELS, api, ApiError, type UserAccess } from "@/lib/api"
import { useAuth } from "@/lib/auth"

interface FerrumUser {
  id: string
  username: string
  email: string
  isAdmin: boolean
  totpEnabled: boolean
  createdAt: string
  access?: UserAccess
}

const VIEW_ALL: UserAccess = { default: "viewer", connections: {} }

// The create form's pristine state — its dirty baseline. Shared by the
// useState initializer and the post-create reset so the two can't drift.
const CREATE_FORM_INITIAL = { username: "", email: "", password: "", isAdmin: false, access: VIEW_ALL }

function accessSummary({ default: level, connections }: UserAccess): string {
  const n = Object.keys(connections).length
  return n === 0 ? ACCESS_LABELS[level] : `${ACCESS_LABELS[level]}, different on ${n}`
}

export function UsersPage() {
  const { user: me } = useAuth()
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(CREATE_FORM_INITIAL)
  // Non-remounting form: dirty clears because the post-create reset restores
  // the pristine state below. Cancel deliberately keeps typed values (the
  // next open re-initializes both, so dirty can't go stale).
  const createDirty = useFormDirty(form, CREATE_FORM_INITIAL)

  const usersQuery = useQuery({ queryKey: ["users"], queryFn: () => api.get<FerrumUser[]>("/users/"), refetchInterval: 30_000 })

  const createMutation = useMutation({
    mutationFn: () => api.post("/users/", form),
    onSuccess: () => {
      toast.success(tr("User created"))
      queryClient.invalidateQueries({ queryKey: ["users"] })
      setForm(CREATE_FORM_INITIAL)
      setShowForm(false)
    },
    // Failure surfaces inline via <FormError>, not a toast — it has to stay
    // readable next to the fields being corrected.
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/users/${id}`),
    onSuccess: () => {
      toast.success(tr("User removed"))
      queryClient.invalidateQueries({ queryKey: ["users"] })
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Failed to remove user"),
  })

  async function removeUser(u: FerrumUser) {
    const ok = await confirm({
      title: `Remove ${u.username}?`,
      description: tr("Their sessions are revoked immediately and the account cannot sign in. This cannot be undone."),
      confirmLabel: tr("Remove"),
    })
    if (ok) deleteMutation.mutate(u.id)
  }

  const resetTotpMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/users/${id}/2fa`),
    onSuccess: () => {
      toast.success(tr("Two-factor authentication turned off"))
      queryClient.invalidateQueries({ queryKey: ["users"] })
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Failed to reset two-factor authentication"),
  })

  async function resetTotp(u: FerrumUser) {
    const ok = await confirm({
      title: `Turn off two-factor authentication for ${u.username}?`,
      description: tr("For someone who lost their phone and recovery codes. They are signed out and can sign in with just their password until they set it up again. Make sure the request really comes from them."),
      confirmLabel: tr("Turn off 2FA"),
    })
    if (ok) resetTotpMutation.mutate(u.id)
  }

  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editTarget, setEditTarget] = useState<FerrumUser | null>(null)
  const [editForm, setEditForm] = useState({ email: "", password: "", isAdmin: false, access: VIEW_ALL })
  // The edit form's own starting state (password always starts blank — the
  // API omits stored credentials), re-derived whenever openEdit sets a new
  // target. While editTarget is null the form isn't rendered, so the
  // all-blank placeholder baseline is never compared against anything real.
  const editInitial = editTarget
    ? { email: editTarget.email, password: "", isAdmin: editTarget.isAdmin, access: editTarget.access ?? VIEW_ALL }
    : { email: "", password: "", isAdmin: false, access: VIEW_ALL }
  const editDirty = useFormDirty(editForm, editInitial)

  const updateMutation = useMutation({
    mutationFn: (input: { id: string; email?: string; password?: string; isAdmin?: boolean; access?: UserAccess }) => {
      const { id, ...body } = input
      return api.put(`/users/${id}`, body)
    },
    onSuccess: () => {
      toast.success(tr("User updated"))
      queryClient.invalidateQueries({ queryKey: ["users"] })
      setEditTarget(null)
    },
    // Failure surfaces inline via <FormError>, not a toast.
  })

  function openEdit(u: FerrumUser) {
    setEditTarget(u)
    setEditForm({ email: u.email, password: "", isAdmin: u.isAdmin, access: u.access ?? VIEW_ALL })
  }

  function submitEdit() {
    if (!editTarget) return
    const body: { email?: string; password?: string; isAdmin?: boolean; access?: UserAccess } = { isAdmin: editForm.isAdmin }
    if (editForm.email !== editTarget.email) body.email = editForm.email
    if (editForm.password) body.password = editForm.password
    if (!editForm.isAdmin) body.access = editForm.access
    updateMutation.mutate({ id: editTarget.id, ...body })
  }
  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const targets = ids.filter((id) => id !== me?.id) // never let a bulk action remove your own account
      const results = await Promise.allSettled(targets.map((id) => api.delete(`/users/${id}`)))
      return { total: targets.length, failed: results.filter((r) => r.status === "rejected").length }
    },
    onSuccess: ({ total, failed }) => {
      if (failed === 0) toast.success(`${total} user${total === 1 ? "" : "s"} removed`)
      else toast.error(`${failed} of ${total} removals failed`)
      queryClient.invalidateQueries({ queryKey: ["users"] })
      setSelected(new Set())
    },
    onError: () => toast.error(tr("Bulk removal failed")),
  })

  async function bulkRemove(ids: string[]) {
    const actionable = ids.filter((id) => id !== me?.id)
    if (actionable.length === 0) return
    const ok = await confirm({
      title: `Remove ${actionable.length} user${actionable.length === 1 ? "" : "s"}?`,
      description: tr("All selected accounts are removed and signed out. This cannot be undone."),
      confirmLabel: tr("Remove all"),
    })
    if (ok) bulkDeleteMutation.mutate(ids)
  }

  const columns = useMemo<ColumnDef<FerrumUser>[]>(
    () => [
      {
        accessorKey: "username",
        header: tr("User"),
        cell: (c) => (
          <div>
            <p className="font-medium">{c.row.original.username}</p>
            <p className="text-xs text-[var(--text-muted)]">{c.row.original.email}</p>
          </div>
        ),
      },
      {
        id: "roles",
        header: tr("Access"),
        cell: (c) => (
          <div className="flex flex-wrap gap-1">
            {c.row.original.isAdmin && <Badge variant="brand">{tr("Admin")}</Badge>}
            {c.row.original.totpEnabled && <Badge variant="ok">2FA</Badge>}
            {!c.row.original.isAdmin && <Badge>{accessSummary(c.row.original.access ?? VIEW_ALL)}</Badge>}
          </div>
        ),
      },
      {
        accessorKey: "createdAt",
        header: tr("Created"),
        meta: { hideBelowMd: true },
        cell: (c) => <span className="text-xs text-[var(--text-muted)] tabular">{new Date(c.getValue<string>()).toLocaleDateString(formatLocale())}</span>,
      },
      {
        id: "actions",
        header: "",
        cell: (c) => (
          <div className="flex items-center justify-end gap-1">
          <Hint label={tr("Edit user")}>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Edit ${c.row.original.username}`}
              onClick={() => openEdit(c.row.original)}
            >
              <Pencil className="h-4 w-4" />
            </Button>
          </Hint>
          {c.row.original.totpEnabled && c.row.original.id !== me?.id && (
            <Hint label={tr("Reset two-factor authentication")}>
              <Button size="icon" variant="ghost" aria-label={`Reset two-factor authentication for ${c.row.original.username}`} onClick={() => void resetTotp(c.row.original)}>
                <ShieldOff className="h-4 w-4" />
              </Button>
            </Hint>
          )}
          <Hint label={tr("Remove user")}>
            <Button
              size="icon"
              variant="ghost-danger"
              disabled={c.row.original.id === me?.id}
              aria-label={`Remove ${c.row.original.username}`}
              onClick={() => removeUser(c.row.original)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </Hint>
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [me],
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title={tr("Users")}
        description={tr("Local accounts with access to this Ferrum instance.")}
        icon={Users}
        onRefresh={() => void queryClient.invalidateQueries({ queryKey: ["users"] })}
        refreshing={usersQuery.isRefetching}
        actions={
          <Button onClick={() => setShowForm((s) => !s)}>
            <Plus className="h-4 w-4" />{tr(" Add user")}</Button>
        }
      />

      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle>{tr("New user")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>{tr("Username")}</Label>
                <Input
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  autoComplete="off"
                  aria-required="true"
                />
              </div>
              <div className="space-y-1.5">
                <Label>{tr("Email")}</Label>
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  autoComplete="off"
                  aria-required="true"
                />
              </div>
              <div className="space-y-1.5">
                <Label>{tr("Password")}</Label>
                <Input
                  type="password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  autoComplete="new-password"
                  aria-required="true"
                  aria-describedby="password-hint"
                />
              </div>
            </div>
            <p id="password-hint" className="text-xs text-[var(--text-faint)]">{tr("Minimum 8 characters.")}</p>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={form.isAdmin} onCheckedChange={(v) => setForm({ ...form, isAdmin: v })} />{tr("Administrator (every cluster, plus users and settings)")}</label>
            {!form.isAdmin && <AccessEditor value={form.access} onChange={(access) => setForm({ ...form, access })} />}
            <FormError
              message={
                createMutation.error instanceof ApiError
                  ? createMutation.error.message
                  : createMutation.error
                    ? "Couldn't create the user — try again."
                    : null
              }
            />
            {(!form.username || !form.email || form.password.length < 8) && (
              <p className="text-xs text-[var(--text-muted)]">{tr("Username, email and a password of at least 8 characters are required.")}</p>
            )}
            <div className="flex gap-2">
              <Button
                onClick={() => createMutation.mutate()}
                loading={createMutation.isPending}
                disabled={!createDirty || !form.username || !form.email || form.password.length < 8}
              >{tr("Create user")}</Button>
              <Button variant="ghost" onClick={() => setShowForm(false)}>{tr("Cancel")}</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {editTarget && (
        <Card>
          <CardHeader>
            <CardTitle>{tr("Edit ")}{editTarget.username}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="edit-email">{tr("Email")}</Label>
                <Input
                  id="edit-email"
                  type="email"
                  value={editForm.email}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-password">{tr("New password")}</Label>
                <Input
                  id="edit-password"
                  type="password"
                  minLength={8}
                  autoComplete="new-password"
                  value={editForm.password}
                  onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
                  placeholder={tr("Leave blank to keep current")}
                  aria-describedby="edit-password-hint"
                />
                <p id="edit-password-hint" className="text-xs text-[var(--text-faint)]">{tr("Resetting the password signs this user out everywhere and revokes their API keys.")}</p>
              </div>
            </div>
            {editTarget.id !== me?.id && (
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={editForm.isAdmin}
                  onCheckedChange={(v) => setEditForm({ ...editForm, isAdmin: v })}
                />{tr("Administrator (every cluster, plus users and settings)")}</label>
            )}
            {!editForm.isAdmin && <AccessEditor value={editForm.access} onChange={(access) => setEditForm({ ...editForm, access })} />}
            <FormError
              message={
                updateMutation.error instanceof ApiError
                  ? updateMutation.error.message
                  : updateMutation.error
                    ? "Couldn't update the user — try again."
                    : null
              }
            />
            <div className="flex gap-2">
              <Button onClick={submitEdit} loading={updateMutation.isPending} disabled={!editDirty}>{tr("Save changes")}</Button>
              <Button variant="ghost" onClick={() => setEditTarget(null)}>{tr("Cancel")}</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {usersQuery.isError ? (
        <ErrorState title={tr("Couldn't load users")} onRetry={usersQuery.refetch} />
      ) : (
        <Card>
          <CardContent className="pt-4">
            <DataTable
              storageKey="users-1"
              columns={columns}
              data={usersQuery.data ?? []}
              loading={usersQuery.isLoading}
              searchPlaceholder="Search users..."
              emptyMessage={tr("No users yet — add the first teammate.")}
              selection={{
                rowId: (u) => u.id,
                selected,
                onSelectedChange: setSelected,
                bulkActions: (ids) => (
                  <Button
                    size="sm"
                    variant="destructive"
                    loading={bulkDeleteMutation.isPending}
                    onClick={() => bulkRemove(ids)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />{tr(" Remove selected")}</Button>
                ),
              }}
            />
          </CardContent>
        </Card>
      )}

      <AllApiKeysCard />
    </div>
  )
}
