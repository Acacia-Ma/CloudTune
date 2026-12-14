import type {Track} from '../types/music'
export const categories=['全部','原版优先','翻唱','伴奏','Live','DJ']
export function emptyFilters(){return {kind:'全部',artist:'',unique:false}}
export const byArtist=(t:Track)=>t.artists||t.artist_string||''
export function category(t:Track) {
  const text=t.name+' '+(t.album||'')
  if(/伴奏|纯音乐|instrumental|karaoke/i.test(text)) return '伴奏'
  if(/现场|演唱会|\blive\b/i.test(text)) return 'Live'
  if(/\bdj|remix|混音/i.test(text)) return 'DJ'
  if(/翻唱|翻自|cover/i.test(text)) return '翻唱'
  return ''
}
export function filterResults(list:Track[], f:ReturnType<typeof emptyFilters>) {
  const seen=new Set<string>()
  const priority=f.kind==='原版优先'
  const items=list.filter(t=>{
    if(f.artist && byArtist(t)!==f.artist) return false
    if(!priority && f.kind!=='全部' && category(t)!==f.kind) return false
    const id=JSON.stringify([t.name.trim(),byArtist(t).trim()]).toLowerCase()
    if(f.unique && seen.has(id)) return false
    seen.add(id)
    return true
  })
  return priority?items.sort((a,b)=>Number(!!category(a))-Number(!!category(b))):items
}