/* El ojo de la entrada de IslaVisual, el mismo código que usa la aplicación: WebGL, sin librerías ni imágenes.
 Un ojo con las proporciones de uno real, visto por el campo redondo de una lámpara de hendidura. El iris se teje
 fibra a fibra una sola vez, en una textura. Mira al cursor o al dedo, parpadea y, si el equipo va lento, baja la resolución.
 Aquí solo faltan las partes de la pantalla de acceso (apartar la mirada de la contraseña, entrar por la pupila). */

const REST_AFTER = 60000; // sin nadie delante, el ojo se queda quieto y no gasta batería ni procesador
const SPAN = 1.25; // el lienzo es un 25 % mayor que el campo: deja sitio al resplandor

// Geometría, en radios del campo visible (= 1). El centro de giro está en el origen.
const GLOBE = 1.28;
const IRIS = 0.66;       // radio del iris en el limbo
const IRIS_Z = 1.04;     // profundidad del plano del iris
const GAZE_MAX = 0.28;   // giro máximo, en radianes (16°): el borde del iris queda a 0,92 del centro, dentro del campo

const VERT = 'attribute vec2 a;varying vec2 v;void main(){v=a;gl_Position=vec4(a,0.,1.);}';

// --- Tejido (una sola vez): fondo y hebras. R luz de la fibra · G altura · B pigmento ámbar · A manchas y surcos ---
const FRAG_BASE = `
precision highp float;varying vec2 v;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p,float per){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
float a=h(vec2(mod(i.x,per),i.y)),b=h(vec2(mod(i.x+1.,per),i.y)),c=h(vec2(mod(i.x,per),i.y+1.)),d=h(vec2(mod(i.x+1.,per),i.y+1.));
return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
void main(){vec2 p=v*.5+.5;float a=p.x,r=p.y;
float cloud=n(vec2(a*14.,r*3.),14.)*.6+n(vec2(a*60.,r*9.),60.)*.4;
// Surcos de contracción: arcos incompletos en la zona ciliar
float fur=0.;for(int i=0;i<4;i++){float k=float(i);float c=.56+k*.105+.022*sin(6.2832*(a*2.+k*.37))+.014*n(vec2(a*22.,k*7.),22.);
  fur+=exp(-pow((r-c)/.011,2.))*smoothstep(.35,.62,n(vec2(a*7.+k*2.,k*3.),7.));}
// Manchas de pigmento, pocas y dispersas
float spot=smoothstep(.80,.92,n(vec2(a*34.,r*7.+20.),34.))*smoothstep(.45,.6,r);
float amb=clamp((1.-smoothstep(.26,.62,r+.14*(cloud-.5)))*.9,0.,1.);
gl_FragColor=vec4(.10+.13*cloud,.12+.10*cloud,amb,clamp(fur*.55+spot*.8,0.,1.));}`;
const VERT_HAIR = 'attribute vec2 a;attribute vec3 b;uniform float off;varying vec3 w;void main(){w=b;gl_Position=vec4((a.x+off)*2.-1.,a.y*2.-1.,0.,1.);}';
const FRAG_HAIR = 'precision highp float;varying vec3 w;void main(){float c=max(1.-w.x*w.x,0.);gl_FragColor=vec4(w.y*(.45+.55*c),.25+.75*w.y*sqrt(c),w.z,smoothstep(0.,.45,c));}';

