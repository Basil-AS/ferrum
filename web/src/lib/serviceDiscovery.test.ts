import { describe, expect, it } from "vitest"
import { serviceCandidates } from "./serviceDiscovery"
import type { ClusterResource, ConnectionInventory } from "@/lib/api"
import type { ServiceStatus } from "@/lib/services"

const guest=(vmid:number,fields:Partial<ClusterResource>={}):ClusterResource=>({id:"lxc/"+vmid,type:"lxc",node:"node",vmid,name:"Guest "+vmid,...fields})
const conn=(resources:ClusterResource[], fields:Partial<ConnectionInventory>={}):ConnectionInventory=>({connectionId:"c",name:"Cluster",type:"pve",online:true,resources,...fields})
describe("service discovery",()=>{
 it("prioritizes explicit tags, excludes templates and registered guests, and deduplicates by connection",()=>{
  const service:ServiceStatus={id:"app",name:"App",connectionId:"c",guestId:103,health:"unknown",latencyMs:0,updates:"unknown",actions:[]}
  const entries=serviceCandidates([conn([guest(101),guest(102,{tags:"test;ferrum-service"}),guest(102),guest(103),guest(104,{type:"qemu",template:1}),guest(105,{type:"node"})]),conn([guest(103)],{connectionId:"other"})],[service])
  expect(entries.map(e=>[e.connectionId,e.guestId])).toEqual([["c",102],["c",101],["other",103]])
  expect(entries[0].tagged).toBe(true)
 })
 it("does not discover unavailable, stale or PBS inventories",()=>{
  expect(serviceCandidates([conn([guest(101)],{online:false}),conn([guest(102)],{slow:true}),conn([guest(103)],{type:"pbs"})],[])).toEqual([])
 })
})
