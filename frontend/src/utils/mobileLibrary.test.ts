import {expect,it} from 'vitest'
import {nextTick} from 'vue'
import {mobileLibrary} from './mobileLibrary'
import {filterResults,emptyFilters} from './resultFilter'

it('keeps distinct retry sets while stripping private fields and bounding account history',async()=>{
  const lib=mobileLibrary('unit-a')
  const song={id:1,name:'演示',url:'private-url',lyric:'private-text'}
  const prefs={batchMeta:true,batchZip:true,metaFields:['artist'],filename:'name',apiBase:'private-api'}
  const base={title:'合辑',quality:'standard',status:'失败',prefs,failed:[song],rest:[]}
  lib.save({...base,id:1})
  lib.save({...base,id:2,failed:[],rest:[song]})
  lib.remember(song)
  lib.remember(song)
  await nextTick()
  const saved=mobileLibrary('unit-a')
  expect(saved.heard.value).toHaveLength(1)
  expect(saved.tasks.value.map(t=>[t.id,t.failed.length,t.rest.length])).toEqual([[2,0,1],[1,1,0]])
  expect(JSON.stringify([saved.heard.value,saved.tasks.value])).not.toContain('private')
  expect(mobileLibrary('unit-b').tasks.value).toHaveLength(0)
  for(let id=3;id<=15;id++) saved.save({...base,id})
  expect(saved.tasks.value).toHaveLength(10)
  saved.tasks.value=[]
  saved.heard.value=[]
  await nextTick()
})
it('filters only the displayed list without changing queue order or merging artists',()=>{
  const songs=['晚风 (Live)','晚风','晚风','晚风','晚风 (伴奏)'].map((name,id)=>({id,name,artists:id===2?'乙':'甲'}))
  expect(filterResults(songs,{...emptyFilters(),kind:'Live'})).toEqual([songs[0]])
  expect(filterResults(songs,{kind:'全部',artist:'甲',unique:true}).map(t=>t.id)).toEqual([0,1,4])
  expect(filterResults(songs,{kind:'原版优先',artist:'',unique:true}).map(t=>t.id)).toEqual([1,2,0,4])
  expect(songs.map(t=>t.id)).toEqual([0,1,2,3,4])
})
it('restores interrupted work without losing previous progress or retrying automatically',async()=>{
  const account='checkpoint'
  const lib=mobileLibrary(account)
  const prefs={batchMeta:true,batchZip:false,metaFields:['artist'],filename:'name'}
  const song={id:3,name:'最后一首',url:'private-url'}
  lib.save({id:10,total:3,title:'歌单',quality:'standard',status:'下载中',prefs,failed:[{id:2,name:'失败'}],rest:[song]})
  await nextTick()
  const restored=mobileLibrary(account)
  const record=restored.tasks.value[0]
  expect(record.status).toBe('上次下载中断')
  expect(record.total).toBe(3)
  expect(record.updated).toEqual(expect.any(Number))
  expect(record.rest[0]).not.toHaveProperty('url')
  restored.save({...record,rest:[],status:'已发起 1 首歌曲下载'})
  await nextTick()
  expect(restored.tasks.value).toHaveLength(1)
  expect(restored.tasks.value[0].failed[0].id).toBe(2)
  restored.tasks.value=[]
  await nextTick()
})
