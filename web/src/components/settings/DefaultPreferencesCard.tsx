import { t as tr } from "@/lib/i18n"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"
import { useFormDirty } from "@/components/settings/use-form-dirty"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ErrorState } from "@/components/ui/error-state"
import { FormError } from "@/components/ui/form-error"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { api, ApiError } from "@/lib/api"
import type { Accent, Density, Look, ThemePreference } from "@/lib/theme"

interface DefaultPreferences {
  theme: ThemePreference
  accent: Accent
  look: Look
  landingPage: string
  density: Density
}

const LOOKS: { value: Look; label: string }[] = [
  { value: "enterprise", label: tr("Enterprise") },
  { value: "proxmox", label: tr("Proxmox-native") },
  { value: "terminal", label: tr("Terminal") },
  { value: "glassFlightDeck", label: tr("Glass Flight Deck") },
  { value: "midnight", label: tr("Midnight") },
  { value: "paper", label: tr("Paper") },
  { value: "glassmorphism", label: tr("Glassmorphism") },
  { value: "neumorphism", label: tr("Neumorphism") },
  { value: "brutalist", label: tr("Brutalist") },
  { value: "solarized", label: "Solarized" },
  { value: "highContrast", label: tr("High Contrast") },
  { value: "aurora", label: tr("Aurora") },
]
const ACCENTS: { value: Accent; label: string }[] = [
  { value: "oxide", label: tr("Oxide") },
  { value: "azure", label: tr("Azure") },
  { value: "verdant", label: tr("Verdant") },
  { value: "violet", label: tr("Violet") },
  { value: "slate", label: tr("Slate") },
  { value: "amber", label: tr("Amber") },
  { value: "rose", label: tr("Rose") },
  { value: "teal", label: tr("Teal") },
]
const LANDING_PAGES = [
  { value: "/", label: tr("Fleet Overview") },
  { value: "/dashboard", label: tr("Custom Dashboard") },
  { value: "/inventory", label: tr("Inventory") },
  { value: "/topology", label: tr("Topology") },
  { value: "/storage", label: tr("Storage") },
  { value: "/pools", label: tr("Resource Pools") },
  { value: "/ha", label: tr("High Availability") },
  { value: "/backups", label: tr("Backups") },
  { value: "/firewall", label: tr("Firewall") },
  { value: "/alerts", label: tr("Alerts") },
  { value: "/tasks", label: tr("Task Center") },
  { value: "/ai-assistant", label: tr("AI Assistant") },
]
const DENSITIES: { value: Density; label: string }[] = [
  { value: "comfortable", label: tr("Comfortable") },
  { value: "compact", label: tr("Compact") },
]

/**
 * Org-wide defaults a brand-new account starts with, before it has ever
 * saved a preference of its own (see internal/api/settings_defaults.go).
 * Existing users who already picked their own theme/look/landing page are
 * unaffected by changes here.
 */
export function DefaultPreferencesCard() {
  const query = useQuery({
    queryKey: ["admin", "settings", "defaults"],
    queryFn: () => api.get<DefaultPreferences>("/admin/settings/defaults"),
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>{tr("New account defaults")}</CardTitle>
        <CardDescription>{tr("What a brand-new account starts with — anyone who has already set their own preferences keeps them.")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.isError ? (
          <ErrorState title={tr("Couldn't load defaults")} onRetry={query.refetch} />
        ) : query.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <DefaultPreferencesForm key={JSON.stringify(query.data)} initial={query.data!} />
        )}
      </CardContent>
    </Card>
  )
}

function DefaultPreferencesForm({ initial }: { initial: DefaultPreferences }) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState(initial)
  // Remounted via key={JSON.stringify(query.data)} on save, so dirty resets
  // for free; `initial` is the form's own starting state.
  const dirty = useFormDirty(form, initial)

  const save = useMutation({
    mutationFn: () => api.put<DefaultPreferences>("/admin/settings/defaults", form),
    onSuccess: (data) => {
      toast.success(tr("Default preferences saved"))
      queryClient.setQueryData(["admin", "settings", "defaults"], data)
    },
    // Failure surfaces inline via <FormError> below, not a toast.
  })

  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="space-y-1.5">
          <Label>{tr("Theme")}</Label>
          <Select value={form.theme} onValueChange={(v) => setForm({ ...form, theme: v as ThemePreference })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="light">{tr("Light")}</SelectItem>
              <SelectItem value="dark">{tr("Dark")}</SelectItem>
              <SelectItem value="system">{tr("System")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>{tr("Accent")}</Label>
          <Select value={form.accent} onValueChange={(v) => setForm({ ...form, accent: v as Accent })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {ACCENTS.map((a) => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>{tr("Look & feel")}</Label>
          <Select value={form.look} onValueChange={(v) => setForm({ ...form, look: v as Look })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {LOOKS.map((l) => <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>{tr("Landing page")}</Label>
          <Select value={form.landingPage} onValueChange={(v) => setForm({ ...form, landingPage: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {LANDING_PAGES.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>{tr("Density")}</Label>
          <Select value={form.density} onValueChange={(v) => setForm({ ...form, density: v as Density })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {DENSITIES.map((d) => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      <FormError
        message={save.error instanceof ApiError ? save.error.message : save.error ? "Couldn't save defaults — try again." : null}
      />
      <Button size="sm" loading={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>{tr("Save defaults")}</Button>
    </>
  )
}
