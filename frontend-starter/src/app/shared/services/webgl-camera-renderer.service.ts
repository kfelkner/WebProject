import { Injectable } from '@angular/core';

export interface WebglObjectOptions {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
}

@Injectable({ providedIn: 'root' })
export class WebglCameraRendererService {
  private context: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private objectProgram: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private objectTexture: WebGLTexture | null = null;
  private positionBuffer: WebGLBuffer | null = null;
  private objectPositionBuffer: WebGLBuffer | null = null;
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
    this.objectProgram = this.createProgram(
      context,
      `#version 300 es
       in vec2 aPosition;
       uniform vec2 uPosition;
       uniform float uScale;
       uniform float uRotation;
       out vec2 vTextureCoordinate;
       void main() {
         float cosine = cos(uRotation);
         float sine = sin(uRotation);
         mat2 rotation = mat2(cosine, -sine, sine, cosine);
         vec2 scaledPosition = rotation * aPosition * uScale;
         vTextureCoordinate = (aPosition + 1.0) * 0.5;
         gl_Position = vec4(scaledPosition + uPosition, 0.0, 1.0);
       }`,
      `#version 300 es
       precision mediump float;
       uniform sampler2D uObject;
       uniform float uOpacity;
       in vec2 vTextureCoordinate;
       out vec4 outColor;
       void main() {
         vec4 color = texture(uObject, vTextureCoordinate);
         outColor = vec4(color.rgb, color.a * uOpacity);
       }`,
    );
    this.texture = context.createTexture();
    this.objectTexture = context.createTexture();
    this.positionBuffer = context.createBuffer();
    this.objectPositionBuffer = context.createBuffer();
    if (!this.texture || !this.objectTexture || !this.positionBuffer || !this.objectPositionBuffer) {
      throw new Error('Could not create WebGL camera resources');
    }

    context.bindTexture(context.TEXTURE_2D, this.texture);
    context.bindBuffer(context.ARRAY_BUFFER, this.positionBuffer);
    context.bufferData(
      context.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      context.STATIC_DRAW,
    );
    context.bindBuffer(context.ARRAY_BUFFER, this.objectPositionBuffer);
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
    this.createTestObjectTexture(context, this.objectTexture);
    context.useProgram(this.program);
    context.uniform1i(context.getUniformLocation(this.program, 'uCamera'), 0);
    context.useProgram(this.objectProgram);
    context.uniform1i(context.getUniformLocation(this.objectProgram, 'uObject'), 0);
  }

  render(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    object: WebglObjectOptions | null = null,
  ): void {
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
    if (object) {
      this.renderObject(object);
    }
  }

  dispose(): void {
    if (this.context) {
      if (this.texture) {
        this.context.deleteTexture(this.texture);
      }
      if (this.objectTexture) {
        this.context.deleteTexture(this.objectTexture);
      }
      if (this.positionBuffer) {
        this.context.deleteBuffer(this.positionBuffer);
      }
      if (this.objectPositionBuffer) {
        this.context.deleteBuffer(this.objectPositionBuffer);
      }
      if (this.program) {
        this.context.deleteProgram(this.program);
      }
      if (this.objectProgram) {
        this.context.deleteProgram(this.objectProgram);
      }
    }
    this.context = null;
    this.program = null;
    this.objectProgram = null;
    this.texture = null;
    this.objectTexture = null;
    this.positionBuffer = null;
    this.objectPositionBuffer = null;
    this.canvas = null;
  }

  private renderObject(object: WebglObjectOptions): void {
    const context = this.context;
    const program = this.objectProgram;
    const texture = this.objectTexture;
    const positionBuffer = this.objectPositionBuffer;
    if (!context || !program || !texture || !positionBuffer) {
      throw new Error('WebGL object renderer is not initialized');
    }

    context.useProgram(program);
    context.enable(context.BLEND);
    context.blendFunc(context.SRC_ALPHA, context.ONE_MINUS_SRC_ALPHA);
    context.activeTexture(context.TEXTURE0);
    context.bindTexture(context.TEXTURE_2D, texture);
    context.bindBuffer(context.ARRAY_BUFFER, positionBuffer);
    const position = context.getAttribLocation(program, 'aPosition');
    context.enableVertexAttribArray(position);
    context.vertexAttribPointer(position, 2, context.FLOAT, false, 0, 0);
    context.uniform2f(
      context.getUniformLocation(program, 'uPosition'),
      object.x * 2 - 1,
      1 - object.y * 2,
    );
    context.uniform1f(context.getUniformLocation(program, 'uScale'), object.scale);
    context.uniform1f(context.getUniformLocation(program, 'uRotation'), object.rotation);
    context.uniform1f(context.getUniformLocation(program, 'uOpacity'), object.opacity);
    context.drawArrays(context.TRIANGLE_STRIP, 0, 4);
    context.disable(context.BLEND);
  }

  private createTestObjectTexture(
    context: WebGL2RenderingContext,
    texture: WebGLTexture,
  ): void {
    const image = document.createElement('canvas');
    image.width = 128;
    image.height = 128;
    const imageContext = image.getContext('2d');
    if (!imageContext) {
      throw new Error('Could not create the test object texture');
    }

    imageContext.clearRect(0, 0, image.width, image.height);
    imageContext.fillStyle = '#35c9a1';
    imageContext.beginPath();
    imageContext.arc(64, 64, 48, 0, Math.PI * 2);
    imageContext.fill();
    imageContext.strokeStyle = '#ffffff';
    imageContext.lineWidth = 6;
    imageContext.stroke();
    imageContext.fillStyle = '#123d32';
    imageContext.beginPath();
    imageContext.arc(48, 52, 8, 0, Math.PI * 2);
    imageContext.arc(80, 52, 8, 0, Math.PI * 2);
    imageContext.fill();
    imageContext.beginPath();
    imageContext.arc(64, 70, 24, 0, Math.PI);
    imageContext.stroke();

    context.bindTexture(context.TEXTURE_2D, texture);
    context.texImage2D(context.TEXTURE_2D, 0, context.RGBA, context.RGBA, context.UNSIGNED_BYTE, image);
    context.generateMipmap(context.TEXTURE_2D);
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
