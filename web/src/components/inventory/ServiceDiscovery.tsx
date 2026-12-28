import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { api, type ConnectionInventory } from "@/lib/api"
import { serviceCandidates, type ServiceCandidate } from "@/lib/serviceDiscovery"
import type { ServiceLanguage, ServiceStatus } from "@/lib/services"

const copy={
 en:{title:"Discover services",desc:"Candidates come from Proxmox inventory. Guest power state is not application health. Import only the guests that run an application.",tagged:"Only tagged ferrum-service",search:"Find a guest",empty:"No matching guests",error:"Could not read inventory",loading:"Loading inventory…",import:"Import",tag:"Service tag",offline:"Some connections are offline or stale and are excluded.",running:"Running",stopped:"Stopped",unknown:"Unknown"},
 ru:{title:"Обнаружить сервисы",desc:"Кандидаты берутся из инвентаря Proxmox. Состояние гостя не означает доступность приложения. Импортируйте только гостей, где работает нужный сервис.",tagged:"Только с тегом ferrum-service",search:"Найти гостя",empty:"Подходящие гости не найдены",error:"Не удалось получить инвентарь",loading:"Загрузка инвентаря…",import:"Импортировать",tag:"Тег сервиса",offline:"Некоторые подключения недоступны или устарели и исключены.",running:"Запущен",stopped:"Остановлен",unknown:"Неизвестно"}
}
export const discoveryCopy=copy
export function ServiceDiscovery({language,services,onClose,onImport}:{language:ServiceLanguage;services:ServiceStatus[];onClose:()=>void;onImport:(item:ServiceCandidate)=>void}){
 const t=copy[language]
 const [tagged,setTagged]=useState(false)
 const [search,setSearch]=useState("")
 const q=useQuery({queryKey:["inventory"],queryFn:()=>api.get<ConnectionInventory[]>("/inventory/"),refetchInterval:30_000})
 const rows=serviceCandidates(q.data??[],services).filter(x=>(!tagged||x.tagged)&&[x.name,x.connectionName,String(x.guestId)].some(v=>v.toLowerCase().includes(search.toLowerCase())))
 return <Dialog open onOpenChange={open=>{if(!open)onClose()}}>
  <DialogContent className="max-w-2xl">
   <DialogTitle>{t.title}</DialogTitle><DialogDescription>{t.desc}</DialogDescription>
   <Input aria-label={t.search} placeholder={t.search} value={search} onChange={e=>setSearch(e.target.value)}/>
   <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={tagged} onChange={e=>setTagged(e.target.checked)}/>{t.tagged}</label>
   {(q.data??[]).some(c=>c.type==="pve"&&(!c.online||c.slow))&&<p className="text-sm text-[var(--status-warn)]">{t.offline}</p>}
   {q.isError?<p role="alert">{t.error}</p>:q.isLoading?<p>{t.loading}</p>:rows.length===0?<p>{t.empty}</p>:<div className="space-y-2">{rows.map(row=><div className="flex items-center justify-between gap-2 rounded border border-[var(--border)] p-3" key={JSON.stringify([row.connectionId,row.guestId])}>
    <div className="min-w-0"><div className="break-all font-medium">{row.name}</div><div className="text-xs text-[var(--text-muted)]">{row.connectionName} · {row.kind==="qemu"?"VM":"LXC"} #{row.guestId} · {row.guestStatus==="running"?t.running:row.guestStatus==="stopped"?t.stopped:t.unknown}{row.tagged?" · "+t.tag:""}</div></div>
    <Button size="sm" variant="secondary" onClick={()=>onImport(row)}>{t.import}</Button>
   </div>)}</div>}
  </DialogContent>
 </Dialog>
}
