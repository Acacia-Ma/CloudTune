import { ref, watch } from 'vue'
import type { Track, Preferences } from '../types/music'

export type DownloadRecord = {
  total?:number; updated?:number
  id:number; title:string; quality:string; status:string; failed:Track[]; rest:Track[]
  prefs:Pick<Preferences,'batchMeta'|'batchZip'|'filename'|'metaFields'>
}

export function metadata(t:Track):Track {
  return {id:t.id,name:t.name,artists:t.artists || t.artist_string,album:t.album,picUrl:t.picUrl,durationMs:t.durationMs}
}
function valid(t:Track) { return t && /^\d+$/.test(String(t.id)) && typeof t.name==='string' }

export function mobileLibrary(account:string) {
  function list<T>(name:string, limit:number, accept:(v:T)=>boolean){
    const key='ct_'+name+':'+account
    const items=ref<T[]>([])
    try {
      const raw=JSON.parse(localStorage.getItem(key)||'[]')
      if(Array.isArray(raw)) items.value=raw.filter(accept).slice(0,limit)
    } catch { /* Storage is optional. */ }
    watch(items,value=>{
      try {
        if(value.length) localStorage.setItem(key,JSON.stringify(value))
        else localStorage.removeItem(key)
      } catch { /* Keep in memory when storage is unavailable. */ }
    })
    return items
  }
  const heard=list<Track>('heard',30,valid)
  const tasks=list<DownloadRecord>('downloads',10,t=>t && typeof t.id==='number' &&
    typeof t.title==='string' && typeof t.quality==='string' && typeof t.status==='string' &&
    Array.isArray(t.prefs?.metaFields) && typeof t.prefs.filename==='string' &&
    [t.failed,t.rest].every(a=>Array.isArray(a)&&a.every(valid)))
  for(const task of tasks.value) {
    if(task.status==='下载中') task.status='上次下载中断'
  }
  function remember(t:Track){
    heard.value=[metadata(t),...heard.value.filter(x=>String(x.id)!==String(t.id))].slice(0,30)
  }
  function save(t:DownloadRecord) {
    const {batchMeta,batchZip,filename,metaFields}=t.prefs
    const record={...t,updated:Date.now(),prefs:{batchMeta,batchZip,filename,metaFields},failed:t.failed.map(track=>({...metadata(track),failure:track.failure})),rest:t.rest.map(metadata)}
    tasks.value=[record,...tasks.value.filter(x=>x.id!==t.id)].slice(0,10)
  }
  return {heard,tasks,remember,save}
}