const $ = selector => document.querySelector(selector)
const all = selector => document.querySelectorAll(selector)
const call = window.lol.call
let current, panel = '', theme = Number(localStorage.theme || 0)
function icon(name) {
  const box = document.createElement('span')
  box.innerHTML = icons[name] // only bundled SVGs
  return box.firstElementChild
}
function button(name, title, action) {
  const el = document.createElement('button')
  el.title = title
  el.onclick = action
  if (name) el.append(icon(name))
  return el
}
all('[data-icon]').forEach(el => el.prepend(icon(el.dataset.icon)))
all('[data-action]').forEach(el => el.onclick = () => call(el.dataset.action))
all('[data-panel]').forEach(el => el.onclick = () => openPanel(el.dataset.panel))
const names = { bookmarks:'Закладки', history:'История', ai:'Спросить у ИИ' }
function openPanel(name, toggle = true) {
  panel = name === panel && toggle ? '' : name
  $('aside').hidden = !panel
  document.body.classList.toggle('open', !!panel)
  all('[data-panel]').forEach(el => el.classList.toggle('selected',el.dataset.panel === panel))
  call('panel', !!panel)
  $('.heading h2').textContent = names[panel] || ''
  $('#ai').hidden = panel !== 'ai'
  $('#library').hidden = panel === 'ai'
  $('#filter').value = ''
  $('aside').scrollTop = 0
  library()
  draw()
}
$('#dismiss').onclick = () => openPanel('')
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (document.activeElement === $('#address')) {
      $('#address').value = current.url
      $('#address').blur()
    } else openPanel('')
  }
})

const read = name => JSON.parse(localStorage.getItem(name) || '[]')
function store(name, entries) {
  localStorage.setItem(name, JSON.stringify(entries))
  if (name === panel) library()
  star()
}
function save(name, item) {
  const entries = read(name).filter(entry => entry.url !== item.url)
  entries.unshift({ title:item.title.slice(0,200), url:item.url })
  store(name, entries.slice(0,500))
}
function remove(name, url) {
  store(name, read(name).filter(entry => entry.url !== url))
}
function star() {
  const saved = read('bookmarks').some(entry => entry.url === current.url)
  $('#star').disabled = !current.url
  $('#star').classList.toggle('saved',saved)
  $('#star').title = (saved ? 'Убрать из закладок' : 'Добавить в закладки') + ' · Ctrl+D'
}
$('#star').onclick = () => {
  if ($('#star').classList.contains('saved')) remove('bookmarks',current.url)
  else save('bookmarks',current)
}
function library() {
  if (!['bookmarks','history'].includes(panel)) return
  const filter = $('#filter').value.toLowerCase()
  const items = read(panel).filter(entry => (entry.title+' '+entry.url).toLowerCase().includes(filter))
  $('#entries').replaceChildren()
  $('#clear').hidden = panel !== 'history' || !items.length
  if (!items.length) $('#entries').textContent = filter ? 'Ничего не найдено' : panel === 'history' ? 'История пуста' : 'Нажмите звезду в адресной строке, чтобы добавить закладку.'
  for (const item of items) {
    const row = document.createElement('div')
    row.className = 'row entry'
    const link = button('',item.url,()=>go(item.url))
    const title = document.createElement('strong')
    title.textContent = item.title || item.url
    const url = document.createElement('small')
    url.textContent = item.url
    link.append(title,url)
    row.append(link,button('x','Удалить',()=>remove(panel,item.url)))
    $('#entries').append(row)
  }
}
$('#filter').oninput = library
$('#clear').onclick = () => { if (confirm('Удалить всю историю посещений?')) store('history',[]) }

