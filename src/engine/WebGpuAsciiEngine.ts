import { DEFAULT_CONFIG } from '../config/defaults';
import { getPalette } from '../config/palettes';
import type { AsciiConfig, EngineTelemetry, IAsciiEngine, PointerState } from '../types';
import {
  adjustCameraZoom,
  brushShapeToIndex,
  clearMagneticTiltPointer,
  computeContainRect,
  computeGridLayout,
  computeRainDropPosition,
  computeSourceToneBounds,
  computeWaveSubsteps,
  createInitialCameraZoom,
  createInitialMagneticTilt,
  createInitialShockwaves,
  ditherModeToIndex,
  FLUID_GRID_CELLS,
  FLUID_GRID_H,
  FLUID_GRID_W,
  forceModeToIndex,
  getMagneticTiltDeg,
  isFluidSolverMode,
  isMagneticTiltInputActive,
  MAX_SHOCKWAVES,
  resetCameraZoom,
  SHOCKWAVE_LIFETIME_SEC,
  stepCameraZoom,
  stepMagneticTilt,
  updateMagneticTiltPointer,
  type CameraZoomState,
  type GridLayout,
  type MagneticTiltState,
  type ShockwaveSlot,
  type SourceToneBounds,
} from './engineMath';
import { depthMapToRgba, estimateImageDepth } from './depthEstimator';
import { ATLAS_HEIGHT, ATLAS_SLOTS, ATLAS_WIDTH, buildGlyphAtlas } from './glyphAtlas';
import analyzeWgsl from './shaders/analyze.wgsl?raw';
import fluidWgsl from './shaders/fluid.wgsl?raw';
import physicsWgsl from './shaders/physics.wgsl?raw';
import renderWgsl from './shaders/render.wgsl?raw';

const WORKGROUP_SIZE = 256;
const MAX_WEBGPU_CELLS = 80000;

const CELL_BASE_STRIDE = 32;
const CELL_STATE_FLOATS = 12;
const CELL_STATE_STRIDE = CELL_STATE_FLOATS * 4; // 48 bytes

const ANALYZE_UNIFORM_BYTES = 80;
const FLUID_UNIFORM_BYTES = 192;
const PHYSICS_UNIFORM_BYTES = 176;
const RENDER_UNIFORM_BYTES = 128;
const FLUID_PRESSURE_ITERS = 12;

const AMBIENT_DROP_POINTS: readonly [number, number][] = [
  [0.5, 0.44],
  [0.42, 0.52],
  [0.58, 0.47],
  [0.48, 0.56],
];

export interface WebGpuEngineOptions {
  adapter?: GPUAdapter;
  device?: GPUDevice;
  initialConfig?: AsciiConfig;
}

function formatAdapterName(adapter: GPUAdapter): string {
  const info = (adapter as GPUAdapter & { info?: Partial<GPUAdapterInfo> }).info;
  const parts = [info?.description, info?.device, info?.architecture, info?.vendor]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter((v) => v.length > 0);
  if (parts.length > 0) {
    return parts[0];
  }
  return 'WebGPU Compute GPU';
}

export class WebGpuAsciiEngine implements IAsciiEngine {
  readonly backend = 'webgpu' as const;
  private _adapterName = 'WebGPU Compute GPU';

  private externalAdapter: GPUAdapter | null;
  private externalDevice: GPUDevice | null;

  private canvas: HTMLCanvasElement | null = null;
  private context: GPUCanvasContext | null = null;
  private device: GPUDevice | null = null;
  private presentationFormat: GPUTextureFormat = 'bgra8unorm';

  private analyzePipeline: GPUComputePipeline | null = null;
  private physicsPipeline: GPUComputePipeline | null = null;
  private renderPipeline: GPURenderPipeline | null = null;
  private snapshotRenderPipeline: GPURenderPipeline | null = null;

  // 128x96 WebGPU Navier-Stokes + Hybrid PIC/FLIP Fluid Solver pipelines & resources
  private fluidAdvectPipeline: GPUComputePipeline | null = null;
  private fluidSplatPipeline: GPUComputePipeline | null = null;
  private fluidCurlPipeline: GPUComputePipeline | null = null;
  private fluidVorticityPipeline: GPUComputePipeline | null = null;
  private fluidDivergencePipeline: GPUComputePipeline | null = null;
  private fluidPressurePipeline: GPUComputePipeline | null = null;
  private fluidGradSubPipeline: GPUComputePipeline | null = null;

  private fluidAdvectBGL: GPUBindGroupLayout | null = null;
  private fluidAdvectBGs: [GPUBindGroup | null, GPUBindGroup | null] = [null, null];
  private fluidSplatBG: GPUBindGroup | null = null;
  private fluidCurlBG: GPUBindGroup | null = null;
  private fluidVorticityBG: GPUBindGroup | null = null;
  private fluidDivergenceBG: GPUBindGroup | null = null;
  private fluidPressureBGs: [GPUBindGroup | null, GPUBindGroup | null] = [null, null];
  private fluidGradSubBG: GPUBindGroup | null = null;

  private fluidUniformBuffer: GPUBuffer | null = null;
  private fluidVelA: GPUBuffer | null = null;
  private fluidVelB: GPUBuffer | null = null;
  private fluidVelPrev: GPUBuffer | null = null;
  private fluidCurlBuf: GPUBuffer | null = null;
  private fluidDivBuf: GPUBuffer | null = null;
  private fluidPresA: GPUBuffer | null = null;
  private fluidPresB: GPUBuffer | null = null;
  private fluidDyeA: GPUBuffer | null = null;
  private fluidDyeB: GPUBuffer | null = null;
  private fluidPackedOut: GPUBuffer | null = null;
  private fluidHasEnergy = false;

  private analyzeBindGroupLayout: GPUBindGroupLayout | null = null;
  private physicsBindGroupLayout: GPUBindGroupLayout | null = null;
  private renderBindGroupLayout: GPUBindGroupLayout | null = null;

  private analyzeBindGroup: GPUBindGroup | null = null;
  private physicsBindGroups: [GPUBindGroup | null, GPUBindGroup | null] = [null, null];
  private renderBindGroups: [GPUBindGroup | null, GPUBindGroup | null] = [null, null];

  private analyzeUniformBuffer: GPUBuffer | null = null;
  private physicsUniformBuffer: GPUBuffer | null = null;
  private renderUniformBuffer: GPUBuffer | null = null;

  private cellBaseBuffer: GPUBuffer | null = null;
  private cellStateBuffers: [GPUBuffer | null, GPUBuffer | null] = [null, null];
  private stateReadIdx: 0 | 1 = 0;
  private allocatedCellCount = 0;
  private allocatedCols = 0;
  private allocatedRows = 0;

  private sourceTexture: GPUTexture | null = null;
  private depthTexture: GPUTexture | null = null;
  private sourceWidth = 2;
  private sourceHeight = 2;
  private sourceToneBounds: SourceToneBounds = { blackFloor: 0, whiteCeil: 1 };

  private glyphAtlasTexture: GPUTexture | null = null;
  private sourceSampler: GPUSampler | null = null;
  private linearGlyphSampler: GPUSampler | null = null;
  private nearestGlyphSampler: GPUSampler | null = null;

  private analyzeUniformData = new ArrayBuffer(ANALYZE_UNIFORM_BYTES);
  private analyzeU32 = new Uint32Array(this.analyzeUniformData);
  private analyzeF32 = new Float32Array(this.analyzeUniformData);

  private fluidUniformData = new ArrayBuffer(FLUID_UNIFORM_BYTES);
  private fluidU32 = new Uint32Array(this.fluidUniformData);
  private fluidF32 = new Float32Array(this.fluidUniformData);

  private physicsUniformData = new ArrayBuffer(PHYSICS_UNIFORM_BYTES);
  private physicsU32 = new Uint32Array(this.physicsUniformData);
  private physicsF32 = new Float32Array(this.physicsUniformData);

  private renderUniformData = new ArrayBuffer(RENDER_UNIFORM_BYTES);
  private renderF32 = new Float32Array(this.renderUniformData);

  private config: AsciiConfig;
  private layout: GridLayout = {
    cols: 1,
    rows: 1,
    cellCount: 1,
    cellPx: 10,
    gridOriginX: 0,
    gridOriginY: 0,
    simWidth: 1,
    simHeight: 1,
  };
  private cssWidth = 1;
  private cssHeight = 1;
  private dpr = 1;

  private pointer: PointerState = {
    x: 0.5,
    y: 0.5,
    vx: 0,
    vy: 0,
    active: false,
    down: false,
  };
  private prevPointerX = 0.5;
  private prevPointerY = 0.5;
  private rawPointerX = 0.5;
  private rawPointerY = 0.5;
  private prevPointerActive = false;
  private smoothedVelPxX = 0;
  private smoothedVelPxY = 0;

  private shockwaves: ShockwaveSlot[] = createInitialShockwaves();
  private tilt: MagneticTiltState = createInitialMagneticTilt();
  private zoom: CameraZoomState = createInitialCameraZoom();
  private reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private shockwaveWriteIdx = 0;
  private lastDragShockX = -10;
  private lastDragShockY = -10;
  private lastDragShockTime = -10;
  private ambientShockTimer = 0;
  private ambientDropIdx = 0;

  private analyzeDirty = true;
  private reformPending = false;
  private reformLockTimer = 0;
  private isRunning = false;
  private rafId: number | null = null;
  private lastFrameTimeMs = 0;
  private elapsed = 0;
  private emaFps = 60;
  private activeEnergyEstimate = 0;