// --- Cada cuadro ---
const FRAG_EYE = `
precision highp float;
varying vec2 v;
uniform sampler2D T,V;
uniform vec2 gaze,lite,rip;
uniform float pupil,beam,beamX,open,dive,ripT,dark,px,fade;
const float RG=${GLOBE.toFixed(3)},LI=${IRIS.toFixed(3)},RC=.83,CC=.594,ZI=${IRIS_Z.toFixed(3)};
const float TAU=6.2831853;
mat3 rot(vec2 g){float cx=cos(g.x),sx=sin(g.x),cy=cos(g.y),sy=sin(g.y);
return mat3(cx,0.,-sx, -sx*sy,cy,-cx*sy, sx*cy,sy,cx*cy);}
float h1(float x){return fract(sin(x*127.1)*43758.5453);}
float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1.,0.)),f.x),mix(h2(i+vec2(0.,1.)),h2(i+vec2(1.,1.)),f.x),f.y);}
float box(vec2 p,vec2 b,float s){vec2 d=abs(p)-b;return 1.-smoothstep(0.,s,length(max(d,0.))+min(max(d.x,d.y),0.));}
vec4 tex(float ang,float y){float u1=fract(ang),u2=fract(ang+.5)-.5;
#ifdef DERIV
float u=fwidth(u1)<=fwidth(u2)+1e-5?u1:u2;
#else
float u=u1;
#endif
return texture2D(T,vec2(u,clamp(y,.004,.996)));}
// Borde de los párpados: arcos de comisura a comisura
float arch(float x,float w,float e){return pow(max(1.-x*x/(w*w),0.),e);}
float lowLid(float x,float p){return -.10-(.60-.10*p)*arch(x-.05,1.42,.72);}
float topLid(float x,float p){return -.10+(.78+.55*p)*arch(x+.10,1.42,.60);}
// Pestañas: nacen en el borde, se curvan hacia fuera y se juntan en mechones. y: distancia al borde
float lashes(float x,float y,float N,float len,float seed,float th,float tf){float m=0.;
for(int k=0;k<2;k++){float s=seed+float(k)*19.;float NN=N*(1.+.31*float(k));
  float u=(x-(x+.08)*y*(.75+1.1*y))*NN+float(k)*.37;float c=floor(u);
  for(int i=-2;i<3;i++){float id=c+float(i);float r=h1(id+s),r2=h1(id*1.7+s),r3=h1(id*2.3+s);
    float L=len*(.50+.75*r2);float t=clamp(y/L,0.,1.);
    float tuft=(floor(id/3.)*3.+1.-id)*tf*t;                  // las puntas vecinas se buscan
    float d=abs(u-id-.5-(r-.5)*.8-tuft-(r3-.5)*(.5+2.*tf)*t*t)/NN;
    m=max(m,(1.-smoothstep(0.,.0035+px,d-th*(1.-t*.94)))*step(0.,y)*step(y,L)*(.92-.40*t));}}
return m;}
void main(){
vec2 q=v*${SPAN.toFixed(2)};float rr=length(q);
float disc=1.-smoothstep(1.-px*1.6,1.+px*.3,rr);
mat3 R=rot(gaze);
// Al entrar, el campo se cierra sobre la pupila
vec2 pc=(R*vec3(.012,.008,ZI)).xy;
vec2 s=mix(q,pc+q*.05,dive);
vec3 oe=vec3(s,3.)*R,de=vec3(0.,0.,-1.)*R;
vec3 Ld=normalize(vec3(lite*1.1,1.05));vec3 Le=Ld*R;
float k=.55;

// ---------- Esclera ----------
float b=dot(oe,de),c=dot(oe,oe)-RG*RG;
vec3 Pg=oe+de*(-b-sqrt(max(b*b-c,0.)));vec3 Ng=Pg/RG;float rl=length(Pg.xy);
vec2 vv2=texture2D(V,Pg.xy/RG*.5+.5).rg;
float wrap=clamp(dot(Ng,Le)*.62+.38,0.,1.);
vec3 scl=mix(vec3(.93,.915,.89),vec3(.86,.75,.70),smoothstep(.74,1.26,rl));
scl*=.94+.08*ns(Pg.xy*7.);
scl=mix(scl,vec3(.74,.33,.28),vv2.r*.55*smoothstep(LI-.01,LI+.22,rl));
scl=mix(scl,vec3(.66,.55,.62),vv2.g*.28);
scl*=(.46+.70*wrap);
float ds=Pg.x; // el haz también cruza la esclera
vec3 Pgw=R*Pg;float pls=Pgw.x+k*(Pgw.z-ZI)-beamX;
scl+=vec3(.55,.53,.48)*smoothstep(.05,.012,abs(pls))*beam;

// ---------- Córnea ----------
vec3 oc=oe-vec3(0.,0.,CC);b=dot(oc,de);c=dot(oc,oc)-RC*RC;float hh=max(b*b-c,0.);
vec3 Pc=oe+de*(-b-sqrt(hh));
float rd=length(s-rip);float wv=sin(rd*36.-ripT*15.)*exp(-ripT*2.6)*exp(-pow((rd-ripT*.75)*3.6,2.))*step(0.,ripT);
vec3 Nc=normalize((Pc-vec3(0.,0.,CC))/RC+vec3((s-rip)*wv*.55,0.)*R);
vec3 d=refract(de,Nc,1./1.336);
// Iris: cono muy abierto, un poco adelantado en el borde de la pupila
float t=(ZI-Pc.z)/min(d.z,-.2);vec3 Q=Pc+d*t;
t=(ZI+.045*(1.-length(Q.xy)/LI)-Pc.z)/min(d.z,-.2);Q=Pc+d*t;
vec2 qp=Q.xy-vec2(.012,.008)*smoothstep(LI,.2,length(Q.xy));
float rad=length(qp);float ang=atan(qp.y,qp.x);
float pr=pupil*LI*(1.+.014*sin(2.*ang+.9)+.009*sin(3.*ang+2.)+.006*sin(7.*ang));
float y=(rad-pr)/(LI-pr);
vec4 tx=tex(ang/TAU,y);
float e1=1./900.,e2=1./230.;
float gx=tex(ang/TAU+e1,y).g-tex(ang/TAU-e1,y).g,gy=tex(ang/TAU,y+e2).g-tex(ang/TAU,y-e2).g;
vec2 er=qp/max(rad,1e-3),et=vec2(-er.y,er.x);
vec3 In=normalize(vec3(-(et*gx*.95+er*gy*.80)+er*.10,1.));
float lam=clamp(dot(In,normalize(Le+vec3(0.,0.,.15))),0.,1.);
vec2 ld=normalize(Le.xy+1e-4);float so=0.;
for(int i=1;i<4;i++){vec2 q2=qp+ld*float(i)*.0105;so+=max(tex(atan(q2.y,q2.x)/TAU,(length(q2)-pr)/(LI-pr)).g-tx.g-float(i)*.05,0.);}
float sha=1.-clamp(so*1.35,0.,.72);

vec3 base=mix(vec3(.060,.088,.080),vec3(.245,.350,.295),smoothstep(.06,.58,tx.r));
base=mix(base,vec3(.63,.66,.50),smoothstep(.48,1.,tx.r)*.70);
vec3 amb=mix(vec3(.155,.080,.032),vec3(.66,.44,.21),smoothstep(.08,.90,tx.r));
base=mix(base,amb,tx.b*.86);
base=mix(base,base*vec3(.40,.30,.24),tx.a);
float limb=smoothstep(1.03,.76,y);
base=mix(vec3(.030,.055,.058),base,.12+.88*limb);
vec3 iris=base*(.30+1.16*lam*sha);
// La córnea concentra la luz en el lado opuesto a la lámpara
float ca=pow(clamp(dot(er,-normalize(lite+1e-4)),0.,1.),2.5)*smoothstep(.12,.7,y)*limb*min(length(lite),1.);
iris+=base*ca*(.55+.9*tx.g)*.95;
// Haz de la lámpara sobre el iris: queda corrido respecto al de la córnea porque está más adentro
vec3 Qw=R*Q;float pli=Qw.x+k*(Qw.z-ZI)-beamX;
float slab=smoothstep(.060,.034,abs(pli))*beam;
float rake=pow(clamp(dot(In,normalize(vec3(k,0.,1.)*R)),0.,1.),2.);
iris+=(base*1.15+vec3(.12,.11,.09))*slab*(.25+1.1*rake)*limb;
// Reborde pigmentado y pupila
float ruff=smoothstep(.055,.0,y+.02*sin(ang*46.)*sin(ang*17.+1.));
iris=mix(iris,vec3(.075,.034,.016)*(.5+lam),ruff);
vec3 pup=vec3(.006,.008,.009);
pup+=vec3(.55,.62,.50)*smoothstep(.026,.0,abs(pli-.07+.5*dot(qp,qp)))*beam*.13; // cristalino
vec2 p4=s-pc+.22*lite*vec2(1.,1.);pup+=vec3(1.,.90,.72)*exp(-dot(p4,p4)*3200.)*.35*(1.-dive);
iris=mix(pup,iris,smoothstep(-.010,.016,y));
iris*=1.-.55*smoothstep(.93,1.06,y);

// Limbo: transición difusa, no un corte
float onC=smoothstep(LI+.030,LI-.040,rl)*step(0.,Pg.z);
vec3 col=mix(scl*mix(vec3(1.),vec3(.52,.56,.58),smoothstep(LI+.13,LI,rl)),iris,onC);

// ---------- Brillos de la película lagrimal ----------
vec3 Nw=R*normalize(mix(Ng,Nc,onC));vec3 rf=reflect(vec3(0.,0.,-1.),Nw);
vec2 wp=rf.xy/max(rf.z+1.,.05);
vec2 wc=wp-vec2(-.36,.40);
float win=box(wc,vec2(.105,.135),.035)*(1.-.8*box(wc,vec2(.005,.3),.010))*(1.-.8*box(wc,vec2(.3,.005),.010));
float spec=pow(max(dot(rf,Ld),0.),700.)*1.2+pow(max(dot(rf,Ld),0.),30.)*.05;
float gl=1.-dive;
col+=vec3(1.,.985,.95)*(win*mix(.10,.60,onC)+spec*mix(.55,1.,onC))*gl;
col+=vec3(.75,.86,.90)*pow(1.-clamp(Nw.z,0.,1.),3.5)*.22*gl*onC;
// Sección de la córnea: epitelio brillante, estroma tenue y endotelio
vec3 Pcw=R*Pc;float plc=Pcw.x+k*(Pcw.z-ZI)-beamX;
float sec=smoothstep(.013,.002,abs(plc))*.85+smoothstep(.0,.006,plc)*smoothstep(.052,.040,plc)*.17+smoothstep(.008,.001,abs(plc-.046))*.32;
col+=vec3(.80,.94,1.)*sec*beam*onC*.75;

// ---------- Párpados ----------
float gp=gaze.y;
float yl=lowLid(q.x,-gp)-dive*1.3;
float yt=mix(yl,topLid(q.x,gp)+dive*1.3,open);
float du=q.y-yt,dl=yl-q.y; // positivos: piel
float sh=mix(1.,smoothstep(-.02,.34,-du),.62)*mix(1.,smoothstep(-.03,.16,-dl),.35);
col*=mix(sh,1.,dive);
float men=exp(-pow((dl+.018)/.010,2.));                       // menisco lagrimal
col+=vec3(.95,.97,1.)*men*(.10+.26*clamp(.4-q.x,0.,1.))*open*gl;
float inU=smoothstep(-px*1.2,px*1.2,du),inL=smoothstep(-px*1.2,px*1.2,dl);
float skn=ns(q*vec2(26.,34.))*.5+ns(q*vec2(70.,86.))*.5;
vec3 skin=vec3(.66,.445,.340)*(.89+.17*skn);
float cu=clamp(du/.62,0.,1.),cl=clamp(dl/.5,0.,1.);
float lit=clamp(.66+.30*dot(normalize(vec3(q.x*.5,.55-cu*1.5,.8)),Ld),0.,1.2);
float fold=exp(-pow((du-.235*mix(1.5,1.,open)-.03*sin(q.x*2.+.6))/.020,2.));
vec3 su=skin*lit*(1.-.55*fold)*(1.-.28*smoothstep(.10,.0,du));
su=mix(vec3(.62,.36,.30)*(.62+.35*lit),su,smoothstep(.012,.040,du));    // borde húmedo
vec3 slc=skin*(.52+.40*clamp(dot(normalize(vec3(q.x*.5,-.3+cl,.8)),Ld),0.,1.))*(1.-.35*exp(-pow((dl-.20)/.05,2.)));
slc=mix(vec3(.66,.40,.34)*.80,slc,smoothstep(.022,.060,dl));
col=mix(col,su,inU);col=mix(col,slc,inL*(1.-inU));
float dir=mix(-1.,1.,smoothstep(.10,.55,open));
// Solo se calculan donde puede haber pestañas: es lo más costoso de la escena
float lu=0.,ll=0.;float ud=du*sign(dir)/max(abs(dir),.25);
if(ud>0.&&ud<.37)lu=lashes(q.x,ud,16.,.29,3.,.0036,.40);
if(dl>.034&&dl<.17)ll=lashes(q.x,dl-.034,12.,.10,41.,.0018,.10)*.55;
col=mix(col,vec3(.060,.042,.036),max(lu,ll)*(1.-dive));

// ---------- Campo de la lámpara ----------
float vig=smoothstep(1.05,.62,rr);
col*=mix(.26,1.,vig)*mix(1.08,.92,dark);
col=mix(col,vec3(.004,.006,.007),smoothstep(.45,1.,dive));
col+=vec3(.55,.75,.72)*pow(clamp(1.-abs(rr-.985)*42.,0.,1.),2.)*(.10+.22*clamp(dot(normalize(q+1e-4),normalize(vec2(-.6,.8))),0.,1.))*gl;

col=max(col,0.);col=mix(col,1.-exp(-col*1.3),smoothstep(.45,1.2,max(col.r,max(col.g,col.b))));
col=clamp(col,0.,1.);col=mix(col,col*col*(3.-2.*col),.22);
col+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.98,78.23)))*43758.5)-.5)/255.*1.5;

float o=disc*fade;
float halo=exp(-max(rr-1.,0.)*11.)*smoothstep(${SPAN.toFixed(2)},1.02,rr);
vec2 sq=q-vec2(.02,-.07);float shd=exp(-max(length(sq)-.98,0.)*13.)*smoothstep(${SPAN.toFixed(2)},1.02,length(sq));
vec4 bg=mix(vec4(0.,0.,0.,shd*.22),vec4(vec3(.10,.30,.27)*halo*.40,halo*.14),dark);
gl_FragColor=vec4(col*o,o)+bg*(1.-o)*fade;
}`;

