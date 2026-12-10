/* Shows an FBX model you can turn, zoom and move. Only loaded when a model is opened. */
import {
  Box3, Color, DirectionalLight, HemisphereLight, LoadingManager, PerspectiveCamera, Scene, Sphere, Vector3, WebGLRenderer,
} from "./three/three.module.js";
import { FBXLoader } from "./three/FBXLoader.js";
import { OrbitControls } from "./three/OrbitControls.js";

// Stands in for picture files the model mentions but doesn't contain, so its own colours show.
const WHITE = "data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==";

/* Draws the model into `stage` and returns a function that removes it again.
   `turn` is how many degrees to turn a model that would otherwise start with its back to you. */
export function showModel(stage, data, name, turn = 0) {
  const manager = new LoadingManager();
  manager.setURLModifier(url => /^(blob|data):/.test(url) ? url : WHITE);
  const model = new FBXLoader(manager).parse(data, "");

  let triangles = 0;
  const materials = new Set();
  model.traverse(part => {
    if (part.isLight || part.isCamera) part.visible = false;
    if (!part.isMesh) return;
    triangles += (part.geometry.index || part.geometry.attributes.position).count / 3;
    for (const material of [part.material].flat()) materials.add(material);
  });
  if (!triangles) throw new Error("no shapes in this file");

  // Blender writes plain light values, but the loader reads them as screen colours, which comes out too dark.
  if (new TextDecoder("latin1").decode(data).includes("Blender (stable FBX IO)")) {
    for (const material of materials) if (!material.map) material.color.convertLinearToSRGB();
  }

  model.rotation.y += turn * Math.PI / 180;
  const scene = new Scene();
  scene.background = new Color("#a9bfcd");
  scene.add(model, new HemisphereLight("#ffffff", "#7d8f9c", 2.4));
  const bounds = new Box3().setFromObject(model).getBoundingSphere(new Sphere());
  model.position.sub(bounds.center);
  const { radius } = bounds;

  const camera = new PerspectiveCamera(35, 1, radius / 100, radius * 100);
  const sun = new DirectionalLight("#ffffff", 2);
  sun.position.set(-1, 1.5, 2);
  camera.add(sun);
  scene.add(camera);

  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", `3D model: ${name}. Arrow keys turn it, plus and minus zoom.`);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.minDistance = radius * .3;
  controls.maxDistance = radius * 15;
  controls.autoRotateSpeed = 2.5;

  function reset() {
    const tall = Math.tan(camera.fov * Math.PI / 360), fit = Math.min(1, camera.aspect);
    controls.target.set(0, 0, 0);
    camera.position.copy(new Vector3(.45, .2, 1).normalize().multiplyScalar(radius * 1.08 / Math.sin(Math.atan(tall * fit))));
    controls.update();
  }
  function button(label, act, toggles) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    if (toggles) b.setAttribute("aria-pressed", "false");
    b.onclick = () => {
      if (!toggles) return act();
      const on = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", on);
      act(on);
    };
    return b;
  }
  const tools = document.createElement("div");
  tools.className = "model-tools";
  const hint = document.createElement("span");
  hint.textContent = matchMedia("(pointer: coarse)").matches
    ? "Drag to turn, pinch to zoom, two fingers to move"
    : "Drag to turn, scroll to zoom, right-drag to move";
  tools.append(hint,
    button("Spin", on => { controls.autoRotate = on; }, true),
    button("Wireframe", on => { for (const m of materials) m.wireframe = on; }, true),
    button("Reset view", reset));

  const box = document.createElement("div");
  box.className = "model";
  box.append(canvas, tools);
  stage.replaceChildren(box);

  canvas.addEventListener("keydown", event => {
    const turn = { ArrowLeft: [-.15, 0], ArrowRight: [.15, 0], ArrowUp: [0, -.12], ArrowDown: [0, .12] }[event.key];
    const zoom = { "+": .88, "=": .88, "-": 1 / .88 }[event.key];
    if (!turn && !zoom) return;
    event.preventDefault();
    event.stopPropagation(); // the arrow keys would otherwise open the next file
    const offset = camera.position.clone().sub(controls.target);
    if (zoom) offset.setLength(Math.min(controls.maxDistance, Math.max(controls.minDistance, offset.length() * zoom)));
    else {
      offset.applyAxisAngle(new Vector3(0, 1, 0), turn[0]);
      const side = new Vector3(0, 1, 0).cross(offset).normalize(), angle = offset.angleTo(new Vector3(0, 1, 0)) + turn[1];
      if (angle > .1 && angle < Math.PI - .1) offset.applyAxisAngle(side, turn[1]);
    }
    camera.position.copy(controls.target).add(offset);
  });

  let sized = false;
  const watcher = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = box;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!sized) { sized = true; reset(); }
  });
  watcher.observe(box);
  renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });

  return () => {
    watcher.disconnect();
    renderer.setAnimationLoop(null);
    controls.dispose();
    model.traverse(part => part.geometry?.dispose());
    for (const material of materials) { material.map?.dispose(); material.dispose(); }
    renderer.dispose();
    renderer.forceContextLoss();
  };
}
