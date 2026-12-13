
'use strict'
const $=s=>document.querySelector(s), canvas=$('canvas'), ctx=canvas.getContext('2d',{alpha:false})
const force=$('#force'),ring=$('#ring'),pause=$('#pause')
let W,H,n,m,size,u,v,a,b,pressure,div,picture,noise,next,random
let active=null,px,py,paused=false
const stride=7
let drivers,tracers,trail,phase,energy

// Solenoidal eddies with a random position, scale, drift and lifetime.
function eddy(){
 const angle=Math.random()*Math.PI*2
 return {x:n*Math.random(),y:m*Math.random(),r:size*(.055+.13*Math.random()),
  sx:.13*Math.cos(angle),sy:.13*Math.sin(angle),sign:Math.random()<.5?-1:1,
  age:0,life:90+Math.random()*170}
}
function swirl(U,V,e,power){
 const radius=Math.ceil(e.r*2.8)
 for(let y=Math.floor(e.y)-radius;y<=e.y+radius;y++){
  const row=((y%m+m)%m)*n,Y=(y-e.y)/e.r
  for(let x=Math.floor(e.x)-radius;x<=e.x+radius;x++){
   const X=(x-e.x)/e.r,q=row+(x%n+n)%n
   const w=power*e.sign*Math.exp(-X*X-Y*Y)
   U[q]-=Y*w;V[q]+=X*w
  }
 }
}
function seedTracer(){
 return {x:Math.random()*n,y:Math.random()*m,life:60+Math.random()*100,age:0}
}
function trace(){
 for(const p of tracers){
  const i=p.x|0,j=p.y|0,R=(i+1)%n,D=(j+1)%m*n
  const vx=mix(u,j*n+i,j*n+R,D+i,D+R,p.x-i,p.y-j)
  const vy=mix(v,j*n+i,j*n+R,D+i,D+R,p.x-i,p.y-j)
  const speed=Math.hypot(vx,vy),steps=Math.ceil(speed*stride*.34)
  const light=Math.min(1,p.age/12,(p.life-p.age)/12,speed*1.6)*.28
  for(let k=0;k<steps;k++){
   const x=((p.x+.34*vx*k/steps+n)%n)*stride,y=((p.y+.34*vy*k/steps+m)%m)*stride
   const l=x|0,t=y|0,h=x-l,f=y-t,q=t*W+l,r=t*W+(l+1)%W
   trail[q]+=light*(1-h)*(1-f);trail[r]+=light*h*(1-f)
   trail[(q+W)%trail.length]+=light*(1-h)*f;trail[(r+W)%trail.length]+=light*h*f
  }
  p.x=(p.x+.34*vx+n)%n;p.y=(p.y+.34*vy+m)%m
  if(++p.age>=p.life)Object.assign(p,seedTracer())
 }
}
function init(){
 const scale=Math.min(1.12,Math.sqrt((innerWidth<600?310000:650000)/(innerWidth*innerHeight)))
 n=Math.max(12,Math.round(innerWidth*scale/stride))
 m=Math.max(12,Math.round(innerHeight*scale/stride))
 W=canvas.width=n*stride;H=canvas.height=m*stride
 size=Math.min(n,m)
 ;[u,v,a,b,pressure,div]=Array.from({length:6},()=>new Float32Array(n*m))
 picture=ctx.createImageData(W,H)
 noise=new Float32Array(W*H);next=noise.slice()
 random=Float32Array.from({length:W*H},()=>Math.random()-.5)
 phase=0;energy=.48
 trail=new Float32Array(W*H)
 tracers=Array.from({length:Math.ceil(W*H/170)},()=>{
  const p=seedTracer();p.age=Math.random()*p.life;return p
 })
 const area=n*m/(size*size)
 drivers=Array.from({length:Math.ceil(7*area)},()=>{
  const e=eddy();e.age=Math.random()*e.life;return e
 })
 for(let k=0;k<15*area;k++)swirl(u,v,eddy(),1+Math.random()*1.6)
 let sum=0
 for(let q=0;q<u.length;q++)sum+=u[q]**2+v[q]**2
 const scaleV=Math.sqrt(.48*u.length/Math.max(sum,.001))
 for(let q=0;q<u.length;q++){u[q]*=scaleV;v[q]*=scaleV}
 // Seed fine streamlines along the initial velocity.
 for(let t=0;t<12;t++)render(false)
 render(true)
}
function mix(f,i,j,k,l,x,y){
 return (f[i]+x*(f[j]-f[i]))*(1-y)+(f[k]+x*(f[l]-f[k]))*y
}
function step(){
 // Semi-Lagrangian advection of the previous state.
 for(let j=0;j<m;j++)for(let i=0;i<n;i++){
  const q=j*n+i,X=(i-.34*u[q]+n)%n,Y=(j-.34*v[q]+m)%m
  const x=X|0,y=Y|0,R=(x+1)%n,D=(y+1)%m*n
  a[q]=.999*mix(u,y*n+x,y*n+R,D+x,D+R,X-x,Y-y)
  b[q]=.999*mix(v,y*n+x,y*n+R,D+x,D+R,X-x,Y-y)
 }
 // Reduce forcing as kinetic energy rises, without targeting a fixed velocity field.
 const amplitude=.063/(1+energy*2.5)
 for(const e of drivers){
  e.x=(e.x+e.sx+n)%n;e.y=(e.y+e.sy+m)%m
  swirl(a,b,e,amplitude*Math.sin(Math.PI*e.age/e.life))
  if(++e.age>=e.life)Object.assign(e,eddy())
 }
 energy=0
 // Project out divergence using periodic pressure boundaries.
 for(let q=0;q<n*m;q++){
  div[q]=a[q]-a[q%n?q-1:q+n-1]+b[q]-b[q<n?q+n*m-n:q-n]
 }
 for(let t=0;t<16;t++)for(let q=0;q<n*m;q++){
  pressure[q]=.25*(pressure[q%n?q-1:q+n-1]+pressure[(q+1)%n?q+1:q+1-n]+pressure[q<n?q+n*m-n:q-n]+pressure[(q+n)%(n*m)]-div[q])
 }
 for(let q=0;q<n*m;q++){
  u[q]=a[q]+pressure[q]-pressure[(q+1)%n?q+1:q+1-n]
  v[q]=b[q]+pressure[q]-pressure[(q+n)%(n*m)]
  energy+=u[q]*u[q]+v[q]*v[q]
 }
 energy/=n*m
}

