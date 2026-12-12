const fs = require('node:fs')
const names = 'plus history minus square x arrow-left arrow-right star book-marked sparkles search palette cloud-off trash-2 list eraser paperclip arrow-up loader globe rotate-cw lock info code-xml play book-open map bookmark settings monitor shield-check rocket check copy arrow-up-right'
const icons = {}
for (const name of names.split(' ')) {
  const file = fs.readFileSync('node_modules/lucide-static/icons/'+name+'.svg','utf8')
  icons[name] = file.slice(file.indexOf('<svg')).replace(/\s+/g,' ')
}
fs.writeFileSync('src/icons.js','const icons = '+JSON.stringify(icons,null,2)+'\n')
fs.copyFileSync('node_modules/lucide-static/LICENSE','src/LICENSE-lucide')
