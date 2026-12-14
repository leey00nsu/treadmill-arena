import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPixelatedPass } from "three/addons/postprocessing/RenderPixelatedPass.js";

// WebGL's viewport starts at the bottom left of the actual drawing buffer.
// The fallback buffer can be smaller than the CSS canvas, even at high DPR.
export function landingBounds(canvas: Pick<HTMLCanvasElement, "width" | "height" | "clientWidth" | "clientHeight">,
  x: number, y: number, w: number, h: number) {
  const sx = canvas.clientWidth / canvas.width;
  const sy = canvas.clientHeight / canvas.height;
  return { left: x * sx, right: (x + w) * sx, top: (canvas.height - y - h) * sy, bottom: (canvas.height - y) * sy };
}

export function createRenderer(canvas: HTMLCanvasElement, scene: THREE.Scene) {
  const context = canvas.getContext("webgl2", { antialias: false, alpha: false });
  if (!context) throw new Error("WebGL 2를 사용할 수 없습니다.");
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  let shaderFailed = false;
  renderer.debug.onShaderError = () => { shaderFailed = true; };
  let composer: EffectComposer | undefined;
  let pass: RenderPixelatedPass | undefined;
  let output: OutputPass | undefined;
  let size = "";
  let simple = !context.getExtension("EXT_color_buffer_float") && !context.getExtension("EXT_color_buffer_half_float");

  let inset: THREE.WebGLRenderTarget | undefined;
  let quad: FullScreenQuad | undefined;

  // 동일한 프레임과 WebGL 컨텍스트를 사용한다. 작은 보조 화면은 최근접 확대한다.
  function showLanding(camera: THREE.OrthographicCamera) {
    const scale = canvas.width / canvas.clientWidth;
    const margin = Math.max(2, Math.round(6 * scale));
    // 가로로 돌린 휴대폰에서도 레이서와 이름표가 함께 들어갈 공간을 남긴다.
    const preferred = THREE.MathUtils.clamp(canvas.height * 0.39, 100 * scale, 180 * scale);
    const w = Math.round(Math.min(canvas.width * 0.31, canvas.height * 0.68, preferred));
    const h = Math.round(w * camera.top / camera.right);
    if (w < 2 || h < 2) return;
    const pixels = Math.min(1, 1 / scale);
    if (!inset) {
      inset = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      quad = new FullScreenQuad(new THREE.MeshBasicMaterial({ map: inset.texture, depthTest: false, depthWrite: false }));
    }
    inset.setSize(Math.round(w * pixels), Math.round(h * pixels));
    const clear = renderer.getClearColor(new THREE.Color());
    try {
      renderer.setRenderTarget(inset);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.setScissorTest(true);
      const border = Math.max(1, Math.round(2 * scale));
      renderer.setScissor(margin - border, margin - border, w + 2 * border, h + 2 * border);
      renderer.setClearColor(0xffd43b);
      renderer.clear();
      renderer.setViewport(margin, margin, w, h);
      renderer.setScissor(margin, margin, w, h);
      quad!.render(renderer);
      return landingBounds(canvas, margin, margin, w, h);
    } finally {
      renderer.setRenderTarget(null);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, canvas.width, canvas.height);
      renderer.setClearColor(clear);
    }
  }

  function dropPasses() {
    composer?.dispose();
    pass?.dispose();
    output?.dispose();
    composer = pass = output = undefined;
  }

  function render(camera: THREE.Camera, width: number, height: number, close: boolean, sign?: THREE.Mesh) {
    const dpr = Math.min(window.devicePixelRatio, 2);
    const cssPixel = width < 540 ? (close ? 2 : 1) : (close ? 3 : 2);
    const pixel = Math.max(1, Math.round(cssPixel * dpr));
    const w = Math.max(pixel, Math.round(width * dpr));
    const h = Math.max(pixel, Math.round(height * dpr));
    const next = [w, h, pixel].join("/");
    // RenderPixelatedPass의 색상과 법선 패스가 같은 그림자 맵을 공유한다.
    renderer.shadowMap.needsUpdate = true;
    if (!simple) {
      try {
        if (!composer || !pass) {
          composer = new EffectComposer(renderer);
          pass = new RenderPixelatedPass(pixel, scene, camera, { depthEdgeStrength: 0.72, normalEdgeStrength: 0.34 });
          output = new OutputPass();
          composer.addPass(pass);
          composer.addPass(output);
        }
        pass.camera = camera;
        if (next !== size) {
          renderer.setSize(w, h, false);
          pass.pixelSize = pixel;
          composer.setSize(w, h);
          size = next;
        }
        composer.render();
        if (sign && pixel > 1) {
          // Restore native texel detail on this overhead mesh after pixelation.
          // Same world transform, camera and canvas. No HUD or second viewport.
          renderer.autoClear = false;
          try {
            renderer.clearDepth();
            renderer.render(sign, camera);
          } finally {
            renderer.autoClear = true;
          }
        }
        if (shaderFailed) throw new Error("픽셀 셰이더를 초기화할 수 없습니다.");
        return;
      } catch (error) {
        if (renderer.getContext().isContextLost()) throw error;
        scene.overrideMaterial = null;
        renderer.setRenderTarget(null);
        dropPasses();
        simple = true;
        shaderFailed = false;
        size = "";
      }
    }
    // 캔버스의 CSS 크기는 그대로 두고 최근접 확대한다.
    if (next !== size) {
      renderer.setSize(Math.floor(w / pixel), Math.floor(h / pixel), false);
      size = next;
    }
    renderer.render(scene, camera);
    if (shaderFailed) throw new Error("3D 장면을 그릴 수 없습니다.");
  }

  return {
    render,
    showLanding,
    dispose() {
      inset?.dispose();
      quad?.material.dispose();
      quad?.dispose();
      dropPasses();
      renderer.dispose();
      if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    },
  };
}
