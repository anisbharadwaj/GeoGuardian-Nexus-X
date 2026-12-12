import type { HardwareProfileInfo, HardwareProfileMode } from '../../shared/types.ts';

export function detectHardwareProfile(): HardwareProfileInfo {
  const cpuCores =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? navigator.hardwareConcurrency
      : 4;

  const navAny = navigator as Navigator & { deviceMemory?: number };
  const deviceMemoryGb =
    typeof navigator !== 'undefined' && typeof navAny.deviceMemory === 'number'
      ? navAny.deviceMemory
      : null;

  let webglSupported = false;
  let webglRenderer = 'Unavailable';

  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (gl) {
        webglSupported = true;
        const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
        if (debugInfo) {
          webglRenderer = String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || 'WebGL');
        } else {
          webglRenderer = String(gl.getParameter(gl.RENDERER) || 'WebGL');
        }
      }
    } catch {
      webglSupported = false;
    }
  }

  const isSoftwareRenderer = /(SwiftShader|llvmpipe|Software|Microsoft Basic Render)/i.test(
    webglRenderer,
  );

  let recommendedMode: HardwareProfileMode = 'BALANCED';
  let rationale = 'Standard multi-core CPU with WebGL hardware acceleration.';

  if (!webglSupported || isSoftwareRenderer || cpuCores <= 2 || (deviceMemoryGb !== null && deviceMemoryGb <= 2)) {
    recommendedMode = 'LOW_RESOURCE';
    rationale = isSoftwareRenderer
      ? 'Software WebGL detected; recommends 2D/low-particle profile for smooth responsiveness.'
      : 'Low CPU/memory budget detected; recommends reduced rain particles and static map rendering.';
  } else if (cpuCores >= 8 && (deviceMemoryGb === null || deviceMemoryGb >= 8) && !isSoftwareRenderer) {
    recommendedMode = 'HIGH_PERFORMANCE';
    rationale = 'Multi-core hardware WebGL GPU detected; full 3D rain particles and terrain shading enabled.';
  }

  return {
    recommendedMode,
    cpuCores,
    deviceMemoryGb,
    webglSupported,
    webglRenderer,
    storageQuotaMb: null,
    rationale,
  };
}

export async function getStorageQuotaMb(): Promise<number | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return null;
  }
  try {
    const est = await navigator.storage.estimate();
    if (typeof est.quota === 'number') {
      return Math.round(est.quota / (1024 * 1024));
    }
    return null;
  } catch {
    return null;
  }
}
