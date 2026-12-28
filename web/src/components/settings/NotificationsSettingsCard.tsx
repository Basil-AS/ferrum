import { t as tr } from "@/lib/i18n"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"
import { useFormDirty } from "@/components/settings/use-form-dirty"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ErrorState } from "@/components/ui/error-state"
import { FormError } from "@/components/ui/form-error"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { api, ApiError } from "@/lib/api"

interface NotificationSettings {
  gotifyEnabled: boolean
  gotifyUrl: string
  hasGotifyToken: boolean
  smtpEnabled: boolean
  smtpHost: string
  smtpPort: number
  smtpUsername: string
  hasSmtpPassword: boolean
  smtpFrom: string
  smtpTo: string
  smtpUseTls: boolean
}

/**
 * Outbound alert notifications — Gotify and SMTP, each independently
 * optional. Fires when a new alert instance triggers (internal/poller); see
 * internal/notify. Saved to the database, applied to the live evaluator
 * immediately — no restart required.
 */
export function NotificationsSettingsCard() {
  const query = useQuery({
    queryKey: ["admin", "settings", "notifications"],
    queryFn: () => api.get<NotificationSettings>("/admin/settings/notifications"),
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>{tr("Notifications")}</CardTitle>
        <CardDescription>{tr("Sends a message whenever an alert rule first triggers. Gotify and email are each optional and independent — enable either, both, or neither.")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {query.isError ? (
          <ErrorState title={tr("Couldn't load notification settings")} onRetry={query.refetch} />
        ) : query.isLoading ? (
          <div className="space-y-3" aria-busy>
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-2/3" />
          </div>
        ) : (
          // Keyed on the loaded data so a save remounts the form with the
          // server's version as the new baseline, instead of a useEffect
          // syncing state after render.
          <NotificationsForm key={JSON.stringify(query.data)} initial={query.data!} />
        )}
      </CardContent>
    </Card>
  )
}

function NotificationsForm({ initial }: { initial: NotificationSettings }) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState({ ...initial, gotifyToken: "", smtpPassword: "" })
  // The GET omits the stored Gotify token / SMTP password, so dirty is
  // measured against the form's own initial state (secret fields start
  // blank) — never the raw server response. Remounted via
  // key={JSON.stringify(query.data)} on save, so dirty resets for free.
  const dirty = useFormDirty(form, { ...initial, gotifyToken: "", smtpPassword: "" })

  const save = useMutation({
    mutationFn: () =>
      api.put<NotificationSettings>("/admin/settings/notifications", {
        gotifyEnabled: form.gotifyEnabled,
        gotifyUrl: form.gotifyUrl,
        ...(form.gotifyToken ? { gotifyToken: form.gotifyToken } : {}),
        smtpEnabled: form.smtpEnabled,
        smtpHost: form.smtpHost,
        smtpPort: form.smtpPort,
        smtpUsername: form.smtpUsername,
        ...(form.smtpPassword ? { smtpPassword: form.smtpPassword } : {}),
        smtpFrom: form.smtpFrom,
        smtpTo: form.smtpTo,
        smtpUseTls: form.smtpUseTls,
      }),
    onSuccess: (data) => {
      toast.success(tr("Notification settings saved"))
      queryClient.setQueryData(["admin", "settings", "notifications"], data)
    },
    // Failure surfaces inline via <FormError> below, not a toast.
  })

  const testGotify = useMutation({
    mutationFn: () =>
      api.post("/admin/settings/notifications/test", {
        channel: "gotify",
        gotifyUrl: form.gotifyUrl,
        ...(form.gotifyToken ? { gotifyToken: form.gotifyToken } : {}),
      }),
    onSuccess: () => toast.success(tr("Test notification sent to Gotify")),
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Gotify test failed"),
  })

  const testSMTP = useMutation({
    mutationFn: () =>
      api.post("/admin/settings/notifications/test", {
        channel: "smtp",
        smtpHost: form.smtpHost,
        smtpPort: form.smtpPort,
        smtpUsername: form.smtpUsername,
        ...(form.smtpPassword ? { smtpPassword: form.smtpPassword } : {}),
        smtpFrom: form.smtpFrom,
        smtpTo: form.smtpTo,
        smtpUseTls: form.smtpUseTls,
      }),
    onSuccess: () => toast.success(tr("Test email sent")),
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "SMTP test failed"),
  })

  return (
    <>
      <section className="space-y-3">
        <div className="flex items-center justify-between rounded-md border border-[var(--border)] px-3 py-2.5">
          <div>
            <p className="text-sm font-medium">Gotify</p>
            <p className="text-xs text-[var(--text-muted)]">{tr("Push notifications via a self-hosted Gotify server.")}</p>
          </div>
          <Switch aria-label="Gotify" checked={form.gotifyEnabled} onCheckedChange={(v) => setForm({ ...form, gotifyEnabled: v })} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{tr("Server URL")}</Label>
            <Input value={form.gotifyUrl} onChange={(e) => setForm({ ...form, gotifyUrl: e.target.value })} placeholder="https://gotify.example.com" />
          </div>
          <div className="space-y-1.5">
            <Label>{tr("Application token")}</Label>
            <Input
              type="password"
              value={form.gotifyToken}
              onChange={(e) => setForm({ ...form, gotifyToken: e.target.value })}
              placeholder={form.hasGotifyToken ? "•••••••• (unchanged — leave blank to keep it)" : tr("Application token")}
            />
          </div>
        </div>
        <Button size="sm" variant="outline" loading={testGotify.isPending} onClick={() => testGotify.mutate()} disabled={!form.gotifyUrl}>{tr("Send test notification")}</Button>
      </section>

      <section className="space-y-3 border-t border-[var(--border)] pt-5">
        <div className="flex items-center justify-between rounded-md border border-[var(--border)] px-3 py-2.5">
          <div>
            <p className="text-sm font-medium">{tr("Email (SMTP)")}</p>
            <p className="text-xs text-[var(--text-muted)]">{tr("Sends via any standard SMTP relay — port 465 uses implicit TLS automatically.")}</p>
          </div>
          <Switch aria-label={tr("Email (SMTP)")} checked={form.smtpEnabled} onCheckedChange={(v) => setForm({ ...form, smtpEnabled: v })} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{tr("Host")}</Label>
            <Input value={form.smtpHost} onChange={(e) => setForm({ ...form, smtpHost: e.target.value })} placeholder="smtp.example.com" />
          </div>
          <div className="space-y-1.5">
            <Label>{tr("Port")}</Label>
            <Input
              type="number"
              value={form.smtpPort}
              onChange={(e) => setForm({ ...form, smtpPort: Number(e.target.value) || 0 })}
              placeholder="587"
            />
          </div>
          <div className="space-y-1.5">
            <Label>{tr("Username")}</Label>
            <Input value={form.smtpUsername} onChange={(e) => setForm({ ...form, smtpUsername: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>{tr("Password")}</Label>
            <Input
              type="password"
              value={form.smtpPassword}
              onChange={(e) => setForm({ ...form, smtpPassword: e.target.value })}
              placeholder={form.hasSmtpPassword ? "•••••••• (unchanged — leave blank to keep it)" : tr("Password")}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{tr("From address")}</Label>
            <Input value={form.smtpFrom} onChange={(e) => setForm({ ...form, smtpFrom: e.target.value })} placeholder="ferrum@example.com" />
          </div>
          <div className="space-y-1.5">
            <Label>{tr("To (comma-separated)")}</Label>
            <Input value={form.smtpTo} onChange={(e) => setForm({ ...form, smtpTo: e.target.value })} placeholder="ops@example.com, oncall@example.com" />
          </div>
        </div>
        <div className="flex items-center justify-between rounded-md border border-[var(--border)] px-3 py-2.5">
          <p className="text-sm font-medium">{tr("Use STARTTLS")}</p>
          <Switch aria-label={tr("Use STARTTLS")} checked={form.smtpUseTls} onCheckedChange={(v) => setForm({ ...form, smtpUseTls: v })} />
        </div>
        <Button
          size="sm"
          variant="outline"
          loading={testSMTP.isPending}
          onClick={() => testSMTP.mutate()}
          disabled={!form.smtpHost || !form.smtpFrom || !form.smtpTo}
        >{tr("Send test email")}</Button>
      </section>

      <FormError
        message={save.error instanceof ApiError ? save.error.message : save.error ? "Couldn't save notification settings — try again." : null}
      />
      <Button size="sm" loading={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>{tr("Save notification settings")}</Button>
    </>
  )
}