// ---------------------------------------------------------------------------
// Hebras del iris y vasos de la esclera
// ---------------------------------------------------------------------------
/** Generador fijo: el ojo es siempre el mismo. */
function rng(seed) { let a = seed; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Acumula tiras de triángulos: cada hebra es una cinta con grosor. sx: escala del eje x, para que el grosor sea parejo. */
function ribbons(sx) {
  let out = new Float32Array(1 << 18);
  let n = 0;
  const put = (x, y, side, b, g) => {
    if (n + 5 > out.length) { const big = new Float32Array(out.length * 2); big.set(out); out = big; }
    out[n++] = x; out[n++] = y; out[n++] = side; out[n++] = b; out[n++] = g;
  };
  return {
    add(pts, bright, pigment) {
      const last = pts.length - 1;
      for (let i = 0; i <= last; i++) {
        const [x, y, w] = pts[i];
        const p = pts[Math.max(0, i - 1)];
        const q = pts[Math.min(last, i + 1)];
        let nx = p[1] - q[1];
        let ny = (q[0] - p[0]) * sx;
        const l = Math.sqrt(nx * nx + ny * ny) || 1;
        nx = (nx / l) * w / sx;
        ny = (ny / l) * w;
        const b = typeof bright === 'function' ? bright(i / last) : bright;
        const g = typeof pigment === 'function' ? pigment(y) : pigment;
        if (i === 0) put(x + nx, y + ny, -1, b, g); // vértices repetidos: separan una cinta de la siguiente
        put(x + nx, y + ny, -1, b, g);
        put(x - nx, y - ny, 1, b, g);
        if (i === last) put(x - nx, y - ny, 1, b, g);
      }
    },
    data: () => out.subarray(0, n),
  };
}

function irisStrands(detail, thin) {
  const R = rng(20261);
  const T = Math.PI * 2;
  const rib = ribbons(4);
  // Criptas: huecos en forma de hoja que apartan las fibras a su paso
  const crypts = [];
  for (let i = 0; i < 30; i++) crypts.push({ a: (i + R() * 1.6) / 30, r: 0.36 + R() * 0.22, w: 0.003 + R() * R() * 0.013, h: 0.05 + R() * 0.075 });
  for (let i = 0; i < 46; i++) crypts.push({ a: R(), r: 0.80 + R() * 0.12, w: 0.0015 + R() * 0.003, h: 0.02 + R() * 0.03 });
  // Cada fibra solo mira las criptas de su sector: tejer debe ser instantáneo también en un teléfono
  const SECTORS = 48;
  const near = Array.from({ length: SECTORS }, () => []);
  for (const c of crypts) for (let k = -2; k <= 2; k++) near[(Math.floor(c.a * SECTORS) + k + SECTORS * 2) % SECTORS].push(c);
  const collar = (a) => 0.285 + 0.030 * Math.sin(T * a * 5 + 1) + 0.018 * Math.sin(T * a * 13 + 2.2) + 0.012 * Math.sin(T * a * 29);
  const bend = (a0, r, ph, own) => {
    let a = a0 + 0.0050 * Math.sin(T * a0 * 3 + r * 5) + 0.0032 * Math.sin(T * a0 * 11 + r * 9 + 1.7) + own * Math.sin(r * 13 + ph);
    for (const c of near[((Math.floor(a * SECTORS) % SECTORS) + SECTORS) % SECTORS]) {
      let d = a - c.a;
      d -= Math.round(d);
      const u = (r - c.r) / c.h;
      if (Math.abs(d) > c.w * 4 || Math.abs(u) > 2) continue;
      a += (d < 0 ? -1 : 1) * c.w * Math.exp(-u * u) * Math.exp(-Math.abs(d) / (c.w * 1.3));
    }
    return a;
  };
  const strand = (a0, r0, r1, w, bright, pig, own = 0.0012) => {
    const n = Math.max(6, Math.round((r1 - r0) * 26));
    const ph = R() * T;
    const pts = [];
    for (let i = 0; i <= n; i++) { const t = i / n; const r = r0 + (r1 - r0) * t; pts.push([bend(a0, r, ph, own), r, w * thin * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.08)))]); }
    rib.add(pts, bright, pig);
  };
  const amber = (y) => clamp(0.98 - (y - 0.16) * 1.95 + (R() - 0.5) * 0.14, 0, 1);
  const N = (n) => Math.round(n * detail);
  // De lo profundo a lo superficial
  for (let i = 0; i < N(1100); i++) strand(R(), 0.02 + R() * 0.2, 0.9 + R() * 0.1, 0.0028 + R() * 0.0034, 0.16 + R() * 0.24, amber);
  for (let i = 0; i < N(620); i++) { const a = R(); const r0 = R() * 0.03; strand(a, r0, collar(a) + (R() - 0.5) * 0.05, 0.0026 + R() * 0.0034, 0.26 + R() * 0.42, (y) => clamp(1.05 - y * 0.5, 0, 1), 0.0006); }
  for (let i = 0; i < N(1250); i++) { const a = R(); const b = 0.28 + R() * 0.40; strand(a, collar(a) - 0.02 + R() * 0.12, 0.80 + R() * 0.2, 0.0028 + R() * 0.0044, (t) => b * (1.05 - 0.30 * t), amber); }
  for (let i = 0; i < N(260); i++) { const a = R(); const b = 0.55 + R() * 0.36; strand(a, collar(a) - 0.01, 0.62 + R() * 0.34, 0.0034 + R() * 0.0046, (t) => b * (1 - 0.40 * t), amber, 0.0018); }
  // Collarete: cordón irregular donde se unen las dos zonas
  for (let i = 0; i < N(170); i++) {
    const a = R();
    const len = 0.010 + R() * 0.022;
    const up = (R() - 0.35) * 0.045;
    const pts = [];
    for (let k = 0; k <= 8; k++) { const t = k / 8; const x = a + len * t; pts.push([x, collar(x) + up * Math.sin(Math.PI * t) + 0.006 * Math.sin(x * 900), (0.0020 + 0.0026 * Math.sin(Math.PI * t))]); }
    rib.add(pts, 0.34 + R() * 0.28, 0.80);
  }
  return rib.data();
}

