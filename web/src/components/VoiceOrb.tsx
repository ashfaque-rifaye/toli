import { useEffect, useRef } from "react";
import * as THREE from "three";

export type OrbState = "idle" | "listening" | "thinking" | "speaking";

type Props = {
  state?: OrbState;
  /** Live 0..1 audio level (mic while listening). Read every frame. */
  level?: React.RefObject<number>;
  className?: string;
  detail?: number;
};

/* Ashima 3D simplex noise (MIT) */
const NOISE = `
vec4 permute(vec4 x){return mod(((x*34.0)+1.0)*x,289.0);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+2.0*C.xxx; vec3 x3=x0-1.0+3.0*C.xxx;
  i=mod(i,289.0);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=1.0/7.0; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

const VERT = `
uniform float uTime; uniform float uAmp; uniform float uSpeed;
varying vec3 vN; varying vec3 vV; varying float vD;
${NOISE}
void main(){
  float t = uTime * uSpeed;
  float d = snoise(normal * 1.15 + vec3(t * 0.5)) * 0.7 + snoise(normal * 2.3 - vec3(t * 0.8)) * 0.15;
  vD = d;
  vec3 pos = position + normal * d * uAmp;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = `
uniform float uTime; uniform float uGlow;
varying vec3 vN; varying vec3 vV; varying float vD;
vec3 pal(float t){ // amber -> violet -> cyan -> amber
  vec3 a=vec3(1.0,0.85,0.63), b=vec3(0.76,0.42,1.0), c=vec3(0.30,0.92,1.0);
  t=fract(t); return t<0.33?mix(a,b,t*3.0):t<0.66?mix(b,c,(t-0.33)*3.0):mix(c,a,(t-0.66)*3.0);
}
void main(){
  float fres = pow(1.0 - max(dot(vN, vV), 0.0), 2.2);
  float band = vN.y * 0.35 + vN.x * 0.25 + vD * 0.5 + uTime * 0.05;
  vec3 iri = pal(band);
  vec3 inner = pal(band + 0.33 + vD * 0.6);
  vec3 core = mix(vec3(0.16,0.12,0.30), inner * 0.95, 0.55 + vD * 0.45);
  core += vec3(1.0, 0.93, 0.85) * pow(max(vN.z, 0.0), 6.0) * 0.35; // soft inner light
  vec3 col = mix(core, iri * 1.15, fres) + iri * fres * uGlow;
  float spec = pow(max(dot(reflect(-vV, vN), normalize(vec3(-0.4,0.7,0.6))), 0.0), 24.0);
  col += vec3(1.0) * spec * 0.6;
  gl_FragColor = vec4(col, 0.82 + fres * 0.18);
}`;

const TARGET: Record<OrbState, { amp: number; speed: number; glow: number }> = {
  idle: { amp: 0.06, speed: 0.35, glow: 0.6 },
  listening: { amp: 0.1, speed: 0.6, glow: 0.9 },
  thinking: { amp: 0.08, speed: 1.6, glow: 1.0 },
  speaking: { amp: 0.13, speed: 0.9, glow: 1.2 },
};

export default function VoiceOrb({ state = "idle", level, className = "orb-canvas", detail = 48 }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const stateRef = useRef<OrbState>(state);
  stateRef.current = state;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    } catch {
      el.classList.add("orb-fallback");
      return;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    el.appendChild(renderer.domElement);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 10);
    camera.position.z = 4.2;
    const uniforms = { uTime: { value: 0 }, uAmp: { value: 0.1 }, uSpeed: { value: 0.35 }, uGlow: { value: 0.6 } };
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true });
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, detail), mat);
    scene.add(mesh);
    // soft halo
    const halo = new THREE.Mesh(
      new THREE.PlaneGeometry(3.6, 3.6),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uGlow: uniforms.uGlow },
        vertexShader: "varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} ",
        fragmentShader:
          "uniform float uGlow; varying vec2 vU; void main(){ float d=distance(vU,vec2(.5)); float a=smoothstep(.5,.18,d)*.22*uGlow; gl_FragColor=vec4(vec3(1.0,.82,.6)*a,a);} ",
      }),
    );
    halo.position.z = -0.6;
    scene.add(halo);

    const resize = () => {
      const w = el.clientWidth || 100;
      const h = el.clientHeight || 100;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let raf = 0;
    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(el);
    const clock = new THREE.Clock();
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (!visible || document.hidden) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = TARGET[stateRef.current];
      const lv = level?.current ?? 0;
      const speakPulse = stateRef.current === "speaking" ? (Math.sin(clock.elapsedTime * 9) * 0.5 + 0.5) * 0.5 : 0;
      const amp = t.amp + lv * 0.3 + speakPulse * 0.08;
      uniforms.uAmp.value += (amp - uniforms.uAmp.value) * Math.min(1, dt * 8);
      uniforms.uSpeed.value += (t.speed - uniforms.uSpeed.value) * Math.min(1, dt * 3);
      uniforms.uGlow.value += (t.glow + lv * 0.8 - uniforms.uGlow.value) * Math.min(1, dt * 5);
      uniforms.uTime.value += reduce ? 0 : dt;
      mesh.rotation.y += dt * (0.15 + uniforms.uSpeed.value * 0.2);
      mesh.rotation.x = Math.sin(clock.elapsedTime * 0.3) * 0.2;
      const s = 1 + lv * 0.12 + speakPulse * 0.05;
      mesh.scale.setScalar(s);
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      mesh.geometry.dispose();
      mat.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [detail, level]);

  return <div ref={host} className={className} aria-hidden />;
}
