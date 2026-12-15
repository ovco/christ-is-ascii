import type { AsciiConfig, IAsciiEngine } from '../types';
import { WebGl2AsciiEngine } from './WebGl2AsciiEngine';
import { WebGpuAsciiEngine } from './WebGpuAsciiEngine';

/**
 * Hardware-detects WebGPU first (`navigator.gpu -> requestAdapter -> requestDevice`)
 * and initializes the WGSL compute + instanced render engine.
 * Automatically falls back to WebGL2 instanced rendering only if WebGPU is
 * unavailable or fails initialization/validation.
 */
export async function createAsciiEngine(
  canvas: HTMLCanvasElement,
  initialConfig?: AsciiConfig
): Promise<IAsciiEngine> {
  if (typeof navigator !== 'undefined' && navigator.gpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter({
        powerPreference: 'high-performance',
      });
      if (adapter) {
        const device = await adapter.requestDevice();
        const gpuEngine = new WebGpuAsciiEngine({
          adapter,
          device,
          initialConfig,
        });
        try {
          await gpuEngine.init(canvas);
          return gpuEngine;
        } catch (initErr) {
          gpuEngine.dispose();
          try {
            device.destroy();
          } catch {
            // Ignore cleanup error
          }
          console.warn(
            '[createAsciiEngine] WebGPU initialization failed; falling back to WebGL2.',
            initErr
          );
        }
      }
    } catch (probeErr) {
      console.warn(
        '[createAsciiEngine] WebGPU adapter/device probe failed; falling back to WebGL2.',
        probeErr
      );
    }
  }

  const gl2Engine = new WebGl2AsciiEngine(initialConfig);
  await gl2Engine.init(canvas);
  return gl2Engine;
}
