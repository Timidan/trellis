import { useEffect, useRef } from 'react'

// A drifting noise field drawn four ways behind the first screen. Colour comes from --field.
const MODES = { dither: 0, halftone: 1, flow: 2, lattice: 3 } as const
export type BackdropMode = keyof typeof MODES

const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'
const FRAG = `precision mediump float;
uniform vec2 res;uniform float t,dpr,mode;uniform vec3 ink;uniform vec4 hole,text;
vec2 h2(vec2 p){p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return -1.+2.*fract(sin(p)*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);
 return mix(mix(dot(h2(i),f),dot(h2(i+vec2(1,0)),f-vec2(1,0)),u.x),mix(dot(h2(i+vec2(0,1)),f-vec2(0,1)),dot(h2(i+vec2(1,1)),f-vec2(1,1)),u.x),u.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*noise(p);p*=2.03;a*=.5;}return v;}
float field(vec2 px){vec2 uv=px/560.;
 vec2 q=vec2(fbm(uv+vec2(0.,t*.035)),fbm(uv+vec2(5.2,1.3)-t*.025));
 return .5+.5*fbm(uv+1.7*q);}
float b2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);}
float bayer(vec2 a){return b2(.5*a)*.25+b2(a);}
void main(){
 vec2 px=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y)/dpr; vec2 size=res/dpr;
 float fade=1.-smoothstep(.35,1.,px.y/size.y);
 vec2 o=max(max(hole.xy-px,px-hole.zw),0.); fade*=smoothstep(0.,56.,length(o));
 vec2 o2=max(max(text.xy-px,px-text.zw),0.); fade*=smoothstep(8.,40.,length(o2));
 float a=0.;
 if(mode<.5){ float c=5.; vec2 cell=floor(px/c);
  float v=smoothstep(.44,.7,field(cell*c))*fade;
  vec2 m=mod(px,c); a=step(bayer(cell)+.02,v)*step(m.x,c-2.)*step(m.y,c-2.)*.9;
 } else if(mode<1.5){ float c=9.; vec2 cell=floor(px/c); vec2 ctr=(cell+.5)*c;
  float v=smoothstep(.42,.72,field(ctr))*fade; float r=v*c*.46;
  a=(1.-smoothstep(r-.6,r+.6,length(px-ctr)))*step(.08,v)*.85;
 } else if(mode<2.5){ a=smoothstep(.36,.8,field(px*.8))*fade*.55;
 } else { float s=16.; float v=smoothstep(.42,.72,field(px))*fade;
  float d=min(abs(mod(px.x+px.y,s)-s*.5),abs(mod(px.x-px.y,s)-s*.5))*.7071;
  float w=v*3.; a=(1.-smoothstep(w*.5-.4,w*.5+.4,s*.5*.7071-d))*step(.05,v)*.8; }
 gl_FragColor=vec4(ink*a,a);}`

function rgb(css: string): [number, number, number] {
  const probe = document.createElement('span')
  probe.style.color = css
  document.body.append(probe)
  const m = getComputedStyle(probe).color.match(/[\d.]+/g)!.map(Number)
  probe.remove()
  return [m[0] / 255, m[1] / 255, m[2] / 255]
}

export function Backdrop({ mode }: { mode: BackdropMode }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false })
    if (!gl) return
    const prog = gl.createProgram()!
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      gl.attachShader(prog, s)
    }
    gl.linkProgram(prog)
    gl.useProgram(prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    const u = (n: string) => gl.getUniformLocation(prog, n)
    gl.uniform1f(u('mode'), MODES[mode])
    gl.uniform3fv(u('ink'), rgb(getComputedStyle(document.documentElement).getPropertyValue('--field') || '#335af7'))

    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const dpr = Math.min(devicePixelRatio, 1.5)
    let frame = 0
    const t0 = performance.now()
    function draw(now: number) {
      const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr)
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl!.viewport(0, 0, w, h) }
      gl!.uniform2f(u('res'), w, h)
      // Keep the chart and its heading (and all below them), the headline and the line under it clear of dots.
      const rect = (sel: string) => document.querySelector(sel)?.getBoundingClientRect()
      const box = rect('.board-head') ?? rect('.gap-chart'), h1 = rect('.lede h1'), sub = rect('.lede-sub')
      gl!.uniform4f(u('hole'), box ? box.left : -1e4, box ? box.top + scrollY : -1e4, box ? box.right : -1e4, box ? 1e5 : -1e4)
      gl!.uniform4f(u('text'), h1 ? h1.left : -1e4, h1 ? h1.top + scrollY : -1e4, h1 ? Math.max(h1.right, sub?.right ?? 0) : -1e4, h1 ? (sub ?? h1).bottom + scrollY : -1e4)
      gl!.uniform1f(u('dpr'), dpr)
      gl!.uniform1f(u('t'), still ? 4 : (now - t0) / 1000)
      gl!.drawArrays(gl!.TRIANGLES, 0, 3)
      if (!still && !document.hidden) frame = requestAnimationFrame(draw)
    }
    const wake = () => { if (!document.hidden) { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw) } }
    document.addEventListener('visibilitychange', wake)
    addEventListener('resize', wake)
    frame = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', wake); removeEventListener('resize', wake) }
  }, [mode])
  return <canvas ref={ref} className="backdrop" aria-hidden />
}
