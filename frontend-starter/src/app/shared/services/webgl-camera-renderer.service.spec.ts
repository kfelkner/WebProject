import { describe, expect, it, vi } from 'vitest';
import { WebglCameraRendererService } from './webgl-camera-renderer.service';

describe('WebglCameraRendererService', () => {
  it('rejects rendering when the WebGL context is lost', () => {
    const service = new WebglCameraRendererService();
    const isContextLost = vi.fn(() => true);
    service['context'] = { isContextLost } as unknown as WebGL2RenderingContext;
    service['program'] = {} as WebGLProgram;
    service['texture'] = {} as WebGLTexture;
    service['positionBuffer'] = {} as WebGLBuffer;
    service['canvas'] = document.createElement('canvas');

    expect(() => service.renderVideo({} as TexImageSource, 640, 480))
      .toThrow('WebGL context is lost');
    expect(isContextLost).toHaveBeenCalledOnce();
  });
});
