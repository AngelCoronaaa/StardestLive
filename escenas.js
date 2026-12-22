// Fondos animados dibujados con WebGL, al estilo del icono: capas superpuestas con un borde de luz.
(() => {
  const VERTEX = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";

  const COMMON = `
precision highp float;
uniform vec2 size; uniform float time;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*noise(p);p=p*2.03+17.;a*=.5;}return v;}
vec3 rgb(float r,float g,float b){return vec3(r,g,b)/255.;}
// En vertical, el astro sube para no quedar detrás del título.
float lift(float ar){return .1*smoothstep(1.2,.6,ar);}
// Pinta una capa bajo la altura h: sombra por encima, relleno y borde de luz.
vec3 layer(vec3 c,float y,float h,vec3 fill,float shade,float rim){
  float px=1.5/size.y,d=h-y;
  c*=1.-shade*exp(-max(-d,0.)*26.)*step(d,0.);
  c=mix(c,fill,smoothstep(-px,px,d));
  return c+rim*smoothstep(-px,px,d)*(1.-smoothstep(px,px*2.6,d));
}
float dots(vec2 p,float scale,float density){
  vec2 q=p*scale,i=floor(q);float h=hash(i);
  vec2 o=vec2(hash(i+3.1),hash(i+7.7))*.6+.2;
  float s=smoothstep(.09,.0,length(fract(q)-o))*step(1.-density,h);
  return s*(.55+.45*sin(time*(.6+h*2.)+h*40.));
}
`;

  const SCENES = {
    olas: `
vec3 scene(vec2 p,float ar){
  float t=time;
  vec3 c=mix(rgb(9.,22.,41.),rgb(43.,98.,136.),smoothstep(-.2,.55,p.y));
  c+=dots(p,17.,.22)*.5*smoothstep(-.05,.3,p.y);
  float sx=ar*.23,sy=.17+lift(ar)+.012*sin(t*.5);
  vec2 q=abs(p-vec2(sx,sy));
  float glow=exp(-length(q)*5.5);
  c+=rgb(255.,210.,122.)*glow*(.24+.04*sin(t*.9));
  float r=.215-lift(ar)*.95,k=pow(q.x/r,.52)+pow(q.y/r,.52);
  float star=smoothstep(1.012,.988,k);
  vec3 gold=mix(rgb(226.,176.,92.),rgb(255.,222.,150.),smoothstep(-.2,.2,p.y-sy+(p.x-sx)*.4));
  c=mix(c,gold,star);
  for(int i=0;i<5;i++){
    float f=float(i),n=f/4.;
    float h=.02-f*.105
      +.034*sin(p.x*(3.1+f*.35)+t*(.34+f*.05)*(mod(f,2.)<.5?1.:-1.)+f*2.1)
      +.013*sin(p.x*(6.7-f*.5)-t*(.42+f*.04)+f*4.7);
    vec3 a=mix(rgb(72.,170.,190.),rgb(28.,106.,136.),smoothstep(0.,.45,n));
    a=mix(a,rgb(10.,47.,74.),smoothstep(.35,1.,n));
    a*=1.-.35*smoothstep(0.,.2,h-p.y);
    float path=exp(-pow((p.x-sx)/(.07+.1*n),2.));
    float band=smoothstep(.56,.72,noise(vec2(p.x*7.+f*9.,p.y*62.-t*1.1)));
    a+=rgb(255.,205.,120.)*path*band*(.5-.28*n);
    vec3 behind=c;
    c=layer(c,p.y,h,mix(behind,a,.92),.3,.26-.12*n);
  }
  return c;
}`,
    dunas: `
vec3 scene(vec2 p,float ar){
  float t=time*.6;
  vec3 c=mix(rgb(255.,196.,128.),rgb(230.,120.,92.),smoothstep(-.12,.2,p.y));
  c=mix(c,rgb(86.,58.,112.),smoothstep(.12,.56,p.y));
  vec2 s=vec2(ar*.2,.12+lift(ar)*1.3);float d=length(p-s);
  c+=rgb(255.,190.,120.)*exp(-d*4.5)*.35;
  c=mix(c,mix(rgb(255.,214.,140.),rgb(255.,240.,206.),smoothstep(-.12,.12,p.y-s.y)),smoothstep(.1335,.131,d));
  float cl=smoothstep(.5,.78,fbm(vec2(p.x*1.6-t*.03,p.y*9.)));
  c=mix(c,rgb(255.,176.,140.),cl*.3*smoothstep(.05,.3,p.y));
  for(int i=0;i<5;i++){
    float f=float(i),n=f/4.,x=p.x*(1.1+f*.12)+t*(.012+.012*f)+f*3.7;
    float u=fract(x*.62+.13*f),r=u<.68?u/.68:(1.-u)/.32;
    r=r*r*(3.-2.*r);
    float h=.0-f*.1+r*(.085+.012*f)+.012*sin(x*5.);
    vec3 a=mix(rgb(232.,140.,92.),rgb(176.,78.,66.),smoothstep(0.,.5,n));
    a=mix(a,rgb(66.,26.,52.),smoothstep(.4,1.,n));
    float lee=smoothstep(.0,.02,(u-.68)*.3-(h-p.y)*.35);
    a*=1.-.3*lee*smoothstep(1.,.86,u);
    a+=.05*(noise(vec2(p.x*3.+f,(p.y-h)*90.+sin(p.x*9.)*2.))-.5)*(1.-n);
    float wind=noise(vec2(p.x*5.-t*2.2,p.y*70.))*exp(-abs(p.y-h)*60.);
    c=layer(c,p.y,h,a,.12,.16-.09*n);
    c+=rgb(255.,200.,150.)*wind*.12*(1.-n*.7);
  }
  return c;
}`,
    aurora: `
vec3 sky(vec2 p,float ar){
  float t=time;
  vec3 c=mix(rgb(14.,44.,62.),rgb(7.,12.,34.),smoothstep(-.05,.5,p.y));
  c+=dots(p,20.,.3)*.6;
  for(int i=0;i<3;i++){
    float f=float(i),w=p.x*(1.2+.3*f)+t*.045*(1.+f*.4)+f*5.;
    float base=.06+.075*f+.075*sin(w*1.7+f)+.035*sin(w*4.1-t*.12);
    float y=p.y-base;
    float rays=.45+.55*noise(vec2(w*16.,t*.22+f*8.))*(.6+.6*noise(vec2(w*3.,t*.12)));
    float v=smoothstep(-.012,.03,y)*exp(-max(y,0.)*(6.5-f))*rays;
    c+=mix(rgb(70.,232.,170.),rgb(130.,92.,226.),smoothstep(.02,.3,y))*v*(.62-.14*f);
  }
  return c;
}
float ridge(float x,float f){return fbm(vec2(x*2.2+f*13.,f*3.))*.24+.03*noise(vec2(x*17.,f));}
vec3 scene(vec2 p,float ar){
  float shore=-.16,y=p.y;
  float below=step(y,shore);
  vec2 q=p;
  if(below>.5){float z=shore-y;q.y=shore+z*1.05;q.x+=(noise(vec2(p.x*5.,z*130.-time*.7))-.5)*.05*(.3+z*3.);}
  vec3 c=sky(q,ar);
  c=layer(c,q.y,-.17+ridge(q.x,1.),rgb(16.,48.,68.),.1,below>.5?0.:.1);
  c=layer(c,q.y,-.23+ridge(q.x+.4,2.),rgb(8.,26.,42.),.1,below>.5?0.:.07);
  if(below>.5){c*=.72;c+=rgb(120.,220.,200.)*.05*smoothstep(.62,.8,noise(vec2(p.x*4.,(shore-y)*110.+time*.5)));}
  float bank=-.41+.05*sin(p.x*1.6+1.)+.02*noise(vec2(p.x*9.,1.));
  return layer(c,y,bank,rgb(4.,12.,22.),.2,.06);
}`,
    nevada: `
float pines(float x,float s,float f){
  float q=x*s,i=floor(q),h=0.;
  for(int k=-1;k<=1;k++){
    float j=i+float(k),r=hash(vec2(j,f)),d=abs(q-j-.5-(r-.5)*.5);
    float tall=.55+.75*r;
    float cone=tall-d*2.3;
    cone+=.10*fract(cone*5.)*step(.05,cone);
    h=max(h,cone);
  }
  return max(h,0.)/s;
}
vec3 scene(vec2 p,float ar){
  float t=time;
  vec3 c=mix(rgb(236.,206.,204.),rgb(112.,146.,186.),smoothstep(-.1,.5,p.y));
  float d=length(p-vec2(ar*.2,.2+lift(ar)*.8));
  c+=rgb(255.,232.,214.)*exp(-d*7.)*.4;
  c=mix(c,rgb(255.,246.,236.),smoothstep(.0715,.069,d));
  c=layer(c,p.y,-.02+.3*fbm(vec2(p.x*1.7+4.,2.)),rgb(156.,176.,204.),.0,.1);
  for(int i=0;i<4;i++){
    float f=float(i),n=f/3.,x=p.x+f*2.3+t*.004*(1.+f);
    float g=.0-f*.125+.055*sin(x*(1.7+.3*f)+f*1.9)+.02*sin(x*4.3+f);
    float h=g+pines(x,13.-f*2.6,f)*(.9+.2*n);
    vec3 a=mix(rgb(112.,142.,172.),rgb(26.,52.,78.),smoothstep(0.,1.,n));
    a=mix(a,mix(rgb(190.,206.,224.),rgb(92.,124.,156.),n),smoothstep(.035,.0,p.y-g)*smoothstep(-.18,-.0,p.y-g)*.7);
    c=layer(c,p.y,h,a,.04,.05);
    c=mix(c,rgb(206.,212.,226.),.16*(1.-n)*smoothstep(.12,-.1,p.y-g));
  }
  for(int i=0;i<4;i++){
    float f=float(i),s=20.-f*4.;
    vec2 q=(p+vec2(.03*sin(t*.4+f+p.y*3.)-t*.012,t*(.035+.02*f)))*s+f*31.;
    vec2 k=floor(q);float r=hash(k);
    vec2 o=vec2(hash(k+1.3),hash(k+5.9))*.6+.2;
    c=mix(c,vec3(1.),smoothstep(.1+.05*r,.02,length(fract(q)-o))*step(.62,r)*.8);
  }
  return c;
}`,
  };

  const MAIN = `
void main(){
  vec2 p=(gl_FragCoord.xy-.5*size)/size.y;
  vec3 c=scene(p,size.x/size.y);
  c+=(hash(gl_FragCoord.xy+fract(time))-.5)/150.;
  gl_FragColor=vec4(c,1.);
}`;

  const START = 24;           // Segundo inicial, para que el primer fotograma ya esté compuesto.
  const FRAME = 1000 / 30;
  const all = new Set();
  let paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let request = 0;

  class Scene {
    constructor(canvas, name) {
      this.canvas = canvas;
      this.time = START;
      this.playing = true;
      this.visible = false;
      this.programs = {};
      this.gl = canvas.getContext("webgl", { antialias: false, powerPreference: "low-power" });
      if (!this.gl) return;   // Se queda la imagen fija de respaldo del CSS.
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      canvas.addEventListener("webglcontextlost", () => { this.gl = null; canvas.hidden = true; });
      this.show(name);
      new ResizeObserver(() => this.draw()).observe(canvas);
      new IntersectionObserver(([entry]) => {
        this.visible = entry.isIntersecting;
        if (this.visible) { this.draw(); wake(); }
      }).observe(canvas);
      all.add(this);
    }

    show(name) {
      const gl = this.gl;
      if (!gl) return;
      this.program = this.programs[name] ??= this.build(name);
      if (!this.program) { this.canvas.hidden = true; return; }
      gl.useProgram(this.program.id);
      this.draw();
    }

    build(name) {
      const gl = this.gl, id = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, COMMON + SCENES[name] + MAIN]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(id, shader);
      }
      gl.bindAttribLocation(id, 0, "a");
      gl.linkProgram(id);
      if (!gl.getProgramParameter(id, gl.LINK_STATUS)) {
        console.error(name, gl.getAttachedShaders(id).map((s) => gl.getShaderInfoLog(s)).join("\n"));
        return null;
      }
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      return { id, size: gl.getUniformLocation(id, "size"), time: gl.getUniformLocation(id, "time") };
    }

    draw() {
      const { gl, canvas, program } = this;
      if (!gl || !program || !canvas.clientWidth) return;
      // Más resolución no se nota en estas formas y gasta batería.
      const scale = Math.min(devicePixelRatio, 1.5, 1920 / canvas.clientWidth);
      const w = Math.round(canvas.clientWidth * scale), h = Math.round(canvas.clientHeight * scale);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      gl.uniform2f(program.size, w, h);
      gl.uniform1f(program.time, this.time);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    setPlaying(on) { this.playing = on; wake(); }
    get active() { return this.playing && this.visible && !this.canvas.hidden; }
  }

  let last = 0;
  function tick(now) {
    request = 0;
    const running = [...all].filter((s) => s.active);
    if (paused || !running.length) return;
    const elapsed = now - last;
    if (elapsed >= FRAME - 2) {
      last = now;
      for (const scene of running) {
        scene.time += Math.min(elapsed, 100) / 1000;
        scene.draw();
      }
    }
    request = requestAnimationFrame(tick);
  }
  function wake() { if (!request && !paused) request = requestAnimationFrame(tick); }

  window.Escenas = {
    Scene,
    get paused() { return paused; },
    set paused(on) { paused = on; wake(); },
  };
})();