  private frameHook: ((canvas: HTMLCanvasElement, dt: number, elapsed: number) => void) | null = null;
  private deviceLost = false;
  private disposed = false;

  constructor(options: WebGpuEngineOptions = {}) {
    this.externalAdapter = options.adapter ?? null;
    this.externalDevice = options.device ?? null;
    this.config = { ...(options.initialConfig ?? DEFAULT_CONFIG) };
    if (this.externalAdapter) {
      this._adapterName = formatAdapterName(this.externalAdapter);
    }
  }

  get adapterName(): string {
    return this._adapterName;
  }

  async init(canvas: HTMLCanvasElement): Promise<void> {
    if (this.disposed) {
      throw new Error('Cannot initialize a disposed WebGpuAsciiEngine.');
    }
    if (typeof navigator === 'undefined' || !navigator.gpu) {
      throw new Error('WebGPU is not available in this browser.');
    }

    const adapter =
      this.externalAdapter ??
      (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }));
    if (!adapter) {
      throw new Error('Failed to acquire a WebGPU adapter.');
    }
    this._adapterName = formatAdapterName(adapter);

    const device = this.externalDevice ?? (await adapter.requestDevice());
    this.device = device;
    this.canvas = canvas;

    device.lost
      .then((info) => {
        this.deviceLost = true;
        this.stop();
        if (info.reason !== 'destroyed') {
          console.warn(`[WebGpuAsciiEngine] GPU device lost (${info.reason}): ${info.message}`);
        }
      })
      .catch(() => {
        // Ignore lost-promise rejection during shutdown
      });

    this.presentationFormat = navigator.gpu.getPreferredCanvasFormat();

    device.pushErrorScope('validation');
    this.createPipelinesAndResources(device);
    const validationErr = await device.popErrorScope();
    if (validationErr) {
      throw new Error(`WebGPU pipeline validation failed: ${validationErr.message}`);
    }

    const ctx = canvas.getContext('webgpu');
    if (!ctx) {
      throw new Error('Failed to acquire WebGPU canvas context.');
    }
    this.context = ctx;

    ctx.configure({
      device,
      format: this.presentationFormat,
      alphaMode: 'opaque',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });

    const rect = canvas.getBoundingClientRect();
    const initDpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2.5);
    const initW = Math.max(1, Math.round(rect.width || canvas.width / initDpr || 640));
    const initH = Math.max(1, Math.round(rect.height || canvas.height / initDpr || 480));
    this.resize(initW, initH, initDpr);
  }

  private createPipelinesAndResources(device: GPUDevice): void {
    // Samplers
    this.sourceSampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    });

    this.linearGlyphSampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    });

    this.nearestGlyphSampler = device.createSampler({
      magFilter: 'nearest',
      minFilter: 'nearest',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    });

    // Uniform Buffers
    this.analyzeUniformBuffer = device.createBuffer({
      label: 'AnalyzeUniforms',
      size: ANALYZE_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    this.physicsUniformBuffer = device.createBuffer({
      label: 'PhysicsUniforms',
      size: PHYSICS_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    this.renderUniformBuffer = device.createBuffer({
      label: 'RenderUniforms',
      size: RENDER_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    this.fluidUniformBuffer = device.createBuffer({
      label: 'FluidUniforms',
      size: FLUID_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    // 128x96 Eulerian Navier-Stokes + FLIP storage buffers
    const vec2Bytes = FLUID_GRID_CELLS * 8;
    const f32Bytes = FLUID_GRID_CELLS * 4;
    const vec4Bytes = FLUID_GRID_CELLS * 16;
    const storageUsage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;

    this.fluidVelA = device.createBuffer({ label: 'FluidVelA', size: vec2Bytes, usage: storageUsage });
    this.fluidVelB = device.createBuffer({ label: 'FluidVelB', size: vec2Bytes, usage: storageUsage });
    this.fluidVelPrev = device.createBuffer({ label: 'FluidVelPrev', size: vec2Bytes, usage: storageUsage });
    this.fluidCurlBuf = device.createBuffer({ label: 'FluidCurl', size: f32Bytes, usage: storageUsage });
    this.fluidDivBuf = device.createBuffer({ label: 'FluidDiv', size: f32Bytes, usage: storageUsage });
    this.fluidPresA = device.createBuffer({ label: 'FluidPresA', size: f32Bytes, usage: storageUsage });
    this.fluidPresB = device.createBuffer({ label: 'FluidPresB', size: f32Bytes, usage: storageUsage });
    this.fluidDyeA = device.createBuffer({ label: 'FluidDyeA', size: f32Bytes, usage: storageUsage });
    this.fluidDyeB = device.createBuffer({ label: 'FluidDyeB', size: f32Bytes, usage: storageUsage });
    this.fluidPackedOut = device.createBuffer({ label: 'FluidPackedOut', size: vec4Bytes, usage: storageUsage });

    // Glyph Atlas Texture (1536x64 rgba8unorm)
    this.glyphAtlasTexture = device.createTexture({
      label: 'GlyphAtlas',
      size: [ATLAS_WIDTH, ATLAS_HEIGHT, 1],
      format: 'rgba8unorm',
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.uploadGlyphAtlas(this.config.glyphSet);

    // Placeholder 2x2 Obsidian Source Texture
    this.sourceTexture = device.createTexture({
      label: 'PlaceholderSource',
      size: [2, 2, 1],
      format: 'rgba8unorm',
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
    const darkPixels = new Uint8Array(2 * 2 * 4);
    for (let i = 3; i < darkPixels.length; i += 4) darkPixels[i] = 255;
    device.queue.writeTexture(
      { texture: this.sourceTexture },
      darkPixels,
      { bytesPerRow: 2 * 4 },
      [2, 2, 1]
    );
    this.sourceWidth = 2;
    this.sourceHeight = 2;

    // Placeholder 2x2 Neutral Depth Texture (R=G=B=128, A=255)
    this.depthTexture = device.createTexture({
      label: 'PlaceholderDepth',
      size: [2, 2, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    const neutralDepth = new Uint8Array(2 * 2 * 4);
    for (let i = 0; i < neutralDepth.length; i += 4) {
      neutralDepth[i] = 128;
      neutralDepth[i + 1] = 128;
      neutralDepth[i + 2] = 128;
      neutralDepth[i + 3] = 255;
    }
    device.queue.writeTexture(
      { texture: this.depthTexture },
      neutralDepth,
      { bytesPerRow: 2 * 4 },
      [2, 2, 1]
    );

    // Bind Group Layouts
    this.analyzeBindGroupLayout = device.createBindGroupLayout({
      label: 'AnalyzeBGL',
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'float' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, sampler: { type: 'filtering' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'float' } },
      ],
    });

    this.physicsBindGroupLayout = device.createBindGroupLayout({
      label: 'PhysicsBGL',
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      ],
    });

    this.renderBindGroupLayout = device.createBindGroupLayout({
      label: 'RenderBGL',
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: 'uniform' },
        },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });

    // Shader Modules
    const analyzeModule = device.createShaderModule({ label: 'analyze.wgsl', code: analyzeWgsl });
    const fluidModule = device.createShaderModule({ label: 'fluid.wgsl', code: fluidWgsl });
    const physicsModule = device.createShaderModule({ label: 'physics.wgsl', code: physicsWgsl });
    const renderModule = device.createShaderModule({ label: 'render.wgsl', code: renderWgsl });

    // Navier-Stokes + FLIP Fluid Compute Pipelines & Static Bind Groups
    this.fluidAdvectBGL = device.createBindGroupLayout({
      label: 'FluidAdvectBGL',
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    const fluidSplatBGL = device.createBindGroupLayout({
      label: 'FluidSplatBGL',
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    const fluidCurlBGL = device.createBindGroupLayout({
      label: 'FluidCurlBGL',
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    const fluidVorticityBGL = device.createBindGroupLayout({
      label: 'FluidVorticityBGL',
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    const fluidDivergenceBGL = device.createBindGroupLayout({
      label: 'FluidDivergenceBGL',
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 9, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    const fluidPressureBGL = device.createBindGroupLayout({
      label: 'FluidPressureBGL',
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 10, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    const fluidGradSubBGL = device.createBindGroupLayout({
      label: 'FluidGradSubBGL',
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 10, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 11, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });

    this.fluidAdvectPipeline = device.createComputePipeline({
      label: 'FluidAdvectPipeline',
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.fluidAdvectBGL] }),
      compute: { module: fluidModule, entryPoint: 'cs_advect' },
    });
    this.fluidSplatPipeline = device.createComputePipeline({
      label: 'FluidSplatPipeline',
      layout: device.createPipelineLayout({ bindGroupLayouts: [fluidSplatBGL] }),
      compute: { module: fluidModule, entryPoint: 'cs_splat' },
    });
    this.fluidCurlPipeline = device.createComputePipeline({
      label: 'FluidCurlPipeline',
      layout: device.createPipelineLayout({ bindGroupLayouts: [fluidCurlBGL] }),
      compute: { module: fluidModule, entryPoint: 'cs_curl' },
    });
    this.fluidVorticityPipeline = device.createComputePipeline({
      label: 'FluidVorticityPipeline',
      layout: device.createPipelineLayout({ bindGroupLayouts: [fluidVorticityBGL] }),
      compute: { module: fluidModule, entryPoint: 'cs_vorticity' },
    });
    this.fluidDivergencePipeline = device.createComputePipeline({
      label: 'FluidDivergencePipeline',
      layout: device.createPipelineLayout({ bindGroupLayouts: [fluidDivergenceBGL] }),
      compute: { module: fluidModule, entryPoint: 'cs_divergence' },
    });
    this.fluidPressurePipeline = device.createComputePipeline({
      label: 'FluidPressurePipeline',
      layout: device.createPipelineLayout({ bindGroupLayouts: [fluidPressureBGL] }),
      compute: { module: fluidModule, entryPoint: 'cs_pressure' },
    });
    this.fluidGradSubPipeline = device.createComputePipeline({
      label: 'FluidGradSubPipeline',
      layout: device.createPipelineLayout({ bindGroupLayouts: [fluidGradSubBGL] }),
      compute: { module: fluidModule, entryPoint: 'cs_gradient_subtract' },
    });

    this.fluidSplatBG = device.createBindGroup({
      label: 'FluidSplatBG',
      layout: fluidSplatBGL,
      entries: [
        { binding: 0, resource: { buffer: this.fluidUniformBuffer } },
        { binding: 1, resource: { buffer: this.fluidVelB } },
        { binding: 2, resource: { buffer: this.fluidDyeB } },
        { binding: 4, resource: { buffer: this.fluidVelA } },
        { binding: 5, resource: { buffer: this.fluidDyeA } },
      ],
    });
    this.fluidCurlBG = device.createBindGroup({
      label: 'FluidCurlBG',
      layout: fluidCurlBGL,
      entries: [
        { binding: 0, resource: { buffer: this.fluidUniformBuffer } },
        { binding: 1, resource: { buffer: this.fluidVelA } },
        { binding: 7, resource: { buffer: this.fluidCurlBuf } },
      ],
    });
    this.fluidVorticityBG = device.createBindGroup({
      label: 'FluidVorticityBG',
      layout: fluidVorticityBGL,
      entries: [
        { binding: 0, resource: { buffer: this.fluidUniformBuffer } },
        { binding: 1, resource: { buffer: this.fluidVelA } },
        { binding: 2, resource: { buffer: this.fluidDyeA } },
        { binding: 8, resource: { buffer: this.fluidCurlBuf } },
        { binding: 4, resource: { buffer: this.fluidVelB } },
      ],
    });
    this.fluidDivergenceBG = device.createBindGroup({
      label: 'FluidDivergenceBG',
      layout: fluidDivergenceBGL,
      entries: [
        { binding: 0, resource: { buffer: this.fluidUniformBuffer } },
        { binding: 1, resource: { buffer: this.fluidVelB } },
        { binding: 8, resource: { buffer: this.fluidPresA } },
        { binding: 7, resource: { buffer: this.fluidDivBuf } },
        { binding: 9, resource: { buffer: this.fluidPresB } },
      ],
    });
    this.fluidPressureBGs = [
      device.createBindGroup({
        label: 'FluidPressureBG_BtoA',
        layout: fluidPressureBGL,
        entries: [
          { binding: 0, resource: { buffer: this.fluidUniformBuffer } },
          { binding: 8, resource: { buffer: this.fluidPresB } },
          { binding: 10, resource: { buffer: this.fluidDivBuf } },
          { binding: 7, resource: { buffer: this.fluidPresA } },
        ],
      }),
      device.createBindGroup({
        label: 'FluidPressureBG_AtoB',
        layout: fluidPressureBGL,
        entries: [
          { binding: 0, resource: { buffer: this.fluidUniformBuffer } },
          { binding: 8, resource: { buffer: this.fluidPresA } },
          { binding: 10, resource: { buffer: this.fluidDivBuf } },
          { binding: 7, resource: { buffer: this.fluidPresB } },
        ],
      }),
    ];
    this.fluidGradSubBG = device.createBindGroup({
      label: 'FluidGradSubBG',
      layout: fluidGradSubBGL,
      entries: [
        { binding: 0, resource: { buffer: this.fluidUniformBuffer } },
        { binding: 1, resource: { buffer: this.fluidVelB } },
        { binding: 2, resource: { buffer: this.fluidDyeA } },
        { binding: 8, resource: { buffer: this.fluidPresB } },
        { binding: 10, resource: { buffer: this.fluidCurlBuf } },
        { binding: 4, resource: { buffer: this.fluidVelA } },
        { binding: 7, resource: { buffer: this.fluidPresA } },
        { binding: 11, resource: { buffer: this.fluidPackedOut } },
      ],
    });

    // Pipelines
    this.analyzePipeline = device.createComputePipeline({
      label: 'AnalyzePipeline',
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.analyzeBindGroupLayout] }),
      compute: { module: analyzeModule, entryPoint: 'cs_analyze' },
    });

    this.physicsPipeline = device.createComputePipeline({
      label: 'PhysicsPipeline',
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.physicsBindGroupLayout] }),
      compute: { module: physicsModule, entryPoint: 'cs_physics' },
    });

    const renderPipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [this.renderBindGroupLayout],
    });

    const makeRenderPipeline = (targetFormat: GPUTextureFormat, label: string): GPURenderPipeline =>
      device.createRenderPipeline({
        label,
        layout: renderPipelineLayout,
        vertex: {
          module: renderModule,
          entryPoint: 'vs_main',
        },
        fragment: {
          module: renderModule,
          entryPoint: 'fs_main',
          targets: [
            {
              format: targetFormat,
              blend: {
                color: {
                  srcFactor: 'src-alpha',
                  dstFactor: 'one-minus-src-alpha',
                  operation: 'add',
                },
                // Keep destination alpha locked to 1.0 (opaque) for crisp PNG/video export
                alpha: {
                  srcFactor: 'zero',
                  dstFactor: 'one',
                  operation: 'add',
                },
              },
            },
          ],
        },
        primitive: {
          topology: 'triangle-list',
          cullMode: 'none',
        },
      });

    this.renderPipeline = makeRenderPipeline(this.presentationFormat, 'SwapchainRenderPipeline');
    this.snapshotRenderPipeline =
      this.presentationFormat === 'rgba8unorm'
        ? this.renderPipeline
        : makeRenderPipeline('rgba8unorm', 'SnapshotRenderPipeline');
  }

  private uploadGlyphAtlas(glyphSet: AsciiConfig['glyphSet']): void {
    if (!this.device || !this.glyphAtlasTexture || this.deviceLost) return;
    const atlasCanvas = buildGlyphAtlas(glyphSet);
    this.device.queue.copyExternalImageToTexture(
      { source: atlasCanvas },
      { texture: this.glyphAtlasTexture },
      [ATLAS_WIDTH, ATLAS_HEIGHT]
    );
  }

  private ensureCellBuffers(cellCount: number, cols: number, rows: number): boolean {
    if (!this.device || this.deviceLost) return false;
    if (
      this.cellBaseBuffer &&
      this.cellStateBuffers[0] &&
      this.cellStateBuffers[1] &&
      this.allocatedCellCount === cellCount &&
      this.allocatedCols === cols &&
      this.allocatedRows === rows
    ) {
      return false;
    }

    this.cellBaseBuffer?.destroy();
    this.cellStateBuffers[0]?.destroy();
    this.cellStateBuffers[1]?.destroy();

    const safeCount = Math.max(1, cellCount);
    this.cellBaseBuffer = this.device.createBuffer({
      label: 'CellBaseBuffer',
      size: safeCount * CELL_BASE_STRIDE,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    this.cellStateBuffers[0] = this.device.createBuffer({
      label: 'CellStateBufferA',
      size: safeCount * CELL_STATE_STRIDE,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    this.cellStateBuffers[1] = this.device.createBuffer({
      label: 'CellStateBufferB',
      size: safeCount * CELL_STATE_STRIDE,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    // Initialize resting CellState (scale = 1.0 at float index 5) in both ping-pong buffers
    const initState = new Float32Array(safeCount * CELL_STATE_FLOATS);
    for (let i = 0; i < safeCount; i++) {
      initState[i * CELL_STATE_FLOATS + 5] = 1.0;
    }
    this.device.queue.writeBuffer(this.cellStateBuffers[0], 0, initState);
    this.device.queue.writeBuffer(this.cellStateBuffers[1], 0, initState);

    this.stateReadIdx = 0;
    this.allocatedCellCount = safeCount;
    this.allocatedCols = cols;
    this.allocatedRows = rows;
    this.rebuildBindGroups();
    return true;
  }

  private rebuildBindGroups(): void {
    if (
      !this.device ||
      !this.analyzeBindGroupLayout ||
      !this.physicsBindGroupLayout ||
      !this.renderBindGroupLayout ||
      !this.analyzeUniformBuffer ||
      !this.physicsUniformBuffer ||
      !this.renderUniformBuffer ||
      !this.cellBaseBuffer ||
      !this.cellStateBuffers[0] ||
      !this.cellStateBuffers[1] ||
      !this.sourceTexture ||
      !this.depthTexture ||
      !this.glyphAtlasTexture ||
      !this.sourceSampler ||
      !this.linearGlyphSampler ||
      !this.nearestGlyphSampler ||
      !this.fluidPackedOut ||
      !this.fluidVelPrev ||
      !this.fluidAdvectBGL ||
      !this.fluidUniformBuffer ||
      !this.fluidVelA ||
      !this.fluidVelB ||
      !this.fluidDyeA ||
      !this.fluidDyeB
    ) {
      return;
    }

    this.fluidAdvectBGs[0] = this.device.createBindGroup({
      label: 'FluidAdvectBG_StateA',
      layout: this.fluidAdvectBGL,
      entries: [
        { binding: 0, resource: { buffer: this.fluidUniformBuffer } },
        { binding: 1, resource: { buffer: this.fluidVelA } },
        { binding: 2, resource: { buffer: this.fluidDyeA } },
        { binding: 3, resource: { buffer: this.cellStateBuffers[0] } },
        { binding: 4, resource: { buffer: this.fluidVelB } },
        { binding: 5, resource: { buffer: this.fluidDyeB } },
        { binding: 6, resource: { buffer: this.fluidVelPrev } },
      ],
    });

    this.fluidAdvectBGs[1] = this.device.createBindGroup({
      label: 'FluidAdvectBG_StateB',
      layout: this.fluidAdvectBGL,
      entries: [
        { binding: 0, resource: { buffer: this.fluidUniformBuffer } },
        { binding: 1, resource: { buffer: this.fluidVelA } },
        { binding: 2, resource: { buffer: this.fluidDyeA } },
        { binding: 3, resource: { buffer: this.cellStateBuffers[1] } },
        { binding: 4, resource: { buffer: this.fluidVelB } },
        { binding: 5, resource: { buffer: this.fluidDyeB } },
        { binding: 6, resource: { buffer: this.fluidVelPrev } },
      ],
    });

    this.analyzeBindGroup = this.device.createBindGroup({
      label: 'AnalyzeBG',
      layout: this.analyzeBindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: this.analyzeUniformBuffer } },
        { binding: 1, resource: this.sourceTexture.createView() },
        { binding: 2, resource: this.sourceSampler },
        { binding: 3, resource: { buffer: this.cellBaseBuffer } },
        { binding: 4, resource: this.depthTexture.createView() },
      ],
    });

    this.physicsBindGroups[0] = this.device.createBindGroup({
      label: 'PhysicsBG_AtoB',
      layout: this.physicsBindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: this.physicsUniformBuffer } },
        { binding: 1, resource: { buffer: this.cellBaseBuffer } },
        { binding: 2, resource: { buffer: this.cellStateBuffers[0] } },
        { binding: 3, resource: { buffer: this.cellStateBuffers[1] } },
        { binding: 4, resource: { buffer: this.fluidPackedOut } },
        { binding: 5, resource: { buffer: this.fluidVelPrev } },
      ],
    });

    this.physicsBindGroups[1] = this.device.createBindGroup({
      label: 'PhysicsBG_BtoA',
      layout: this.physicsBindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: this.physicsUniformBuffer } },
        { binding: 1, resource: { buffer: this.cellBaseBuffer } },
        { binding: 2, resource: { buffer: this.cellStateBuffers[1] } },
        { binding: 3, resource: { buffer: this.cellStateBuffers[0] } },
        { binding: 4, resource: { buffer: this.fluidPackedOut } },
        { binding: 5, resource: { buffer: this.fluidVelPrev } },
      ],
    });

    this.rebuildRenderBindGroup();
  }

  private rebuildRenderBindGroup(): void {
    if (
      !this.device ||
      !this.renderBindGroupLayout ||
      !this.renderUniformBuffer ||
      !this.cellBaseBuffer ||
      !this.cellStateBuffers[0] ||
      !this.cellStateBuffers[1] ||
      !this.glyphAtlasTexture ||
      !this.linearGlyphSampler ||
      !this.nearestGlyphSampler
    ) {
      return;
    }

    const glyphSampler = this.config.nearestFilter
      ? this.nearestGlyphSampler
      : this.linearGlyphSampler;

    const atlasView = this.glyphAtlasTexture.createView();

    this.renderBindGroups[0] = this.device.createBindGroup({
      label: 'RenderBG_A',
      layout: this.renderBindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: this.renderUniformBuffer } },
        { binding: 1, resource: { buffer: this.cellBaseBuffer } },
        { binding: 2, resource: { buffer: this.cellStateBuffers[0] } },
        { binding: 3, resource: atlasView },
        { binding: 4, resource: glyphSampler },
      ],
    });

    this.renderBindGroups[1] = this.device.createBindGroup({
      label: 'RenderBG_B',
      layout: this.renderBindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: this.renderUniformBuffer } },
        { binding: 1, resource: { buffer: this.cellBaseBuffer } },
        { binding: 2, resource: { buffer: this.cellStateBuffers[1] } },
        { binding: 3, resource: atlasView },
        { binding: 4, resource: glyphSampler },
      ],
    });
  }

  private packAnalyzeUniforms(
    layout: GridLayout,
    targetU32: Uint32Array,
    targetF32: Float32Array
  ): void {
    const rect = computeContainRect(
      layout.simWidth,
      layout.simHeight,
      this.sourceWidth,
      this.sourceHeight
    );

    targetU32[0] = layout.cols;
    targetU32[1] = layout.rows;
    targetU32[2] = layout.cellCount;
    targetU32[3] = ditherModeToIndex(this.config.ditherMode);

    targetF32[4] = layout.simWidth;
    targetF32[5] = layout.simHeight;
    targetF32[6] = layout.gridOriginX;
    targetF32[7] = layout.gridOriginY;

    targetF32[8] = rect.minX;
    targetF32[9] = rect.minY;
    targetF32[10] = rect.width;
    targetF32[11] = rect.height;

    const pal = getPalette(this.config.paletteId, this.config.themeMode);
    const effectiveInvert = Boolean(this.config.invert) !== Boolean(pal.isLight);

    targetF32[12] = layout.cellPx;
    targetF32[13] = this.config.contrast;
    targetF32[14] = this.config.brightness;
    targetU32[15] = effectiveInvert ? 1 : 0;

    targetF32[16] = this.sourceToneBounds.blackFloor;
    targetF32[17] = this.sourceToneBounds.whiteCeil;
    targetF32[18] = 0;
    targetF32[19] = 0;
  }

  private writeAnalyzeUniforms(): void {
    if (!this.device || !this.analyzeUniformBuffer) return;
    this.packAnalyzeUniforms(this.layout, this.analyzeU32, this.analyzeF32);
    this.device.queue.writeBuffer(this.analyzeUniformBuffer, 0, this.analyzeUniformData);
  }

  private writePhysicsUniforms(subDt: number): void {
    if (!this.device || !this.physicsUniformBuffer) return;

    const u32 = this.physicsU32;
    const f32 = this.physicsF32;

    // Row 0: gridCols, gridRows, cellCount, forceMode
    u32[0] = this.layout.cols;
    u32[1] = this.layout.rows;
    u32[2] = this.layout.cellCount;
    u32[3] = forceModeToIndex(this.config.forceMode);

    // Row 1: simSize, dt (per substep), elapsed
    f32[4] = this.layout.simWidth;
    f32[5] = this.layout.simHeight;
    f32[6] = subDt;
    f32[7] = this.elapsed;

    // Row 2: pointerPos, pointerVel
    f32[8] = this.pointer.x;
    f32[9] = this.pointer.y;
    f32[10] = this.smoothedVelPxX;
    f32[11] = this.smoothedVelPxY;

    // Row 3: pointerActive, pointerDown, reformPulse, ambientMotion
    u32[12] = this.pointer.active ? 1 : 0;
    u32[13] = this.pointer.down ? 1 : 0;
    u32[14] = this.reformPending ? 1 : this.reformLockTimer > 0 ? 2 : 0;
    u32[15] = this.config.ambientMotion ? 1 : 0;

    // Row 4: cellPx, forceRadiusPx, forceStrength, waveSpeed
    const minDim = Math.min(this.layout.simWidth, this.layout.simHeight);
    f32[16] = this.layout.cellPx;
    f32[17] = this.config.forceRadius * minDim;
    f32[18] = this.config.forceStrength;
    f32[19] = this.config.waveSpeed;

    // Row 5: damping, turbulence, brushHardness, brushShape
    f32[20] = this.config.damping;
    f32[21] = this.config.turbulence;
    f32[22] = this.config.brushHardness;
    u32[23] = brushShapeToIndex(this.config.brushShape);

    // Row 6: displacement, crossProportion, crossThickness, _pad0
    f32[24] = this.config.displacement;
    f32[25] = this.config.crossProportion;
    f32[26] = this.config.crossThickness;
    f32[27] = 0;

    // Rows 7..10: 4 active concentric ripple ring slots
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sw = this.shockwaves[i];
      const base = 28 + i * 4;
      f32[base] = sw.normX * this.layout.simWidth;
      f32[base + 1] = sw.normY * this.layout.simHeight;
      f32[base + 2] = sw.age;
      f32[base + 3] = sw.strength;
    }

    this.reformPending = false;
    this.device.queue.writeBuffer(this.physicsUniformBuffer, 0, this.physicsUniformData);
  }

  private packRenderUniforms(layout: GridLayout, targetF32: Float32Array): void {
    const pal = getPalette(this.config.paletteId, this.config.themeMode);

    targetF32[0] = layout.simWidth;
    targetF32[1] = layout.simHeight;
    targetF32[2] = layout.cellPx;
    targetF32[3] = this.elapsed;

    targetF32[4] = this.config.sourceChroma;
    targetF32[5] = this.config.edgeStrength;
    targetF32[6] = this.config.shimmerIntensity;
    targetF32[7] = this.config.chromaSplit;

    targetF32[8] = pal.bgRgb[0];
    targetF32[9] = pal.bgRgb[1];
    targetF32[10] = pal.bgRgb[2];
    targetF32[11] = pal.isLight ? 1.0 : 0.0;

    targetF32[12] = pal.midRgb[0];
    targetF32[13] = pal.midRgb[1];
    targetF32[14] = pal.midRgb[2];
    targetF32[15] = ATLAS_SLOTS;

    targetF32[16] = pal.inkRgb[0];
    targetF32[17] = pal.inkRgb[1];
    targetF32[18] = pal.inkRgb[2];
    targetF32[19] = this.config.nearestFilter ? 0.0 : 1.0;

    targetF32[20] = pal.accentRgb[0];
    targetF32[21] = pal.accentRgb[1];
    targetF32[22] = pal.accentRgb[2];
    targetF32[23] = this.config.displacement;

    targetF32[24] = pal.hotRgb[0];
    targetF32[25] = pal.hotRgb[1];
    targetF32[26] = pal.hotRgb[2];
    targetF32[27] = this.config.turbulence;

    targetF32[28] = this.tilt.tiltX;
    targetF32[29] = this.tilt.tiltY;
    targetF32[30] = this.tilt.tiltZ;
    targetF32[31] = this.zoom.scale;
  }

  private writeRenderUniforms(): void {
    if (!this.device || !this.renderUniformBuffer) return;
    this.packRenderUniforms(this.layout, this.renderF32);
    this.device.queue.writeBuffer(this.renderUniformBuffer, 0, this.renderUniformData);
  }

  private encodeAnalyzePass(encoder: GPUCommandEncoder): void {
    if (!this.analyzePipeline || !this.analyzeBindGroup || this.layout.cellCount <= 0) return;
    this.writeAnalyzeUniforms();
    const pass = encoder.beginComputePass({ label: 'AnalyzeComputePass' });
    pass.setPipeline(this.analyzePipeline);
    pass.setBindGroup(0, this.analyzeBindGroup);
    pass.dispatchWorkgroups(Math.ceil(this.layout.cellCount / WORKGROUP_SIZE));
    pass.end();
    this.analyzeDirty = false;
  }

  private clearFluidBuffers(): void {
    if (!this.device || this.deviceLost) return;
    const zeroVec2 = new Float32Array(FLUID_GRID_CELLS * 2);
    const zeroF32 = new Float32Array(FLUID_GRID_CELLS);
    const zeroVec4 = new Float32Array(FLUID_GRID_CELLS * 4);
    if (this.fluidVelA) this.device.queue.writeBuffer(this.fluidVelA, 0, zeroVec2);
    if (this.fluidVelB) this.device.queue.writeBuffer(this.fluidVelB, 0, zeroVec2);
    if (this.fluidVelPrev) this.device.queue.writeBuffer(this.fluidVelPrev, 0, zeroVec2);
    if (this.fluidCurlBuf) this.device.queue.writeBuffer(this.fluidCurlBuf, 0, zeroF32);
    if (this.fluidDivBuf) this.device.queue.writeBuffer(this.fluidDivBuf, 0, zeroF32);
    if (this.fluidPresA) this.device.queue.writeBuffer(this.fluidPresA, 0, zeroF32);
    if (this.fluidPresB) this.device.queue.writeBuffer(this.fluidPresB, 0, zeroF32);
    if (this.fluidDyeA) this.device.queue.writeBuffer(this.fluidDyeA, 0, zeroF32);
    if (this.fluidDyeB) this.device.queue.writeBuffer(this.fluidDyeB, 0, zeroF32);
    if (this.fluidPackedOut) this.device.queue.writeBuffer(this.fluidPackedOut, 0, zeroVec4);
    this.fluidHasEnergy = false;
  }

  private writeFluidUniforms(dt: number): void {
    if (!this.device || !this.fluidUniformBuffer) return;

    const u32 = this.fluidU32;
    const f32 = this.fluidF32;

    // Row 0: fluidW, fluidH, forceMode, brushShape
    u32[0] = FLUID_GRID_W;
    u32[1] = FLUID_GRID_H;
    u32[2] = forceModeToIndex(this.config.forceMode);
    u32[3] = brushShapeToIndex(this.config.brushShape);

    // Row 1: cellCols, cellRows, pointerActive, pointerDown
    u32[4] = this.layout.cols;
    u32[5] = this.layout.rows;
    u32[6] = this.pointer.active ? 1 : 0;
    u32[7] = this.pointer.down ? 1 : 0;

    // Row 2: reformPulse, ambientMotion, pad, pad
    u32[8] = this.reformPending ? 1 : this.reformLockTimer > 0 ? 2 : 0;
    u32[9] = this.config.ambientMotion ? 1 : 0;
    u32[10] = 0;
    u32[11] = 0;

    // Row 3: simSize, dt, elapsed
    f32[12] = this.layout.simWidth;
    f32[13] = this.layout.simHeight;
    f32[14] = dt;
    f32[15] = this.elapsed;

    // Row 4: pointerPos, pointerVel
    f32[16] = this.pointer.x;
    f32[17] = this.pointer.y;
    f32[18] = this.smoothedVelPxX;
    f32[19] = this.smoothedVelPxY;

    // Row 5: forceRadius, forceStrength, waveSpeed, damping
    f32[20] = this.config.forceRadius;
    f32[21] = this.config.forceStrength;
    f32[22] = this.config.waveSpeed;
    f32[23] = this.config.damping;

    // Row 6: turbulence, brushHardness, crossProportion, crossThickness
    f32[24] = this.config.turbulence;
    f32[25] = this.config.brushHardness;
    f32[26] = this.config.crossProportion;
    f32[27] = this.config.crossThickness;

    // Row 7: displacement, pad, pad, pad
    f32[28] = this.config.displacement;
    f32[29] = 0;
    f32[30] = 0;
    f32[31] = 0;

    // Rows 8..11: 4 active shockwave impulse slots (normX, normY, ageSec, strength)
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sw = this.shockwaves[i];
      const base = 32 + i * 4;
      f32[base] = sw.normX;
      f32[base + 1] = sw.normY;
      f32[base + 2] = sw.age;
      f32[base + 3] = sw.strength;
    }

    this.device.queue.writeBuffer(this.fluidUniformBuffer, 0, this.fluidUniformData);
  }

  private encodeFluidPass(encoder: GPUCommandEncoder, dt: number): void {
    const advectBG = this.fluidAdvectBGs[this.stateReadIdx];
    if (
      !this.fluidAdvectPipeline ||
      !this.fluidSplatPipeline ||
      !this.fluidCurlPipeline ||
      !this.fluidVorticityPipeline ||
      !this.fluidDivergencePipeline ||
      !this.fluidPressurePipeline ||
      !this.fluidGradSubPipeline ||
      !advectBG ||
      !this.fluidSplatBG ||
      !this.fluidCurlBG ||
      !this.fluidVorticityBG ||
      !this.fluidDivergenceBG ||
      !this.fluidPressureBGs[0] ||
      !this.fluidPressureBGs[1] ||
      !this.fluidGradSubBG
    ) {
      return;
    }

    this.writeFluidUniforms(dt);
    this.fluidHasEnergy = true;

    const wgX = Math.ceil(FLUID_GRID_W / 16);
    const wgY = Math.ceil(FLUID_GRID_H / 16);

    const dispatch = (label: string, pipeline: GPUComputePipeline, bg: GPUBindGroup): void => {
      const pass = encoder.beginComputePass({ label });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bg);
      pass.dispatchWorkgroups(wgX, wgY);
      pass.end();
    };

    // Full 7-stage incompressible Navier-Stokes + FLIP P2G step
    dispatch('FluidAdvectPass', this.fluidAdvectPipeline, advectBG);
    dispatch('FluidSplatPass', this.fluidSplatPipeline, this.fluidSplatBG);
    dispatch('FluidCurlPass', this.fluidCurlPipeline, this.fluidCurlBG);
    dispatch('FluidVorticityPass', this.fluidVorticityPipeline, this.fluidVorticityBG);
    dispatch('FluidDivergencePass', this.fluidDivergencePipeline, this.fluidDivergenceBG);

    for (let iter = 0; iter < FLUID_PRESSURE_ITERS; iter++) {
      const pbg = this.fluidPressureBGs[iter & 1];
      if (pbg) {
        dispatch('FluidPressurePass', this.fluidPressurePipeline, pbg);
      }
    }

    dispatch('FluidGradSubPass', this.fluidGradSubPipeline, this.fluidGradSubBG);
  }

  private encodePhysicsPass(encoder: GPUCommandEncoder, dt: number): void {
    if (
      !this.physicsPipeline ||
      !this.physicsBindGroups[0] ||
      !this.physicsBindGroups[1] ||
      this.layout.cellCount <= 0
    ) {
      return;
    }

    const substeps = computeWaveSubsteps(dt, this.config.waveSpeed);
    const subDt = dt / substeps;
    this.writePhysicsUniforms(subDt);

    const workgroups = Math.ceil(this.layout.cellCount / WORKGROUP_SIZE);
    for (let s = 0; s < substeps; s++) {
      const bg = this.physicsBindGroups[this.stateReadIdx];
      if (!bg) break;
      const pass = encoder.beginComputePass({ label: 'PhysicsComputePass' });
      pass.setPipeline(this.physicsPipeline);
      pass.setBindGroup(0, bg);
      pass.dispatchWorkgroups(workgroups);
      pass.end();
      this.stateReadIdx = (this.stateReadIdx ^ 1) as 0 | 1;
    }
  }

  private encodeRenderPass(
    encoder: GPUCommandEncoder,
    targetView: GPUTextureView,
    pipeline: GPURenderPipeline,
    bindGroup: GPUBindGroup,
    cellCount: number
  ): void {
    const pal = getPalette(this.config.paletteId, this.config.themeMode);
    const pass = encoder.beginRenderPass({
      label: 'MicrographicRenderPass',
      colorAttachments: [
        {
          view: targetView,
          clearValue: { r: pal.bgRgb[0], g: pal.bgRgb[1], b: pal.bgRgb[2], a: 1.0 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    });
    if (cellCount > 0) {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.draw(6, cellCount, 0, 0);
    }
    pass.end();
  }

  private submitImmediateRender(): void {
    const renderBG = this.renderBindGroups[this.stateReadIdx];
    if (
      !this.device ||
      !this.context ||
      !this.renderPipeline ||
      !renderBG ||
      this.deviceLost ||
      this.disposed
    ) {
      return;
    }

    let targetView: GPUTextureView;
    try {
      targetView = this.context.getCurrentTexture().createView();
    } catch {
      return;
    }

    this.writeRenderUniforms();
    const encoder = this.device.createCommandEncoder({ label: 'SyncRenderEncoder' });
    if (this.analyzeDirty) {
      this.encodeAnalyzePass(encoder);
    }
    this.encodeRenderPass(
      encoder,
      targetView,
      this.renderPipeline,
      renderBG,
      this.layout.cellCount
    );
    this.device.queue.submit([encoder.finish()]);
  }

  resize(width: number, height: number, dpr: number): void {
    if (!this.canvas || !this.device || !this.context || this.deviceLost || this.disposed) {
      return;
    }

    this.cssWidth = Math.max(1, Math.round(width));
    this.cssHeight = Math.max(1, Math.round(height));
    this.dpr = Math.min(Math.max(dpr || 1, 1), 2.5);

    const backingW = Math.max(1, Math.round(this.cssWidth * this.dpr));
    const backingH = Math.max(1, Math.round(this.cssHeight * this.dpr));

    if (this.canvas.width !== backingW || this.canvas.height !== backingH) {
      this.canvas.width = backingW;
      this.canvas.height = backingH;
    }

    this.layout = computeGridLayout(
      backingW,
      backingH,
      this.config.cellSize * this.dpr,
      MAX_WEBGPU_CELLS
    );

    this.ensureCellBuffers(this.layout.cellCount, this.layout.cols, this.layout.rows);
    this.analyzeDirty = true;

    // Submit 1 synchronous analyze + render pass in the exact same tick (zero cleared-buffer flicker)
    this.submitImmediateRender();
  }

  setSourceImage(source: ImageBitmap | HTMLCanvasElement): void {
    if (!this.device || this.deviceLost || this.disposed) return;

    const w = Math.max(1, source.width);
    const h = Math.max(1, source.height);

    this.sourceTexture?.destroy();
    this.sourceTexture = this.device.createTexture({
      label: 'SourceArtworkTexture',
      size: [w, h, 1],
      format: 'rgba8unorm',
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });

    this.device.queue.copyExternalImageToTexture(
      { source },
      { texture: this.sourceTexture },
      [w, h]
    );

    this.sourceWidth = w;
    this.sourceHeight = h;
    this.sourceToneBounds = computeSourceToneBounds(source);

    // Estimate smooth 128x128 monocular bas-relief depth map (< 2ms) & upload to GPU
    const depthMap = estimateImageDepth(
      source,
      this.sourceToneBounds.blackFloor,
      this.sourceToneBounds.whiteCeil
    );
    const depthRgba = depthMapToRgba(depthMap);
    this.depthTexture?.destroy();
    this.depthTexture = this.device.createTexture({
      label: 'SourceDepthTexture',
      size: [depthMap.width, depthMap.height, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    this.device.queue.writeTexture(
      { texture: this.depthTexture },
      depthRgba as Uint8Array<ArrayBuffer>,
      { bytesPerRow: depthMap.width * 4 },
      [depthMap.width, depthMap.height, 1]
    );

    this.analyzeDirty = true;
    this.rebuildBindGroups();
    this.submitImmediateRender();
  }

  setConfig(config: AsciiConfig): void {
    const prev = this.config;
    this.config = { ...config };

    if (!this.device || this.deviceLost || this.disposed) return;

    if (prev.glyphSet !== this.config.glyphSet) {
      this.uploadGlyphAtlas(this.config.glyphSet);
    }

    if (prev.nearestFilter !== this.config.nearestFilter) {
      this.rebuildRenderBindGroup();
    }

    const prevIsLight = Boolean(getPalette(prev.paletteId, prev.themeMode).isLight);
    const nextIsLight = Boolean(getPalette(this.config.paletteId, this.config.themeMode).isLight);

    if (prev.forceMode !== this.config.forceMode && this.fluidHasEnergy) {
      this.clearFluidBuffers();
    }

    if (prev.cellSize !== this.config.cellSize) {
      this.layout = computeGridLayout(
        this.layout.simWidth,
        this.layout.simHeight,
        this.config.cellSize * this.dpr,
        MAX_WEBGPU_CELLS
      );
      this.ensureCellBuffers(this.layout.cellCount, this.layout.cols, this.layout.rows);
      this.analyzeDirty = true;
    } else if (
      prev.ditherMode !== this.config.ditherMode ||
      prev.contrast !== this.config.contrast ||
      prev.brightness !== this.config.brightness ||
      prev.invert !== this.config.invert ||
      prevIsLight !== nextIsLight
    ) {
      this.analyzeDirty = true;
    }

    if (!this.isRunning) {
      this.submitImmediateRender();
    }
  }

  private screenToSimNorm(normX: number, normY: number): [number, number] {
    const invZoom = 1 / Math.max(this.zoom.scale, 0.5);
    return [0.5 + (normX - 0.5) * invZoom, 0.5 + (normY - 0.5) * invZoom];
  }

  private pushShockwaveSim(simNormX: number, simNormY: number, strength = 1.0): void {
    const slot = this.shockwaves[this.shockwaveWriteIdx];
    slot.normX = Math.min(Math.max(simNormX, -0.25), 1.25);
    slot.normY = Math.min(Math.max(simNormY, -0.25), 1.25);
    slot.age = 0;
    slot.strength = Math.max(0.1, strength);
    this.shockwaveWriteIdx = (this.shockwaveWriteIdx + 1) % MAX_SHOCKWAVES;
    this.activeEnergyEstimate = Math.min(1, this.activeEnergyEstimate + 0.42 * strength);
  }

  setPointer(pointer: PointerState): void {
    this.rawPointerX = pointer.x;
    this.rawPointerY = pointer.y;

    // Feed unzoomed screen coordinates into unified magnetic telephoto hover/drag camera rig
    updateMagneticTiltPointer(
      this.tilt,
      pointer.x,
      pointer.y,
      pointer.vx,
      pointer.vy,
      pointer.active,
      pointer.down
    );

    // Inverse-project pointer around stage center by 1 / zoomScale so fluid ripples land dead-on cursor
    const invZoom = 1 / Math.max(this.zoom.scale, 0.5);
    const adjX = 0.5 + (pointer.x - 0.5) * invZoom;
    const adjY = 0.5 + (pointer.y - 0.5) * invZoom;

    this.pointer = {
      x: adjX,
      y: adjY,
      vx: pointer.vx * invZoom,
      vy: pointer.vy * invZoom,
      active: pointer.active,
      down: pointer.down,
    };

    // Emit chained fluid/shockwave pulses while gliding or pressing across pulse-driven modes
    if (pointer.active) {
      const dx = adjX - this.lastDragShockX;
      const dy = adjY - this.lastDragShockY;
      const moved = Math.hypot(dx, dy);
      if (this.config.forceMode === 'shockwave') {
        if (pointer.down && moved > 0.065 && this.elapsed - this.lastDragShockTime > 0.16) {
          this.pushShockwaveSim(adjX, adjY, 1.25);
          this.lastDragShockX = adjX;
          this.lastDragShockY = adjY;
          this.lastDragShockTime = this.elapsed;
        } else if (!pointer.down && moved > 0.11 && this.elapsed - this.lastDragShockTime > 0.24) {
          this.pushShockwaveSim(adjX, adjY, 0.85);
          this.lastDragShockX = adjX;
          this.lastDragShockY = adjY;
          this.lastDragShockTime = this.elapsed;
        }
      } else if (pointer.down) {
        if (this.config.forceMode === 'tide' && moved > 0.085 && this.elapsed - this.lastDragShockTime > 0.22) {
          this.pushShockwaveSim(adjX, adjY, 0.72);
          this.lastDragShockX = adjX;
          this.lastDragShockY = adjY;
          this.lastDragShockTime = this.elapsed;
        } else if (this.config.forceMode === 'rain' && moved > 0.055 && this.elapsed - this.lastDragShockTime > 0.14) {
          this.pushShockwaveSim(adjX, adjY, 0.56);
          this.lastDragShockX = adjX;
          this.lastDragShockY = adjY;
          this.lastDragShockTime = this.elapsed;
        } else if (this.config.forceMode === 'ink-bloom' && moved > 0.11 && this.elapsed - this.lastDragShockTime > 0.34) {
          this.pushShockwaveSim(adjX, adjY, 0.62);
          this.lastDragShockX = adjX;
          this.lastDragShockY = adjY;
          this.lastDragShockTime = this.elapsed;
        }
      }
    }
  }

  setTiltInput(input: { pitch: number; yaw: number }): void {
    this.tilt.inputPitch = Math.max(-1, Math.min(1, input.pitch));
    this.tilt.inputYaw = Math.max(-1, Math.min(1, input.yaw));
  }

  adjustZoom(delta: number): void {
    adjustCameraZoom(this.zoom, delta);
  }

  resetZoom(): void {
    resetCameraZoom(this.zoom);
  }

  spawnShockwave(normX: number, normY: number, strength = 1.0): void {
    const [adjX, adjY] = this.screenToSimNorm(normX, normY);
    this.pushShockwaveSim(adjX, adjY, strength);
  }

  reform(): void {
    this.reformPending = true;
    this.reformLockTimer = 0.38;
    this.pointer.active = false;
    this.pointer.down = false;
    this.pointer.vx = 0;
    this.pointer.vy = 0;
    clearMagneticTiltPointer(this.tilt);
    this.prevPointerActive = false;
    this.smoothedVelPxX = 0;
    this.smoothedVelPxY = 0;
    this.ambientShockTimer = 0;
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      this.shockwaves[i].strength = 0;
      this.shockwaves[i].age = 99;
    }
    this.activeEnergyEstimate *= 0.2;
  }

  setFrameHook(
    hook: ((canvas: HTMLCanvasElement, dt: number, elapsed: number) => void) | null
  ): void {
    this.frameHook = hook;
  }

  start(): void {
    if (this.isRunning || this.disposed || this.deviceLost) return;
    this.isRunning = true;
    this.lastFrameTimeMs = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.isRunning = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private tick = (nowMs: number): void => {
    if (!this.isRunning || this.disposed || this.deviceLost) return;

    const rawDt = Math.max(0.0005, (nowMs - this.lastFrameTimeMs) * 0.001);
    this.lastFrameTimeMs = nowMs;
    const dt = Math.min(rawDt, 0.033);
    this.elapsed += dt;
    if (this.reformLockTimer > 0) {
      this.reformLockTimer = Math.max(0, this.reformLockTimer - dt);
    }

    // Integrate silky telephoto dolly & unified magnetic 3-axis camera spring
    const prevZoom = this.zoom.scale;
    stepCameraZoom(this.zoom, dt);
    if (this.pointer.active && Math.abs(this.zoom.scale - prevZoom) > 1e-6) {
      const [nextX, nextY] = this.screenToSimNorm(this.rawPointerX, this.rawPointerY);
      const shiftX = nextX - this.pointer.x;
      const shiftY = nextY - this.pointer.y;
      this.pointer.x = nextX;
      this.pointer.y = nextY;
      this.prevPointerX += shiftX;
      this.prevPointerY += shiftY;
    }
    stepMagneticTilt(this.tilt, dt, this.reducedMotion);

    // Smooth FPS telemetry
    const instFps = Math.min(240, 1 / rawDt);
    this.emaFps = this.emaFps * 0.9 + instFps * 0.1;

    // Derive frame-rate-independent pointer velocity in simulation pixels/sec
    if (this.pointer.active) {
      if (this.prevPointerActive) {
        const vx = ((this.pointer.x - this.prevPointerX) * this.layout.simWidth) / dt;
        const vy = ((this.pointer.y - this.prevPointerY) * this.layout.simHeight) / dt;
        const clampedVx = Math.max(-3600, Math.min(3600, vx));
        const clampedVy = Math.max(-3600, Math.min(3600, vy));
        this.smoothedVelPxX = this.smoothedVelPxX * 0.55 + clampedVx * 0.45;
        this.smoothedVelPxY = this.smoothedVelPxY * 0.55 + clampedVy * 0.45;
      } else {
        this.smoothedVelPxX = 0;
        this.smoothedVelPxY = 0;
      }
      this.prevPointerX = this.pointer.x;
      this.prevPointerY = this.pointer.y;
      this.prevPointerActive = true;
    } else {
      this.smoothedVelPxX *= Math.pow(0.8, dt * 60);
      this.smoothedVelPxY *= Math.pow(0.8, dt * 60);
      this.prevPointerActive = false;
    }

    // Advance shockwave ring buffer ages
    let shockEnergy = 0;
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sw = this.shockwaves[i];
      if (sw.strength > 0) {
        sw.age += dt;
        if (sw.age >= SHOCKWAVE_LIFETIME_SEC) {
          sw.strength = 0;
        } else {
          shockEnergy += sw.strength * Math.exp(-sw.age * 1.4);
        }
      }
    }

    // Contemplative ambient ripples/tides/raindrops/blooms when enabled and not calming
    if (this.reformLockTimer <= 0) {
      if (this.config.forceMode === 'rain' && (this.config.ambientMotion || this.pointer.active)) {
        this.ambientShockTimer += dt;
        const rainInterval = this.pointer.down ? 0.24 : this.pointer.active ? 0.38 : 0.56;
        if (this.ambientShockTimer >= rainInterval / Math.max(0.5, this.config.waveSpeed * 0.75 + 0.25)) {
          this.ambientShockTimer = 0;
          const [rx, ry] = computeRainDropPosition(
            this.ambientDropIdx++,
            this.pointer.active,
            this.pointer.x,
            this.pointer.y,
            this.config.forceRadius
          );
          this.pushShockwaveSim(rx, ry, this.pointer.down ? 0.64 : this.pointer.active ? 0.52 : 0.44);
        }
      } else if (this.config.ambientMotion && !this.pointer.down) {
        if (this.config.forceMode === 'tide') {
          this.ambientShockTimer += dt;
          if (this.ambientShockTimer >= 2.85) {
            this.ambientShockTimer = 0;
            this.pushShockwaveSim(
              this.pointer.active ? this.pointer.x : 0.5,
              this.pointer.active ? this.pointer.y : 0.48,
              0.58
            );
          }
        } else if (this.config.forceMode === 'ripple' && !this.pointer.active) {
          this.ambientShockTimer += dt;
          if (this.ambientShockTimer >= 3.4) {
            this.ambientShockTimer = 0;
            const [dx, dy] = AMBIENT_DROP_POINTS[this.ambientDropIdx % AMBIENT_DROP_POINTS.length];
            this.ambientDropIdx++;
            this.pushShockwaveSim(dx, dy, 0.55);
          }
        } else if (this.config.forceMode === 'ink-bloom' && !this.pointer.active) {
          this.ambientShockTimer += dt;
          if (this.ambientShockTimer >= 4.1) {
            this.ambientShockTimer = 0;
            const [dx, dy] = AMBIENT_DROP_POINTS[this.ambientDropIdx % AMBIENT_DROP_POINTS.length];
            this.ambientDropIdx++;
            this.pushShockwaveSim(dx, dy, 0.48);
          }
        } else if (this.config.forceMode === 'shockwave' && !this.pointer.active) {
          this.ambientShockTimer += dt;
          if (this.ambientShockTimer >= 2.2) {
            this.ambientShockTimer = 0;
            const [dx, dy] = AMBIENT_DROP_POINTS[this.ambientDropIdx % AMBIENT_DROP_POINTS.length];
            this.ambientDropIdx++;
            this.pushShockwaveSim(dx, dy, 0.92);
          }
        } else {
          this.ambientShockTimer = 0;
        }
      } else {
        this.ambientShockTimer = 0;
      }
    } else {
      this.ambientShockTimer = 0;
    }

    // Lightweight CPU-side fluid energy telemetry estimate (zero GPU readback stalls)
    const speedNorm = Math.min(1, Math.hypot(this.smoothedVelPxX, this.smoothedVelPxY) / 1400);
    let modeBaseline = 0;
    switch (this.config.forceMode) {
      case 'scan-beam':
      case 'aurora':
        modeBaseline = 0.26;
        break;
      case 'harmonic':
      case 'caustic':
      case 'vortex':
        modeBaseline = 0.24;
        break;
      case 'rain':
      case 'flip':
        modeBaseline = 0.22;
        break;
      case 'incense':
      case 'navier':
        modeBaseline = 0.2;
        break;
      case 'ink-bloom':
      case 'shockwave':
        modeBaseline = 0.18;
        break;
      case 'tide':
      case 'magnetic':
        modeBaseline = 0.14;
        break;
      default:
        modeBaseline = 0;
    }
    const ptrEnergy = this.pointer.active
      ? (this.pointer.down ? 0.44 : 0.22) + speedNorm * 0.42
      : 0;
    const targetEnergy =
      this.reformLockTimer > 0
        ? 0
        : Math.min(
            1,
            (ptrEnergy + shockEnergy * 0.62 + modeBaseline) * Math.min(1.4, this.config.forceStrength)
          );
    this.activeEnergyEstimate =
      this.activeEnergyEstimate * Math.pow(0.92, dt * 60) +
      targetEnergy * (1 - Math.pow(0.92, dt * 60));

    this.renderFrame(dt);

    if (this.isRunning && !this.disposed && !this.deviceLost) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };

  private renderFrame(dt: number): void {
    if (
      !this.device ||
      !this.context ||
      !this.canvas ||
      !this.renderPipeline ||
      !this.renderBindGroups[0] ||
      !this.renderBindGroups[1] ||
      this.deviceLost ||
      this.disposed
    ) {
      return;
    }

    let targetView: GPUTextureView;
    try {
      targetView = this.context.getCurrentTexture().createView();
    } catch {
      return;
    }

    this.writeRenderUniforms();

    const encoder = this.device.createCommandEncoder({ label: 'FrameEncoder' });
    if (this.analyzeDirty) {
      this.encodeAnalyzePass(encoder);
    }
    if (isFluidSolverMode(this.config.forceMode) || (this.reformLockTimer > 0 && this.fluidHasEnergy)) {
      this.encodeFluidPass(encoder, dt);
    }
    this.encodePhysicsPass(encoder, dt);

    const activeRenderBG = this.renderBindGroups[this.stateReadIdx];
    if (activeRenderBG) {
      this.encodeRenderPass(
        encoder,
        targetView,
        this.renderPipeline,
        activeRenderBG,
        this.layout.cellCount
      );
    }

    this.device.queue.submit([encoder.finish()]);

    // Synchronously invoke live frame hook BEFORE returning to browser compositor
    // so video capture never reads a cleared WebGPU swapchain frame.
    if (this.frameHook) {
      this.frameHook(this.canvas, dt, this.elapsed);
    }
  }

  getTelemetry(): EngineTelemetry {
    return {
      backend: this.backend,
      adapterName: this._adapterName,
      fps: Math.round(this.emaFps),
      cols: this.layout.cols,
      rows: this.layout.rows,
      cellCount: this.layout.cellCount,
      activeEnergy: Math.round(Math.min(1, Math.max(0, this.activeEnergyEstimate)) * 1000) / 1000,
      tiltDeg: getMagneticTiltDeg(this.tilt),
      tiltActive: isMagneticTiltInputActive(this.tilt),
      zoomScale: Math.round(this.zoom.scale * 1000) / 1000,
    };
  }

  async renderSnapshot(width: number, height: number): Promise<ImageData> {
    if (
      !this.device ||
      !this.snapshotRenderPipeline ||
      !this.analyzePipeline ||
      !this.analyzeBindGroupLayout ||
      !this.renderBindGroupLayout ||
      !this.sourceTexture ||
      !this.depthTexture ||
      !this.glyphAtlasTexture ||
      !this.sourceSampler ||
      !this.linearGlyphSampler ||
      !this.nearestGlyphSampler ||
      this.deviceLost ||
      this.disposed
    ) {
      throw new Error('WebGpuAsciiEngine is not ready to render a snapshot.');
    }

    const outW = Math.max(2, Math.round(width));
    const outH = Math.max(2, Math.round(height));
    const bytesPerRow = Math.ceil((outW * 4) / 256) * 256;
    const stagingBytes = bytesPerRow * outH;

    const offscreenTexture = this.device.createTexture({
      label: 'SnapshotOffscreenTexture',
      size: [outW, outH, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });

    const stagingBuffer = this.device.createBuffer({
      label: 'SnapshotStagingBuffer',
      size: stagingBytes,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });

    const tempBuffers: GPUBuffer[] = [];

    try {
      const targetAspect = outW / outH;
      const liveAspect = this.layout.simWidth / Math.max(1, this.layout.simHeight);
      const activeRenderBG = this.renderBindGroups[this.stateReadIdx];
      const sameAspect =
        Math.abs(targetAspect - liveAspect) < 0.025 &&
        this.cellBaseBuffer !== null &&
        this.cellStateBuffers[this.stateReadIdx] !== null &&
        activeRenderBG !== null;

      const encoder = this.device.createCommandEncoder({ label: 'SnapshotEncoder' });

      if (sameAspect && activeRenderBG) {
        // Native aspect export: render live fluid-ripple state directly at target 2x/4K resolution!
        if (this.analyzeDirty) {
          this.encodeAnalyzePass(encoder);
        }
        this.writeRenderUniforms();
        this.encodeRenderPass(
          encoder,
          offscreenTexture.createView(),
          this.snapshotRenderPipeline,
          activeRenderBG,
          this.layout.cellCount
        );
      } else {
        // Custom export aspect (1:1, 4:5, 16:9, 9:16): fresh contain-framed grid fitted cleanly
        const refMinCss = Math.max(320, Math.min(this.cssWidth, this.cssHeight));
        const exportScale = Math.max(1, Math.min(outW, outH) / refMinCss);
        const snapLayout = computeGridLayout(
          outW,
          outH,
          this.config.cellSize * exportScale,
          MAX_WEBGPU_CELLS
        );

        const snapAnalyzeUniformBuf = this.device.createBuffer({
          label: 'SnapAnalyzeUniforms',
          size: ANALYZE_UNIFORM_BYTES,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        const snapRenderUniformBuf = this.device.createBuffer({
          label: 'SnapRenderUniforms',
          size: RENDER_UNIFORM_BYTES,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        const snapBaseBuf = this.device.createBuffer({
          label: 'SnapCellBase',
          size: snapLayout.cellCount * CELL_BASE_STRIDE,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        const snapStateBuf = this.device.createBuffer({
          label: 'SnapCellState',
          size: snapLayout.cellCount * CELL_STATE_STRIDE,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        tempBuffers.push(snapAnalyzeUniformBuf, snapRenderUniformBuf, snapBaseBuf, snapStateBuf);

        const initState = new Float32Array(snapLayout.cellCount * CELL_STATE_FLOATS);
        for (let i = 0; i < snapLayout.cellCount; i++) {
          initState[i * CELL_STATE_FLOATS + 5] = 1.0;
        }
        this.device.queue.writeBuffer(snapStateBuf, 0, initState);

        const snapAnalyzeData = new ArrayBuffer(ANALYZE_UNIFORM_BYTES);
        this.packAnalyzeUniforms(
          snapLayout,
          new Uint32Array(snapAnalyzeData),
          new Float32Array(snapAnalyzeData)
        );
        this.device.queue.writeBuffer(snapAnalyzeUniformBuf, 0, snapAnalyzeData);

        const snapRenderData = new ArrayBuffer(RENDER_UNIFORM_BYTES);
        this.packRenderUniforms(snapLayout, new Float32Array(snapRenderData));
        this.device.queue.writeBuffer(snapRenderUniformBuf, 0, snapRenderData);

        const snapAnalyzeBG = this.device.createBindGroup({
          layout: this.analyzeBindGroupLayout,
          entries: [
            { binding: 0, resource: { buffer: snapAnalyzeUniformBuf } },
            { binding: 1, resource: this.sourceTexture.createView() },
            { binding: 2, resource: this.sourceSampler },
            { binding: 3, resource: { buffer: snapBaseBuf } },
            { binding: 4, resource: this.depthTexture.createView() },
          ],
        });

        const glyphSampler = this.config.nearestFilter
          ? this.nearestGlyphSampler
          : this.linearGlyphSampler;

        const snapRenderBG = this.device.createBindGroup({
          layout: this.renderBindGroupLayout,
          entries: [
            { binding: 0, resource: { buffer: snapRenderUniformBuf } },
            { binding: 1, resource: { buffer: snapBaseBuf } },
            { binding: 2, resource: { buffer: snapStateBuf } },
            { binding: 3, resource: this.glyphAtlasTexture.createView() },
            { binding: 4, resource: glyphSampler },
          ],
        });

        const analyzePass = encoder.beginComputePass({ label: 'SnapAnalyzePass' });
        analyzePass.setPipeline(this.analyzePipeline);
        analyzePass.setBindGroup(0, snapAnalyzeBG);
        analyzePass.dispatchWorkgroups(Math.ceil(snapLayout.cellCount / WORKGROUP_SIZE));
        analyzePass.end();

        this.encodeRenderPass(
          encoder,
          offscreenTexture.createView(),
          this.snapshotRenderPipeline,
          snapRenderBG,
          snapLayout.cellCount
        );
      }

      encoder.copyTextureToBuffer(
        { texture: offscreenTexture },
        { buffer: stagingBuffer, bytesPerRow, rowsPerImage: outH },
        [outW, outH, 1]
      );

      this.device.queue.submit([encoder.finish()]);
      await stagingBuffer.mapAsync(GPUMapMode.READ);

      const mapped = new Uint8Array(stagingBuffer.getMappedRange());
      const pixels = new Uint8ClampedArray(outW * outH * 4);
      const rowByteLen = outW * 4;

      for (let y = 0; y < outH; y++) {
        const srcOffset = y * bytesPerRow;
        pixels.set(mapped.subarray(srcOffset, srcOffset + rowByteLen), y * rowByteLen);
      }

      stagingBuffer.unmap();
      return new ImageData(pixels, outW, outH);
    } finally {
      stagingBuffer.destroy();
      offscreenTexture.destroy();
      for (const buf of tempBuffers) {
        buf.destroy();
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.frameHook = null;

    this.cellBaseBuffer?.destroy();
    this.cellStateBuffers[0]?.destroy();
    this.cellStateBuffers[1]?.destroy();
    this.analyzeUniformBuffer?.destroy();
    this.fluidUniformBuffer?.destroy();
    this.physicsUniformBuffer?.destroy();
    this.renderUniformBuffer?.destroy();
    this.fluidVelA?.destroy();
    this.fluidVelB?.destroy();
    this.fluidVelPrev?.destroy();
    this.fluidCurlBuf?.destroy();
    this.fluidDivBuf?.destroy();
    this.fluidPresA?.destroy();
    this.fluidPresB?.destroy();
    this.fluidDyeA?.destroy();
    this.fluidDyeB?.destroy();
    this.fluidPackedOut?.destroy();
    this.sourceTexture?.destroy();
    this.depthTexture?.destroy();
    this.glyphAtlasTexture?.destroy();

    this.cellBaseBuffer = null;
    this.cellStateBuffers = [null, null];
    this.physicsBindGroups = [null, null];
    this.renderBindGroups = [null, null];
    this.analyzeUniformBuffer = null;
    this.physicsUniformBuffer = null;
    this.renderUniformBuffer = null;
    this.sourceTexture = null;
    this.depthTexture = null;
    this.glyphAtlasTexture = null;

    try {
      this.context?.unconfigure();
    } catch {
      // Ignore context cleanup errors
    }
    this.context = null;
    this.device = null;
    this.canvas = null;
  }
}
