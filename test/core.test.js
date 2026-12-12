const test = require('node:test')
const assert = require('node:assert/strict')
const { resolveInput, webURL } = require('../src/core')
const { query, endpoint } = require('../src/ai')
test('address bar accepts HTTP(S), IDNs, local addresses and search',()=>{
  assert.equal(resolveInput('пример.рф'),'https://xn--e1afmkfd.xn--p1ai/')
  assert.equal(resolveInput('localhost:9000/a'),'http://localhost:9000/a')
  assert.equal(resolveInput('example.com:8443/path'),'https://example.com:8443/path')
  assert.equal(resolveInput('тест + 2','DuckDuckGo'),'https://duckduckgo.com/?q='+encodeURIComponent('тест + 2'))
  for (const url of ['file:///tmp/test','javascript:alert(1)','data:text/html,test','https://user:pass@host']) {
    assert.equal(webURL(url),null)
    assert.equal(resolveInput(url),null)
  }
})
test('custom endpoints reject non-local HTTP, credentials and query strings',()=>{
  for (const url of ['http://example.org','https://me@host','https://example.org/?key=a','file:///etc/','http://localhost.invalid']) {
    assert.throws(()=>endpoint('custom',url))
  }
  assert.equal(endpoint('custom','http://127.0.0.1:8080/v1/'),'http://127.0.0.1:8080/v1')
})
for (const [provider,root,path,header,response] of [
  ['router','https://openrouter.ai/api/v1','/chat/completions','Authorization'],
  ['openai','https://api.openai.com/v1','/chat/completions','Authorization'],
  ['custom','https://test.invalid/v1','/chat/completions','Authorization'],
  ['google','https://generativelanguage.googleapis.com/v1beta','/models/test-model:generateContent','x-goog-api-key',
    {candidates:[{content:{parts:[{text:'yes'}]}}]}],
  ['claude','https://api.anthropic.com/v1','/messages','x-api-key',{content:[{type:'text',text:'yes'}]}]
]) {
  const config={provider,base:'https://test.invalid/v1',question:'hello',model:'test-model'}
  const signal=new AbortController().signal
  test(provider+' formats question, headers and answer',async()=>{
    let sent
    const result=await query(config,'dummy',false,signal,async(url,options)=>{
      sent={url,options}
      return Response.json(response || {choices:[{message:{content:'yes'}}]})
    })
    assert.equal(sent.url,root+path)
    assert.equal(sent.options.headers[header],header==='Authorization'?'Bearer dummy':'dummy')
    assert.equal(sent.options.redirect,'error')
    assert.match(sent.options.body,/hello/)
    assert.equal(result,'yes')
  })
  test(provider+' discovers models',async()=>{
    let called
    const result=await query(config,'dummy',true,signal,async(url,options)=>{
      called=options.method+' '+url
      return Response.json({data:[{id:'one'}],models:[{name:'models/one',supportedGenerationMethods:['generateContent']}]})
    })
    assert.equal(called,'GET '+root+'/models')
    assert.deepEqual(result,['one'])
  })
}
test('errors do not include credentials or server content',async()=>{
  await assert.rejects(query({provider:'router'},'dummy',true,new AbortController().signal,async()=>new Response('dummy',{status:401})),e=>e.message.includes('401')&&!e.message.includes('dummy'))
})
test('only registered internal documents are navigable',()=>{
  assert.equal(resolveInput('LOL://version'),'lol://version/')
  assert.equal(resolveInput('lol://settings/'),'lol://settings/')
  for(const input of ['lol://browser/','lol://settings/file','lol://version/?x','lol://version.example/']){
    assert.equal(resolveInput(input),null)
    assert.equal(webURL(input),null)
  }
})