$('#engine').value = localStorage.engine || 'Google'
$('#engine').onchange = () => { localStorage.engine = $('#engine').value; syncPreferences() }
$('#settings').onclick = () => {
  const found = [...tabs.values()].find(tab=>tab.url==='lol://settings/')
  if (found) selectTab(found.id)
  else if (current.url) newTab('lol://settings/')
  else go('lol://settings/')
}
async function go(input) {
  if (await call('go',{input,engine:$('#engine').value})) {
    $('#address').blur()
    $('#address').value = current.url
    $('#search').value = ''
  } else {
    $('#address').focus()
    $('#address').setCustomValidity('Введите запрос, адрес HTTP(S), lol://settings/ или lol://version/.')
    $('#address').reportValidity()
  }
}
$('#address').oninput = () => $('#address').setCustomValidity('')
$('#address').onfocus = () => $('#address').select()
$('#address').onblur = () => {
  $('#address').setCustomValidity('')
  $('#address').value = current.url
}
$('#urlbar').onsubmit = e => { e.preventDefault(); go($('#address').value) }
$('#searchbar').onsubmit = e => { e.preventDefault(); go($('#search').value) }
function render({ list, active, restore }) {
  const changed = current?.id !== active
  current = list.find(t => t.id === active)
  $('#tabs').replaceChildren()
  for (const tab of list) {
    const el = document.createElement('div')
    el.className = 'tab' + (tab.id === active ? ' active' : '')
    el.title = tab.title
    el.onclick = () => call('select',tab.id)
    el.onauxclick = e => { if (e.button === 1) call('close',tab.id) }
    const label = document.createElement('span')
    label.textContent = tab.title
    el.append(icon(tab.loading ? 'loader' : tab.url ? 'globe' : 'sparkles'), label,
      button('x','Закрыть вкладку', e=>{e.stopPropagation();call('close',tab.id)}))
    $('#tabs').append(el)
  }
  if (changed) document.querySelector('.tab.active')?.scrollIntoView({inline:'nearest'})
  $('[data-action=restore]').disabled = !restore
  $('[data-action=back]').disabled = !current.back
  $('[data-action=forward]').disabled = !current.forward
  $('#refresh').dataset.action = current.loading ? 'stop' : 'reload'
  $('#refresh').title = current.loading ? 'Остановить' : 'Обновить'
  $('#refresh').replaceChildren(icon(current.loading ? 'x' : 'rotate-cw'))
  $('#scheme').replaceChildren(icon(current.url.startsWith('https:') && !current.error ? 'lock' : current.url ? 'info' : 'search'))
  if (changed || document.activeElement !== $('#address')) $('#address').value = current.url
  const wasHidden = $('#home').hidden
  $('#home').hidden = !!current.url
  $('#failure').hidden = !current.error
  $('#failure p').textContent = current.error || ''
  if (wasHidden && !current.url) draw()
  star()
  $('#attach').disabled = !$('#context').value && (!webURL(current.url) || !!current.error)
}
window.lol.listen((event,data) => {
  if (event === 'tabs') render(data)
  if (event === 'preferences') { theme=preferences().theme; $('#engine').value=preferences().engine; draw() }
  if (event === 'clear') store('history',[])
  if (event === 'visit' && preferences().history && data.url.length < 4096) save('history',data)
  if (event === 'selection') {
    openPanel('ai',false)
    attach(data)
    $('#question').focus()
  }
  if (event === 'shortcut') {
    if (data === 'address') { $('#address').focus(); $('#address').select() }
    else if (data === 'settings') $('#settings').click()
    else if (data === 'bookmark') $('#star').click()
    else openPanel(data)
  }
})
for (const [title,name,url] of [
  ['GitHub','code-xml','https://github.com'],['YouTube','play','https://www.youtube.com'],
  ['Википедия','book-open','https://ru.wikipedia.org'],['Карты','map','https://www.openstreetmap.org'],
  ['Закладки','bookmark','bookmarks']
]) {
  const link = button('',title,()=> url === 'bookmarks' ? openPanel(url) : go(url))
  const tile = document.createElement('span')
  tile.append(icon(name))
  link.append(tile,title)
  $('#links').append(link)
}
function draw() {
  $('#links').hidden = !preferences().shortcuts
  $('footer div').hidden = !preferences().clock
  if (!$('#home').hidden) landscape(theme)
  $('#theme').lastChild.textContent = ['Сумерки','Лагуна','Закат'][theme]
}
$('#theme').onclick = () => { theme = (theme+1)%3; localStorage.theme=theme; draw(); syncPreferences() }
new ResizeObserver(draw).observe($('#home'))
function clock() {
  const now = new Date()
  $('time').textContent = now.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})
  $('#date').textContent = now.toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long'})
}
clock()
setInterval(clock,10000)

