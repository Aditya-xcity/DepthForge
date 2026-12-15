import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { ParsedGeometry, ViewKind } from "../types";

/**
 * Imperative Three.js viewer, deliberately kept outside React state.
 *
 * Low-end-hardware choices:
 *  - render on demand (no continuous rAF while idle)
 *  - device pixel ratio capped (default 1.25) and dropped further while interacting if frames are slow
 *  - point clouds draw a random subset while orbiting (shuffled index buffer + drawRange), full set when idle
 *  - raw typed arrays go straight into BufferGeometry (no per-vertex JS objects)
 *  - geometry / materials / renderer are disposed explicitly
 */
export class Viewer3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(50, 1, 0.01, 500);
  private controls: OrbitControls;
  private obj: THREE.Object3D | null = null;
  private geo: THREE.BufferGeometry | null = null;
  private mat: THREE.Material | null = null;
  private kind: ViewKind = "points";
  private pointSize = 2;
  private vertexCount = 0;
  private ro: ResizeObserver;
  private raf = 0;
  private idleTimer = 0;
  private interacting = false;
  private basePR: number;
  private prScale = 1;
  private frameTimes: number[] = [];
  private lastFrame = 0;
  private disposed = false;
  private home = { pos: new THREE.Vector3(0, 0, 1), target: new THREE.Vector3() };
  private grid: THREE.GridHelper | null = null;
  private gridOn = false;
  private axesOn = true;
  private bbox: { min: THREE.Vector3; max: THREE.Vector3 } | null = null;
  private gizmoScene = new THREE.Scene();
  private gizmoCam = new THREE.PerspectiveCamera(40, 1, 0.1, 20);
  private dark = true;
  private maxDpr: number;
  onFps?: (fps: number) => void;
  onContextLost?: () => void;

  static supported(): boolean {
    try {
      const c = document.createElement("canvas");
      return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
    } catch { return false; }
  }

  constructor(private container: HTMLElement, maxDpr = 1.25) {
    this.maxDpr = maxDpr;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: "high-performance" });
    this.basePR = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.renderer.setPixelRatio(this.basePR);
    this.renderer.setClearColor(0x161618, 1);
    this.renderer.autoClear = false;
    const ax = new THREE.AxesHelper(1);
    this.gizmoScene.add(ax);
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.outline = "none";
    this.renderer.domElement.setAttribute("data-testid", "viewport-canvas");
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.screenSpacePanning = true;
    this.renderer.domElement.tabIndex = 0; // keyboard: arrow keys pan, focus ring for accessibility
    this.controls.listenToKeyEvents(this.renderer.domElement);
    this.controls.addEventListener("start", this.onStart);
    this.controls.addEventListener("end", this.onEnd);
    this.controls.addEventListener("change", this.requestRender);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.renderer.domElement.addEventListener("webglcontextlost", this.onLost as EventListener);
    this.resize();
    this.requestRender();
  }

  // ---- public API --------------------------------------------------------------------------
  setGeometry(g: ParsedGeometry, kind: ViewKind, keepCamera = false): void {
    this.clearObject();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(g.positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(g.colors, 3, true)); // uint8 -> normalised
    this.vertexCount = g.vertexCount;
    this.kind = kind;
    if (kind === "mesh" && g.indices) {
      geo.setIndex(new THREE.BufferAttribute(g.indices, 1));
      this.mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }); // unlit: photo colours as-is
      this.obj = new THREE.Mesh(geo, this.mat);
    } else {
      // Shuffled index => any prefix is a uniform random subset, so drawRange gives cheap LOD.
      const idx = new Uint32Array(g.vertexCount);
      for (let i = 0; i < idx.length; i++) idx[i] = i;
      for (let i = idx.length - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        const t = idx[i]; idx[i] = idx[j]; idx[j] = t;
      }
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      this.mat = new THREE.PointsMaterial({ size: this.pointSize, sizeAttenuation: false, vertexColors: true });
      this.obj = new THREE.Points(geo, this.mat);
    }
    this.obj.frustumCulled = false;
    this.geo = geo;
    this.scene.add(this.obj);

    const min = new THREE.Vector3(...g.bboxMin), max = new THREE.Vector3(...g.bboxMax);
    this.bbox = { min, max };
    this.rebuildGrid();
    const center = min.clone().add(max).multiplyScalar(0.5);
    const size = Math.max(max.x - min.x, max.y - min.y, max.z - min.z, 1e-3);
    this.camera.near = size / 500;
    this.camera.far = size * 50;
    this.camera.updateProjectionMatrix();
    this.controls.maxDistance = size * 10;
    // Home view: the source camera sits at the origin looking down -Z; step back a little so the
    // whole frustum is visible while preserving the photo's perspective.
    // Home view: look at the cloud's centre from the source side (+z), far enough that the whole
    // bounding sphere fits the current viewport (both vertical and horizontal FOV).
    const radius = max.clone().sub(min).length() / 2;
    const vf = THREE.MathUtils.degToRad(this.camera.fov) / 2;
    const hf = Math.atan(Math.tan(vf) * this.camera.aspect);
    const dist = (radius / Math.sin(Math.min(vf, hf))) * 0.94;
    this.home.target.copy(center);
    this.home.pos.set(center.x, center.y, max.z + Math.max(dist - radius, radius * 0.5));
    if (!keepCamera) this.resetCamera();
    this.requestRender();
  }

  setTheme(dark: boolean): void {
    this.dark = dark;
    this.renderer.setClearColor(dark ? 0x161618 : 0xe6e4df, 1);
    this.rebuildGrid();
    this.requestRender();
  }

  setAutoRotate(on: boolean, speed = 1): void {
    this.controls.autoRotate = on;
    this.controls.autoRotateSpeed = speed;
    this.requestRender();
  }

  setGrid(on: boolean): void { this.gridOn = on; this.rebuildGrid(); this.requestRender(); }
  setAxes(on: boolean): void { this.axesOn = on; this.requestRender(); }

  /** Performance mode: render at DPR 1 and back off sooner. */
  setPerformance(on: boolean): void {
    this.basePR = on ? 1 : Math.min(window.devicePixelRatio || 1, this.maxDpr);
    this.renderer.setPixelRatio(this.basePR);
    this.resize();
  }

  private rebuildGrid(): void {
    if (this.grid) { this.scene.remove(this.grid); this.grid.geometry.dispose(); (this.grid.material as THREE.Material).dispose(); this.grid = null; }
    if (!this.gridOn || !this.bbox) return;
    const { min, max } = this.bbox;
    const size = Math.max(max.x - min.x, max.z - min.z, 1) * 1.6;
    const g = new THREE.GridHelper(size, 16, this.dark ? 0x77777c : 0x8a8884, this.dark ? 0x3a3a3e : 0xc4c2bc);
    g.position.set((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
    this.grid = g;
    this.scene.add(g);
  }

  setPointSize(px: number): void {
    this.pointSize = px;
    if (this.mat instanceof THREE.PointsMaterial) {
      this.mat.size = px;
      this.requestRender();
    }
  }

  setWireframe(on: boolean): void {
    if (this.mat instanceof THREE.MeshBasicMaterial) {
      this.mat.wireframe = on;
      this.requestRender();
    }
  }

  resetCamera(): void {
    this.camera.position.copy(this.home.pos);
    this.controls.target.copy(this.home.target);
    this.camera.up.set(0, 1, 0);
    this.controls.update();
    this.requestRender();
  }

  async toggleFullscreen(): Promise<void> {
    const el = this.container;
    if (document.fullscreenElement) await document.exitFullscreen();
    else await el.requestFullscreen?.();
  }

  /** Snapshot of renderer state, used by automated tests and the HUD. */
  info() {
    const r = this.renderer.info;
    return {
      kind: this.kind, vertices: this.vertexCount, drawCalls: r.render.calls,
      geometries: r.memory.geometries, textures: r.memory.textures,
      pixelRatio: this.renderer.getPixelRatio(), prScale: this.prScale,
    };
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.idleTimer);
    this.ro.disconnect();
    this.controls.removeEventListener("start", this.onStart);
    this.controls.removeEventListener("end", this.onEnd);
    this.controls.removeEventListener("change", this.requestRender);
    this.controls.dispose();
    this.clearObject();
    this.rebuildGridDispose();
    this.renderer.domElement.removeEventListener("webglcontextlost", this.onLost as EventListener);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  // ---- internals ----------------------------------------------------------------------------
  private rebuildGridDispose(): void { this.gridOn = false; this.rebuildGrid(); }

  private clearObject(): void {
    if (this.obj) this.scene.remove(this.obj);
    this.geo?.dispose();
    this.mat?.dispose();
    this.obj = this.geo = this.mat = null;
  }

  private resize = (): void => {
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  };

  private onLost = (e: Event): void => {
    e.preventDefault();
    this.onContextLost?.();
  };

  private onStart = (): void => {
    this.interacting = true;
    clearTimeout(this.idleTimer);
    this.applyLod(true);
    this.requestRender();
  };

  private onEnd = (): void => {
    // keep the loop alive for damping, then restore full quality once things settle
    clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => {
      this.interacting = false;
      this.applyLod(false);
      this.requestRender();
    }, 220);
  };

  private applyLod(low: boolean): void {
    if (this.obj instanceof THREE.Points && this.geo) {
      this.geo.setDrawRange(0, low ? Math.max(1000, Math.floor(this.vertexCount * 0.35)) : Infinity);
    }
    this.renderer.setPixelRatio(this.basePR * (low ? this.prScale : 1));
    const c = this.container;
    this.renderer.setSize(c.clientWidth, c.clientHeight, false);
  }

  private requestRender = (): void => {
    if (this.raf || this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
  };

  private frame = (t: number): void => {
    this.raf = 0;
    if (this.disposed) return;
    const moving = this.controls.update(); // true while damping or user input changes the camera
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.renderer.setViewport(0, 0, w, h);
    this.renderer.setScissorTest(false);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if (this.axesOn && w > 360) { // orientation gizmo, drawn in a small corner viewport
      const S = 84, pad = 14;
      const dir = this.camera.position.clone().sub(this.controls.target).normalize().multiplyScalar(3);
      this.gizmoCam.position.copy(dir);
      this.gizmoCam.up.copy(this.camera.up);
      this.gizmoCam.lookAt(0, 0, 0);
      this.renderer.setScissorTest(true);
      this.renderer.setViewport(pad, pad, S, S);
      this.renderer.setScissor(pad, pad, S, S);
      this.renderer.clearDepth();
      this.renderer.render(this.gizmoScene, this.gizmoCam);
      this.renderer.setScissorTest(false);
    }
    if (this.lastFrame) {
      this.frameTimes.push(t - this.lastFrame);
      if (this.frameTimes.length >= 20) {
        const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
        this.frameTimes.length = 0;
        if (this.interacting) {
          // adaptive resolution: back off when frames are slow (integrated GPUs)
          const before = this.prScale;
          if (avg > 45) this.prScale = Math.max(0.5, this.prScale - 0.125);
          else if (avg < 24) this.prScale = Math.min(1, this.prScale + 0.125);
          if (before !== this.prScale) this.applyLod(true);
        }
        this.onFps?.(1000 / avg);
      }
    }
    this.lastFrame = moving || this.interacting ? t : 0;
    if (moving || this.interacting) this.requestRender();
  };
}
