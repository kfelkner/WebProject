import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class WebglCameraRendererService {
  private context: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private positionBuffer: WebGLBuffer | null = null;
  private canvas: HTMLCanvasElement | null = null;

  initialize(canvas: HTMLCanvasElement): void {
    const context = canvas.getContext('webgl2', { alpha: false });
    if (!context) {
      throw new Error('WebGL2 is not available');
    }

    this.canvas = canvas;
    this.context = context;
    this.program = this.createProgram(
      context,
      `#version 300 es
       in vec2 aPosition;
       out vec2 vTextureCoordinate;
       void main() {
         vTextureCoordinate = (aPosition + 1.0) * 0.5;
         gl_Position = vec4(aPosition, 0.0, 1.0);
       }`,
      `#version 300 es
       precision mediump float;
       uniform sampler2D uCamera;
       in vec2 vTextureCoordinate;
       out vec4 outColor;
       void main() {
         outColor = texture(uCamera, vTextureCoordinate);
       }`,
    );
    this.texture = context.createTexture();
    this.positionBuffer = context.createBuffer();
    if (!this.texture || !this.positionBuffer) {
      throw new Error('Could not create WebGL camera resources');
    }

    context.bindTexture(context.TEXTURE_2D, this.texture);
    context.bindBuffer(context.ARRAY_BUFFER, this.positionBuffer);
    context.bufferData(
      context.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      context.STATIC_DRAW,
    );
    context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, true);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE);
    context.useProgram(this.program);
    context.uniform1i(context.getUniformLocation(this.program, 'uCamera'), 0);
  }

  render(rgba: Uint8ClampedArray, width: number, height: number): void {
    const context = this.context;
    const program = this.program;
    const texture = this.texture;
    const positionBuffer = this.positionBuffer;
    const canvas = this.canvas;
    if (!context || !program || !texture || !positionBuffer || !canvas) {
      throw new Error('WebGL camera renderer is not initialized');
    }

    canvas.width = width;
    canvas.height = height;
    context.viewport(0, 0, width, height);
    context.useProgram(program);
    context.activeTexture(context.TEXTURE0);
    context.bindTexture(context.TEXTURE_2D, texture);
    context.texImage2D(
      context.TEXTURE_2D,
      0,
      context.RGBA,
      width,
      height,
      0,
      context.RGBA,
      context.UNSIGNED_BYTE,
      rgba,
    );

    const position = context.getAttribLocation(program, 'aPosition');
    context.enableVertexAttribArray(position);
    context.vertexAttribPointer(position, 2, context.FLOAT, false, 0, 0);
    context.drawArrays(context.TRIANGLE_STRIP, 0, 4);
  }

  dispose(): void {
    if (this.context) {
      if (this.texture) {
        this.context.deleteTexture(this.texture);
      }
      if (this.positionBuffer) {
        this.context.deleteBuffer(this.positionBuffer);
      }
      if (this.program) {
        this.context.deleteProgram(this.program);
      }
    }
    this.context = null;
    this.program = null;
    this.texture = null;
    this.positionBuffer = null;
    this.canvas = null;
  }

  private createProgram(
    context: WebGL2RenderingContext,
    vertexSource: string,
    fragmentSource: string,
  ): WebGLProgram {
    const vertexShader = this.createShader(context, context.VERTEX_SHADER, vertexSource);
    const fragmentShader = this.createShader(context, context.FRAGMENT_SHADER, fragmentSource);
    const program = context.createProgram();
    if (!program) {
      throw new Error('Could not create the WebGL camera program');
    }

    context.attachShader(program, vertexShader);
    context.attachShader(program, fragmentShader);
    context.linkProgram(program);
    context.deleteShader(vertexShader);
    context.deleteShader(fragmentShader);
    if (!context.getProgramParameter(program, context.LINK_STATUS)) {
      const message = context.getProgramInfoLog(program) ?? 'Unknown WebGL link error';
      context.deleteProgram(program);
      throw new Error(message);
    }
    return program;
  }

  private createShader(
    context: WebGL2RenderingContext,
    type: number,
    source: string,
  ): WebGLShader {
    const shader = context.createShader(type);
    if (!shader) {
      throw new Error('Could not create a WebGL shader');
    }

    context.shaderSource(shader, source);
    context.compileShader(shader);
    if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) {
      const message = context.getShaderInfoLog(shader) ?? 'Unknown WebGL shader error';
      context.deleteShader(shader);
      throw new Error(message);
    }
    return shader;
  }
}
