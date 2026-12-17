'use client'

import { useEffect, useRef, useState } from 'react'
import { logos, type LogoId } from '@/lib/logos'
import { routes } from '@/lib/site'

// The hero's 3D scene. A chrome OpenSync mark stands at the centre of an
// orbital plane. The three agents orbit it on the inner ring; your projects
// drift on the outer rings and stream tasks inward. Each loop the first
// choice hits its usage limit and the work falls back to the next agent,
// which is what the product does on every run. Visitors can hover an agent
// to see its routes, and click it to use up its quota themselves.

const LOOP = 14 // seconds of the self-running demo
const SCRIPT_LIMIT_AT = 5.6 // when, in each loop, Claude Code runs out
const USER_QUOTA = 12 // how long a quota stays used up after a click
const USER_PAUSE = 24 // how long a click pauses the self-running demo
const FALLBACK_DELAY = 1.2 // the beat between a limit and the next backend
const DONE_AFTER = 4.6 // when the fallback run reports STATUS: DONE
const ORDER: LogoId[] = ['claude', 'codex', 'opencode'] // the demo's route

const C = {
  bg: 0x0b0c0e,
  ink: 0xf3f0ea,
  dim: 0x8d9299,
  accent: 0x8fe3b6,
  amber: 0xffa733,
}

const AGENTS = [
  { id: 'claude', name: 'Claude Code', plan: 'Claude subscription', angle: 1.05, count: 260 },
  { id: 'codex', name: 'Codex', plan: 'ChatGPT subscription', angle: -0.3, count: 240 },
  { id: 'opencode', name: 'opencode', plan: 'Any provider', angle: 2.7, count: 190 },
] as const satisfies readonly { id: LogoId; name: string; plan: string; angle: number; count: number }[]

const AGENT_RING = 3.5
const RINGS = [AGENT_RING, 5.6, 7.7, 10]
const AGENT_SWAY = 0.32 // radians either side of each agent's place
const REPO_COUNT = 11

type Status = { live: LogoId | null; exhausted: LogoId[] }
type Api = { toggle: (id: LogoId) => void; hover: (id: LogoId | null) => void }

const nameOf = (id: LogoId) => AGENTS.find(a => a.id === id)!.name

// Where an agent sits in each built-in route: first choice or fallback.
function rolesOf(id: LogoId) {
  return routes.flatMap(route => {
    const index = route.steps.findIndex(step => step.split(':')[0] === id)
    return index < 0 ? [] : [{ kind: route.kind, role: index === 0 ? 'first choice' : 'fallback', model: route.steps[index].split(':')[1] }]
  })
}

// Gaussian sample, for soft clumps of dots.
function gauss() {
  let u = 0
  let v = 0
  while (u === 0) u = Math.random()
  while (v === 0) v = Math.random()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

const pointVertex = /* glsl */ `
  uniform float uTime;
  uniform float uScale;
  attribute float aSize;
  attribute float aSeed;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uScale / -mv.z;
    vAlpha = 0.5 + 0.5 * sin(uTime * (0.5 + aSeed) + aSeed * 37.0);
  }
`
const pointFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.3, d);
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a * mix(0.45, 1.0, vAlpha) * uOpacity);
  }
