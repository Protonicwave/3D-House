// Adds the light layers together on the graphics chip and applies Blender's finishing look.

import { LAYERS, SATURATION } from "./light.js";

// A finished frame keeps its brightness in full and its tint at half size, as the picture files do.
const GREY = "128.0 / 255.0"; // the tint of a colourless pixel

const HEADER = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform vec4 frame; // corner of the picture and its size, in screen pixels from the top left
uniform float stageHeight, opacity;
`;

// The sky's own colour, averaged along the top of the picture. source gives seen(across), the picture there.
const vertex = (source) => `${HEADER}
in vec2 spot;
flat out vec3 sky;
${source}
void main() {
  gl_Position = vec4(spot, 0.0, 1.0);
  sky = vec3(0.0);
  for (int i = 0; i < 16; i++) sky += seen((float(i) + 0.5) / 16.0) / 16.0;
}`;

// Above the picture the sky goes on, deeper overhead as a real one is, and melts into the clouds below.
const OVERHEAD = `
flat in vec3 sky;
vec3 overhead(vec3 seen) {
  float y = stageHeight - gl_FragCoord.y;
  float below = clamp((y - frame.y) / (0.26 * frame.w), 0.0, 1.0);
  float grey = (sky.r + sky.g + sky.b) / 3.0;
  float up = clamp(y / max(frame.y, 1.0), 0.0, 1.0);
  float depth = up < 0.75 ? mix(0.46, 0.62, up / 0.75) : mix(0.62, 0.74, up * 4.0 - 3.0);
  vec3 deep = mix(vec3(grey), sky, mix(2.2, 1.0, below)) * mix(depth, 0.8, below);
  // A little noise, so that the slow change of colour shows no steps.
  float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  return mix(seen, deep + noise / 255.0, 1.0 - below);
}`;

const SPLIT = `
vec4 split(vec3 seen, int part) {
  float brightness = dot(seen, vec3(0.299, 0.587, 0.114));
  if (part == 1) return vec4(brightness, 0.0, 0.0, 1.0);
  return vec4((seen.br - brightness) / vec2(1.772, 1.402) + ${GREY}, 0.0, 1.0);
}`;

const MIX = `
uniform sampler2D layers[${LAYERS.length}];
uniform vec3 gains[${LAYERS.length}];
uniform sampler3D look;
uniform float gamma, side, darkest, brightest;
vec3 layer(vec4 picture, float saturation) {
  vec3 light = pow(picture.rgb, vec3(gamma));
  return mix(vec3(dot(light, vec3(0.2126, 0.7152, 0.0722))), light, saturation);
}
vec3 mixed(vec2 at) {
  vec3 light = vec3(0.0);
  ${LAYERS.map((name, i) => `light += layer(texture(layers[${i}], at), ${(SATURATION[name] ?? 1).toFixed(2)}) * gains[${i}];`).join("\n  ")}
  vec3 stops = (log2(light + exp2(darkest)) - darkest) / (brightest - darkest);
  return texture(look, (clamp(stops, 0.0, 1.0) * (side - 1.0) + 0.5) / side).rgb;
}`;
const MIX_VERTEX = vertex(`${MIX}
vec3 seen(float across) { return mixed(vec2(across, 0.002)); }`);
const MIX_FRAGMENT = `${HEADER}${MIX}${OVERHEAD}${SPLIT}
uniform int part; // 0 for the whole colour, 1 for its brightness, 2 for its tint
out vec4 colour;
void main() {
  vec3 seen = mixed((vec2(gl_FragCoord.x, stageHeight - gl_FragCoord.y) - frame.xy) / frame.zw);
  colour = part == 0 ? vec4(overhead(seen), opacity) : split(seen, part);
}`;

// Splits a picture that is already mixed into the two sheets of a finished frame.
const SPLIT_VERTEX = `#version 300 es
in vec2 spot;
void main() { gl_Position = vec4(spot, 0.0, 1.0); }`;
const SPLIT_FRAGMENT = `${HEADER}${SPLIT}
uniform sampler2D whole;
uniform int part;
out vec4 colour;
void main() {
  colour = split(texture(whole, vec2(gl_FragCoord.x, stageHeight - gl_FragCoord.y) / frame.zw).rgb, part);
}`;

// How one frame comes in over another.
const BLENDS = ["plain", "soft", "rising"];
const SOFT = "0.1"; // depth of the edge that rises, as a share of the whole rise

// A finished frame. Its first row is the bottom one, as the graphics chip draws it.
const FRAME = `
uniform sampler2D brightness, tint;
vec3 joined(vec2 at) {
  float grey = texture(brightness, at).r;
  vec2 lean = (texture(tint, at).rg - ${GREY}) * vec2(1.772, 1.402);
  float green = grey - (0.114 * lean.x + 0.299 * lean.y) / 0.587;
  return vec3(grey + lean.y, green, grey + lean.x);
}`;
const FRAME_VERTEX = vertex(`${FRAME}
vec3 seen(float across) { return joined(vec2(across, 0.998)); }`);
const FRAME_FRAGMENT = `${HEADER}${FRAME}${OVERHEAD}
uniform int blend;
uniform sampler2D rise; // when each pixel changes, and which ones fade across instead
out vec4 colour;
void main() {
  vec2 at = (gl_FragCoord.xy - vec2(frame.x, stageHeight - frame.y - frame.w)) / frame.zw;
  float solid = opacity;
  if (blend == 1 && opacity < 1.0) {
    // Soft sides and foot, as the picture may not reach the edges of the screen yet.
    solid *= smoothstep(0.0, 0.25 * (1.0 - opacity), min(min(at.x, 1.0 - at.x), at.y));
  } else if (blend == 2) {
    // New parts from their foot to their top, as walls are built, while the light on the rest changes.
    vec2 plan = texture(rise, vec2(at.x, 1.0 - at.y)).rg;
    float built = smoothstep(plan.r, plan.r + ${SOFT}, opacity * (1.0 + ${SOFT}));
    solid = mix(built, smoothstep(0.0, 1.0, opacity), plan.g);
  }
  colour = vec4(overhead(joined(at)), solid);
}`;

function shader(gl, type, source) {
  const made = gl.createShader(type);
  gl.shaderSource(made, source);
  gl.compileShader(made);
  return made;
}

function link(gl, vertexSource, fragment) {
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl, gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, shader(gl, gl.FRAGMENT_SHADER, fragment));
  gl.bindAttribLocation(program, 0, "spot");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const places = new Map();
  const at = (name) => {
    if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
    return places.get(name);
  };
  return { program, at };
}

/** Cut the look picture, a row of square tiles, into the slices of a cube. */
export function cubeFromTiles(pixels, side) {
  const cube = new Uint8Array(side ** 3 * 4);
  for (let blue = 0; blue < side; blue++) {
    for (let green = 0; green < side; green++) {
      const start = (green * side * side + blue * side) * 4;
      cube.set(pixels.subarray(start, start + side * 4), (blue * side + green) * side * 4);
    }
  }
  return cube;
}

const SPARE = LAYERS.length + 1; // first of three texture units for finished frames, after the layers and the look

export class Painter {
  constructor(gl, facts, lookPixels) {
    this.gl = gl;
    this.headroom = facts.headroom;
    this.mixer = link(gl, MIX_VERTEX, MIX_FRAGMENT);
    this.copier = link(gl, FRAME_VERTEX, FRAME_FRAGMENT);
    this.splitter = link(gl, SPLIT_VERTEX, SPLIT_FRAGMENT);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.target = gl.createFramebuffer();

    const layerSet = () => ({ textures: LAYERS.map(() => this.texture(gl.TEXTURE_2D, SPARE)), shown: new Map() });
    this.live = layerSet();
    this.baking = layerSet();
    gl.useProgram(this.mixer.program);
    LAYERS.forEach((_, i) => gl.uniform1i(this.mixer.at(`layers[${i}]`), i));
    const { side, darkest, brightest } = facts.look;
    this.texture(gl.TEXTURE_3D, LAYERS.length);
    gl.uniform1i(this.mixer.at("look"), LAYERS.length);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, side, side, side, 0, gl.RGBA, gl.UNSIGNED_BYTE, cubeFromTiles(lookPixels, side));
    for (const [name, value] of Object.entries({ gamma: facts.gamma, side, darkest, brightest })) {
      gl.uniform1f(this.mixer.at(name), value);
    }
    gl.useProgram(this.copier.program);
    gl.uniform1i(this.copier.at("brightness"), SPARE);
    gl.uniform1i(this.copier.at("tint"), SPARE + 1);
    gl.uniform1i(this.copier.at("rise"), SPARE + 2);
    this.whole = { texture: this.texture(gl.TEXTURE_2D, SPARE), used: false };
    gl.useProgram(this.splitter.program);
    gl.uniform1i(this.splitter.at("whole"), SPARE);
  }

  texture(target, unit) {
    const { gl } = this;
    const made = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, made);
    for (const edge of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) {
      gl.texParameteri(target, edge, gl.CLAMP_TO_EDGE);
    }
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return made;
  }

  /** Put a decoded picture on a layer of the view at rest, unless it is there already. */
  show(layer, image) {
    this.send(this.live, layer, image);
  }

  /** Put a decoded picture on a layer of the frame to be baked next. */
  load(layer, image) {
    this.send(this.baking, layer, image);
  }

  send({ textures, shown }, layer, image) {
    if (shown.get(layer) === image) return;
    this.upload(textures[LAYERS.indexOf(layer)], image);
    shown.set(layer, image);
  }

  upload(texture, image) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + SPARE);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
  }

  /** Room on the graphics chip for one finished frame. */
  surface(width, height) {
    const { gl } = this;
    const sheet = (format, size) => {
      const texture = this.texture(gl.TEXTURE_2D, SPARE);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, size.width, size.height);
      return { texture, ...size };
    };
    return {
      brightness: sheet(gl.R8, { width, height }),
      tint: sheet(gl.RG8, { width: width / 2, height: height / 2 }),
    };
  }

  /** Give a finished frame the plan it rises by. */
  plan(image, surface) {
    surface.rise = { texture: this.texture(this.gl.TEXTURE_2D, SPARE) };
    this.upload(surface.rise.texture, image);
  }

  /** Give a finished frame's room back. */
  drop(surface) {
    for (const { texture } of Object.values(surface)) this.gl.deleteTexture(texture);
  }

  /** Mix the loaded layers into a finished frame. */
  bake(gains, surface) {
    this.fill(surface, (sheet, part) => this.mix(this.baking, gains, { x: 0, y: 0 }, 1, sheet, sheet, 1, part));
  }

  /** Make a finished frame from a picture that is already mixed. */
  split(image, surface) {
    const { gl } = this;
    this.upload(this.whole.texture, image);
    this.whole.used = true;
    this.fill(surface, (sheet, part) => {
      this.place(this.splitter, { x: 0, y: 0 }, 1, sheet, sheet, 1);
      gl.uniform1i(this.splitter.at("part"), part);
      gl.activeTexture(gl.TEXTURE0 + SPARE);
      gl.bindTexture(gl.TEXTURE_2D, this.whole.texture);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
  }

  /** Draw the brightness, part 1, and the tint, part 2, onto their sheets. */
  fill(surface, draw) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    [surface.brightness, surface.tint].forEach((sheet, i) => {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sheet.texture, 0);
      draw(sheet, i + 1);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Give back the room used for making frames until the next one is loaded. */
  release() {
    const { gl, whole } = this;
    const { textures, shown } = this.baking;
    const used = [...shown.keys()].map((layer) => textures[LAYERS.indexOf(layer)]);
    if (whole.used) used.push(whole.texture);
    whole.used = false;
    gl.activeTexture(gl.TEXTURE0 + SPARE);
    for (const texture of used) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    shown.clear();
  }

  /** Draw a finished frame. blend says how it comes in while opacity is less than 1. */
  drawFrame(surface, corner, scale, picture, stage, opacity, blend) {
    const { gl } = this;
    this.place(this.copier, corner, scale, picture, stage, opacity);
    gl.uniform1i(this.copier.at("blend"), BLENDS.indexOf(blend));
    Object.values(surface).forEach((sheet, i) => {
      gl.activeTexture(gl.TEXTURE0 + SPARE + i);
      gl.bindTexture(gl.TEXTURE_2D, sheet.texture);
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Draw the view at rest. corner and scale are in screen pixels. */
  draw(gains, corner, scale, picture, stage, opacity) {
    this.mix(this.live, gains, corner, scale, picture, stage, opacity, 0);
  }

  /** A layer with no picture yet stays dark. */
  mix({ textures, shown }, gains, corner, scale, picture, stage, opacity, part) {
    const { gl } = this;
    this.place(this.mixer, corner, scale, picture, stage, opacity);
    gl.uniform1i(this.mixer.at("part"), part);
    LAYERS.forEach((name, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, textures[i]);
      const strength = shown.has(name) ? 2 ** this.headroom[name] : 0;
      gl.uniform3fv(this.mixer.at(`gains[${i}]`), gains[name].map((gain) => gain * strength));
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  place({ program, at }, corner, scale, picture, stage, opacity) {
    const { gl } = this;
    gl.useProgram(program);
    gl.viewport(0, 0, stage.width, stage.height);
    gl.uniform1f(at("stageHeight"), stage.height);
    gl.uniform1f(at("opacity"), opacity);
    gl.uniform4f(at("frame"), corner.x, corner.y, picture.width * scale, picture.height * scale);
  }
}
