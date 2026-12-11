/* The map behind the archive: a contour-line landscape with one waypoint per project, joined by routes.
   It's decoration with shortcuts: everything it does can also be done from the lists on the page. */
import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedMesh, Line, LineBasicMaterial, LineSegments,
  MeshBasicMaterial, Object3D, OctahedronGeometry, PerspectiveCamera, PlaneGeometry, Points, PointsMaterial, RingGeometry,
  Scene, ShaderMaterial, Vector3, WebGLRenderer, Mesh,
} from "./three/three.module.js";

const BG = new Color("#05090c"), CYAN = new Color("#6fd3ff"), AMBER = new Color("#f4b543"), WHITE = new Color("#e8f2f7");
const SIZE = 220, SEGMENTS = 220, HEIGHT = 11;

/* Rolling land from layered noise, always the same for the same seed */
function noise(seed) {
  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const smooth = t => t * t * (3 - 2 * t);
  const value = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), u = smooth(x - xi), v = smooth(y - yi);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  return (x, y) => {
    let sum = 0, amp = .55, f = 1 / 38;
    for (let i = 0; i < 5; i++) { sum += amp * value(x * f + i * 17.3, y * f - i * 9.1); amp *= .5; f *= 2.05; }
    const ridge = 1 - Math.abs(value(x / 70 + 3, y / 70 - 5) * 2 - 1);
    return (sum - .45) * HEIGHT * 1.6 + ridge * ridge * HEIGHT * .9;
  };
}

