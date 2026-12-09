import { Injectable } from '@angular/core';

export interface WebglObjectOptions {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  depthStrength: number;
  audioIntensity: number;
}

export interface WebglRenderTimings {
  textureUploadMs: number;
  drawSubmissionMs: number;
}

@Injectable({ providedIn: 'root' })
export class WebglCameraRendererService {
  private context: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private objectProgram: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private objectTexture: WebGLTexture | null = null;
  private depthTexture: WebGLTexture | null = null;
  private positionBuffer: WebGLBuffer | null = null;
  private objectPositionBuffer: WebGLBuffer | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private objectImage: HTMLImageElement | null = null;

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
         vTextureCoordinate = vec2((aPosition.x + 1.0) * 0.5, (1.0 - aPosition.y) * 0.5);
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
       precision mediump float;
       in vec2 aPosition;
       in vec2 aTextureCoordinate;
       uniform vec2 uPosition;
       uniform float uScale;
       uniform float uRotation;
       out vec2 vTextureCoordinate;
       void main() {
         float cosine = cos(uRotation);
         float sine = sin(uRotation);
         mat2 rotation = mat2(cosine, -sine, sine, cosine);
         vec2 scaledPosition = rotation * aPosition * uScale;
         vTextureCoordinate = aTextureCoordinate;
         gl_Position = vec4(scaledPosition + uPosition, 0.0, 1.0);
       }`,
      `#version 300 es
       precision mediump float;
       uniform sampler2D uObject;
       uniform sampler2D uDepth;
       uniform float uDepthStrength;
       uniform float uOpacity;
       uniform float uAudioIntensity;
       in vec2 vTextureCoordinate;
       out vec4 outColor;
       void main() {
         float depth = texture(uDepth, vTextureCoordinate).r;
         vec4 color = texture(uObject, vTextureCoordinate);
         float lighting = mix(0.65, 1.35, depth);
         color.rgb *= mix(1.0, lighting, uDepthStrength);
         color.rgb *= 1.0 + uAudioIntensity * 0.3;
         outColor = vec4(color.rgb, color.a * uOpacity);
       }`,
    );
    this.texture = context.createTexture();
    this.objectTexture = context.createTexture();
    this.depthTexture = context.createTexture();
    this.positionBuffer = context.createBuffer();
    this.objectPositionBuffer = context.createBuffer();
    if (!this.texture || !this.objectTexture || !this.depthTexture ||
        !this.positionBuffer || !this.objectPositionBuffer) {
      throw new Error('Could not create WebGL camera resources');
    }

    context.bindTexture(context.TEXTURE_2D, this.texture);
    this.configureCameraTexture(context, this.texture);
    context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, false);
    context.pixelStorei(context.UNPACK_ALIGNMENT, 1);
    context.bindBuffer(context.ARRAY_BUFFER, this.positionBuffer);
    context.bufferData(
      context.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      context.STATIC_DRAW,
    );
    context.bindBuffer(context.ARRAY_BUFFER, this.objectPositionBuffer);
    context.bufferData(
      context.ARRAY_BUFFER,
      this.createObjectMesh(16),
      context.STATIC_DRAW,
    );
    context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, true);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE);
    this.configureObjectTexture(context, this.objectTexture);
    this.configureObjectTexture(context, this.depthTexture);
    this.createTestObjectTexture(context, this.objectTexture, this.depthTexture);
    if (this.objectImage) {
      this.uploadObjectTexture(this.objectImage);
    }
    context.useProgram(this.program);
    context.uniform1i(context.getUniformLocation(this.program, 'uCamera'), 0);
    context.useProgram(this.objectProgram);
    context.uniform1i(context.getUniformLocation(this.objectProgram, 'uObject'), 0);
    context.uniform1i(context.getUniformLocation(this.objectProgram, 'uDepth'), 1);
  }

  render(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    objects: readonly WebglObjectOptions[] = [],
    objectCount = objects.length,
  ): WebglRenderTimings {
    return this.renderCameraSource(
      width,
      height,
      objects,
      objectCount,
      (context) => {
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
      },
    );
  }

  renderVideo(
    video: TexImageSource,
    width: number,
    height: number,
    objects: readonly WebglObjectOptions[] = [],
    objectCount = objects.length,
  ): WebglRenderTimings {
    return this.renderCameraSource(
      width,
      height,
      objects,
      objectCount,
      (context) => {
        context.texImage2D(
          context.TEXTURE_2D,
          0,
          context.RGBA,
          context.RGBA,
          context.UNSIGNED_BYTE,
          video,
        );
      },
    );
  }

  private renderCameraSource(
    width: number,
    height: number,
    objects: readonly WebglObjectOptions[],
    objectCount: number,
    uploadCamera: (context: WebGL2RenderingContext) => void,
  ): WebglRenderTimings {
    const context = this.context;
    const program = this.program;
    const texture = this.texture;
    const positionBuffer = this.positionBuffer;
    const canvas = this.canvas;
    if (!context || !program || !texture || !positionBuffer || !canvas) {
      throw new Error('WebGL camera renderer is not initialized');
    }
    if (context.isContextLost()) {
      throw new Error('WebGL context is lost');
    }

    canvas.width = width;
    canvas.height = height;
    context.viewport(0, 0, width, height);
    context.clearColor(0, 0, 0, 1);
    context.clear(context.COLOR_BUFFER_BIT);
    context.useProgram(program);
    context.activeTexture(context.TEXTURE0);
    context.bindTexture(context.TEXTURE_2D, texture);
    context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, false);
    const uploadStartedAt = performance.now();
    uploadCamera(context);
    const textureUploadMs = performance.now() - uploadStartedAt;

    const drawStartedAt = performance.now();
    context.bindBuffer(context.ARRAY_BUFFER, positionBuffer);
    this.disableVertexAttributes(context);
    const position = context.getAttribLocation(program, 'aPosition');
    context.enableVertexAttribArray(position);
    context.vertexAttribPointer(position, 2, context.FLOAT, false, 0, 0);
    context.drawArrays(context.TRIANGLE_STRIP, 0, 4);
    for (let index = 0; index < objectCount; index += 1) {
      this.renderObject(objects[index]);
    }
    return {
      textureUploadMs,
      drawSubmissionMs: performance.now() - drawStartedAt,
    };
  }

  setObjectImage(image: HTMLImageElement): void {
    this.objectImage = image;
    if (!this.context || !this.objectTexture) {
      return;
    }
    this.uploadObjectTexture(image);
  }

  isInitialized(): boolean {
    return this.context !== null && this.objectProgram !== null;
  }

  private uploadObjectTexture(image: HTMLImageElement): void {
    const context = this.context;
    const texture = this.objectTexture;
    if (!context || !texture) {
      throw new Error('WebGL object renderer is not initialized');
    }

    context.bindTexture(context.TEXTURE_2D, texture);
    context.texImage2D(
      context.TEXTURE_2D,
      0,
      context.RGBA,
      context.RGBA,
      context.UNSIGNED_BYTE,
      image,
    );
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR);
    this.updateDepthTexture(context, this.depthTexture, image);
  }

  dispose(): void {
    if (this.context) {
      if (this.texture) {
        this.context.deleteTexture(this.texture);
      }
      if (this.objectTexture) {
        this.context.deleteTexture(this.objectTexture);
      }
      if (this.depthTexture) {
        this.context.deleteTexture(this.depthTexture);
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
    this.depthTexture = null;
    this.positionBuffer = null;
    this.objectPositionBuffer = null;
    this.canvas = null;
  }

  private renderObject(object: WebglObjectOptions): void {
    const context = this.context;
    const program = this.objectProgram;
    const texture = this.objectTexture;
    const depthTexture = this.depthTexture;
    const positionBuffer = this.objectPositionBuffer;
    if (!context || !program || !texture || !depthTexture || !positionBuffer) {
      throw new Error('WebGL object renderer is not initialized');
    }

    context.useProgram(program);
    context.enable(context.BLEND);
    context.blendFunc(context.SRC_ALPHA, context.ONE_MINUS_SRC_ALPHA);
    context.activeTexture(context.TEXTURE0);
    context.bindTexture(context.TEXTURE_2D, texture);
    context.activeTexture(context.TEXTURE1);
    context.bindTexture(context.TEXTURE_2D, depthTexture);
    context.bindBuffer(context.ARRAY_BUFFER, positionBuffer);
    this.disableVertexAttributes(context);
    const position = context.getAttribLocation(program, 'aPosition');
    const textureCoordinate = context.getAttribLocation(program, 'aTextureCoordinate');
    context.enableVertexAttribArray(position);
    context.enableVertexAttribArray(textureCoordinate);
    context.vertexAttribPointer(position, 2, context.FLOAT, false, 16, 0);
    context.vertexAttribPointer(textureCoordinate, 2, context.FLOAT, false, 16, 8);
    context.uniform2f(
      context.getUniformLocation(program, 'uPosition'),
      object.x * 2 - 1,
      1 - object.y * 2,
    );
    context.uniform1f(context.getUniformLocation(program, 'uScale'), object.scale);
    context.uniform1f(context.getUniformLocation(program, 'uRotation'), object.rotation);
    context.uniform1f(
      context.getUniformLocation(program, 'uDepthStrength'),
      object.depthStrength,
    );
    context.uniform1f(context.getUniformLocation(program, 'uOpacity'), object.opacity);
    context.uniform1f(
      context.getUniformLocation(program, 'uAudioIntensity'),
      object.audioIntensity,
    );
    context.drawArrays(context.TRIANGLES, 0, 16 * 16 * 6);
    context.disable(context.BLEND);
  }

  private disableVertexAttributes(context: WebGL2RenderingContext): void {
    const attributeCount = context.getParameter(context.MAX_VERTEX_ATTRIBS) as number;
    for (let index = 0; index < attributeCount; index += 1) {
      context.disableVertexAttribArray(index);
    }
  }

  private createObjectMesh(cells: number): Float32Array {
    const vertices: number[] = [];
    for (let row = 0; row < cells; row += 1) {
      for (let column = 0; column < cells; column += 1) {
        const x0 = column / cells;
        const x1 = (column + 1) / cells;
        const y0 = row / cells;
        const y1 = (row + 1) / cells;
        const points = [
          [x0, y0], [x1, y0], [x0, y1],
          [x0, y1], [x1, y0], [x1, y1],
        ];
        for (const [x, y] of points) {
          vertices.push(x * 2 - 1, y * 2 - 1, x, y);
        }
      }
    }
    return new Float32Array(vertices);
  }

  private createTestObjectTexture(
    context: WebGL2RenderingContext,
    texture: WebGLTexture,
    depthTexture: WebGLTexture,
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
    this.updateDepthTexture(context, depthTexture, image);
  }

  private updateDepthTexture(
    context: WebGL2RenderingContext,
    texture: WebGLTexture | null,
    image: HTMLCanvasElement | HTMLImageElement,
  ): void {
    if (!texture) {
      throw new Error('Object depth texture is not initialized');
    }
    const depthCanvas = document.createElement('canvas');
    depthCanvas.width = image.width;
    depthCanvas.height = image.height;
    const depthContext = depthCanvas.getContext('2d', { willReadFrequently: true });
    if (!depthContext) {
      throw new Error('Could not create object depth data');
    }
    depthContext.drawImage(image, 0, 0);
    const pixels = depthContext.getImageData(0, 0, image.width, image.height);
    for (let index = 0; index < pixels.data.length; index += 4) {
      const alpha = pixels.data[index + 3] / 255;
      const x = (index / 4) % image.width;
      const y = Math.floor(index / 4 / image.width);
      const normalizedX = (x / Math.max(image.width - 1, 1)) * 2 - 1;
      const normalizedY = (y / Math.max(image.height - 1, 1)) * 2 - 1;
      const distance = Math.min(Math.sqrt(normalizedX ** 2 + normalizedY ** 2), 1);
      const depth = alpha > 0 ? 1 - distance : 0.5;
      pixels.data[index] = depth * 255;
      pixels.data[index + 1] = depth * 255;
      pixels.data[index + 2] = depth * 255;
      pixels.data[index + 3] = 255;
    }
    depthContext.putImageData(pixels, 0, 0);
    context.bindTexture(context.TEXTURE_2D, texture);
    context.texImage2D(
      context.TEXTURE_2D,
      0,
      context.RGBA,
      context.RGBA,
      context.UNSIGNED_BYTE,
      depthCanvas,
    );
  }

  private configureObjectTexture(
    context: WebGL2RenderingContext,
    texture: WebGLTexture | null,
  ): void {
    if (!texture) {
      throw new Error('Object texture is not initialized');
    }
    context.bindTexture(context.TEXTURE_2D, texture);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE);
  }

  private configureCameraTexture(
    context: WebGL2RenderingContext,
    texture: WebGLTexture,
  ): void {
    context.bindTexture(context.TEXTURE_2D, texture);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE);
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
