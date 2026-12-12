// A reproducible landscape drawn locally. Keep the horizon below the search bar.
function landscape(theme) {
  const canvas = document.querySelector('canvas')
  const w = canvas.width = Math.round(canvas.offsetWidth * devicePixelRatio)
  const h = canvas.height = Math.round(canvas.offsetHeight * devicePixelRatio)
  if (!w || !h) return
  const g = canvas.getContext('2d')
  let seed = 116
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const colors = [
    ['#121331','#413777','#9260ae','#fc9395','#ffbd97','#995887','#653f7a','#382c62','#201c44','#0e1028'],
    ['#071728','#0a455b','#249992','#e8bd89','#ffdf9b','#447982','#24566a','#103949','#0b2433','#051724'],
    ['#1c112e','#522858','#b54569','#ff8058','#ffc579','#b54953','#843653','#532545','#311b39','#170e24']
  ][theme]
  const horizon = h * 0.758
  const sunX = w * 0.725, sunY = h * 0.666, r = Math.min(h * 0.074, w * 0.055)
  const gradient = (y1, y2, stops) => {
    const grad = g.createLinearGradient(0, y1, 0, y2)
    stops.forEach(([pos, c]) => grad.addColorStop(pos, c))
    return grad
  }
  g.fillStyle = gradient(0, horizon, [[0, colors[0]], [.42, colors[1]], [.74, colors[2]], [.94, colors[3]], [1, colors[4]]])
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < w * h / 4200; i++) {
    const x = rand()*w, y = rand()*h*.56, s = rand()*1.4*devicePixelRatio
    g.fillStyle = 'rgba(255,244,238,' + rand()*.82 + ')'
    g.fillRect(x, y, s, s)
    if (i%24 === 0) {
      g.fillRect(x-2*s,y,5*s,s*.5)
      g.fillRect(x,y-2*s,s*.5,5*s)
    }
  }
  for (const [x,y,d] of [[.23,.19,.085],[.84,.12,.044],[.1,.38,.037]]) {
    const trail = g.createLinearGradient(x*w, y*h, (x+d)*w, (y-d*.62)*h)
    trail.addColorStop(0, '#fff9'); trail.addColorStop(1, '#fff0')
    g.fillStyle = trail
    g.beginPath(); g.moveTo(x*w, y*h); g.lineTo((x+d)*w,(y-d*.62)*h); g.lineTo(x*w,y*h+2); g.fill()
  }
  const glow = g.createRadialGradient(sunX,sunY,r,sunX,sunY,r*4)
  glow.addColorStop(0,'#ffb476aa'); glow.addColorStop(1,'#ff996600')
  g.fillStyle=glow; g.fillRect(0,0,w,h)
  g.fillStyle = gradient(sunY-r,sunY+r,[[0,'#fffada'],[1,colors[4]]])
  g.beginPath(); g.arc(sunX,sunY,r,0,Math.PI*2); g.fill()
  g.fillStyle = gradient(horizon,h,[[0,colors[3]],[.44,colors[2]],[1,colors[7]]])
  g.fillRect(0,horizon,w,h-horizon)
  for (let i=0;i<1300;i++) {
    const t=rand(), x=rand()*w
    g.fillStyle=Math.abs(x-sunX)<r*(.2+rand()*1.2) ? '#fff1be80' : '#f5cbff30'
    g.fillRect(x, horizon+t*(h-horizon), (rand()+.04)*w*.04,rand()*h*.003)
  }
  // Layered ridges taper into the lake. Midpoint displacement adds small rock faces.
  function ridge(points, color, trees) {
    g.fillStyle=color
    const edge=[]
    function segment(x,y,X,Y) {
      if (X-x < 3*devicePixelRatio) return edge.push([x,y])
      const mid=(y+Y)/2+(rand()-.5)*(X-x)*.24
      segment(x,y,(x+X)/2,mid); segment((x+X)/2,mid,X,Y)
    }
    const coords=points.map(([x,y])=>[x*w,y*h])
    for(let i=1;i<coords.length;i++) segment(...coords[i-1],...coords[i])
    edge.push(coords.at(-1))
    g.beginPath()
    for(const [x,y] of edge) g.lineTo(x,y)
    g.lineTo(edge.at(-1)[0],Math.max(horizon,...edge.map(point=>point[1])))
    g.lineTo(edge[0][0],Math.max(horizon,...edge.map(point=>point[1])))
    g.fill()
    if (!trees) return
    for(const [x,y] of edge) {
      const size=(rand()**3+.2)*trees*h*(Math.abs(x/w-.55)*1.8)**2
      g.beginPath(); g.moveTo(x,y-size)
      for (let k=1;k<=5;k++) {
        const half=size*(.04+k*.024), bottom=y-size*(1-k*.22)
        g.lineTo(x+half,bottom); g.lineTo(x+half*.45,bottom-size*.055)
      }
      for (let k=5;k>=1;k--) {
        const half=size*(.04+k*.024), bottom=y-size*(1-k*.22)
        g.lineTo(x-half,bottom); g.lineTo(x-half*.45,bottom-size*.23)
      }
      g.fill()
    }
  }
  ridge([[0,.53],[.17,.65],[.28,.6],[.39,.7],[.49,.645],[.6,.72],[.65,.69],[.71,.738],[.82,.645],[.89,.59],[1,.55]],colors[5])
  ridge([[0,.55],[.13,.53],[.23,.65],[.32,.68],[.5,.75],[.56,.758]],colors[6])
  ridge([[.61,.758],[.82,.68],[.95,.57],[1,.59]],colors[6])
  ridge([[0,.59],[.18,.69],[.28,.75],[.49,.794]],colors[7],.045)
  ridge([[.68,.78],[.82,.745],[1,.61]],colors[7],.055)
  ridge([[0,.65],[.12,.73],[.22,.81],[.43,.88]],colors[8],.084)
  ridge([[.58,.9],[.85,.81],[1,.697]],colors[8],.098)
  ridge([[0,.78],[.15,.88],[.31,.92],[.54,1.02],[.8,.93],[1,.81]],colors[9],.19)
}
