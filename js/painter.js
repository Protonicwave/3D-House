// Adds the light layers together on the graphics chip and applies Blender's finishing look.

import { LAYERS, SATURATION } from "./light.js";

// A finished frame keeps its brightness in full and its tint at half size, as the picture files do.
const GREY = "128.0 / 255.0"; // the tint of a colourless pixel

const VERTEX = `#version 300 es
in vec2 spot;
void main() { gl_Position = vec4(spot, 0.0, 1.0); }`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D layers[${LAYERS.length}];
uniform vec3 gains[${LAYERS.length}];
uniform sampler3D look;
uniform float gamma, side, darkest, brightest;
uniform vec4 frame; // corner of the picture and its size, in screen pixels from the top left
uniform float stageHeight, opacity;
uniform int part; // 0 for the whole colour, 1 for its brightness, 2 for its tint
out vec4 colour;
vec3 layer(vec4 picture, float saturation) {
  vec3 light = pow(picture.rgb, vec3(gamma));
  return mix(vec3(dot(light, vec3(0.2126, 0.7152, 0.0722))), light, saturation);
}
void main() {
  vec2 screen = vec2(gl_FragCoord.x, stageHeight - gl_FragCoord.y);
  vec2 at = (screen - frame.xy) / frame.zw;
  vec3 light = vec3(0.0);
  ${LAYERS.map((name, i) => `light += layer(texture(layers[${i}], at), ${(SATURATION[name] ?? 1).toFixed(2)}) * gains[${i}];`).join("\n  ")}
  vec3 stops = (log2(light + exp2(darkest)) - darkest) / (brightest - darkest);
  vec3 seen = texture(look, (clamp(stops, 0.0, 1.0) * (side - 1.0) + 0.5) / side).rgb;
  float brightness = dot(seen, vec3(0.299, 0.587, 0.114));
  if (part == 0) colour = vec4(seen, opacity);
  else if (part == 1) colour = vec4(brightness, 0.0, 0.0, 1.0);
  else colour = vec4((seen.br - brightness) / vec2(1.772, 1.402) + ${GREY}, 0.0, 1.0);
}`;

// A finished frame. Its first row is the bottom one, as the graphics chip draws it.
const FRAME_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D brightness, tint;
uniform vec4 frame;
uniform float stageHeight, opacity;
out vec4 colour;
void main() {
  vec2 at = (gl_FragCoord.xy - vec2(frame.x, stageHeight - frame.y - frame.w)) / frame.zw;
  float grey = texture(brightness, at).r;
  vec2 lean = (texture(tint, at).rg - ${GREY}) * vec2(1.772, 1.402);
  float green = grey - (0.114 * lean.x + 0.299 * lean.y) / 0.587;
  // A picture still blending in has soft sides and foot, as it may not reach the edges of the screen yet.
  float inside = min(min(at.x, 1.0 - at.x), at.y);
  float solid = opacity < 1.0 ? smoothstep(0.0, 0.25 * (1.0 - opacity), inside) : 1.0;
  colour = vec4(grey + lean.y, green, grey + lean.x, opacity * solid);
}`;

function shader(gl, type, source) {
  const made = gl.createShader(type);
  gl.shaderSource(made, source);
  gl.compileShader(made);
  return made;
}

function link(gl, fragment) {
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl, gl.VERTEX_SHADER, VERTEX));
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

const SPARE = LAYERS.length + 1; // first of two texture units for finished frames, after the layers and the look

export class Painter {
  constructor(gl, facts, lookPixels) {
    this.gl = gl;
    this.headroom = facts.headroom;
    this.mixer = link(gl, FRAGMENT);
    this.copier = link(gl, FRAME_FRAGMENT);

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
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + SPARE);
    gl.bindTexture(gl.TEXTURE_2D, textures[LAYERS.indexOf(layer)]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    shown.set(layer, image);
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

  /** Mix the loaded layers into a finished frame. */
  bake(gains, surface) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    [surface.brightness, surface.tint].forEach((sheet, i) => {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sheet.texture, 0);
      this.mix(this.baking, gains, { x: 0, y: 0 }, 1, sheet, sheet, 1, i + 1);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Give back the room used for baking until the next frame is loaded. */
  release() {
    const { gl } = this;
    const { textures, shown } = this.baking;
    gl.activeTexture(gl.TEXTURE0 + SPARE);
    for (const layer of shown.keys()) {
      gl.bindTexture(gl.TEXTURE_2D, textures[LAYERS.indexOf(layer)]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    shown.clear();
  }

  drawFrame(surface, corner, scale, picture, stage, opacity) {
    const { gl } = this;
    this.place(this.copier, corner, scale, picture, stage, opacity);
    [surface.brightness, surface.tint].forEach((sheet, i) => {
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