`

export default function HeroNetwork() {
  const host = useRef<HTMLDivElement>(null)
  const labels = useRef<Record<string, HTMLButtonElement | null>>({})
  const api = useRef<Api | null>(null)
  const [status, setStatus] = useState<Status>({ live: 'claude', exhausted: [] })
  const [notice, setNotice] = useState('')
  const statusRef = useRef(setStatus)
  const noticeRef = useRef(setNotice)

  useEffect(() => {
    const el = host.current
    if (!el) return
    let disposed = false
    let cleanup = () => {}

    void (async () => {
      const THREE = await import('three')
      const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js')
      const { EffectComposer } = await import('three/addons/postprocessing/EffectComposer.js')
      const { RenderPass } = await import('three/addons/postprocessing/RenderPass.js')
      const { UnrealBloomPass } = await import('three/addons/postprocessing/UnrealBloomPass.js')
      const { OutputPass } = await import('three/addons/postprocessing/OutputPass.js')
      if (disposed) return

      type V3 = InstanceType<typeof THREE.Vector3>

      let renderer: InstanceType<typeof THREE.WebGLRenderer>
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
      } catch {
        el.dataset.fallback = 'true' // CSS shows a static glow instead.
        return
      }
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const pixelRatio = Math.min(window.devicePixelRatio, 1.75)
      renderer.setPixelRatio(pixelRatio)
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 0.95
      renderer.domElement.setAttribute('aria-hidden', 'true')
      el.prepend(renderer.domElement)

      const scene = new THREE.Scene()
      scene.background = new THREE.Color(C.bg)
      scene.fog = new THREE.Fog(C.bg, 14, 30)
      const pmrem = new THREE.PMREMGenerator(renderer)
      const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.03).texture
      scene.environment = envTexture
      scene.environmentIntensity = 0.32

      const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100)
      const target = new THREE.Vector3(0, 0.55, 0)

      const disposables: { dispose(): void }[] = [envTexture, pmrem]
      const track = <T extends { dispose(): void }>(item: T) => { disposables.push(item); return item }

      // Shared textures: a soft dot, and one round badge per agent.
      const dot = (() => {
        const c = document.createElement('canvas')
        c.width = c.height = 64
        const g = c.getContext('2d')!
        const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
        grad.addColorStop(0, 'rgba(255,255,255,1)')
        grad.addColorStop(0.3, 'rgba(255,255,255,0.6)')
        grad.addColorStop(1, 'rgba(255,255,255,0)')
        g.fillStyle = grad
        g.fillRect(0, 0, 64, 64)
        return track(new THREE.CanvasTexture(c))
      })()
      const badge = (id: LogoId) => {
        const size = 256
        const c = document.createElement('canvas')
        c.width = c.height = size
        const g = c.getContext('2d')!
        const grad = g.createLinearGradient(0, 0, 0, size)
        grad.addColorStop(0, '#1d2024')
        grad.addColorStop(1, '#0e1012')
        g.beginPath()
        g.arc(size / 2, size / 2, size / 2 - 8, 0, Math.PI * 2)
        g.fillStyle = grad
        g.fill()
        g.lineWidth = 5
        g.strokeStyle = 'rgba(243, 240, 234, 0.22)'
        g.stroke()
        const mark = 120
        g.save()
        g.translate((size - mark) / 2, (size - mark) / 2)
        g.scale(mark / 24, mark / 24)
        g.fillStyle = logos[id].color
        g.fill(new Path2D(logos[id].d), id === 'claude' ? 'nonzero' : 'evenodd')
        g.restore()
        const texture = new THREE.CanvasTexture(c)
        texture.colorSpace = THREE.SRGBColorSpace
        texture.anisotropy = 8
        return track(texture)
      }

      // Points share one shader; each cloud has its own colour and opacity.
      const pointScale = { value: 1 }
      const time = { value: 0 }
      const cloud = (positions: Float32Array, sizes: Float32Array, color: number, opacity: number) => {
        const geometry = track(new THREE.BufferGeometry())
        const seeds = new Float32Array(sizes.length).map(() => Math.random())
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
        geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
        geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
        const material = track(new THREE.ShaderMaterial({
          uniforms: { uTime: time, uScale: pointScale, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity } },
          vertexShader: pointVertex,
          fragmentShader: pointFragment,
          transparent: true,
          depthWrite: false,
        }))
        return new THREE.Points(geometry, material)
      }
      const clump = (count: number, spread: number, flat: number, minSize: number, maxSize: number) => {
        const positions = new Float32Array(count * 3)
        const sizes = new Float32Array(count)
        for (let i = 0; i < count; i++) {
          positions[i * 3] = gauss() * spread
          positions[i * 3 + 1] = gauss() * spread * flat
          positions[i * 3 + 2] = gauss() * spread
          // Many fine dots, a few larger ones, like a real distribution.
          sizes[i] = minSize + Math.pow(Math.random(), 3) * (maxSize - minSize)
        }
        return { positions, sizes }
      }

      // The orbital plane: faint rings and scattered dust.
      const system = new THREE.Group()
      scene.add(system)
      RINGS.forEach((radius, i) => {
        const points = new THREE.EllipseCurve(0, 0, radius, radius, 0, Math.PI * 2).getPoints(256)
        const ring = new THREE.LineLoop(
          track(new THREE.BufferGeometry().setFromPoints(points.map(p => new THREE.Vector3(p.x, 0, p.y)))),
          track(new THREE.LineBasicMaterial({ color: C.ink, transparent: true, opacity: [0.13, 0.09, 0.06, 0.04][i] })),
        )
        system.add(ring)
      })
      {
        const count = 900
        const positions = new Float32Array(count * 3)
        const sizes = new Float32Array(count)
        for (let i = 0; i < count; i++) {
          const r = 2 + Math.pow(Math.random(), 0.7) * 11
          const a = Math.random() * Math.PI * 2
          positions.set([Math.cos(a) * r, gauss() * 0.12, Math.sin(a) * r], i * 3)
          sizes[i] = 0.025 + Math.random() * 0.035
        }
        system.add(cloud(positions, sizes, C.dim, 0.55))
      }

      // The centre: a chrome OpenSync mark. A lit kernel in a ring, with three
      // routes bending out to three nodes, as in the logo.
      const mark = new THREE.Group()
      mark.position.set(0, 1.15, 0)
      mark.scale.setScalar(0.62)
      scene.add(mark)
      const chrome = track(new THREE.MeshPhysicalMaterial({
        color: 0xaab1b7, metalness: 1, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08,
      }))
      const V = (x: number, y: number) => new THREE.Vector3(x, y, 0)
      const routes = [
        new THREE.CubicBezierCurve3(V(0, 0), V(0, 1), V(0.57, 1.5), V(1.43, 1.5)),
        new THREE.CubicBezierCurve3(V(0, 0), V(1, 0), V(1.5, -0.43), V(1.5, -1.29)),
        new THREE.CubicBezierCurve3(V(0, 0), V(-0.57, -0.71), V(-1.21, -1), V(-1.86, -0.93)),
      ]
      for (const curve of routes) {
        mark.add(new THREE.Mesh(track(new THREE.TubeGeometry(curve, 96, 0.15, 24, false)), chrome))
        const node = new THREE.Mesh(track(new THREE.SphereGeometry(0.34, 48, 48)), chrome)
        node.position.copy(curve.getPoint(1))
        mark.add(node)
      }
      const ring = new THREE.Mesh(track(new THREE.TorusGeometry(0.66, 0.16, 32, 96)), chrome)
      mark.add(ring)
      const kernelMaterial = track(new THREE.MeshBasicMaterial({ color: new THREE.Color(C.accent).multiplyScalar(1.2) }))
      const kernel = new THREE.Mesh(track(new THREE.SphereGeometry(0.5, 48, 48)), kernelMaterial)
      mark.add(kernel)
      // A soft pool of light on the plane under the mark.
      const pool = new THREE.Mesh(
        track(new THREE.PlaneGeometry(5, 5)),
        track(new THREE.MeshBasicMaterial({ map: dot, color: C.accent, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false })),
      )
      pool.rotation.x = -Math.PI / 2
      pool.position.y = 0.01
      scene.add(pool)

      const keyLight = new THREE.DirectionalLight(0xffffff, 1.2)
      keyLight.position.set(4, 6, 8)
      scene.add(keyLight, new THREE.AmbientLight(0xffffff, 0.2))

      // Agents on the inner ring.
      type Agent = {
        id: LogoId
        node: InstanceType<typeof THREE.Group>
        dots: InstanceType<typeof THREE.Points>
        halo: InstanceType<typeof THREE.Sprite>
        logo: InstanceType<typeof THREE.Sprite>
        hover: number
        ring: InstanceType<typeof THREE.Mesh>
        pulse: InstanceType<typeof THREE.Mesh>
        pulseAge: number
        color: InstanceType<typeof THREE.Color>
        want: InstanceType<typeof THREE.Color>
        angle: number
        base: number
        stage: number
      }
      const agents: Agent[] = AGENTS.map(spec => {
        const node = new THREE.Group()
        const { positions, sizes } = clump(spec.count, 0.42, 0.45, 0.03, 0.1)
        const dots = cloud(positions, sizes, C.ink, 0.85)
        const halo = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: dot, color: C.ink, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false })))
        halo.scale.setScalar(1.1)
        halo.position.y = 0.32
        const logo = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: badge(spec.id), transparent: true, depthWrite: false })))
        logo.scale.setScalar(0.6)
        logo.position.y = 0.32
        logo.renderOrder = 3
        const ringMesh = new THREE.Mesh(
          track(new THREE.RingGeometry(0.33, 0.355, 96)),
          track(new THREE.MeshBasicMaterial({ color: C.ink, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })),
        )
        ringMesh.position.y = 0.32
        ringMesh.renderOrder = 4
        const pulse = new THREE.Mesh(
          track(new THREE.RingGeometry(0.34, 0.36, 96)),
          track(new THREE.MeshBasicMaterial({ color: C.amber, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })),
        )
        pulse.position.y = 0.32
        node.add(dots, halo, logo, ringMesh, pulse)
        system.add(node)
        return { id: spec.id, node, dots, halo, logo, hover: 0, ring: ringMesh, pulse, pulseAge: -1, color: new THREE.Color(C.ink), want: new THREE.Color(C.ink), angle: spec.angle, base: spec.angle, stage: 1 }
      })
      const byId = Object.fromEntries(agents.map(a => [a.id, a])) as Record<LogoId, Agent>

      // Your projects, on the outer rings.
      const repos = Array.from({ length: REPO_COUNT }, (_, i) => {
        const node = new THREE.Group()
        const radius = RINGS[1 + (i % 2)] + gauss() * 0.15
        const angle = (i / REPO_COUNT) * Math.PI * 2 + Math.random() * 0.3
        const { positions, sizes } = clump(28 + Math.floor(Math.random() * 60), 0.24, 0.4, 0.025, 0.075)
        node.add(cloud(positions, sizes, C.ink, 0.6))
        const core = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: dot, color: new THREE.Color(C.ink).multiplyScalar(1.3), transparent: true, depthWrite: false })))
        core.scale.setScalar(0.22)
        node.add(core)
        system.add(node)
        return { node, radius, angle, speed: (radius > 6.5 ? 0.012 : 0.018) * (i % 3 === 0 ? -1 : 1) }
      })

      // Live route lines from the mark to each agent, rebuilt as agents move.
      const routeLines = agents.map(() => {
        const geometry = track(new THREE.BufferGeometry())
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(48 * 3), 3))
        const material = track(new THREE.LineBasicMaterial({ color: C.ink, transparent: true, opacity: 0.08 }))
        const line = new THREE.Line(geometry, material)
        scene.add(line)
        return { line, material, color: new THREE.Color(C.ink) }
      })

      const tmpA = new THREE.Vector3()
      const tmpB = new THREE.Vector3()
      const tmpC = new THREE.Vector3()
      const bezier = (a: V3, b: V3, lift: number, t: number, out: V3) => {
        tmpC.copy(a).lerp(b, 0.5)
        tmpC.y += lift
        const u = 1 - t
        return out.set(
          u * u * a.x + 2 * u * t * tmpC.x + t * t * b.x,
          u * u * a.y + 2 * u * t * tmpC.y + t * t * b.y,
          u * u * a.z + 2 * u * t * tmpC.z + t * t * b.z,
        )
      }
      const markWorld = new THREE.Vector3()
      const agentWorld = (agent: Agent, out: V3) => agent.node.getWorldPosition(out).add(tmpB.set(0, 0.32, 0))

      // Packets: tasks in flight, each drawn as a short glowing streak.
      const STREAK = 5
      type Packet = { sprites: InstanceType<typeof THREE.Sprite>[]; live: boolean; t: number; speed: number; from: () => V3; to: () => V3; lift: number; to_: string; fading: number; color: number }
      const packets: Packet[] = Array.from({ length: 70 }, () => {
        const sprites = Array.from({ length: STREAK }, (_, k) => {
          const s = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: dot, color: C.accent, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })))
          s.scale.setScalar(0.14 * (1 - k / (STREAK + 1)))
          scene.add(s)
          return s
        })
        return { sprites, live: false, t: 0, speed: 0, from: () => markWorld, to: () => markWorld, lift: 0, to_: '', fading: -1, color: C.accent }
      })
      const launch = (from: () => V3, to: () => V3, lift: number, toId: string, color: number, speed: number, brightness: number) => {
        const p = packets.find(item => !item.live)
        if (!p) return
        Object.assign(p, { live: true, t: 0, speed, from, to, lift, to_: toId, fading: -1, color })
        for (const s of p.sprites) (s.material as InstanceType<typeof THREE.SpriteMaterial>).color.set(color).multiplyScalar(brightness)
      }

      // Post-processing: a restrained bloom so only lights and highlights glow.
      const composer = new EffectComposer(renderer)
      composer.addPass(new RenderPass(scene, camera))
      const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.45, 0.6, 0.9)
      composer.addPass(bloom)
      composer.addPass(new OutputPass())

      // Layout. On wide screens the scene sits behind the headline, shifted right.
      let width = 1
      let height = 1
      let wide = true
      const resize = () => {
        width = el.clientWidth || 1
        height = el.clientHeight || 1
        wide = width >= 1024
        renderer.setSize(width, height, false)
        composer.setSize(width, height)
        bloom.resolution.set(width / 2, height / 2)
        camera.aspect = width / height
        if (wide) camera.setViewOffset(width, height, -width * 0.17, 0, width, height)
        else camera.clearViewOffset()
        camera.updateProjectionMatrix()
        pointScale.value = (height * pixelRatio) / (2 * Math.tan((camera.fov * Math.PI) / 360))
      }
      resize()
      const resizer = new ResizeObserver(resize)
      resizer.observe(el)

      const pointer = { x: 0, y: 0, sx: 0, sy: 0 }
      const onPointer = (event: PointerEvent) => {
        pointer.x = (event.clientX / window.innerWidth - 0.5) * 2
        pointer.y = (event.clientY / window.innerHeight - 0.5) * 2
      }
      window.addEventListener('pointermove', onPointer, { passive: true })

      // The loop.
      const clock = new THREE.Clock()
      let loopTime = reduced ? SCRIPT_LIMIT_AT + 2 : 0
      let spawnIn = 0
      let spawnOut = 0
      let visible = true
      let frame = 0
      const projected = new THREE.Vector3()
      const kernelColor = new THREE.Color(C.accent)
      const ease = (rate: number, dt: number) => (reduced ? 1 : Math.min(1, dt * rate))

      // Quota state. An agent is out of quota until its reset time; the live
      // agent is the first one in the route that still has quota.
      const resetAt: Record<LogoId, number> = { claude: 0, codex: 0, opencode: 0 }
      let live: LogoId | null = null
      let holdOut = 0 // the beat before the next backend takes over
      let doneAt = 0 // when the fallback run reports done
      let userUntil = 0 // the demo waits while a visitor is playing
      let hovered: LogoId | null = null
      const out = (id: LogoId) => resetAt[id] > time.value

      const pulse = (agent: Agent, color: number) => {
        agent.pulseAge = 0
        ;(agent.pulse.material as InstanceType<typeof THREE.MeshBasicMaterial>).color.setHex(color)
      }
      const exhaust = (id: LogoId, seconds: number) => {
        resetAt[id] = time.value + seconds
        pulse(byId[id], C.amber)
        // Work in flight to the exhausted agent fades out; it never lands.
        for (const p of packets) if (p.live && p.to_ === id) p.fading = 0
      }
      const report = () => statusRef.current({ live, exhausted: ORDER.filter(out) })

      const updateRoute = () => {
        const next = ORDER.find(id => !out(id)) ?? null
        if (next === live) return
        const fellBack = live !== null && out(live)
        live = next
        if (fellBack) holdOut = FALLBACK_DELAY
        doneAt = fellBack && next ? time.value + FALLBACK_DELAY + DONE_AFTER : 0
        for (const agent of agents) agent.want.setHex(out(agent.id) ? C.amber : agent.id === live ? C.accent : C.ink)
        report()
      }
      const refreshColors = () => {
        for (const agent of agents) agent.want.setHex(out(agent.id) ? C.amber : agent.id === live && holdOut <= 0 ? C.accent : C.ink)
      }

      api.current = {
        toggle(id) {
          userUntil = time.value + USER_PAUSE
          if (out(id)) {
            resetAt[id] = 0
            noticeRef.current(`${nameOf(id)} has quota again${ORDER.indexOf(id) === 0 ? ' and takes tasks first' : ''}.`)
          } else {
            exhaust(id, USER_QUOTA)
            const next = ORDER.find(other => !out(other))
            noticeRef.current(next
              ? `${nameOf(id)} hit its usage limit. ${id === live ? `Tasks fall back to ${nameOf(next)}.` : `${nameOf(live ?? next)} keeps working.`}`
              : 'Every agent is out of quota. Runs stop: no backend available.')
          }
          updateRoute()
          refreshColors()
          if (reduced) tick()
        },
        hover(id) {
          hovered = id
          if (reduced) tick()
        },
      }

      const markScreen = new THREE.Vector3()
      const placeLabels = () => {
        markScreen.copy(markWorld).project(camera)
        const markDistance = camera.position.distanceTo(markWorld)
        for (const agent of agents) {
          agentWorld(agent, projected)
          const fartherThanMark = camera.position.distanceTo(projected) > markDistance
          projected.project(camera)
          const x = (projected.x * 0.5 + 0.5) * width
          const y = (-projected.y * 0.5 + 0.5) * height
          // How far the agent is from the headline: 0 under it, 1 clear of it.
          agent.stage = wide ? Math.min(1, Math.max(0, (x / width - 0.36) / 0.14)) : 1
          const nearMark = Math.hypot(projected.x - markScreen.x, (projected.y - markScreen.y) / camera.aspect) < 0.16
          const label = labels.current[agent.id]
          if (!label) continue
          // The button's round hit area sits on the badge; the name sits below it.
          label.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -28px)`
          const hidden = (projected.z > 1 || (fartherThanMark && nearMark) || agent.stage < 0.6) && document.activeElement !== label
          label.dataset.hidden = String(hidden)
        }
      }

      const tick = () => {
        const dt = reduced ? 0 : Math.min(clock.getDelta(), 0.05)
        time.value += dt
        const t = time.value

        // The self-running demo: once a loop, Claude Code runs out of quota
        // until the loop ends. It waits while a visitor is clicking.
        if (t > userUntil && !reduced) {
          const before = loopTime
          loopTime = (loopTime + dt) % LOOP
          if (before < SCRIPT_LIMIT_AT && loopTime >= SCRIPT_LIMIT_AT && !out('claude')) exhaust('claude', LOOP - SCRIPT_LIMIT_AT)
        }
        if (holdOut > 0) holdOut -= dt
        updateRoute()
        refreshColors()
        if (doneAt && t >= doneAt && live) {
          pulse(byId[live], C.accent) // The fallback run reports STATUS: DONE.
          doneAt = 0
        }

        // Orbits.
        for (const agent of agents) {
          // Agents sway around their places, so the story stays on the right of the headline.
          agent.angle = agent.base + Math.sin(t * 0.045 + agent.base) * AGENT_SWAY
          agent.node.position.set(Math.cos(agent.angle) * AGENT_RING, 0, Math.sin(agent.angle) * AGENT_RING)
          agent.dots.rotation.y += dt * 0.15
        }
        for (const repo of repos) {
          repo.angle += dt * repo.speed
          repo.node.position.set(Math.cos(repo.angle) * repo.radius, 0, Math.sin(repo.angle) * repo.radius)
        }
        mark.getWorldPosition(markWorld)

        // Camera: slow drift, cursor parallax, and a gentle dolly as the page scrolls.
        pointer.sx += (pointer.x - pointer.sx) * Math.min(1, dt * 2.5)
        pointer.sy += (pointer.y - pointer.sy) * Math.min(1, dt * 2.5)
        const scroll = Math.min(1, window.scrollY / Math.max(1, window.innerHeight))
        const drift = Math.sin(t * 0.07) * 0.6
        camera.position.set(
          drift + pointer.sx * 0.8,
          5.4 + scroll * 2.2 - pointer.sy * 0.5,
          (wide ? 16.5 : 17 + Math.max(0, 1.2 - camera.aspect) * 12) - scroll * 2,
        )
        camera.lookAt(target)

        // The mark turns slowly and leans toward the cursor.
        mark.rotation.y = Math.sin(t * 0.25) * 0.45 + pointer.sx * 0.35
        mark.rotation.x = Math.sin(t * 0.18) * 0.08 - pointer.sy * 0.12
        mark.position.y = 1.15 + Math.sin(t * 0.6) * 0.06
        kernelColor.lerp(new THREE.Color(holdOut > 0 || !live ? C.amber : C.accent), ease(4, dt))
        kernelMaterial.color.copy(kernelColor).multiplyScalar(1.15 + Math.sin(t * 1.8) * 0.12)

        // Tasks stream in from projects, then out along the live route.
        spawnIn -= dt
        if (spawnIn <= 0) {
          const repo = repos[Math.floor(Math.random() * repos.length)]
          const from = repo.node.position.clone()
          launch(() => from, () => markWorld, 1.4, 'core', C.ink, 0.36 + Math.random() * 0.1, 1.1)
          spawnIn = 0.32
        }
        spawnOut -= dt
        if (spawnOut <= 0 && live && holdOut <= 0) {
          const to = byId[live]
          const end = new THREE.Vector3()
          launch(() => markWorld, () => agentWorld(to, end), 1.2, to.id, C.accent, 0.34 + Math.random() * 0.06, 1.5)
          spawnOut = 0.26
        }
        for (const p of packets) {
          if (!p.live) continue
          p.t += p.speed * dt
          let fade = 1
          if (p.fading >= 0) {
            p.fading += dt * 2.4
            fade = Math.max(0, 1 - p.fading)
            if (fade <= 0) p.live = false
          }
          if (p.t >= 1) p.live = false
          const a = p.from()
          const b = p.to()
          p.sprites.forEach((s, k) => {
            const material = s.material as InstanceType<typeof THREE.SpriteMaterial>
            const tt = p.t - k * 0.012
            if (!p.live || tt < 0) { material.opacity = 0; return }
            bezier(a, b, p.lift, tt, s.position)
            const edge = Math.min(1, tt * 8) * (tt > 0.9 ? (1 - tt) / 0.1 : 1)
            material.opacity = edge * fade * (1 - k / STREAK)
          })
        }

        // Route lines and agent states.
        agents.forEach((agent, i) => {
          agent.hover += ((hovered === agent.id ? 1 : 0) - agent.hover) * ease(8, dt)
          const h = agent.hover
          agent.color.lerp(agent.want, ease(3.5, dt))
          ;(agent.dots.material as InstanceType<typeof THREE.ShaderMaterial>).uniforms.uColor.value.copy(agent.color)
          ;(agent.halo.material as InstanceType<typeof THREE.SpriteMaterial>).color.copy(agent.color)
          const ringMaterial = agent.ring.material as InstanceType<typeof THREE.MeshBasicMaterial>
          ringMaterial.color.copy(agent.color)
          const active = agent.want.getHex() !== C.ink
          ringMaterial.opacity += ((Math.max(active ? 0.9 : 0, h * 0.7) * agent.stage) - ringMaterial.opacity) * ease(4, dt)
          ;(agent.dots.material as InstanceType<typeof THREE.ShaderMaterial>).uniforms.uOpacity.value = (0.3 + 0.55 * agent.stage) * (1 + h * 0.35)
          ;(agent.halo.material as InstanceType<typeof THREE.SpriteMaterial>).opacity = (0.16 + h * 0.22) * agent.stage
          agent.halo.scale.setScalar(1.1 + h * 0.5)
          agent.logo.scale.setScalar(0.6 * (1 + h * 0.18))
          agent.ring.scale.setScalar(1 + h * 0.18)
          agent.dots.scale.setScalar(1 + h * 0.12)
          agent.ring.lookAt(camera.position)
          agent.pulse.lookAt(camera.position)
          if (agent.pulseAge >= 0) {
            agent.pulseAge += dt
            const k = agent.pulseAge / 1.5
            agent.pulse.scale.setScalar(1 + k * 2.2)
            ;(agent.pulse.material as InstanceType<typeof THREE.MeshBasicMaterial>).opacity = Math.max(0, 0.8 * (1 - k)) * agent.stage
            if (k >= 1) agent.pulseAge = -1
          }

          const route = routeLines[i]
          agentWorld(agent, tmpA)
          const position = route.line.geometry.getAttribute('position') as InstanceType<typeof THREE.BufferAttribute>
          for (let s = 0; s < 48; s++) {
            bezier(markWorld, tmpA, 1.2, s / 47, tmpB)
            position.setXYZ(s, tmpB.x, tmpB.y, tmpB.z)
          }
          position.needsUpdate = true
          route.color.lerp(new THREE.Color(active ? agent.want : C.ink), ease(3, dt))
          route.material.color.copy(route.color)
          route.material.opacity += ((Math.max(active ? 0.5 : 0.07, h * 0.4)) - route.material.opacity) * ease(3, dt)
        })

        composer.render()
        placeLabels()
      }

      const loop = () => {
        frame = requestAnimationFrame(loop)
        if (visible && !document.hidden) tick()
      }
      if (reduced) {
        // One still frame of the fallback, redrawn when the size changes.
        exhaust('claude', 1e9)
        updateRoute()
        holdOut = 0
        refreshColors()
        for (let i = 0; i < 4; i++) tick()
        resizer.disconnect()
        const redraw = new ResizeObserver(() => { resize(); tick() })
        redraw.observe(el)
        cleanup = () => redraw.disconnect()
      } else {
        loop()
      }

      const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting })
      io.observe(el)
      el.dataset.ready = 'true'

      const previous = cleanup
      cleanup = () => {
        previous()
        cancelAnimationFrame(frame)
        io.disconnect()
        resizer.disconnect()
        window.removeEventListener('pointermove', onPointer)
        api.current = null
        for (const item of disposables) item.dispose()
        bloom.dispose()
        composer.dispose()
        renderer.dispose()
        renderer.domElement.remove()
      }
    })()

    return () => {
      disposed = true
      cleanup()
    }
  }, [])

  return <div className="hero-stage" ref={host}>
    {AGENTS.map(agent => {
      const exhausted = status.exhausted.includes(agent.id)
      const roles = rolesOf(agent.id)
      return <button key={agent.id} type="button" className="stage-agent" data-state={exhausted ? 'out' : status.live === agent.id ? 'live' : 'idle'}
        ref={node => { labels.current[agent.id] = node }}
        aria-pressed={exhausted}
        aria-label={`${agent.name}, ${exhausted ? 'out of quota. Restore its quota' : 'use up its quota to see the fallback'}`}
        onClick={() => api.current?.toggle(agent.id)}
        onPointerEnter={() => api.current?.hover(agent.id)}
        onPointerLeave={() => api.current?.hover(null)}
        onFocus={() => api.current?.hover(agent.id)}
        onBlur={() => api.current?.hover(null)}>
        <span className="stage-hit" aria-hidden="true" />
        <strong>{agent.name}</strong>
        <span className="stage-plan">{exhausted ? 'Usage limit reached' : status.live === agent.id ? 'Taking tasks' : agent.plan}</span>
        <span className="stage-card" aria-hidden="true">
          <span className="stage-card-title">{roles.length ? 'Built-in routes' : 'Not in the built-in routes'}</span>
          {roles.length
            ? roles.map(r => <span key={r.kind} className="stage-card-row"><code>{r.kind}</code><em>{r.role}{r.model ? ` · ${r.model}` : ''}</em></span>)
            : <span className="stage-card-note">Add it to any route, with any provider it supports.</span>}
          <span className="stage-card-hint">{exhausted ? 'Click to restore its quota' : 'Click to use up its quota'}</span>
        </span>
      </button>
    })}
    <p className="stage-notice" role="status" aria-live="polite" key={notice}>{notice}</p>
  </div>
}
