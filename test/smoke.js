const { chromium } = require('playwright-core')
const http = require('node:http')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const {spawn} = require('node:child_process')
const {setTimeout: delay} = require('node:timers/promises')
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-test-'))
let last
const server = http.createServer(async (req,res) => {
  if (req.url.startsWith('/v1/')) {
    assert.equal(req.headers.authorization,'Bearer dummy')
    if (req.url === '/v1/models') return res.end(JSON.stringify({data:[{id:'my-model'}]}))
    let body=''
    for await(const part of req) body+=part
    last=JSON.parse(body)
    return res.end(JSON.stringify({choices:[{message:{content:'Test response'}}]}))
  }
  res.setHeader('content-type','text/html')
  res.end('<title>Local test</title><p>TEST PAGE</p><a href="/second">next</a>')
})
async function run(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const origin='http://127.0.0.1:'+server.address().port
  const port = 19000+Math.floor(Math.random()*20000)
  const args=['--remote-debugging-port='+port,'--disable-gpu']
  if (process.env.LOL_TEST_CONTAINER==='1') args.push('--no-sandbox')
  const proc=spawn(process.env.TEST_BINARY||path.resolve('dist/linux/lol-browser'),args,{
    env:{...process.env,LOL_PROFILE:profile},stdio:'inherit'
  })
  let browser
  try {
    for(let i=0;i<100 && proc.exitCode===null;i++) {
      if (await fetch('http://127.0.0.1:'+port+'/json/version').catch(()=>false)) break
      await delay(150)
    }
    browser=await chromium.connectOverCDP('http://127.0.0.1:'+port)
    const context=browser.contexts()[0]
    context.setDefaultTimeout(7500)
    async function find(url) {
      for(let i=0;i<70;i++){
        const page=context.pages().find(p=>p.url()===url)
        if(page) return page
        await delay(100)
      }
      throw Error('Missing '+ url+' in '+context.pages().map(p=>p.url()))
    }
    const page=await find('lol://browser/')
    page.on('pageerror',e=>console.error(e.message))
    await page.waitForSelector('.tab')
    fs.mkdirSync('dist',{recursive:true})
    await page.screenshot({path:'dist/home.png'})
    await page.click('#settings')
    const settings=await find('lol://settings/')
    await settings.waitForSelector('#clock:checked')
    await settings.click('#clock')
    await settings.selectOption('#engine','DuckDuckGo')
    await settings.click('[data-theme="1"]')
    await page.waitForFunction(()=>localStorage.engine==='DuckDuckGo'&&localStorage.theme==='1'&&localStorage.clock==='off')
    await settings.screenshot({path:'dist/settings.png'})
    await settings.click('a[href="lol://version/"]')
    const about=await find('lol://version/')
    await about.waitForFunction(()=>document.querySelector('#chromium')?.textContent.startsWith('156.'))
    await about.screenshot({path:'dist/version.png'})
    console.log('Version',await about.textContent('#chromium'))
    await page.fill('#address',origin)
    await page.press('#address','Enter')
    await page.getByText('Local test',{exact:true}).first().waitFor()
    const site=await find(origin+'/')
    assert.deepEqual(await site.evaluate(()=>[typeof window.cefQuery,typeof window.lol,typeof require]),['undefined','undefined','undefined'])
    await page.click('#star')
    await page.click('[data-panel=bookmarks]')
    await page.waitForSelector('.entry')
    await page.click('[data-panel=ai]')
    await page.selectOption('#provider','custom')
    await page.fill('#base',origin+'/v1')
    await page.fill('#key','dummy')
    await page.click('#models')
    await page.waitForFunction(()=>document.querySelector('#suggestions option')?.value==='my-model')
    await page.fill('#model','my-model')
    await page.fill('#question','What?')
    await page.click('#submit')
    await page.waitForSelector('article')
    assert.equal(last.messages[0].content,'What?')
    await page.click('#attach')
    await page.waitForSelector('#context')
    await page.fill('#question','Explain')
    await page.click('#submit')
    await page.waitForSelector('#submit')
    assert.match(last.messages[0].content,/TEST PAGE/)
    assert.equal(await page.textContent('article'),'Test response')
    await page.click('#dismiss')
    await page.click('[data-action=new]')
    await page.waitForSelector('.tab:nth-child(2)')
    await page.click('.tab:first-child button')
    await page.click('[data-action=restore]')
    await page.waitForSelector('.tab:nth-child(2)')
    await page.click('[data-panel=history]')
    await page.waitForSelector('.entry')
    await page.click('#dismiss')
    await page.fill('#address','lol://version/')
    await page.press('#address','Enter')
    await (await find('lol://version/')).waitForSelector('#chromium')
    console.log('PASS')
    await page.click('[data-action=quit]',{noWaitAfter:true}).catch(()=>{})
  } finally {
    if(browser) await browser.close()
    await delay(500)
    if (proc.exitCode===null) proc.kill()
  }
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close())
