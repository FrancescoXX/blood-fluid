(() => {
  "use strict";

  const canvas = document.getElementById("view");
  const boot = document.getElementById("boot");
  const errorBox = document.getElementById("error");
  const fpsEl = document.getElementById("fps");
  const wasmEl = document.getElementById("wasm-size");

  const OP = {
    CLEAR: 1, ADVECT_VEL: 2, CURL: 3, VORTICITY: 4, VISCOSITY: 5,
    DIVERGENCE: 6, PRESSURE_CLEAR: 7, PRESSURE: 8, GRADIENT: 9,
    ADVECT_DYE: 10, SPLAT_VEL: 11, SPLAT_DYE: 12, BLOOM: 13, SUNRAYS: 14, DISPLAY: 15,
  };

  function showError(msg) {
    boot.classList.add("hidden");
    errorBox.classList.remove("hidden");
    errorBox.textContent = msg;
  }

  async function loadWasm() {
    const res = await fetch("./fluid.wasm");
    if (!res.ok) throw new Error("Could not load fluid.wasm");
    const bytes = await res.arrayBuffer();
    wasmEl.textContent = "WASM " + (bytes.byteLength / 1024).toFixed(1) + " KB";
    const { instance } = await WebAssembly.instantiate(bytes, {});
    const exp = instance.exports;
    if (exp.__wasm_call_ctors) exp.__wasm_call_ctors();
    return exp;
  }

  function createGL() {
    const gl = canvas.getContext("webgl2", {
      alpha: false, antialias: false, depth: true, stencil: false,
      premultipliedAlpha: false, preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("WebGL2 is required.");
    return {
      gl,
      colorFloat: !!gl.getExtension("EXT_color_buffer_float"),
      floatLinear: !!gl.getExtension("OES_texture_float_linear"),
    };
  }

  function compile(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error("Shader compile failed: " + log);
    }
    return sh;
  }

  function program(gl, vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, "aPosition");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error("Program link failed: " + gl.getProgramInfoLog(p));
    }
    const uniforms = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i);
      uniforms[info.name] = gl.getUniformLocation(p, info.name);
    }
    return { p, uniforms, bind() { gl.useProgram(p); } };
  }

  const VS = `#version 300 es
  precision highp float;
  layout(location=0) in vec2 aPosition;
  out vec2 vUv;
  out vec2 vL;
  out vec2 vR;
  out vec2 vT;
  out vec2 vB;
  uniform vec2 uTexel;
  void main() {
    vUv = aPosition * 0.5 + 0.5;
    vL = vUv - vec2(uTexel.x, 0.0);
    vR = vUv + vec2(uTexel.x, 0.0);
    vT = vUv + vec2(0.0, uTexel.y);
    vB = vUv - vec2(0.0, uTexel.y);
    gl_Position = vec4(aPosition, 0.0, 1.0);
  }`;

  const FS_CLEAR = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uTex;
  uniform float uValue;
  out vec4 o;
  void main() { o = uValue * texture(uTex, vUv); }`;

  const FS_COPY = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uTex;
  out vec4 o;
  void main() { o = texture(uTex, vUv); }`;

  const FS_SPLAT = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uTarget;
  uniform float uAspect;
  uniform vec3 uColor;
  uniform vec2 uPoint;
  uniform float uRadius;
  out vec4 o;
  void main() {
    vec2 p = vUv - uPoint;
    p.x *= uAspect;
    vec3 splat = exp(-dot(p, p) / max(uRadius, 0.0001)) * uColor;
    vec3 base = texture(uTarget, vUv).xyz;
    o = vec4(base + splat, 1.0);
  }`;

  const FS_ADVECT = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uVelocity;
  uniform sampler2D uSource;
  uniform vec2 uTexel;
  uniform float uDt;
  uniform float uDissipation;
  out vec4 o;
  void main() {
    vec2 coord = vUv - uDt * texture(uVelocity, vUv).xy * uTexel;
    vec4 result = texture(uSource, coord);
    float decay = 1.0 + uDissipation * uDt;
    o = result / decay;
  }`;

  const FS_CURL = `#version 300 es
  precision highp float;
  in vec2 vUv; in vec2 vL; in vec2 vR; in vec2 vT; in vec2 vB;
  uniform sampler2D uVelocity;
  out vec4 o;
  void main() {
    float L = texture(uVelocity, vL).y;
    float R = texture(uVelocity, vR).y;
    float T = texture(uVelocity, vT).x;
    float B = texture(uVelocity, vB).x;
    o = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
  }`;

  const FS_VORT = `#version 300 es
  precision highp float;
  in vec2 vUv; in vec2 vL; in vec2 vR; in vec2 vT; in vec2 vB;
  uniform sampler2D uVelocity;
  uniform sampler2D uCurl;
  uniform float uCurlAmt;
  uniform float uDt;
  out vec4 o;
  void main() {
    float L = texture(uCurl, vL).x;
    float R = texture(uCurl, vR).x;
    float T = texture(uCurl, vT).x;
    float B = texture(uCurl, vB).x;
    float C = texture(uCurl, vUv).x;
    vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
    force /= length(force) + 0.0001;
    force *= uCurlAmt * C;
    force.y *= -1.0;
    vec2 velocity = texture(uVelocity, vUv).xy + force * uDt;
    velocity = clamp(velocity, -1000.0, 1000.0);
    o = vec4(velocity, 0.0, 1.0);
  }`;

  const FS_VISC = `#version 300 es
  precision highp float;
  in vec2 vUv; in vec2 vL; in vec2 vR; in vec2 vT; in vec2 vB;
  uniform sampler2D uVelocity;
  uniform float uVisc;
  out vec4 o;
  void main() {
    vec2 c = texture(uVelocity, vUv).xy;
    vec2 avg = 0.25 * (
      texture(uVelocity, vL).xy + texture(uVelocity, vR).xy +
      texture(uVelocity, vT).xy + texture(uVelocity, vB).xy
    );
    o = vec4(mix(c, avg, clamp(uVisc, 0.0, 0.55)), 0.0, 1.0);
  }`;

  const FS_DIV = `#version 300 es
  precision highp float;
  in vec2 vUv; in vec2 vL; in vec2 vR; in vec2 vT; in vec2 vB;
  uniform sampler2D uVelocity;
  out vec4 o;
  void main() {
    float L = texture(uVelocity, vL).x;
    float R = texture(uVelocity, vR).x;
    float T = texture(uVelocity, vT).y;
    float B = texture(uVelocity, vB).y;
    vec2 C = texture(uVelocity, vUv).xy;
    if (vL.x < 0.0) L = -C.x;
    if (vR.x > 1.0) R = -C.x;
    if (vT.y > 1.0) T = -C.y;
    if (vB.y < 0.0) B = -C.y;
    o = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
  }`;

  const FS_PRESS = `#version 300 es
  precision highp float;
  in vec2 vUv; in vec2 vL; in vec2 vR; in vec2 vT; in vec2 vB;
  uniform sampler2D uPressure;
  uniform sampler2D uDivergence;
  out vec4 o;
  void main() {
    float L = texture(uPressure, vL).x;
    float R = texture(uPressure, vR).x;
    float T = texture(uPressure, vT).x;
    float B = texture(uPressure, vB).x;
    float div = texture(uDivergence, vUv).x;
    o = vec4((L + R + B + T - div) * 0.25, 0.0, 0.0, 1.0);
  }`;

  const FS_GRAD = `#version 300 es
  precision highp float;
  in vec2 vUv; in vec2 vL; in vec2 vR; in vec2 vT; in vec2 vB;
  uniform sampler2D uPressure;
  uniform sampler2D uVelocity;
  out vec4 o;
  void main() {
    float L = texture(uPressure, vL).x;
    float R = texture(uPressure, vR).x;
    float T = texture(uPressure, vT).x;
    float B = texture(uPressure, vB).x;
    vec2 velocity = texture(uVelocity, vUv).xy - vec2(R - L, T - B);
    o = vec4(velocity, 0.0, 1.0);
  }`;

  const FS_BLOOM_PRE = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uTex;
  uniform float uThreshold;
  out vec4 o;
  void main() {
    vec3 c = texture(uTex, vUv).rgb;
    float br = max(c.r, max(c.g, c.b));
    float knee = 0.6;
    float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee);
    soft = soft * soft / (4.0 * knee + 0.0001);
    float contrib = max(soft, br - uThreshold) / max(br, 0.0001);
    o = vec4(c * contrib, 1.0);
  }`;

  const FS_HEIGHT = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uTex;
  out vec4 o;
  void main() {
    float dens = length(texture(uTex, vUv).rgb);
    o = vec4(dens, dens, dens, 1.0);
  }`;

  const FS_BLUR = `#version 300 es
  precision highp float;
  in vec2 vUv; in vec2 vL; in vec2 vR; in vec2 vT; in vec2 vB;
  uniform sampler2D uTex;
  out vec4 o;
  void main() {
    vec4 s = texture(uTex, vL) + texture(uTex, vR) + texture(uTex, vT) + texture(uTex, vB);
    o = s * 0.25;
  }`;

  const FS_SUN_MASK = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uTex;
  out vec4 o;
  void main() {
    vec4 c = texture(uTex, vUv);
    float br = max(c.r, max(c.g, c.b));
    o = vec4(c.rgb, 1.0 - clamp(br * 18.0, 0.0, 0.82));
  }`;

  const FS_SUN = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uTex;
  uniform float uWeight;
  out vec4 o;
  void main() {
    vec2 coord = vUv;
    vec2 dir = (vUv - 0.5) * 0.3 / 16.0;
    float decay = 1.0;
    float color = texture(uTex, vUv).a;
    for (int i = 0; i < 16; i++) {
      coord -= dir;
      color += texture(uTex, coord).a * decay * uWeight;
      decay *= 0.95;
    }
    o = vec4(color * 0.7, 0.0, 0.0, 1.0);
  }`;

  const FS_DISPLAY2D = `#version 300 es
  precision highp float;
  in vec2 vUv; in vec2 vL; in vec2 vR; in vec2 vT; in vec2 vB;
  uniform sampler2D uDye;
  uniform sampler2D uBloom;
  uniform sampler2D uSun;
  uniform vec2 uTexel;
  uniform vec3 uBg;
  uniform float uShading;
  uniform float uBloomOn;
  uniform float uSunOn;
  uniform float uSpecular;
  uniform float uSss;
  uniform float uBloomIntensity;
  uniform float uTime;
  out vec4 o;
  vec3 tonemap(vec3 c) {
    c = max(c, vec3(0.0));
    return c / (c + vec3(0.78));
  }
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  void main() {
    vec3 c = texture(uDye, vUv).rgb;
    vec3 lc = texture(uDye, vL).rgb;
    vec3 rc = texture(uDye, vR).rgb;
    vec3 tc = texture(uDye, vT).rgb;
    vec3 bc = texture(uDye, vB).rgb;
    float dx = length(rc) - length(lc);
    float dy = length(tc) - length(bc);
    vec3 n = normalize(vec3(dx * 2.2, dy * 2.2, max(length(uTexel) * 16.0, 0.08)));
    vec3 l = normalize(vec3(0.25, 0.45, 0.86));
    vec3 v = vec3(0.0, 0.0, 1.0);
    vec3 h = normalize(l + v);
    float diff = clamp(dot(n, l) * 0.45 + 0.62, 0.42, 1.12);
    float spec = pow(max(dot(n, h), 0.0), 36.0) * uSpecular * 0.28;
    float dens = length(c);
    vec3 sss = c * dens * uSss * 0.22;
    if (uShading > 0.5) c = c * diff + vec3(spec) + sss;
    float rays = uSunOn > 0.5 ? texture(uSun, vUv).r : 1.0;
    c *= rays;
    if (uBloomOn > 0.5) {
      vec3 bloom = texture(uBloom, vUv).rgb * uBloomIntensity;
      bloom += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
      c += bloom * rays;
    }
    float vig = smoothstep(1.25, 0.28, length(vUv - 0.5));
    c = mix(uBg, c, clamp(dens * 1.7 + 0.04, 0.0, 1.0));
    c *= vig;
    c += (hash(gl_FragCoord.xy + 19.0) - 0.5) / 255.0;
    c = tonemap(c);
    c = pow(c, vec3(0.92));
    o = vec4(c, 1.0);
  }`;

  const VS_MESH = `#version 300 es
  precision highp float;
  layout(location=0) in vec2 aGrid;
  uniform sampler2D uDye;
  uniform sampler2D uHeightMap;
  uniform mat4 uViewProj;
  uniform float uHeight;
  uniform vec2 uTexel;
  out vec2 vUv;
  out vec3 vWorld;
  out vec3 vNormal;
  out float vDens;
  float heightAt(vec2 uv) {
    float dens = texture(uHeightMap, uv).r;
    return (1.0 - exp(-dens * 0.42)) * uHeight;
  }
  void main() {
    vUv = aGrid;
    float h = heightAt(aGrid);
    float hL = heightAt(aGrid - vec2(uTexel.x, 0.0));
    float hR = heightAt(aGrid + vec2(uTexel.x, 0.0));
    float hB = heightAt(aGrid - vec2(0.0, uTexel.y));
    float hT = heightAt(aGrid + vec2(0.0, uTexel.y));
    vNormal = normalize(vec3(hL - hR, 2.0 * uTexel.x * 3.5, hB - hT));
    vWorld = vec3(aGrid.x * 2.0 - 1.0, h, aGrid.y * 2.0 - 1.0);
    vDens = length(texture(uDye, aGrid).rgb);
    gl_Position = uViewProj * vec4(vWorld, 1.0);
  }`;

  const FS_MESH = `#version 300 es
  precision highp float;
  in vec2 vUv;
  in vec3 vWorld;
  in vec3 vNormal;
  in float vDens;
  uniform sampler2D uDye;
  uniform sampler2D uBloom;
  uniform sampler2D uSun;
  uniform sampler2D uHeightMap;
  uniform vec2 uTexel;
  uniform float uHeight;
  uniform vec3 uEye;
  uniform vec3 uBg;
  uniform float uShading;
  uniform float uBloomOn;
  uniform float uSunOn;
  uniform float uSpecular;
  uniform float uSss;
  uniform float uBloomIntensity;
  uniform float uTime;
  out vec4 o;
  vec3 tonemap(vec3 c) {
    c = max(c, vec3(0.0));
    return c / (c + vec3(0.74));
  }
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float heightAt(vec2 uv) {
    float dens = texture(uHeightMap, uv).r;
    return (1.0 - exp(-dens * 0.42)) * uHeight;
  }
  void main() {
    vec3 dye = texture(uDye, vUv).rgb;
    float cover = clamp(vDens * 0.85, 0.0, 1.0);
    vec3 body = mix(uBg * 1.35 + vec3(0.012, 0.006, 0.01), dye, cover);
    float hL = heightAt(vUv - vec2(uTexel.x * 2.5, 0.0));
    float hR = heightAt(vUv + vec2(uTexel.x * 2.5, 0.0));
    float hB = heightAt(vUv - vec2(0.0, uTexel.y * 2.5));
    float hT = heightAt(vUv + vec2(0.0, uTexel.y * 2.5));
    vec3 n = normalize(vec3(hL - hR, 0.085, hB - hT));
    vec3 l = normalize(vec3(0.42, 0.88, 0.22));
    vec3 v = normalize(uEye - vWorld);
    vec3 h = normalize(l + v);
    float diff = clamp(dot(n, l) * 0.55 + 0.48, 0.28, 1.15);
    float spec = pow(max(dot(n, h), 0.0), 36.0) * uSpecular * 0.55;
    float fres = pow(1.0 - max(dot(n, v), 0.0), 2.6);
    vec3 sss = dye * cover * uSss * 0.45;
    vec3 c = body;
    if (uShading > 0.5) {
      c = body * diff + vec3(spec) * (0.45 + fres * 0.8) + sss + body * fres * 0.22;
    }
    float rays = uSunOn > 0.5 ? texture(uSun, vUv).r : 1.0;
    c *= mix(0.82, rays, 0.7);
    if (uBloomOn > 0.5) {
      vec3 bloom = texture(uBloom, vUv).rgb * uBloomIntensity;
      bloom += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
      c += bloom * 0.9;
    }
    float edge = smoothstep(0.0, 0.04, vUv.x) * smoothstep(0.0, 0.04, vUv.y)
               * smoothstep(0.0, 0.04, 1.0 - vUv.x) * smoothstep(0.0, 0.04, 1.0 - vUv.y);
    c = mix(uBg * 0.45, c, edge);
    c += (hash(gl_FragCoord.xy + 7.0) - 0.5) / 255.0;
    c = tonemap(c);
    o = vec4(c, 1.0);
  }`;

  const VS_BG = `#version 300 es
  precision highp float;
  layout(location=0) in vec2 aPosition;
  out vec2 vUv;
  void main() {
    vUv = aPosition * 0.5 + 0.5;
    gl_Position = vec4(aPosition, 0.999, 1.0);
  }`;

  const FS_BG = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform vec3 uBg;
  uniform float uTime;
  out vec4 o;
  void main() {
    vec2 p = vUv - 0.5;
    float r = length(p);
    vec3 col = uBg + vec3(0.04, 0.01, 0.02) * (1.0 - r);
    col += 0.015 * sin(uTime * 0.2 + vUv.x * 8.0);
    o = vec4(col, 1.0);
  }`;


  function createFBO(gl, w, h, internalFormat, format, type, filter) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error("Framebuffer incomplete: " + status);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return {
      tex, fbo, width: w, height: h, texelX: 1 / w, texelY: 1 / h,
      attach(unit) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        return unit;
      },
    };
  }

  function createDouble(gl, w, h, internalFormat, format, type, filter) {
    let a = createFBO(gl, w, h, internalFormat, format, type, filter);
    let b = createFBO(gl, w, h, internalFormat, format, type, filter);
    return {
      width: w, height: h, texelX: 1 / w, texelY: 1 / h,
      get read() { return a; },
      get write() { return b; },
      swap() { const t = a; a = b; b = t; },
      destroy() { destroyFBO(gl, a); destroyFBO(gl, b); },
    };
  }

  function destroyFBO(gl, target) {
    if (!target) return;
    gl.deleteTexture(target.tex);
    gl.deleteFramebuffer(target.fbo);
  }

  function view(exp, ptr, n) {
    return new Float32Array(exp.memory.buffer, ptr, n);
  }

  async function main() {
    const exp = await loadWasm();
    const coarse = window.matchMedia("(pointer: coarse)").matches ? 1 : 0;
    const mobile = exp.fluid_classify_mobile(window.innerWidth, window.innerHeight, coarse);
    const { gl, colorFloat, floatLinear } = createGL();

    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]), gl.STATIC_DRAW);
    const quadIdx = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadIdx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);

    const programs = {
      clear: program(gl, VS, FS_CLEAR),
      copy: program(gl, VS, FS_COPY),
      splat: program(gl, VS, FS_SPLAT),
      advect: program(gl, VS, FS_ADVECT),
      curl: program(gl, VS, FS_CURL),
      vort: program(gl, VS, FS_VORT),
      visc: program(gl, VS, FS_VISC),
      div: program(gl, VS, FS_DIV),
      press: program(gl, VS, FS_PRESS),
      grad: program(gl, VS, FS_GRAD),
      bloomPre: program(gl, VS, FS_BLOOM_PRE),
      blur: program(gl, VS, FS_BLUR),
      height: program(gl, VS, FS_HEIGHT),
      sunMask: program(gl, VS, FS_SUN_MASK),
      sun: program(gl, VS, FS_SUN),
      display2d: program(gl, VS, FS_DISPLAY2D),
      mesh: program(gl, VS_MESH, FS_MESH),
      bg: program(gl, VS_BG, FS_BG),
    };

    const internalRGBA = colorFloat ? gl.RGBA16F : gl.RGBA8;
    const internalRG = colorFloat ? gl.RG16F : gl.RG8;
    const internalR = colorFloat ? gl.R16F : gl.R8;
    const type = colorFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    const filter = floatLinear || !colorFloat ? gl.LINEAR : gl.NEAREST;

    let dye, velocity, divergence, curl, pressure, bloom, sunrays, sunTmp, heightA, heightB;
    let bloomChain = [];
    let heightPasses = 5;
    const meshBuf = gl.createBuffer();
    const meshIdx = gl.createBuffer();
    let meshCount = 0;
    let meshGrid = 0;

    const fitPtr = exp.blood_alloc(16, 16) >>> 0;
    function fitRes(base) {
      exp.fluid_fit_res(base, canvas.width, canvas.height, fitPtr, 2);
      const fit = view(exp, fitPtr, 2);
      return { width: fit[0] | 0, height: fit[1] | 0 };
    }

    function destroySimTargets() {
      if (dye) dye.destroy();
      if (velocity) velocity.destroy();
      if (pressure) pressure.destroy();
      destroyFBO(gl, divergence);
      destroyFBO(gl, curl);
      destroyFBO(gl, bloom);
      destroyFBO(gl, sunrays);
      destroyFBO(gl, sunTmp);
      destroyFBO(gl, heightA);
      destroyFBO(gl, heightB);
      for (const f of bloomChain) destroyFBO(gl, f);
      bloomChain = [];
    }

    const meshVertPtr = exp.blood_alloc(145 * 145 * 2 * 4, 16) >>> 0;
    const meshIdxPtr = exp.blood_alloc(144 * 144 * 6 * 4, 16) >>> 0;

    function buildMesh(grid) {
      if (grid === meshGrid && meshCount) return;
      meshGrid = grid;
      const vertFloats = exp.fluid_mesh_vert_floats(grid) >>> 0;
      const indexCount = exp.fluid_mesh_index_count(grid) >>> 0;
      exp.fluid_mesh_verts(grid, meshVertPtr, vertFloats);
      exp.fluid_mesh_indices(grid, meshIdxPtr, indexCount);
      const verts = view(exp, meshVertPtr, vertFloats).slice();
      const idxF = view(exp, meshIdxPtr, indexCount);
      const idx = new Uint32Array(indexCount);
      for (let i = 0; i < indexCount; i++) idx[i] = idxF[i];
      gl.bindBuffer(gl.ARRAY_BUFFER, meshBuf);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, meshIdx);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      meshCount = indexCount;
    }

    function initFBOs() {
      destroySimTargets();
      heightPasses = exp.fluid_blur_passes(handle) >>> 0;
      const sim = fitRes(exp.fluid_sim_res(handle) >>> 0);
      const dyeR = fitRes(exp.fluid_dye_res(handle) >>> 0);
      dye = createDouble(gl, dyeR.width, dyeR.height, internalRGBA, gl.RGBA, type, filter);
      velocity = createDouble(gl, sim.width, sim.height, internalRG, gl.RG, type, filter);
      divergence = createFBO(gl, sim.width, sim.height, internalR, gl.RED, type, gl.NEAREST);
      curl = createFBO(gl, sim.width, sim.height, internalR, gl.RED, type, gl.NEAREST);
      pressure = createDouble(gl, sim.width, sim.height, internalR, gl.RED, type, gl.NEAREST);
      const bres = fitRes(exp.fluid_bloom_res(handle) >>> 0);
      bloom = createFBO(gl, bres.width, bres.height, internalRGBA, gl.RGBA, type, filter);
      const bloomIters = exp.fluid_bloom_iters(handle) >>> 0;
      for (let i = 0; i < bloomIters; i++) {
        const w = bres.width >> (i + 1);
        const h = bres.height >> (i + 1);
        if (w < 2 || h < 2) break;
        bloomChain.push(createFBO(gl, w, h, internalRGBA, gl.RGBA, type, filter));
      }
      const sres = fitRes(exp.fluid_sun_res(handle) >>> 0);
      sunrays = createFBO(gl, sres.width, sres.height, internalR, gl.RED, type, filter);
      sunTmp = createFBO(gl, sres.width, sres.height, internalRGBA, gl.RGBA, type, filter);
      const hres = fitRes(exp.fluid_height_res(handle) >>> 0);
      heightA = createFBO(gl, hres.width, hres.height, internalR, gl.RED, type, filter);
      heightB = createFBO(gl, hres.width, hres.height, internalR, gl.RED, type, filter);
      buildMesh(exp.fluid_mesh_grid(handle) >>> 0);
    }

    function updateHeight() {
      programs.height.bind();
      setTexel(programs.height, dye.texelX, dye.texelY);
      gl.uniform1i(programs.height.uniforms.uTex, dye.read.attach(0));
      blit(heightA);
      programs.blur.bind();
      let src = heightA;
      let dst = heightB;
      for (let i = 0; i < heightPasses; i++) {
        setTexel(programs.blur, src.texelX * (1.0 + i * 0.35), src.texelY * (1.0 + i * 0.35));
        gl.uniform1i(programs.blur.uniforms.uTex, src.attach(0));
        blit(dst);
        const tmp = src; src = dst; dst = tmp;
      }
      heightA = src;
      heightB = dst;
    }

    function bindQuad() {
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadIdx);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    }

    function blit(target) {
      bindQuad();
      if (!target) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
        gl.viewport(0, 0, target.width, target.height);
      }
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    }

    function setTexel(prog, x, y) {
      if (prog.uniforms.uTexel) gl.uniform2f(prog.uniforms.uTexel, x, y);
    }

    const backPtr = exp.blood_alloc(16, 16) >>> 0;
    function resizeCanvas() {
      const cssW = canvas.clientWidth || window.innerWidth;
      const cssH = canvas.clientHeight || window.innerHeight;
      exp.fluid_backing(handle, cssW, cssH, window.devicePixelRatio || 1, backPtr, 2);
      const back = view(exp, backPtr, 2);
      const w = Math.max(1, back[0] | 0);
      const h = Math.max(1, back[1] | 0);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        return true;
      }
      return false;
    }

    const handle = exp.fluid_init(
      canvas.clientWidth || window.innerWidth,
      canvas.clientHeight || window.innerHeight,
      mobile,
      (Math.random() * 1e9) >>> 0,
    );
    exp.fluid_boot_hud(handle, window.innerWidth, window.innerHeight);
    const forcedQuality = new URLSearchParams(location.search).get("quality");
    if (forcedQuality !== null && forcedQuality !== "") {
      exp.fluid_lock_quality(handle, Math.max(0, Math.min(3, Number(forcedQuality) | 0)));
    }
    resizeCanvas();
    initFBOs();

    const CMD_CAP = 8192;
    const cmdPtr = exp.blood_alloc(CMD_CAP * 4, 16) >>> 0;
    const uiPtr = exp.blood_alloc(64, 16) >>> 0;

    let lastDisplay = {
      mode3d: 1, shading: 1, bloomOn: 1, sunOn: 1,
      specular: 1.3, sss: 0.8, height: 0.4,
      bg: [0.01, 0.0, 0.01], eye: [0, 1.5, 2], time: 0, aspect: 1,
      threshold: 0.3, viewProj: new Float32Array(16), bloomIntensity: 0.9,
    };

    function exec(cmds) {
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      let i = 0;
      while (i < cmds.length) {
        const op = cmds[i++] | 0;
        const argc = cmds[i++] | 0;
        const a = cmds.subarray(i, i + argc);
        i += argc;
        switch (op) {
          case OP.CLEAR: {
            gl.bindFramebuffer(gl.FRAMEBUFFER, dye.write.fbo);
            gl.viewport(0, 0, dye.width, dye.height);
            gl.clearColor(0, 0, 0, 1);
            gl.clear(gl.COLOR_BUFFER_BIT);
            dye.swap();
            gl.bindFramebuffer(gl.FRAMEBUFFER, velocity.write.fbo);
            gl.viewport(0, 0, velocity.width, velocity.height);
            gl.clear(gl.COLOR_BUFFER_BIT);
            velocity.swap();
            break;
          }
          case OP.ADVECT_VEL: {
            programs.advect.bind();
            setTexel(programs.advect, velocity.texelX, velocity.texelY);
            gl.uniform1i(programs.advect.uniforms.uVelocity, velocity.read.attach(0));
            gl.uniform1i(programs.advect.uniforms.uSource, velocity.read.attach(0));
            gl.uniform1f(programs.advect.uniforms.uDt, a[0]);
            gl.uniform1f(programs.advect.uniforms.uDissipation, a[1]);
            blit(velocity.write);
            velocity.swap();
            break;
          }
          case OP.CURL: {
            programs.curl.bind();
            setTexel(programs.curl, velocity.texelX, velocity.texelY);
            gl.uniform1i(programs.curl.uniforms.uVelocity, velocity.read.attach(0));
            blit(curl);
            break;
          }
          case OP.VORTICITY: {
            programs.vort.bind();
            setTexel(programs.vort, velocity.texelX, velocity.texelY);
            gl.uniform1i(programs.vort.uniforms.uVelocity, velocity.read.attach(0));
            gl.uniform1i(programs.vort.uniforms.uCurl, curl.attach(1));
            gl.uniform1f(programs.vort.uniforms.uCurlAmt, a[0]);
            gl.uniform1f(programs.vort.uniforms.uDt, a[1]);
            blit(velocity.write);
            velocity.swap();
            break;
          }
          case OP.VISCOSITY: {
            const iters = Math.max(1, a[1] | 0);
            programs.visc.bind();
            setTexel(programs.visc, velocity.texelX, velocity.texelY);
            gl.uniform1f(programs.visc.uniforms.uVisc, a[0]);
            for (let k = 0; k < iters; k++) {
              gl.uniform1i(programs.visc.uniforms.uVelocity, velocity.read.attach(0));
              blit(velocity.write);
              velocity.swap();
            }
            break;
          }
          case OP.DIVERGENCE: {
            programs.div.bind();
            setTexel(programs.div, velocity.texelX, velocity.texelY);
            gl.uniform1i(programs.div.uniforms.uVelocity, velocity.read.attach(0));
            blit(divergence);
            break;
          }
          case OP.PRESSURE_CLEAR: {
            programs.clear.bind();
            setTexel(programs.clear, pressure.texelX, pressure.texelY);
            gl.uniform1i(programs.clear.uniforms.uTex, pressure.read.attach(0));
            gl.uniform1f(programs.clear.uniforms.uValue, a[0]);
            blit(pressure.write);
            pressure.swap();
            break;
          }
          case OP.PRESSURE: {
            const iters = Math.max(1, a[0] | 0);
            programs.press.bind();
            setTexel(programs.press, velocity.texelX, velocity.texelY);
            gl.uniform1i(programs.press.uniforms.uDivergence, divergence.attach(0));
            for (let k = 0; k < iters; k++) {
              gl.uniform1i(programs.press.uniforms.uPressure, pressure.read.attach(1));
              blit(pressure.write);
              pressure.swap();
            }
            break;
          }
          case OP.GRADIENT: {
            programs.grad.bind();
            setTexel(programs.grad, velocity.texelX, velocity.texelY);
            gl.uniform1i(programs.grad.uniforms.uPressure, pressure.read.attach(0));
            gl.uniform1i(programs.grad.uniforms.uVelocity, velocity.read.attach(1));
            blit(velocity.write);
            velocity.swap();
            break;
          }
          case OP.ADVECT_DYE: {
            programs.advect.bind();
            setTexel(programs.advect, velocity.texelX, velocity.texelY);
            gl.uniform1i(programs.advect.uniforms.uVelocity, velocity.read.attach(0));
            gl.uniform1i(programs.advect.uniforms.uSource, dye.read.attach(1));
            gl.uniform1f(programs.advect.uniforms.uDt, a[0]);
            gl.uniform1f(programs.advect.uniforms.uDissipation, a[1]);
            blit(dye.write);
            dye.swap();
            break;
          }
          case OP.SPLAT_VEL: {
            programs.splat.bind();
            setTexel(programs.splat, velocity.texelX, velocity.texelY);
            gl.uniform1i(programs.splat.uniforms.uTarget, velocity.read.attach(0));
            gl.uniform1f(programs.splat.uniforms.uAspect, canvas.width / canvas.height);
            gl.uniform3f(programs.splat.uniforms.uColor, a[2], a[3], 0);
            gl.uniform2f(programs.splat.uniforms.uPoint, a[0], a[1]);
            gl.uniform1f(programs.splat.uniforms.uRadius, a[4]);
            blit(velocity.write);
            velocity.swap();
            break;
          }
          case OP.SPLAT_DYE: {
            programs.splat.bind();
            setTexel(programs.splat, dye.texelX, dye.texelY);
            gl.uniform1i(programs.splat.uniforms.uTarget, dye.read.attach(0));
            gl.uniform1f(programs.splat.uniforms.uAspect, canvas.width / canvas.height);
            gl.uniform3f(programs.splat.uniforms.uColor, a[2] * 2.6, a[3] * 2.6, a[4] * 2.6);
            gl.uniform2f(programs.splat.uniforms.uPoint, a[0], a[1]);
            gl.uniform1f(programs.splat.uniforms.uRadius, a[5]);
            blit(dye.write);
            dye.swap();
            break;
          }
          case OP.BLOOM: {
            programs.bloomPre.bind();
            setTexel(programs.bloomPre, dye.texelX, dye.texelY);
            gl.uniform1i(programs.bloomPre.uniforms.uTex, dye.read.attach(0));
            gl.uniform1f(programs.bloomPre.uniforms.uThreshold, a[0]);
            blit(bloom);
            let last = bloom;
            programs.blur.bind();
            for (const dest of bloomChain) {
              setTexel(programs.blur, last.texelX, last.texelY);
              gl.uniform1i(programs.blur.uniforms.uTex, last.attach(0));
              blit(dest);
              last = dest;
            }
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE, gl.ONE);
            for (let k = bloomChain.length - 2; k >= 0; k--) {
              const base = bloomChain[k];
              setTexel(programs.blur, last.texelX, last.texelY);
              gl.uniform1i(programs.blur.uniforms.uTex, last.attach(0));
              blit(base);
              last = base;
            }
            setTexel(programs.blur, last.texelX, last.texelY);
            gl.uniform1i(programs.blur.uniforms.uTex, last.attach(0));
            blit(bloom);
            gl.disable(gl.BLEND);
            lastDisplay.bloomIntensity = a[1];
            break;
          }
          case OP.SUNRAYS: {
            programs.sunMask.bind();
            setTexel(programs.sunMask, dye.texelX, dye.texelY);
            gl.uniform1i(programs.sunMask.uniforms.uTex, dye.read.attach(0));
            blit(sunTmp);
            programs.sun.bind();
            setTexel(programs.sun, sunTmp.texelX, sunTmp.texelY);
            gl.uniform1i(programs.sun.uniforms.uTex, sunTmp.attach(0));
            gl.uniform1f(programs.sun.uniforms.uWeight, a[0]);
            blit(sunrays);
            break;
          }
          case OP.DISPLAY: {
            lastDisplay = {
              mode3d: a[0], shading: a[1], bloomOn: a[2], sunOn: a[3],
              specular: a[4], sss: a[5], height: a[6],
              bg: [a[7], a[8], a[9]],
              eye: [a[10], a[11], a[12]],
              time: a[13], aspect: a[14], threshold: a[15],
              viewProj: a.subarray(16, 32),
              bloomIntensity: lastDisplay.bloomIntensity || 0.9,
            };
            drawDisplay();
            break;
          }
          default:
            break;
        }
      }
    }

    function drawDisplay() {
      const d = lastDisplay;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(d.bg[0], d.bg[1], d.bg[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      if (d.mode3d > 0.5) {
        gl.disable(gl.DEPTH_TEST);
        programs.bg.bind();
        gl.uniform3f(programs.bg.uniforms.uBg, d.bg[0], d.bg[1], d.bg[2]);
        gl.uniform1f(programs.bg.uniforms.uTime, d.time);
        blit(null);

        updateHeight();
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        programs.mesh.bind();
        gl.bindBuffer(gl.ARRAY_BUFFER, meshBuf);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, meshIdx);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.uniform1i(programs.mesh.uniforms.uDye, dye.read.attach(0));
        gl.uniform1i(programs.mesh.uniforms.uBloom, bloom.attach(1));
        gl.uniform1i(programs.mesh.uniforms.uSun, sunrays.attach(2));
        gl.uniform1i(programs.mesh.uniforms.uHeightMap, heightA.attach(3));
        gl.uniformMatrix4fv(programs.mesh.uniforms.uViewProj, false, d.viewProj);
        gl.uniform1f(programs.mesh.uniforms.uHeight, d.height);
        gl.uniform2f(programs.mesh.uniforms.uTexel, heightA.texelX, heightA.texelY);
        gl.uniform3f(programs.mesh.uniforms.uEye, d.eye[0], d.eye[1], d.eye[2]);
        gl.uniform3f(programs.mesh.uniforms.uBg, d.bg[0], d.bg[1], d.bg[2]);
        gl.uniform1f(programs.mesh.uniforms.uShading, d.shading);
        gl.uniform1f(programs.mesh.uniforms.uBloomOn, d.bloomOn);
        gl.uniform1f(programs.mesh.uniforms.uSunOn, d.sunOn);
        gl.uniform1f(programs.mesh.uniforms.uSpecular, d.specular);
        gl.uniform1f(programs.mesh.uniforms.uSss, d.sss);
        gl.uniform1f(programs.mesh.uniforms.uBloomIntensity, d.bloomIntensity || 0.9);
        gl.uniform1f(programs.mesh.uniforms.uTime, d.time);
        gl.drawElements(gl.TRIANGLES, meshCount, gl.UNSIGNED_INT, 0);
        gl.disable(gl.DEPTH_TEST);
      } else {
        programs.display2d.bind();
        setTexel(programs.display2d, dye.texelX, dye.texelY);
        gl.uniform1i(programs.display2d.uniforms.uDye, dye.read.attach(0));
        gl.uniform1i(programs.display2d.uniforms.uBloom, bloom.attach(1));
        gl.uniform1i(programs.display2d.uniforms.uSun, sunrays.attach(2));
        gl.uniform3f(programs.display2d.uniforms.uBg, d.bg[0], d.bg[1], d.bg[2]);
        gl.uniform1f(programs.display2d.uniforms.uShading, d.shading);
        gl.uniform1f(programs.display2d.uniforms.uBloomOn, d.bloomOn);
        gl.uniform1f(programs.display2d.uniforms.uSunOn, d.sunOn);
        gl.uniform1f(programs.display2d.uniforms.uSpecular, d.specular);
        gl.uniform1f(programs.display2d.uniforms.uSss, d.sss);
        gl.uniform1f(programs.display2d.uniforms.uBloomIntensity, d.bloomIntensity || 0.9);
        gl.uniform1f(programs.display2d.uniforms.uTime, d.time);
        blit(null);
      }
    }

    const hud = document.getElementById("hud");
    const dock = document.getElementById("dock");
    function syncDockSpace() {
      const space = Math.ceil(window.innerHeight - dock.getBoundingClientRect().top + 10);
      document.documentElement.style.setProperty("--dock-space", space + "px");
    }

    function readUi() {
      exp.fluid_copy_ui(handle, uiPtr, 14);
      return view(exp, uiPtr, 14).slice();
    }

    function applyUi() {
      const ui = readUi();
      const preset = ui[0] | 0;
      document.querySelectorAll("#presets .chip").forEach((b) => {
        b.classList.toggle("active", Number(b.dataset.preset) === preset);
      });
      const setSlider = (id, label, value, digits) => {
        document.getElementById(id).value = value;
        document.getElementById(label).textContent = digits === 0 ? String(Math.round(value)) : value.toFixed(digits);
      };
      setSlider("sl-curl", "v-curl", ui[1], 0);
      setSlider("sl-visc", "v-visc", ui[2], 2);
      setSlider("sl-diss", "v-diss", ui[3], 2);
      setSlider("sl-splat", "v-splat", ui[4], 2);
      setSlider("sl-bloom", "v-bloom", ui[5], 2);
      const mode3d = ui[6] > 0.5;
      document.getElementById("btn-3d").classList.toggle("active", mode3d);
      document.getElementById("btn-3d").textContent = mode3d ? "3D orbit" : "2D flat";
      document.getElementById("btn-orbit").classList.toggle("active", ui[9] > 0.5);
      document.getElementById("btn-bloom").classList.toggle("active", ui[8] > 0.5);
      const paused = ui[7] > 0.5;
      document.getElementById("btn-pause").classList.toggle("active", paused);
      document.getElementById("btn-pause").textContent = paused ? "Resume" : "Pause";
      const collapsed = ui[10] > 0.5;
      hud.classList.toggle("collapsed", collapsed);
      document.getElementById("hud-toggle").textContent = collapsed ? "Show controls" : "Hide controls";
      document.getElementById("hud-toggle").setAttribute("aria-expanded", collapsed ? "false" : "true");
      document.getElementById("hint").textContent = ui[13] > 0.5
        ? "Drag to stir · two fingers to orbit and pinch · Burst for a splash"
        : "Drag to stir · Space or Burst · right-drag or two fingers to orbit · scroll to zoom";
      if (ui[11] > 0) fpsEl.textContent = Math.round(ui[11]) + " fps";
    }

    function syncCanvasRect() {
      const r = canvas.getBoundingClientRect();
      exp.fluid_set_canvas_rect(handle, r.left, r.top, r.width, r.height);
    }

    function pointerFlags(e) {
      let flags = 0;
      if (e.pointerType === "touch" || e.pointerType === "pen") flags |= 1;
      if (e.altKey) flags |= 2;
      return flags;
    }

    function forwardPointer(phase, e) {
      syncCanvasRect();
      exp.fluid_pointer_event(handle, phase, e.pointerId, e.clientX, e.clientY, e.button, pointerFlags(e), performance.now());
    }

    canvas.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      forwardPointer(0, e);
    });
    canvas.addEventListener("pointermove", (e) => forwardPointer(1, e));
    canvas.addEventListener("pointerup", (e) => forwardPointer(2, e));
    canvas.addEventListener("pointercancel", (e) => forwardPointer(2, e));
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      exp.fluid_wheel(handle, e.deltaY);
    }, { passive: false });

    window.addEventListener("keydown", (e) => {
      const key = e.key === " " || e.code === "Space" ? 32 : e.key.length === 1 ? e.key.charCodeAt(0) : 0;
      if (!key) return;
      if (key === 32) e.preventDefault();
      if (exp.fluid_key(handle, key)) applyUi();
    });

    function bindAction(id, action) {
      document.getElementById(id).addEventListener("click", () => {
        exp.fluid_ui_action(handle, action, 0);
        applyUi();
      });
    }
    bindAction("hud-toggle", 6);
    bindAction("btn-3d", 0);
    bindAction("btn-orbit", 1);
    bindAction("btn-burst", 2);
    bindAction("btn-bloom", 3);
    bindAction("btn-pause", 4);
    bindAction("btn-clear", 5);
    document.getElementById("presets").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-preset]");
      if (!btn) return;
      exp.fluid_ui_action(handle, 7, Number(btn.dataset.preset));
      applyUi();
    });

    function bindSlider(id, param) {
      document.getElementById(id).addEventListener("input", (e) => {
        exp.fluid_set_param(handle, param, parseFloat(e.target.value));
        applyUi();
      });
    }
    bindSlider("sl-curl", 0);
    bindSlider("sl-visc", 1);
    bindSlider("sl-diss", 3);
    bindSlider("sl-splat", 4);
    bindSlider("sl-bloom", 5);

    syncDockSpace();
    applyUi();

    let last = performance.now();
    let quality = exp.fluid_quality(handle) >>> 0;
    let running = true;
    const glErrors = [];

    function frame(now) {
      if (!running) return;
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      const flags = exp.fluid_note_frame(handle, now) >>> 0;
      const nextQuality = exp.fluid_quality(handle) >>> 0;
      if (nextQuality !== quality) {
        quality = nextQuality;
        resizeCanvas();
        initFBOs();
      } else if (resizeCanvas()) {
        initFBOs();
      }
      exp.fluid_resize(handle, canvas.clientWidth, canvas.clientHeight);
      const n = exp.fluid_tick(handle, dt);
      const copied = exp.fluid_copy_cmds(handle, cmdPtr, Math.min(n, CMD_CAP));
      exec(view(exp, cmdPtr, copied).slice());

      const err = gl.getError();
      if (err !== gl.NO_ERROR && glErrors.length < 8) {
        glErrors.push(err);
        console.error("WebGL error", err);
      }
      if (flags & 2) applyUi();
      requestAnimationFrame(frame);
    }

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) running = false;
      else if (!running) {
        running = true;
        last = performance.now();
        requestAnimationFrame(frame);
      }
    });
    window.addEventListener("resize", () => {
      exp.fluid_set_viewport(handle, window.innerWidth, window.innerHeight);
      exp.fluid_resize(handle, canvas.clientWidth, canvas.clientHeight);
      syncDockSpace();
      applyUi();
    });
    window.addEventListener("orientationchange", () => {
      setTimeout(() => {
        exp.fluid_set_viewport(handle, window.innerWidth, window.innerHeight);
        resizeCanvas();
        exp.fluid_resize(handle, canvas.clientWidth, canvas.clientHeight);
        initFBOs();
        syncDockSpace();
        applyUi();
      }, 120);
    });

    boot.classList.add("hidden");
    requestAnimationFrame(frame);
    window.__fluidDebug = { glErrors, exp, handle, quality: () => exp.fluid_quality(handle) >>> 0 };
  }

  main().catch((err) => {
    console.error(err);
    showError(err.message || String(err));
  });
})();
