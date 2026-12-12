const engines = {
  Google: 'https://www.google.com/search?q=',
  DuckDuckGo: 'https://duckduckgo.com/?q=',
  'Яндекс': 'https://ya.ru/search/?text='
}

function webURL(value) {
  try {
    const url = new URL(value)
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href
  } catch {}
  return null
}

function resolveInput(input, engine) {
  const value = input.trim()
  if (/^lol:\/\/(version|settings)\/?$/i.test(value)) return value.toLowerCase().replace(/\/?$/, "/")
  if (!value) return null
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i.test(value)
  if (local) return webURL('http://' + value)
  if (/^https?:\/\//i.test(value)) return webURL(value)
  if (/^[a-z][a-z\d+.-]*:/i.test(value) && !/^[^\s/:]+\.\S+:\d+/.test(value)) return null
  if (/^[^\s/@:]+\.[^\s/@:]+(:\d+)?([/?#]|$)/.test(value)) {
    const url = webURL('https://' + value)
    if (url) return url
  }
  return (Object.hasOwn(engines, engine) ? engines[engine] : engines.Google) + encodeURIComponent(value)
}
if (typeof module !== "undefined") module.exports = { webURL, resolveInput }