/** Vasos conjuntivales: finos y escasos, como en un ojo sano, y más hacia las comisuras. */
function scleraVessels() {
  const R = rng(77);
  const rib = ribbons(1);
  const grow = (x, y, dir, w, len, deep, level) => {
    const pts = [];
    let d = dir;
    for (let i = 0; i < len; i++) {
      pts.push([x * 0.5 + 0.5, y * 0.5 + 0.5, w * (1 - 0.65 * (i / len))]);
      d += (R() - 0.5) * 0.55;
      d += Math.sin(dir - d) * 0.18;
      x += Math.cos(d) * 0.013;
      y += Math.sin(d) * 0.013;
      if (Math.hypot(x, y) < 0.56) break;
      if (level < 2 && R() < 0.075) grow(x, y, d + (R() < 0.5 ? -1 : 1) * (0.35 + R() * 0.5), w * 0.62, Math.round(len * 0.55), deep, level + 1);
    }
    if (pts.length > 2) rib.add(pts, deep ? 0 : 0.30 + R() * 0.45, deep ? 1 : 0);
  };
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 0 : Math.PI;
    const a = i < 20 ? side + (R() - 0.5) * 1.5 : R() * Math.PI * 2;
    grow(Math.cos(a) * 1.0, Math.sin(a) * 1.0, a + Math.PI + (R() - 0.5) * 0.7, 0.0019 + R() * 0.0016, 34, i % 9 === 0, 0);
  }
  return rib.data();
}

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