const defaults = {
  router:['openai/gpt-4o-mini','google/gemini-2.5-flash'],
  openai:['gpt-4.1-mini','gpt-4o-mini'],
  claude:['claude-sonnet-4-6','claude-haiku-4-5'],
  google:['gemini-2.5-flash','gemini-2.5-pro'],
  custom:[]
}
const provider = $('#provider'), model = $('#model'), key = $('#key')
const statusText = text => { $('#status').textContent = text }
function suggest(list) {
  $('#suggestions').replaceChildren(...list.map(id => new Option(id,id)))
}
function configure() {
  const id = provider.value
  localStorage.provider = id
  $('#custom').hidden = id !== 'custom'
  key.value = ''
  key.placeholder = 'Только до выхода'
  suggest(defaults[id])
  model.value = localStorage.getItem('model-'+id) ?? defaults[id][0] ?? ''
  statusText('')
}
provider.value = localStorage.provider || 'router'
provider.onchange = configure
$('#base').oninput = () => { key.value=''; key.placeholder='Только до выхода'; suggest([]) }
model.onchange = () => { localStorage.setItem('model-'+provider.value,model.value) }
configure()
function attach(text) {
  $('#context').value = text
  $('#preview').hidden = !text
  $('#attach').lastChild.textContent = text ? 'Убрать фрагмент' : 'Прикрепить текст страницы'
  $('#attach').disabled = !text && (!webURL(current.url) || !!current.error)
}
$('#attach').onclick = async () => {
  if (!$('#preview').hidden) return attach('')
  const text = await call('context')
  if (text) attach(text)
  else statusText('На странице нет доступного текста.')
}
$('#forget').onclick = () => { call('forget'); key.value=''; key.placeholder='Только до выхода'; statusText('Ключи удалены из памяти.') }
$('#reset').onclick = () => {
  $('#conversation').hidden=true
  $('#previous').textContent = $('article').textContent = $('#question').value = ''
  attach('')
  statusText('')
}
$('#cancel').onclick = () => call('cancel')
async function ask(list) {
  const question = $('#question').value
  const payload = { provider:provider.value, key:key.value, base:$('#base').value, model:model.value,
    question, context:$('#context').value }
  key.value = ''
  const controls = all('#ai input, #ai select, #ai textarea, #ai button:not(#cancel)')
  controls.forEach(el=>el.disabled=true)
  $('#cancel').hidden=false
  $('#submit').hidden=true
  statusText(list ? 'Загрузка моделей…' : 'Ожидание ответа…')
  const {result,error} = await call(list ? 'models' : 'ask',payload)
  controls.forEach(el=>el.disabled=false)
  $('#cancel').hidden=true
  $('#submit').hidden=false
  attach($('#context').value)
  if (error) return statusText(error)
  key.placeholder='В памяти до выхода'
  if (list) {
    suggest(result)
    model.value = ''
    model.focus()
    // Native datalist opens when the user types or clicks the field.
    statusText('Получено моделей: '+result.length)
  } else {
    $('#previous').textContent = question
    $('article').textContent = result
    $('#conversation').hidden=false
    $('#question').value = ''
    attach('')
    statusText('')
    $('details').open=false
    $('#conversation').scrollIntoView({block:'nearest'})
  }
}
$('#models').onclick = () => ask(true)
$('#ask').onsubmit = e => { e.preventDefault(); ask(false) }
$('#question').onkeydown = e => { if (e.ctrlKey && e.key === 'Enter') $('#ask').requestSubmit() }
call('init')