const VERTEX = `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
const FRAGMENT = `
uniform vec3 uBg; uniform vec3 uLine; uniform vec3 uMajor; uniform vec3 uAmber;
uniform vec3 uCam; uniform vec3 uFocus; uniform float uFocusOn; uniform float uTime; uniform float uFar;
varying vec3 vWorld;
float lineAt(float v, float width) {
  float d = abs(fract(v - 0.5) - 0.5) / max(fwidth(v), 1e-4);
  return 1.0 - clamp(d / width, 0.0, 1.0);
}
void main() {
  float h = vWorld.y;
  vec3 colour = uBg + vec3(0.012, 0.03, 0.04) * clamp(h / 12.0 + 0.6, 0.0, 1.5);
  colour = mix(colour, uLine, lineAt(h / 0.9, 0.9) * 0.42);
  colour = mix(colour, uMajor, lineAt(h / 4.5, 1.3) * 0.75);
  float grid = max(lineAt(vWorld.x / 20.0, 0.7), lineAt(vWorld.z / 20.0, 0.7));
  colour += uLine * grid * 0.06;
  float d = distance(vWorld.xz, uFocus.xz);
  float rings = lineAt(d / 3.0 - uTime * 0.35, 1.3) * exp(-d * 0.09) * uFocusOn;
  colour = mix(colour, uAmber, rings * 0.55);
  float fog = smoothstep(uFar * 0.35, uFar, distance(vWorld, uCam));
  gl_FragColor = vec4(mix(colour, uBg, fog), 1.0);
}`;

export function startMap(canvas, labels, { reduced = false } = {}) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setClearColor(BG);
  const scene = new Scene(), camera = new PerspectiveCamera(42, 1, .5, 600);
  const height = noise(7);

  const ground = new PlaneGeometry(SIZE, SIZE, SEGMENTS, SEGMENTS);
  ground.rotateX(-Math.PI / 2);
  const p = ground.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)));
  const uniforms = {
    uBg: { value: BG }, uLine: { value: new Color("#3d6f86") }, uMajor: { value: new Color("#7fb8cf") }, uAmber: { value: AMBER },
    uCam: { value: new Vector3() }, uFocus: { value: new Vector3() }, uFocusOn: { value: 0 }, uTime: { value: 0 }, uFar: { value: 210 },
  };
  scene.add(new Mesh(ground, new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms })));

  /* Dust drifting upwards */
  const dust = [];
  for (let i = 0; i < 700; i++) dust.push((Math.random() - .5) * SIZE * .8, Math.random() * 40, (Math.random() - .5) * SIZE * .8);
  const dustGeometry = new BufferGeometry();
  dustGeometry.setAttribute("position", new Float32BufferAttribute(dust, 3));
  scene.add(new Points(dustGeometry, new PointsMaterial({ color: "#9fdcff", size: .35, transparent: true, opacity: .45, depthWrite: false })));

  let points = [], markers = null, rings = null, beams = null, routes = [], tags = [], hovered = null, focused = null;
  const pulse = new Mesh(new RingGeometry(1.7, 2.05, 64), new MeshBasicMaterial({ color: AMBER, transparent: true, side: DoubleSide, depthWrite: false }));
  pulse.rotation.x = -Math.PI / 2;
  pulse.visible = false;
  scene.add(pulse);

  const label = document.createElement("div");
  label.className = "map-label";
  label.hidden = true;
  labels.append(label);

  function clearPoints() {
    for (const thing of [markers, rings, beams, ...routes]) if (thing) { scene.remove(thing); thing.geometry.dispose(); thing.material.dispose(); }
    routes = [];
    for (const t of tags) t.el.remove();
    tags = [];
  }
  const ground3 = (x, z, lift = 0) => new Vector3(x, height(x, z) + lift, z);

  /* groups: [{ title, projects: [{ id, title, context }] }] */
  function setPoints(groups) {
    clearPoints();
    points = [];
    const count = groups.length;
    groups.forEach((group, g) => {
      // Categories sit along a winding line across the land, oldest first.
      const t = count === 1 ? .5 : g / (count - 1);
      const cx = -70 + t * 140, cz = Math.sin(t * Math.PI * 1.6 + .4) * 38;
      group.projects.forEach((project, i) => {
        const angle = i * 2.39996 + g, r = 7 + 5.2 * Math.sqrt(i);
        points.push({ ...project, group: g, at: ground3(cx + Math.cos(angle) * r, cz + Math.sin(angle) * r * .8, 0) });
      });
      const tag = document.createElement("div");
      tag.className = "map-tag";
      tag.textContent = group.title;
      labels.append(tag);
      tags.push({ el: tag, at: ground3(cx, cz + 26, 6) });
    });

    const shape = new OctahedronGeometry(.85);
    shape.scale(1, 1.7, 1);
    markers = new InstancedMesh(shape, new MeshBasicMaterial({ color: "#ffffff" }), points.length);
    rings = new InstancedMesh(new RingGeometry(1.15, 1.35, 40).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: CYAN, transparent: true, opacity: .7, side: DoubleSide, depthWrite: false }), points.length);
    const lines = [];
    points.forEach((pt, i) => {
      lines.push(pt.at.x, pt.at.y, pt.at.z, pt.at.x, pt.at.y + 5.2, pt.at.z);
      const o = new Object3D();
      o.position.copy(pt.at).setY(pt.at.y + .08);
      o.updateMatrix();
      rings.setMatrixAt(i, o.matrix);
    });
    const beamGeometry = new BufferGeometry();
    beamGeometry.setAttribute("position", new Float32BufferAttribute(lines, 3));
    beams = new LineSegments(beamGeometry, new LineBasicMaterial({ color: CYAN, transparent: true, opacity: .45 }));

    // Routes run from project to project within a category, and from one category to the next, hugging the ground.
    const chain = [];
    groups.forEach((_, g) => {
      // Within a category, join the waypoints by the shortest network that reaches them all.
      const own = points.filter(pt => pt.group === g), joined = own.slice(0, 1), left = own.slice(1);
      while (left.length) {
        let best = null;
        for (const a of joined) for (const b of left) { const d = a.at.distanceTo(b.at); if (!best || d < best[2]) best = [a, b, d]; }
        chain.push([best[0], best[1], .55]);
        joined.push(best[1]);
        left.splice(left.indexOf(best[1]), 1);
      }
      const next = points.find(pt => pt.group === g + 1);
      if (next && own.length) { let a = own[0]; for (const pt of own) if (pt.at.distanceTo(next.at) < a.at.distanceTo(next.at)) a = pt; chain.push([a, next, .8]); }
    });
    for (const [a, b, strength] of chain) {
      const steps = Math.max(8, Math.round(a.at.distanceTo(b.at) / 1.5)), along = [];
      for (let s = 0; s <= steps; s++) {
        const x = a.at.x + (b.at.x - a.at.x) * s / steps, z = a.at.z + (b.at.z - a.at.z) * s / steps;
        along.push(x, height(x, z) + .35, z);
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new Float32BufferAttribute(along, 3));
      const route = new Line(geometry, new LineBasicMaterial({ color: CYAN, transparent: true, opacity: strength * .6 }));
      route.userData = { a: a.id, b: b.id, strength };
      routes.push(route);
    }
    scene.add(markers, rings, beams, ...routes);
    paintPoints();
    view.home = homeView();
    if (!focused) go(view.home, true);
  }

  function paintPoints() {
    if (!markers) return;
    points.forEach((pt, i) => markers.setColorAt(i, pt.id === focused || pt.id === hovered ? AMBER : WHITE));
    markers.instanceColor.needsUpdate = true;
    for (const r of routes) {
      const lit = [r.userData.a, r.userData.b].some(id => id === focused || id === hovered);
      r.material.color.copy(lit ? AMBER : CYAN);
      r.material.opacity = lit ? .95 : r.userData.strength * .6;
    }
    const lit = points.find(pt => pt.id === (hovered || focused));
    pulse.visible = !!lit;
    if (lit) pulse.position.copy(lit.at).setY(lit.at.y + .12);
    uniforms.uFocusOn.value = lit ? 1 : 0;
    if (lit) uniforms.uFocus.value.copy(lit.at);
    if (lit) {
      label.replaceChildren(Object.assign(document.createElement("b"), { textContent: lit.title }), Object.assign(document.createElement("span"), { textContent: lit.context || "" }));
      label.hidden = false;
      label.lit = lit;
    } else label.hidden = true;
    dirty = true;
  }

  /* The camera circles a target. A view is { target, distance, pitch, yaw }. */
  const view = { home: null, now: { target: new Vector3(), distance: 140, pitch: .9, yaw: -.35 }, goal: null };
  function homeView() {
    const centre = new Vector3();
    for (const pt of points) centre.add(pt.at);
    if (points.length) centre.divideScalar(points.length);
    return { target: centre, distance: 150, pitch: .92, yaw: -.32 };
  }
  function go(goal, now = reduced) {
    view.goal = { ...goal, target: goal.target.clone() };
    if (now) Object.assign(view.now, { ...view.goal, target: view.goal.target.clone() });
    dirty = true;
  }
  function focus(id) {
    focused = id;
    const pt = points.find(p => p.id === id);
    go(pt ? { target: pt.at.clone(), distance: 82, pitch: .78, yaw: view.now.yaw } : view.home || view.now);
    paintPoints();
  }
  function hover(id) {
    if (hovered === id) return;
    hovered = id;
    paintPoints();
  }

  /* Where the target should sit on screen, as fractions, so it isn't hidden under the panels */
  let frame = { x: .5, y: .5 };
  function setFrame(next) { frame = next; resize(); }
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.setViewOffset(w, h, -(frame.x - .5) * w, -(frame.y - .5) * h, w, h);
    dirty = true;
  }
  const watcher = new ResizeObserver(resize);
  watcher.observe(canvas);

  /* Drag to look around, scroll to move closer, click a waypoint to open it */
  let drag = null, pick = () => {};
  const screen = v => { const s = v.clone().project(camera); return { x: (s.x + 1) / 2 * canvas.clientWidth, y: (1 - s.y) / 2 * canvas.clientHeight, behind: s.z > 1 }; };
  function nearest(x, y) {
    let best = null, gap = 30;
    for (const pt of points) {
      const s = screen(pt.at.clone().setY(pt.at.y + 3)), d = Math.hypot(s.x - x, s.y - y);
      if (!s.behind && d < gap) { gap = d; best = pt; }
    }
    return best;
  }
  canvas.addEventListener("pointerdown", e => { drag = { x: e.clientX, y: e.clientY, moved: 0 }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", e => {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      drag.x = e.clientX; drag.y = e.clientY;
      for (const v of [view.now, view.goal]) if (v) { v.yaw -= dx * .005; v.pitch = Math.min(1.35, Math.max(.25, v.pitch + dy * .004)); }
      dirty = true;
      return;
    }
    const pt = nearest(e.offsetX, e.offsetY);
    canvas.style.cursor = pt ? "pointer" : "grab";
    hover(pt?.id || null);
  });
  canvas.addEventListener("pointerup", e => {
    const was = drag;
    drag = null;
    if (was && was.moved < 6) { const pt = nearest(e.offsetX, e.offsetY); if (pt) pick(pt.id); }
  });
  canvas.addEventListener("pointerleave", () => { if (!drag) hover(null); });
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    for (const v of [view.now, view.goal]) if (v) v.distance = Math.min(220, Math.max(18, v.distance * (e.deltaY > 0 ? 1.1 : 1 / 1.1)));
    dirty = true;
  }, { passive: false });

  let dirty = true, paused = false, last = performance.now(), running = true;
  const dustPositions = dustGeometry.attributes.position;
  function tick(now) {
    if (!running) return;
    requestAnimationFrame(tick);
    const dt = Math.min(.05, (now - last) / 1000);
    last = now;
    if (paused) return;
    const moving = !reduced;
    if (moving) {
      uniforms.uTime.value += dt;
      if (!drag && view.goal) view.goal.yaw += dt * .012;
      for (let i = 0; i < dustPositions.count; i++) {
        const y = dustPositions.getY(i) + dt * .6;
        dustPositions.setY(i, y > 40 ? 0 : y);
      }
      dustPositions.needsUpdate = true;
      pulse.scale.setScalar(1 + (uniforms.uTime.value * .8 % 1) * 1.4);
      pulse.material.opacity = 1 - (uniforms.uTime.value * .8 % 1);
      if (markers) {
        const o = new Object3D();
        points.forEach((pt, i) => {
          o.position.copy(pt.at).setY(pt.at.y + 6.4 + Math.sin(uniforms.uTime.value * 1.4 + i) * .25);
          o.rotation.y = uniforms.uTime.value * .8 + i;
          o.updateMatrix();
          markers.setMatrixAt(i, o.matrix);
        });
        markers.instanceMatrix.needsUpdate = true;
      }
    } else if (markers && dirty) {
      const o = new Object3D();
      points.forEach((pt, i) => { o.position.copy(pt.at).setY(pt.at.y + 6.4); o.updateMatrix(); markers.setMatrixAt(i, o.matrix); });
      markers.instanceMatrix.needsUpdate = true;
      pulse.material.opacity = .8;
    }
    if (view.goal) {
      const k = 1 - Math.exp(-dt * 2.6), n = view.now, g = view.goal;
      n.target.lerp(g.target, k);
      for (const key of ["distance", "pitch", "yaw"]) n[key] += (g[key] - n[key]) * k;
      if (n.target.distanceTo(g.target) > .01 || Math.abs(n.distance - g.distance) > .01) dirty = true;
    }
    if (!moving && !dirty) return;
    const { target, distance, pitch, yaw } = view.now;
    camera.position.set(target.x + Math.sin(yaw) * Math.cos(pitch) * distance, target.y + Math.sin(pitch) * distance, target.z + Math.cos(yaw) * Math.cos(pitch) * distance);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    uniforms.uCam.value.copy(camera.position);
    renderer.render(scene, camera);
    // Labels follow their points on screen.
    for (const t of tags) {
      const s = screen(t.at);
      t.el.style.transform = `translate(${s.x}px, ${s.y}px)`;
      t.el.hidden = s.behind;
    }
    if (!label.hidden && label.lit) {
      const s = screen(label.lit.at.clone().setY(label.lit.at.y + 7.6));
      label.style.transform = `translate(${s.x}px, ${s.y}px)`;
    }
    dirty = false;
  }
  requestAnimationFrame(tick);

  return {
    setPoints, focus, hover, setFrame,
    onPick: fn => { pick = fn; },
    pause: on => { paused = on; dirty = true; },
    stop: () => { running = false; watcher.disconnect(); clearPoints(); renderer.dispose(); },
  };
}
