import type { ConnectionInventory } from "@/lib/api"
import type { ServiceStatus } from "@/lib/services"

export interface ServiceCandidate {
 name: string
 connectionId: string
 connectionName: string
 guestId: number
 kind: "lxc" | "qemu"
 guestStatus: string
 tagged: boolean
}

// Discover guest candidates from Ferrum's existing authenticated inventory.
// A guest is not proof that an application is listening. Never scan addresses,
// guess endpoints or execute guest commands.
export function serviceCandidates(inventory: ConnectionInventory[], services: ServiceStatus[]): ServiceCandidate[] {
 const used=new Set(services.filter(s=>s.connectionId&&s.guestId).map(s=>JSON.stringify([s.connectionId,s.guestId])))
 const result:ServiceCandidate[]=[]
 for(const conn of inventory){
  if(conn.type!=="pve"||!conn.online||conn.slow)continue
  for(const resource of conn.resources??[]){
   const {type,vmid}=resource
   if((type!=="qemu"&&type!=="lxc")||!vmid||vmid<100||resource.template)continue
   const key=JSON.stringify([conn.connectionId,vmid])
   if(used.has(key))continue
   used.add(key)
   result.push({name:resource.name||type+" "+vmid,connectionId:conn.connectionId,connectionName:conn.name,guestId:vmid,kind:type,guestStatus:resource.status||"unknown",tagged:(resource.tags??"").split(/[;,\s]+/).includes("ferrum-service")})
  }
 }
 return result.sort((a,b)=>Number(b.tagged)-Number(a.tagged)||a.name.localeCompare(b.name)||a.guestId-b.guestId)
}