function render(show){
 const pixels=picture.data
 trace()
 if(show)phase+=.105
 const c=.039*Math.cos(phase),sine=.039*Math.sin(phase)

 for(let y=0;y<H;y++){
  const j=y/stride|0,f=y/stride-j,row=j*n,down=(j+1)%m*n
  for(let x=0,q=y*W;x<W;x++,q++){
   const i=x/stride|0,right=(i+1)%n,h=x/stride-i
   const vx=mix(u,row+i,row+right,down+i,down+right,h,f)
   const vy=mix(v,row+i,row+right,down+i,down+right,h,f)
   const speed=Math.sqrt(vx*vx+vy*vy)
   const d=2.38
   let X=x-d*vx,Y=y-d*vy
   if(X<0)X+=W;if(X>=W)X-=W
   if(Y<0)Y+=H;if(Y>=H)Y-=H
   const A=X|0,B=Y|0,C=A+1===W?0:A+1,D=B+1===H?0:(B+1)*W
   const s=mix(noise,B*W+A,B*W+C,D+A,D+C,X-A,Y-B)
   next[q]=.961*s+c*random[q]+sine*random[random.length-1-q]
   trail[q]*=.84
   if(show){
    const t=Math.min(1,speed/(1.1+speed)*1.49)
    const z=Math.min(1,Math.max(0,t+s*1.85+Math.min(.32,trail[q])))
    pixels[4*q]=2+239*z*z*z
    pixels[4*q+1]=10+238*z*(.52+.48*z)
    pixels[4*q+2]=28+226*z
    pixels[4*q+3]=255
   }
  }
 }
 ;[noise,next]=[next,noise]
 if(show)ctx.putImageData(picture,0,0)
}
// Apply each segment once, independent of frame rate and time held.
function drag(e){
 if(e.pointerId!==active)return
 const x=e.clientX,y=e.clientY
 const ax=(x-px)*n/innerWidth,ay=(y-py)*m/innerHeight
 const length=Math.hypot(ax,ay)
 if(!length)return
 if(paused)pause.click()
 const dx=ax/length,dy=ay/length,r=size*.067
 const count=Math.ceil(length/(.5*r))
 const strength=.14*force.value*length/(r*count)
 const radius=Math.ceil(3.5*r)
 for(let k=0;k<count;k++){
  const t=(k+.5)/count,cx=px*n/innerWidth+t*ax,cy=py*m/innerHeight+t*ay
  for(let j=Math.ceil(cy-radius);j<=cy+radius;j++){
   const row=((j%m+m)%m)*n,g=(j-cy)/r
   for(let i=Math.ceil(cx-radius);i<=cx+radius;i++){
    const q=row+(i%n+n)%n,h=(i-cx)/r
    const shear=(g*dx-h*dy)*Math.exp(-.5*(h*h+g*g))*strength
    u[q]+=dx*shear;v[q]+=dy*shear
   }
  }
 }
 point(e)
}
function point(e){
 px=e.clientX;py=e.clientY
 ring.style.left=e.clientX+'px';ring.style.top=e.clientY+'px'
 ring.style.width=ring.style.height='13.4vmin'
}
canvas.onpointerdown=e=>{
 if(active!==null||e.button!==0)return
 active=e.pointerId;canvas.setPointerCapture(active)
 point(e);ring.hidden=false
}
canvas.onpointermove=drag
canvas.onlostpointercapture=()=>{active=null;ring.hidden=true}
force.oninput=()=>{force.style.setProperty('--v',(force.value-1)/19*100+'%');$('output').value=(force.value/10).toFixed(1)+'×'}
pause.onclick=()=>{
 paused=!paused
 pause.title=(paused?'继续':'暂停')+' (空格)'
 pause.setAttribute('aria-label',paused?'继续':'暂停')
 pause.querySelector('path').setAttribute('d',paused?'M4 2L16 9L4 16Z':'M4 3h3v12H4zM11 3h3v12h-3z')
}
window.onkeydown=e=>{if(!document.querySelector('dialog').open&&e.code==='Space'&&e.target.tagName!=='BUTTON'){e.preventDefault();if(!e.repeat)pause.click()}}
$('#reset').onclick=init
let timer
window.onresize=()=>{clearTimeout(timer);timer=setTimeout(init,150)}
init()
let last=0
function frame(time){
 if(!paused&&time-last>=1000/30){step();render(true);last=time}
 requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
