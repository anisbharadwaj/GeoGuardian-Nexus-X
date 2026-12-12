import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { DistrictMetadata, ElevationGridResponse } from '../../shared/types.ts';
import type { OverviewDistrictRow } from '../services/apiClient.ts';
import { getAlertStyle } from '../utils/riskStyles.ts';
import { AssamMap2DFallback } from './AssamMap2DFallback.tsx';

export interface TerrainLayerControls {
  showWireframe: boolean;
  showSatelliteGrid: boolean;
  showRivers: boolean;
  showPrecipitation: boolean;
  showHeatmap: boolean;
  autoOrbit: boolean;
  reducedMotion: boolean;
}

interface AssamTerrain3DProps {
  districts: DistrictMetadata[];
  overviewRows: OverviewDistrictRow[];
  rivers: {
    brahmaputra: Array<[number, number]>;
    barak: Array<[number, number]>;
    subansiri: Array<[number, number]>;
    manasBeki: Array<[number, number]>;
  };
  elevationGrid: ElevationGridResponse | null;
  selectedDistrictId: string;
  onSelectDistrict: (id: string) => void;
  layers: TerrainLayerControls;
  activeRainIntensityMmHr: number;
  activeDischargeM3s: number;
  isSimulationMode: boolean;
  force2D: boolean;
  resetSignal: number;
  cameraPreset?: { key: 'overview' | 'brahmaputra' | 'barak' | 'haflong'; nonce: number } | null;
  onRegisterScreenshot?: (fn: () => string | null) => void;
}

const MIN_LON = 89.6;
const MAX_LON = 95.6;
const MIN_LAT = 24.4;
const MAX_LAT = 27.9;
const WORLD_WIDTH = 24;
const WORLD_DEPTH = 14;

function lonLatToWorld(lon: number, lat: number): [number, number] {
  const nx = (lon - MIN_LON) / (MAX_LON - MIN_LON) - 0.5;
  const nz = 0.5 - (lat - MIN_LAT) / (MAX_LAT - MIN_LAT);
  return [nx * WORLD_WIDTH, nz * WORLD_DEPTH];
}

function sampleElevationFromGrid(
  grid: ElevationGridResponse | null,
  lon: number,
  lat: number,
): number {
  if (!grid || grid.elevationsM.length === 0) return 65;
  const u = Math.max(0, Math.min(1, (lon - grid.minLon) / (grid.maxLon - grid.minLon)));
  const v = Math.max(0, Math.min(1, (lat - grid.minLat) / (grid.maxLat - grid.minLat)));
  const colF = u * (grid.cols - 1);
  const rowF = v * (grid.rows - 1);
  const c0 = Math.floor(colF);
  const c1 = Math.min(grid.cols - 1, c0 + 1);
  const r0 = Math.floor(rowF);
  const r1 = Math.min(grid.rows - 1, r0 + 1);
  const tx = colF - c0;
  const ty = rowF - r0;

  const e00 = grid.elevationsM[r0 * grid.cols + c0] ?? 65;
  const e10 = grid.elevationsM[r0 * grid.cols + c1] ?? 65;
  const e01 = grid.elevationsM[r1 * grid.cols + c0] ?? 65;
  const e11 = grid.elevationsM[r1 * grid.cols + c1] ?? 65;

  const top = e00 * (1 - tx) + e10 * tx;
  const bot = e01 * (1 - tx) + e11 * tx;
  return top * (1 - ty) + bot * ty;
}

function elevationToWorldY(elevM: number): number {
  // Smooth compressed vertical relief so 50m floodplains and 2000m Himalayas both read clearly
  return Math.pow(Math.max(0, elevM) / 1800, 0.72) * 3.6;
}

function createGraticuleTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0a1628';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle terrain micro-grid
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.16)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(96, 165, 250, 0.28)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 512; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 3);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

// Pre-allocated math helpers outside render loop (zero GC churn)
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();
const _tmpColor = new THREE.Color();