function program(gl, frag, vert = VERT) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, 'a');
  gl.bindAttribLocation(p, 1, 'b');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'program');
  return p;
}

/** Tope de giro. Comprime con suavidad en vez de cortar: por lejos que esté lo que mira, el iris no llega al borde. */
function limitGaze({ x, y }) {
  const m = Math.hypot(x, y);
  if (m < 1e-6) return { x, y };
  const k = (GAZE_MAX * Math.tanh(m / GAZE_MAX)) / m;
  return { x: x * k, y: y * k };
}

/** Muelle amortiguado: se detiene con naturalidad y se puede interrumpir en cualquier momento. */
const spring = (x, stiffness, damping) => ({ x, v: 0, to: x, k: stiffness, c: damping });
function step(s, dt) { s.v += (s.k * (s.to - s.x) - s.c * s.v) * dt; s.x += s.v * dt; return s.x; }

/** Dibuja el ojo dentro de `host`. Devuelve { pausar, quitar }, o null si aquí no se puede: entonces se queda la foto. */
export function montar(host, { oscuro = false, pausado = false, alCaer = () => {} } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'ojo-lienzo';
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: !window.OJO_PRUEBA });
  if (!gl) return null;
  const precision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
  if (!precision || precision.precision < 23 || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 2048) return null;
  let scale = Math.min(window.devicePixelRatio || 1, 1.5);

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  const useQuad = () => { gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.disableVertexAttribArray(1); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); };
  useQuad();

  // Texturas: se tejen una vez, al tamaño que pide la pantalla
  const hair = program(gl, FRAG_HAIR, VERT_HAIR);
  const offLoc = gl.getUniformLocation(hair, 'off');
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  function weave(unit, w, h, strands, offsets, base) {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, offsets.length > 1 ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (base) { const p = program(gl, base); gl.useProgram(p); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.deleteProgram(p); }
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, strands, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 20, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 20, 8);
    gl.useProgram(hair);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    for (const o of offsets) { gl.uniform1f(offLoc, o); gl.drawArrays(gl.TRIANGLE_STRIP, 0, strands.length / 5); }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    gl.deleteBuffer(buf);
    useQuad();
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  }
  const small = host.clientWidth * scale < 520;
  weave(0, 2048, small ? 256 : 512, irisStrands(small ? 0.75 : 1.25, small ? 1 : 0.78), [-1, 0, 1], FRAG_BASE);
  weave(1, small ? 512 : 1024, small ? 512 : 1024, scleraVessels(), [0], null);
  gl.deleteProgram(hair);

  const deriv = gl.getExtension('OES_standard_derivatives');
  const pe = program(gl, (deriv ? '#extension GL_OES_standard_derivatives : enable\n#define DERIV\n' : '') + FRAG_EYE);
  gl.useProgram(pe);
  const U = {};
  for (const n of ['T', 'V', 'gaze', 'lite', 'rip', 'pupil', 'beam', 'beamX', 'open', 'dive', 'ripT', 'dark', 'px', 'fade']) U[n] = gl.getUniformLocation(pe, n);
  gl.uniform1i(U.T, 0);
  gl.uniform1i(U.V, 1);

  const st = {
    gaze: { x: 0, y: 0, to: { x: 0, y: 0 }, jump: null, lastJump: 0 },
    lx: spring(-0.5, 40, 11), ly: spring(0.6, 40, 11),
    beamX: spring(-0.9, 46, 12), beam: spring(0, 26, 10),
    pupil: spring(0.60, 34, 8.5), // empieza dilatada: al abrirse los párpados se contrae con un leve rebote
    lid: 0, blink: -1, nextBlink: 0,
    intro: 0, ripT: -1, rip: [0, 0],
    mouse: null, mouseAt: -1e9, tilt: null, reflex: 0,
    rest: { at: 0, x: 0, y: 0 },
  };
  const dark = oscuro ? 1 : 0;
  let raf = 0;
  let last = 0;
  let t0 = 0;
  let slow = 0;
  let frames = 0;
  let touchedAt = performance.now();
  let visible = true;
  let dead = false;
  let paused = pausado;
  const off = [];
  const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); off.push(() => t.removeEventListener(ev, fn, o)); };

  function center() {
    const r = host.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 };
  }

  function resize() {
    const css = host.clientWidth * SPAN;
    const w = clamp(Math.round(css * scale), 64, 960); // más resolución ya no se nota y sí se paga
    if (canvas.width !== w) { canvas.width = w; canvas.height = w; }
  }

  /** Hacia dónde mirar, dónde está la luz y cuánta pupila. */
  function aim(now) {
    const c = center();
    const mouseFresh = st.mouse && now - st.mouseAt < 3500;
    let g = { x: 0, y: 0 };
    // Mira un punto de la pantalla como si el ojo estuviera detrás de ella, a dos radios y medio.
    const look = (x, y) => ({ x: Math.atan((x - c.x) / (c.r * 2.5)), y: Math.atan((c.y - y) / (c.r * 2.5)) });
    if (now > st.rest.at) {
      // En reposo la mirada cambia de punto cada pocos segundos; casi siempre cerca, a veces más lejos.
      const wide = Math.random() < 0.35;
      st.rest = { at: now + 900 + Math.random() * 2600, x: (Math.random() - 0.5) * (wide ? 0.42 : 0.10), y: (Math.random() - 0.5) * (wide ? 0.20 : 0.05) };
    }
    if (mouseFresh) g = look(st.mouse.x, st.mouse.y);
    else if (st.tilt) g = { x: st.tilt.x * 0.3 + st.rest.x * 0.3, y: st.tilt.y * 0.22 + st.rest.y * 0.3 };
    else g = { x: st.rest.x, y: st.rest.y };
    st.gaze.to = limitGaze(g);

    // La lámpara: con ratón, en el cursor; sin él, un barrido lento de lado a lado.
    if (mouseFresh) {
      const nx = (st.mouse.x - c.x) / c.r;
      const ny = -(st.mouse.y - c.y) / c.r;
      st.lx.to = clamp(nx, -1.3, 1.3);
      st.ly.to = clamp(ny, -1.3, 1.3);
      st.beamX.to = clamp(nx, -1.25, 1.25);
      st.beam.to = clamp(1.7 - Math.hypot(nx, ny) * 0.62, 0.12, 1);
    } else {
      const s = (now - t0) / 1000;
      const sweep = Math.sin(s * 0.55 - 1.2);
      st.beamX.to = sweep * 0.86 + (st.tilt ? st.tilt.x * 0.4 : 0);
      st.beam.to = 0.85 * smooth(1.6 - Math.abs(sweep) * 1.5);
      st.lx.to = -0.5 + (st.tilt ? st.tilt.x : 0.25 * Math.sin(s * 0.3));
      st.ly.to = 0.65 + (st.tilt ? st.tilt.y * 0.6 : 0.12 * Math.cos(s * 0.37));
    }
    const near = mouseFresh ? clamp(1 - Math.hypot(st.beamX.to, st.ly.to) / 1.1, 0, 1) : 0;
    st.reflex *= 0.985;
    const hippus = Math.sin(now * 0.0021) * 0.007 + Math.sin(now * 0.0037 + 2) * 0.005;
    st.pupil.to = (dark ? 0.46 : 0.33) - near * 0.08 - st.reflex * 0.12 + hippus;
  }

  /** Mueve el ojo como se mueve uno: un salto rápido si el punto está lejos, seguimiento suave si está cerca. */
  function moveEye(dt, now) {
    const e = st.gaze;
    const err = Math.hypot(e.to.x - e.x, e.to.y - e.y);
    if (e.jump) {
      const p = Math.min(1, (now - e.jump.at) / e.jump.ms);
      const k = p * p * p * (10 + p * (6 * p - 15)); // arranque y frenada sin tirones
      e.x = e.jump.x + (e.jump.tx - e.jump.x) * k;
      e.y = e.jump.y + (e.jump.ty - e.jump.y) * k;
      if (p >= 1) { e.jump = null; e.lastJump = now; }
    } else if (err > 0.075 && now - e.lastJump > 160) {
      // Cuanto más lejos, más dura. Se queda un poco corto, como en la realidad, y corrige siguiendo.
      e.jump = { at: now, ms: 75 + err * 330, x: e.x, y: e.y, tx: e.x + (e.to.x - e.x) * 0.95, ty: e.y + (e.to.y - e.y) * 0.95 };
      if (err > 0.26 && st.blink < 0 && Math.random() < 0.35) st.blink = now; // los saltos largos suelen llevar parpadeo
    } else {
      const k = 1 - Math.exp(-dt / 0.085);
      e.x += (e.to.x - e.x) * k;
      e.y += (e.to.y - e.y) * k;
    }
  }
  /** Mirada que se pinta: con el temblor de fijación, siempre dentro del tope. */
  function shownGaze(now) {
    const x = st.gaze.x + Math.sin(now * 0.0013) * 0.0022 + Math.sin(now * 0.0047) * 0.0011;
    const y = st.gaze.y + Math.sin(now * 0.0017 + 1) * 0.0018;
    const m = Math.hypot(x, y);
    const k = m > GAZE_MAX ? GAZE_MAX / m : 1;
    return { x: x * k, y: y * k };
  }
  /** Apertura de los párpados: 1 abiertos. Cierran más rápido de lo que abren. */
  function lids(dt, now) {
    if (!st.nextBlink) st.nextBlink = now + 2600;
    if (now > st.nextBlink && st.blink < 0) { st.blink = now; st.nextBlink = now + 2800 + Math.random() * 4200; }
    st.lid = Math.min(1, st.lid + dt / 0.85);
    let open = smooth(st.lid);
    if (st.blink >= 0) {
      const t = now - st.blink;
      const shut = t < 75 ? smooth(t / 75) : t < 105 ? 1 : 1 - smooth((t - 105) / 190);
      if (t > 295) st.blink = -1;
      open *= 1 - shut;
    }
    return open;
  }

  function draw(open, g) {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(U.gaze, g.x, g.y);
    gl.uniform2f(U.lite, st.lx.x, st.ly.x);
    gl.uniform2f(U.rip, st.rip[0], st.rip[1]);
    gl.uniform1f(U.pupil, clamp(st.pupil.x, 0.18, 0.66));
    gl.uniform1f(U.beam, clamp(st.beam.x, 0, 1.1) * open);
    gl.uniform1f(U.beamX, st.beamX.x);
    gl.uniform1f(U.open, open);
    gl.uniform1f(U.dive, 0);
    gl.uniform1f(U.ripT, st.ripT);
    gl.uniform1f(U.dark, dark);
    gl.uniform1f(U.fade, smooth(st.intro * 4));
    gl.uniform1f(U.px, (2 * SPAN) / canvas.width);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function advance(ms, now) {
    const secs = Math.min(ms, 100) / 1000;
    st.intro = Math.min(1, st.intro + secs / 1.1);
    if (st.ripT >= 0) { st.ripT += secs; if (st.ripT > 2) st.ripT = -1; }
    aim(now);
    moveEye(secs, now);
    // Pasos cortos y fijos: el muelle se comporta igual a 30 que a 120 cuadros por segundo.
    for (let left = secs; left > 0; left -= 1 / 120) for (const s of [st.lx, st.ly, st.beamX, st.beam, st.pupil]) step(s, Math.min(left, 1 / 120));
    const open = lids(secs, now);
    resize();
    draw(open, shownGaze(now));
  }

  function loop(now) {
    raf = 0;
    if (dead) return;
    if (!document.body.contains(host)) return destroy();
    const dt = last ? now - last : 16;
    // En reposo bastan 30 cuadros por segundo.
    const idle = now - st.mouseAt > 5000 && st.intro >= 1 && st.ripT < 0;
    if (idle && dt < 30) { schedule(); return; }
    last = now;
    if (now - touchedAt > REST_AFTER) return; // el último cuadro queda en pantalla; cualquier gesto lo despierta
    advance(dt, now);
    if (frames === 0) host.classList.add('vivo');
    frames += 1;
    // Si va lento de forma sostenida, menos resolución; si ni así, el dibujo plano.
    if (frames > 20 && !idle && dt < 400) {
      slow = slow * 0.95 + (dt > 26 ? 1 : 0) * 0.05;
      if (slow > 0.7) {
        slow = 0;
        frames = 1;
        if (scale > 0.55) scale *= 0.72; else return destroy(true);
      }
    }
    schedule();
  }
  function schedule() { if (!raf && !dead && !paused && visible && !document.hidden) raf = requestAnimationFrame(loop); }
  function wake() { last = 0; schedule(); }

  function destroy(fallback = false) {
    if (dead) return;
    dead = true;
    cancelAnimationFrame(raf);
    off.forEach((f) => f());
    io.disconnect();
    host.classList.remove('vivo');
    const ext = gl.getExtension('WEBGL_lose_context');
    setTimeout(() => { canvas.remove(); if (ext) ext.loseContext(); }, fallback ? 400 : 0);
    if (fallback) alCaer();
  }

  // --- Entradas ---
  const touched = () => { const asleep = !raf; touchedAt = performance.now(); if (asleep) wake(); };
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'focusin']) on(document, ev, touched, { passive: true });
  on(document, 'pointermove', (e) => { if (e.pointerType !== 'touch') { st.mouse = { x: e.clientX, y: e.clientY }; st.mouseAt = performance.now(); } }, { passive: true });
  on(document, 'pointerdown', (e) => {
    const c = center();
    const x = (e.clientX - c.x) / c.r;
    const y = -(e.clientY - c.y) / c.r;
    if (e.pointerType === 'touch') { st.mouse = { x: e.clientX, y: e.clientY }; st.mouseAt = performance.now() - 1500; }
    if (Math.hypot(x, y) > 1 || e.target.closest('a, button, .ventana, .telefono')) return;
    st.rip = [x, y]; // toca la película lagrimal: onda y reflejo de la pupila
    st.ripT = 0;
    st.reflex = 1;
  }, { passive: true });
  on(document, 'visibilitychange', wake);
  on(window, 'deviceorientation', (e) => {
    if (e.beta === null || e.gamma === null) return;
    if (!st.tilt) st.tilt = { x: 0, y: 0, b: e.beta, g: e.gamma };
    const t = st.tilt;
    t.b += (e.beta - t.b) * 0.01; // la postura habitual de la mano pasa a ser el centro
    t.g += (e.gamma - t.g) * 0.01;
    t.x = clamp((e.gamma - t.g) / 22, -1, 1);
    t.y = clamp(-(e.beta - t.b) / 22, -1, 1);
  });
  on(canvas, 'webglcontextlost', (e) => { e.preventDefault(); destroy(true); });
  const io = new IntersectionObserver((es) => { visible = es[es.length - 1].isIntersecting; if (visible) wake(); });
  io.observe(host);
  t0 = performance.now();
  host.appendChild(canvas);
  resize();
  schedule();
  return { pausar(v) { paused = v; if (!v) wake(); }, quitar: () => destroy() };
}
