import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { api, type Connection } from "@/lib/api"
import type { ServiceLanguage, ServiceStatus } from "@/lib/services"

export interface ServiceDraft {
  name: string
  connectionId: string
  guestId: number
  link: string
  probeId: string
}
const copy = {
 en: { add:"Add service", edit:"Edit service", desc:"Catalog entries link to applications and guests. Only pre-approved probes may make server-side requests.", name:"Name", connection:"Proxmox connection", none:"None (admin only)", guest:"Guest ID", link:"Application URL", probe:"Health probe", noProbe:"Not configured", save:"Save", cancel:"Cancel", saved:"Service saved", failed:"Could not save service" },
 ru: { add:"Добавить сервис", edit:"Изменить сервис", desc:"Сервисы связаны с приложениями и гостями. Серверные проверки разрешены только для доверенных адресов.", name:"Название", connection:"Подключение Proxmox", none:"Нет (только администраторы)", guest:"ID гостя", link:"Адрес приложения", probe:"Проверка доступности", noProbe:"Не настроена", save:"Сохранить", cancel:"Отмена", saved:"Сервис сохранён", failed:"Не удалось сохранить сервис" },
}
export const serviceEditorCopy=copy
export function ServiceEditor({ row, initial, language, onClose }: { row?:ServiceStatus; initial?:Partial<ServiceDraft>; language:ServiceLanguage; onClose:()=>void }) {
 const t=copy[language]
 const client=useQueryClient()
 const [form,setForm]=useState<ServiceDraft>({name:row?.name??"",connectionId:row?.connectionId??"",guestId:row?.guestId??0,link:row?.link??"",probeId:row?.probeId??"",...initial})
 const connections=useQuery({queryKey:["connections"],queryFn:()=>api.get<Connection[]>("/connections/")})
 const probes=useQuery({queryKey:["service-probes"],queryFn:()=>api.get<{id:string;name:string}[]>("/services/probes")})
 const mutation=useMutation({
  mutationFn:()=>row?api.put("/services/"+encodeURIComponent(row.id),form):api.post("/services",form),
  onSuccess:()=>{toast.success(t.saved);void client.invalidateQueries({queryKey:["services"]});onClose()},
  onError:()=>toast.error(t.failed)
 })
 const selectClass="w-full rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
 return <Dialog open onOpenChange={open=>{if(!open&&!mutation.isPending)onClose()}}>
  <DialogContent>
   <DialogTitle>{row?t.edit:t.add}</DialogTitle><DialogDescription>{t.desc}</DialogDescription>
   <form className="space-y-3" onSubmit={e=>{e.preventDefault();mutation.mutate()}}>
    <label className="block text-sm">{t.name}<Input required maxLength={128} value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
    <label className="block text-sm">{t.connection}
      <select className={selectClass} value={form.connectionId} onChange={e=>setForm({...form,connectionId:e.target.value,guestId:0})}>
       <option value="">{t.none}</option>{(connections.data??[]).filter(c=>c.type==="pve").map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>
    <label className="block text-sm">{t.guest}<Input type="number" min={0} max={999999999} disabled={!form.connectionId} value={form.guestId} onChange={e=>setForm({...form,guestId:Number(e.target.value)})}/></label>
    <label className="block text-sm">{t.link}<Input type="url" maxLength={2048} value={form.link} onChange={e=>setForm({...form,link:e.target.value})}/></label>
    <label className="block text-sm">{t.probe}<select className={selectClass} value={form.probeId} onChange={e=>setForm({...form,probeId:e.target.value})}><option value="">{t.noProbe}</option>{(probes.data??[]).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <div className="flex justify-end gap-2"><Button type="button" variant="secondary" disabled={mutation.isPending} onClick={onClose}>{t.cancel}</Button><Button type="submit" disabled={mutation.isPending||!form.name.trim()}>{t.save}</Button></div>
   </form>
  </DialogContent>
 </Dialog>
}