export const AssamTerrain3D: React.FC<AssamTerrain3DProps> = ({
  districts,
  overviewRows,
  rivers,
  elevationGrid,
  selectedDistrictId,
  onSelectDistrict,
  layers,
  activeRainIntensityMmHr,
  activeDischargeM3s,
  isSimulationMode,
  force2D,
  resetSignal,
  cameraPreset,
  onRegisterScreenshot,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<{
    district: DistrictMetadata;
    row?: OverviewDistrictRow;
    x: number;
    y: number;
  } | null>(null);

  // Mutable refs so React state updates never recreate the Three.js renderer
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const overviewRef = useRef(overviewRows);
  overviewRef.current = overviewRows;
  const selectedIdRef = useRef(selectedDistrictId);
  selectedIdRef.current = selectedDistrictId;
  const rainRef = useRef(activeRainIntensityMmHr);
  rainRef.current = activeRainIntensityMmHr;
  const dischargeRef = useRef(activeDischargeM3s);
  dischargeRef.current = activeDischargeM3s;
  const simRef = useRef(isSimulationMode);
  simRef.current = isSimulationMode;
  const onSelectRef = useRef(onSelectDistrict);
  onSelectRef.current = onSelectDistrict;
  const elevationGridRef = useRef(elevationGrid);
  elevationGridRef.current = elevationGrid;

  const cameraTransitionActiveRef = useRef(false);
  const focusDistrictTriggerRef = useRef<(id: string) => void>(() => {});
  const rebuildTerrainRef = useRef<() => void>(() => {});
  const updateBeaconColorsRef = useRef<() => void>(() => {});

  useEffect(() => {
    focusDistrictTriggerRef.current(selectedDistrictId);
  }, [selectedDistrictId]);

  useEffect(() => {
    if (resetSignal > 0) {
      _camGoalPos.set(0, 12.5, 16.5);
      _camGoalTarget.set(0, 0.2, 0);
      cameraTransitionActiveRef.current = true;
    }
  }, [resetSignal]);

  useEffect(() => {
    if (!cameraPreset) return;
    if (cameraPreset.key === 'overview') {
      _camGoalPos.set(0, 12.5, 16.5);
      _camGoalTarget.set(0, 0.2, 0);
    } else if (cameraPreset.key === 'brahmaputra') {
      _camGoalPos.set(1.5, 8.2, 9.8);
      _camGoalTarget.set(1.2, 0.3, -1.5);
    } else if (cameraPreset.key === 'barak') {
      _camGoalPos.set(2.2, 6.8, 10.6);
      _camGoalTarget.set(1.2, 0.2, 4.2);
    } else if (cameraPreset.key === 'haflong') {
      _camGoalPos.set(5.4, 5.6, 8.8);
      _camGoalTarget.set(1.6, 0.8, 2.8);
    }
    cameraTransitionActiveRef.current = true;
  }, [cameraPreset]);

  useEffect(() => {
    rebuildTerrainRef.current();
  }, [elevationGrid, overviewRows, layers.showHeatmap, layers.showSatelliteGrid]);

  useEffect(() => {
    updateBeaconColorsRef.current();
  }, [overviewRows, selectedDistrictId]);

  useEffect(() => {
    if (force2D || districts.length === 0) return;
    const container = mountRef.current;
    if (!container) return;

    // WebGL & Software-GL Detection
    let isSoftwareGl = false;
    try {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) {
        setWebglUnavailable(true);
        return;
      }
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 280);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#030712');
    scene.fog = new THREE.FogExp2('#030712', 0.022);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 160);
    camera.position.set(0, 12.5, 16.5);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 6;
    controls.maxDistance = 32;
    controls.maxPolarAngle = Math.PI / 2.15;
    controls.target.set(0, 0.2, 0);

    controls.addEventListener('start', () => {
      cameraTransitionActiveRef.current = false;
    });

    // Warm/cool 3-point lighting rig
    const hemiLight = new THREE.HemisphereLight(0x7dd3fc, 0x0b1625, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 1.5);
    keyLight.position.set(12, 18, 10);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 48;
    keyLight.shadow.camera.left = -14;
    keyLight.shadow.camera.right = 14;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x00f0ff, 0.75);
    rimLight.position.set(-14, 9, -12);
    scene.add(rimLight);

    // 1. Geospatially Grounded Assam Valley Terrain Mesh
    const segX = 88;
    const segZ = 56;
    const terrainGeo = new THREE.PlaneGeometry(WORLD_WIDTH, WORLD_DEPTH, segX, segZ);
    terrainGeo.rotateX(-Math.PI / 2);

    const graticuleTex = createGraticuleTexture(renderer.capabilities.getMaxAnisotropy());
    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.16,
      flatShading: false,
      map: graticuleTex,
    });

    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = !isSoftwareGl;
    scene.add(terrainMesh);

    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      wireframe: true,
      transparent: true,
      opacity: 0.14,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const wireMesh = new THREE.Mesh(terrainGeo, wireMat);
    wireMesh.position.y = 0.015;
    scene.add(wireMesh);

    // Terrain base grounding skirt
    const skirtGeo = new THREE.BoxGeometry(WORLD_WIDTH + 0.15, 0.35, WORLD_DEPTH + 0.15);
    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0x07111f,
      roughness: 0.85,
      metalness: 0.3,
    });
    const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
    skirtMesh.position.y = -0.22;
    scene.add(skirtMesh);

    const applyTerrainElevationAndColors = () => {
      const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
      const count = posAttr.count;
      let colorAttr = terrainGeo.attributes.color as THREE.BufferAttribute | undefined;
      if (!colorAttr) {
        colorAttr = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
        terrainGeo.setAttribute('color', colorAttr);
      }

      const currentGrid = elevationGridRef.current;
      const ovMap = new Map(overviewRef.current.map((r) => [r.districtId, r]));

      for (let i = 0; i < count; i += 1) {
        const wx = posAttr.getX(i);
        const wz = posAttr.getZ(i);
        const lon = MIN_LON + (wx / WORLD_WIDTH + 0.5) * (MAX_LON - MIN_LON);
        const lat = MIN_LAT + (0.5 - wz / WORLD_DEPTH) * (MAX_LAT - MIN_LAT);
        const elevM = sampleElevationFromGrid(currentGrid, lon, lat);
        const wy = elevationToWorldY(elevM);
        posAttr.setY(i, wy);

        // Base hypsometric tint
        if (elevM < 90) {
          _tmpColor.set('#0f2c3f'); // alluvial valley floor
        } else if (elevM < 320) {
          _tmpColor.set('#16384c'); // foothills & plateau apron
        } else if (elevM < 850) {
          _tmpColor.set('#224861'); // Karbi / Barail / Meghalaya uplands
        } else {
          _tmpColor.set('#476c85'); // Eastern Himalayas
        }

        // Optional risk heatmap overlay radiating smoothly around districts
        if (layersRef.current.showHeatmap) {
          let heatWeight = 0;
          let maxRisk = 0;
          for (const d of districts) {
            const [dx, dz] = lonLatToWorld(d.lon, d.lat);
            const distSq = (wx - dx) * (wx - dx) + (wz - dz) * (wz - dz);
            if (distSq < 6.5) {
              const w = Math.exp(-distSq / 1.9);
              const score = ovMap.get(d.id)?.overallRiskScore ?? 25;
              if (w * score > heatWeight) {
                heatWeight = w * score;
                maxRisk = score;
              }
            }
          }
          if (heatWeight > 5) {
            const blend = Math.min(0.75, heatWeight / 90);
            const heatCol = maxRisk >= 60 ? new THREE.Color('#ef4444') : maxRisk >= 40 ? new THREE.Color('#f59e0b') : new THREE.Color('#00f0ff');
            _tmpColor.lerp(heatCol, blend);
          }
        }

        colorAttr.setXYZ(i, _tmpColor.r, _tmpColor.g, _tmpColor.b);
      }

      posAttr.needsUpdate = true;
      colorAttr.needsUpdate = true;
      terrainGeo.computeVertexNormals();
      terrainMat.map = layersRef.current.showSatelliteGrid ? graticuleTex : null;
      terrainMat.needsUpdate = true;
    };

    // 2. Geographically Aligned River Network (TubeGeometry)
    const riverGroup = new THREE.Group();
    const riverMaterials: THREE.MeshPhysicalMaterial[] = [];
    const riverGeometries: THREE.TubeGeometry[] = [];

    const buildRiverTube = (coords: Array<[number, number]>, radius: number) => {
      if (!Array.isArray(coords) || coords.length < 2) return null;
      const currentGrid = elevationGridRef.current;
      const pts = coords.map(([lon, lat]) => {
        const [wx, wz] = lonLatToWorld(lon, lat);
        const elev = sampleElevationFromGrid(currentGrid, lon, lat);
        return new THREE.Vector3(wx, elevationToWorldY(elev) + 0.08, wz);
      });
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, 64, radius, 8, false);
      const tubeMat = new THREE.MeshPhysicalMaterial({
        color: 0x00d4ff,
        emissive: 0x006080,
        emissiveIntensity: 0.55,
        roughness: 0.18,
        metalness: 0.1,
        clearcoat: 0.9,
        clearcoatRoughness: 0.15,
      });
      riverGeometries.push(tubeGeo);
      riverMaterials.push(tubeMat);
      return new THREE.Mesh(tubeGeo, tubeMat);
    };

    const rebuildRivers = () => {
      while (riverGroup.children.length > 0) {
        riverGroup.remove(riverGroup.children[0]);
      }
      riverGeometries.forEach((g) => g.dispose());
      riverGeometries.length = 0;
      riverMaterials.forEach((m) => m.dispose());
      riverMaterials.length = 0;

      const specs: Array<[Array<[number, number]>, number]> = [
        [rivers.brahmaputra, 0.11],
        [rivers.barak, 0.075],
        [rivers.subansiri, 0.055],
        [rivers.manasBeki, 0.055],
      ];
      specs.forEach(([pathCoords, radius]) => {
        const mesh = buildRiverTube(pathCoords, radius);
        if (mesh) riverGroup.add(mesh);
      });
    };

    rebuildRivers();
    scene.add(riverGroup);

    // 3. Composite Multi-Part District Beacons (3 parts per beacon)
    const beaconGroup = new THREE.Group();
    const clickTargets: THREE.Object3D[] = [];
    const beaconEntries: Array<{
      district: DistrictMetadata;
      group: THREE.Group;
      coreMat: THREE.MeshStandardMaterial;
      ringMat: THREE.MeshBasicMaterial;
      coreMesh: THREE.Mesh;
      ringMesh: THREE.Mesh;
    }> = [];

    const ringGeo = new THREE.RingGeometry(0.16, 0.24, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const mastGeo = new THREE.CylinderGeometry(0.025, 0.035, 0.85, 8);
    const coreGeo = new THREE.OctahedronGeometry(0.14, 0);
    const hitGeo = new THREE.CylinderGeometry(0.32, 0.32, 1.35, 8);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });

    districts.forEach((d) => {
      const [wx, wz] = lonLatToWorld(d.lon, d.lat);
      const elev = sampleElevationFromGrid(elevationGrid, d.lon, d.lat);
      const wy = elevationToWorldY(elev);

      const g = new THREE.Group();
      g.position.set(wx, wy + 0.02, wz);

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.8,
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.position.y = 0.03;

      const mastMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        metalness: 0.75,
        roughness: 0.28,
      });
      const mastMesh = new THREE.Mesh(mastGeo, mastMat);
      mastMesh.position.y = 0.44;

      const coreMat = new THREE.MeshStandardMaterial({
        color: 0x00f0ff,
        emissive: 0x007799,
        emissiveIntensity: 0.7,
        roughness: 0.22,
        metalness: 0.65,
      });
      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      coreMesh.position.y = 0.96;

      // Invisible proxy collider on layer 1 for crisp raycasting
      const hitProxy = new THREE.Mesh(hitGeo, hitMat);
      hitProxy.position.y = 0.65;
      hitProxy.layers.set(1);
      hitProxy.userData = { districtId: d.id };
      clickTargets.push(hitProxy);

      g.add(ringMesh, mastMesh, coreMesh, hitProxy);
      beaconGroup.add(g);
      beaconEntries.push({ district: d, group: g, coreMat, ringMat, coreMesh, ringMesh });
    });
    scene.add(beaconGroup);

    const refreshBeaconVisuals = () => {
      const ovMap = new Map(overviewRef.current.map((r) => [r.districtId, r]));
      const currentGrid = elevationGridRef.current;
      beaconEntries.forEach((entry) => {
        const row = ovMap.get(entry.district.id);
        const level = row?.alertLevel ?? 'MODERATE';
        const style = getAlertStyle(level);
        const isSelected = entry.district.id === selectedIdRef.current;

        const elev = sampleElevationFromGrid(currentGrid, entry.district.lon, entry.district.lat);
        entry.group.position.y = elevationToWorldY(elev) + 0.02;

        entry.coreMat.color.set(style.hex);
        entry.coreMat.emissive.set(style.hex);
        entry.coreMat.emissiveIntensity = isSelected ? 1.1 : 0.55;
        entry.ringMat.color.set(isSelected ? '#00f0ff' : style.hex);
        entry.group.scale.setScalar(isSelected ? 1.32 : 1.0);
      });
    };
    updateBeaconColorsRef.current = refreshBeaconVisuals;
    refreshBeaconVisuals();

    rebuildTerrainRef.current = () => {
      applyTerrainElevationAndColors();
      rebuildRivers();
      refreshBeaconVisuals();
    };
    applyTerrainElevationAndColors();

    focusDistrictTriggerRef.current = (id: string) => {
      const d = districts.find((item) => item.id === id);
      if (!d) return;
      const [wx, wz] = lonLatToWorld(d.lon, d.lat);
      const elev = sampleElevationFromGrid(elevationGridRef.current, d.lon, d.lat);
      const wy = elevationToWorldY(elev);
      _camGoalTarget.set(wx, wy + 0.3, wz);
      _camGoalPos.set(wx + 2.8, wy + 6.4, wz + 6.8);
      cameraTransitionActiveRef.current = true;
    };

    // 4. Adaptive Rain Particle System
    const particleCount = isSoftwareGl ? 420 : 1400;
    const rainGeo = new THREE.BufferGeometry();
    const rainPositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i += 1) {
      rainPositions[i * 3] = (Math.random() - 0.5) * WORLD_WIDTH;
      rainPositions[i * 3 + 1] = Math.random() * 10 + 0.5;
      rainPositions[i * 3 + 2] = (Math.random() - 0.5) * WORLD_DEPTH;
    }
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0x7dd3fc,
      size: 0.08,
      transparent: true,
      opacity: 0.65,
    });
    const rainPoints = new THREE.Points(rainGeo, rainMat);
    scene.add(rainPoints);

    // Raycaster on Layer 1
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const mouseNdc = new THREE.Vector2();
    let lastHoverRaycast = 0;
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return; // Ignore orbit drags
      const rect = canvas.getBoundingClientRect();
      mouseNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouseNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouseNdc, camera);
      const hits = raycaster.intersectObjects(clickTargets, false);
      if (hits.length > 0) {
        const id = hits[0].object.userData.districtId as string | undefined;
        if (id) onSelectRef.current(id);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverRaycast < 45) return;
      lastHoverRaycast = now;

      const rect = canvas.getBoundingClientRect();
      mouseNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouseNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouseNdc, camera);
      const hits = raycaster.intersectObjects(clickTargets, false);
      if (hits.length > 0) {
        const id = hits[0].object.userData.districtId as string | undefined;
        const found = districts.find((d) => d.id === id);
        if (found) {
          canvas.style.cursor = 'pointer';
          setHoverInfo({
            district: found,
            row: overviewRef.current.find((r) => r.districtId === found.id),
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
          });
          return;
        }
      }
      canvas.style.cursor = 'grab';
      setHoverInfo(null);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointermove', onPointerMove);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglUnavailable(true);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    const onResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 280);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObs = new ResizeObserver(onResize);
    resizeObs.observe(container);

    if (onRegisterScreenshot) {
      onRegisterScreenshot(() => {
        renderer.render(scene, camera);
        return canvas.toDataURL('image/png');
      });
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.getElapsedTime();
      const curLayers = layersRef.current;

      wireMesh.visible = curLayers.showWireframe;
      riverGroup.visible = curLayers.showRivers;
      rainPoints.visible = curLayers.showPrecipitation && !curLayers.reducedMotion;

      // Dynamic river color & vertical water-level visualization
      const dischargeNorm = Math.min(1, Math.max(0, dischargeRef.current / 22000));
      const riverYOffset = dischargeNorm * 0.16 + (simRef.current ? 0.04 : 0);
      riverGroup.position.y = THREE.MathUtils.damp(riverGroup.position.y, riverYOffset, 4, dt);

      riverMaterials.forEach((mat) => {
        if (dischargeNorm > 0.65) {
          mat.color.set('#ef4444');
          mat.emissive.set('#991b1b');
        } else if (dischargeNorm > 0.35) {
          mat.color.set('#f59e0b');
          mat.emissive.set('#92400e');
        } else {
          mat.color.set('#00d4ff');
          mat.emissive.set('#006080');
        }
        mat.emissiveIntensity = curLayers.reducedMotion ? 0.6 : 0.48 + Math.sin(elapsed * 2.2) * 0.14;
      });

      // Animate beacon cores gently
      beaconEntries.forEach((entry, idx) => {
        if (!curLayers.reducedMotion) {
          entry.coreMesh.rotation.y += dt * 1.1;
          entry.coreMesh.position.y = 0.96 + Math.sin(elapsed * 2.0 + idx) * 0.04;
        }
      });

      // Animate rain particles based on live/simulated rainfall intensity
      if (rainPoints.visible) {
        const rainRate = Math.max(2.5, Math.min(28, 3.0 + rainRef.current * 0.45));
        rainMat.opacity = Math.min(0.85, 0.25 + rainRef.current * 0.015);
        const pos = rainGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < particleCount; i += 1) {
          let y = pos.getY(i) - dt * rainRate;
          if (y < 0.2) y = 10.5;
          pos.setY(i, y);
        }
        pos.needsUpdate = true;
      }

      // Smooth damped camera focus transition
      if (cameraTransitionActiveRef.current) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoalPos.x, 4.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoalPos.y, 4.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoalPos.z, 4.5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _camGoalTarget.x, 5.0, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _camGoalTarget.y, 5.0, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _camGoalTarget.z, 5.0, dt);

        if (camera.position.distanceTo(_camGoalPos) < 0.08) {
          cameraTransitionActiveRef.current = false;
        }
      }

      controls.autoRotate = curLayers.autoOrbit && !curLayers.reducedMotion && !isSoftwareGl;
      controls.autoRotateSpeed = 0.85;
      controls.update();

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      terrainGeo.dispose();
      terrainMat.dispose();
      wireMat.dispose();
      graticuleTex.dispose();
      skirtGeo.dispose();
      skirtMat.dispose();
      ringGeo.dispose();
      mastGeo.dispose();
      coreGeo.dispose();
      hitGeo.dispose();
      hitMat.dispose();
      rainGeo.dispose();
      rainMat.dispose();
      riverGeometries.forEach((g) => g.dispose());
      riverMaterials.forEach((m) => m.dispose());
      renderer.dispose();
    };
  }, [force2D, districts, rivers]);

  if (force2D || webglUnavailable) {
    return (
      <AssamMap2DFallback
        districts={districts}
        overviewRows={overviewRows}
        rivers={rivers}
        selectedDistrictId={selectedDistrictId}
        onSelectDistrict={onSelectDistrict}
        showRivers={layers.showRivers}
        showHeatmap={layers.showHeatmap}
        elevationGrid={elevationGrid}
        reasonBanner={
          webglUnavailable
            ? 'WebGL unavailable — 2D Tactical Geospatial Fallback Active'
            : '2D Geospatial Radar Projection Active'
        }
      />
    );
  }

  return (
    <div className="relative w-full h-full bg-[#030712] overflow-hidden">
      <div ref={mountRef} className="w-full h-full" aria-label="Interactive 3D Assam Terrain Visualization" />

      {hoverInfo && (
        <div
          className="pointer-events-none absolute z-20 px-3 py-2 bg-[#07111f]/95 border border-cyan-500/40 text-xs text-slate-100 max-w-[230px]"
          style={{
            left: Math.min(hoverInfo.x + 12, 420),
            top: Math.max(hoverInfo.y - 44, 12),
          }}
        >
          <div className="font-display text-cyan-300 text-[11px]">{hoverInfo.district.name}</div>
          <div className="font-telemetry text-[11px] text-slate-400">
            {hoverInfo.district.basin} Basin · {hoverInfo.district.lat.toFixed(2)}°N, {hoverInfo.district.lon.toFixed(2)}°E
          </div>
          {hoverInfo.row && (
            <div className="font-telemetry text-[11px] mt-0.5 text-slate-200">
              Risk {hoverInfo.row.overallRiskScore.toFixed(1)} ({hoverInfo.row.alertGlyph} {hoverInfo.row.alertLevel})
            </div>
          )}
        </div>
      )}
    </div>
  );
};
