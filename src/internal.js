const $ = selector => document.querySelector(selector)
const send = (cmd, value) => new Promise((resolve,reject) => window.cefQuery({
  request:JSON.stringify({cmd,value}), onSuccess:resolve, onFailure:(_,message)=>reject(Error(message))
}))
for (const el of document.querySelectorAll('[data-icon]')) {
  el.insertAdjacentHTML('afterbegin',icons[el.dataset.icon])
}
const section = location.hostname
$('#'+section).hidden=false
document.title = $('#'+section+' h1').textContent
document.querySelector('nav a[href="'+location.href+'"]').classList.add('current')

async function version() {
  const data = JSON.parse(await send('versions'))
  for (const [k,v] of Object.entries(data)) $('#'+k).textContent = v
  $('#copy').onclick = async () => {
    const text = 'LOL Browser '+data.app+' · Chromium '+data.chromium+' · CEF '+data.cef+' · '+data.platform
    const input = document.createElement('textarea')
    input.value = text
    document.body.append(input)
    input.select()
    const ok = document.execCommand('copy')
    input.remove()
    $('#copy').lastChild.textContent = ok ? 'Скопировано' : 'Копирование недоступно'
  }
}
async function configure() {
  let prefs
  const buttons = document.querySelectorAll('[data-theme]')
  window.apply = p => {
    prefs=p
    for (const id of ['shortcuts','clock','history']) $('#'+id).checked=p[id]
    for (const el of buttons) el.setAttribute('aria-pressed', Number(el.dataset.theme)===p.theme)
    $('#engine').value=p.engine
    $('#start').value=p.startup?'site':'home'
    $('form').hidden=!p.startup
    $('#startup').value=p.startup
  }
  window.apply(JSON.parse(await send('read')))
  let timer
  function saved(message) {
    $('#saved').textContent=message
    clearTimeout(timer)
    timer=setTimeout(()=>$('#saved').textContent='',2500)
  }
  async function change(key,value) {
    prefs[key]=value
    await send('write',JSON.stringify(prefs))
    saved('Сохранено')
  }
  buttons.forEach(el=>el.onclick=()=>change('theme',Number(el.dataset.theme)))
  for (const id of ['shortcuts','clock','history']) $('#'+id).onchange=e=>change(id,e.target.checked)
  $('#engine').onchange=e=>change('engine',e.target.value)
  $('#start').onchange=e=>{
    $('form').hidden=e.target.value==='home'
    if ($('form').hidden) change('startup','')
    else $('#startup').focus()
  }
  $('#startup').oninput=e=>e.target.setCustomValidity('')
  $('form').onsubmit=e=>{
    e.preventDefault()
    const url=new URL($('#startup').value)
    if (url.username || url.password) {
      $('#startup').setCustomValidity('Введите адрес без логина и пароля.')
      return $('#startup').reportValidity()
    }
    change('startup',url.href)
  }
  $('#clear').onclick=async()=>{
    if (confirm('Удалить историю посещений?')) {
      await send('clear')
      saved('История очищена')
    }
  }
}
if (section==='version') version()
else configure()
