// Only the trusted toolbar owns tab state and session keys. The native process
// checks both browser identity and main-frame origin before accepting commands.
function native(cmd, args = {}) {
  return new Promise((resolve, reject) => window.cefQuery({
    request: JSON.stringify({ cmd, ...args }),
    onSuccess: resolve,
    onFailure: (_, error) => reject(new Error(error))
  }))
}

const tabs = new Map(), closed = [], keys = new Map()
let selected = 0, sequence = 0, notify, running
function refresh() {
  notify('tabs', { list: [...tabs.values()], active: selected, restore: closed.length > 0 })
}
function selectTab(id) {
  const tab = tabs.get(id)
  if (!tab) return
  selected = id
  native('select', { id })
  refresh()
  if (!tab.url) notify('shortcut', 'address')
}
function newTab(url = '', background = false) {
  const id = ++sequence
  tabs.set(id, { id, url, title: url || 'Новая вкладка' })
  if (url) native('go', { id, url })
  if (!background) selectTab(id)
  else refresh()
}
function closeTab(id) {
  const tab = tabs.get(id)
  if (!tab) return
  if (tab.url) {
    closed.unshift(tab.url)
    if (closed.length > 20) closed.pop()
  }
  const index = [...tabs.keys()].indexOf(id)
  tabs.delete(id)
  native('close', { id })
  if (!tabs.size) newTab()
  else if (selected === id) selectTab([...tabs.keys()][Math.min(index, tabs.size-1)])
  else refresh()
}

function preferences() {
  return {
    engine: localStorage.engine || 'Google', theme: Number(localStorage.theme || 0),
    history: localStorage.record !== 'off', shortcuts: localStorage.shortcuts !== 'off',
    clock: localStorage.clock !== 'off', startup: localStorage.startup || ''
  }
}
function applyPreferences(p) {
  if (Object.hasOwn(engines, p.engine)) localStorage.engine = p.engine
  if ([0,1,2].includes(p.theme)) localStorage.theme = p.theme
  localStorage.record = p.history ? 'on' : 'off'
  localStorage.shortcuts = p.shortcuts ? 'on' : 'off'
  localStorage.clock = p.clock ? 'on' : 'off'
  localStorage.startup = webURL(p.startup) || ''
  notify('preferences')
  syncPreferences()
}
function syncPreferences() {
  native('preferences',{ value: JSON.stringify(preferences()) })
}

async function transport(url, {headers,body,signal}) {
  const cancel = () => native('cancel')
  signal.addEventListener('abort',cancel,{once:true})
  try {
    const response = JSON.parse(await native('api',{url,headers,body}))
    return new Response(response.body,{status:response.status})
  } finally { signal.removeEventListener('abort',cancel) }
}
async function callBrowser(action, data) {
  const tab = tabs.get(selected)
  switch (action) {
    case 'init':
      syncPreferences()
      newTab(webURL(localStorage.startup) || '')
      return
    case 'new': return newTab()
    case 'select': return selectTab(data)
    case 'close': return closeTab(data ?? selected)
    case 'restore': if (closed.length) newTab(closed.shift()); return
    case 'next':
    case 'prev': {
      const ids = [...tabs.keys()]
      return selectTab(ids[(ids.indexOf(selected)+(action==='next'?1:-1)+ids.length)%ids.length])
    }
    case 'go': {
      const url = resolveInput(data.input,data.engine)
      if (!url) return false
      Object.assign(tab,{url,title:url,error:'',loading:true})
      refresh()
      await native('go',{id:selected,url})
      return true
    }
    case 'panel': return native('panel',{value:data})
    case 'forget': keys.clear(); running?.abort(); return
    case 'cancel': running?.abort(); return
    case 'ask':
    case 'models':
      if (running) return {error:'Дождитесь завершения запроса.'}
      running = new AbortController()
      try {
        const scope = data.provider + ':' + endpoint(data.provider,data.base)
        if (data.key.trim()) keys.set(scope,data.key.trim())
        return { result: await query(data,keys.get(scope),action==='models',running.signal,transport) }
      } catch (e) { return {error:e.message} }
      finally { running=null }
    default: return native(action,{id:selected})
  }
}
window.lol = {call:callBrowser,listen:callback=>{notify=callback}}
window.receive = (event,data) => {
  if (event === 'state') {
    const tab = tabs.get(data.id)
    if (!tab) return
    Object.assign(tab,data)
    refresh()
  } else if (event === 'open') newTab(data.url,data.background)
  else if (event === 'settings') applyPreferences(JSON.parse(data))
  else if (event === 'clear') notify('clear')
  else if (event === 'shortcut' && ['new','close','prev','next','restore','reload','back','forward'].includes(data)) callBrowser(data)
  else notify(event,data)
}
