// Motor do mapa 3D do campus (three.js). Port da versão aprovada (POC "Mapa 3D do campus"):
// maquete com prédios extrudados, destaques com janelas/platibanda/marquise na entrada,
// árvores reais, rótulos em HTML, rota a pé e linhas de ônibus.
//
// Roda dentro do componente DOM (WebView). Conversa com a tela nativa só por métodos e callbacks.

import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { CAMPUS_POIS } from '../../data/pois';
import type { CameraCommand, CampusMapData, MapFilter, MapPlace, MapStop, XY } from '../../types';
import { makeProjection } from '../../utils/geo';
import { shortStopName as shortStop } from '../../utils/places';
import { WalkGraph, minutesFor } from '../routing';
import { BAY, EDGE_FADE, FLOOR, areaOf, centroid, pip, shade, toV } from './geometry';
import { pulseMaterial } from './materials';
import { DARK, LIGHT, type Palette } from './palette';
import {
  QUALITY,
  gpuQuality,
  guessQuality,
  lower,
  pcfBroken,
  type MapQuality,
  type QualitySpec,
} from './quality';
import { BUS_SVG, CSS, POI_SVG, escapeHtml } from './styles';
import type {
  Batch,
  Building,
  DetailKey,
  EngineCallbacks,
  EngineOptions,
  FilterGroup,
  Label,
  LitMaterial,
} from './types';

export type { EngineCallbacks, EngineOptions, MapQuality };

/** Tempo para o contexto WebGL voltar antes de a tela mostrar erro. */
const CONTEXT_RESTORE_MS = 4000;

export class CampusMapEngine {
  readonly places: MapPlace[] = [];
  private readonly D: CampusMapData;
  private readonly root: HTMLElement;
  private readonly styleEl: HTMLStyleElement;
  private readonly labelsEl: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(28, 1, 5, 12000);
  private readonly controls: MapControls;
  private readonly hemi: THREE.HemisphereLight;
  private readonly sun: THREE.DirectionalLight;
  private _graph: WalkGraph | null = null;
  private readonly R: number; // meia-largura do recorte: escala câmera, sombra e névoa
  private readonly mobile: boolean;
  private HOME: { target: THREE.Vector3; pos: THREE.Vector3 };
  private homeFocus: string | null = null;
  /** Vista de antes de abrir um lugar ou rota; o comando `back` volta pra ela. */
  private before: { target: THREE.Vector3; pos: THREE.Vector3 } | null = null;
  private touched = false;
  private palette: Palette = LIGHT;
  private dark = false;

  // qualidade
  private q: MapQuality = 'high';
  private spec: QualitySpec = QUALITY.high;
  private autoQuality = true;
  /** materiais Lambert em vez de PBR: decidido na criação (aparelho fraco desde o início) */
  private readonly cheap: boolean;
  private frameTimes: number[] = [];

  // materiais com cor dependente do tema
  private readonly mats: Record<string, LitMaterial | THREE.MeshBasicMaterial> = {};
  private readonly slabMats: LitMaterial[] = [];
  private readonly edgeMat = new THREE.LineBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.13,
  });
  private facadeLight: THREE.CanvasTexture;
  private facadeDark: THREE.CanvasTexture;
  private readonly edgeHalf: { value: THREE.Vector2 };
  /** Quanto o chão passa do recorte (m): o entorno dos dados, ou só a faixa que dissolve. */
  private readonly outer: number;
  private readonly treeTime = { value: 0 };
  private readonly pulseTime = { value: 0 };
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly discMat: THREE.MeshBasicMaterial;

  private readonly buildings: Building[] = [];
  private readonly batches: Batch[] = [];
  private selObj: THREE.Group | null = null;
  private selFor: string | null = null;
  private edges: THREE.LineSegments | null = null;
  private trees: { mesh: THREE.InstancedMesh; full: number; lite: number }[] = [];
  private treesBuilt = false;
  private readonly byId = new Map<string, MapPlace>();
  private labels: Label[] = [];
  private labelOrder: Label[] | null = null;
  private stops: MapStop[] = [];
  /** Prédio onde fica cada ponto de interesse (a rota chega pela porta dele). */
  private readonly poiHost = new Map<string, Building>();
  private stopRings = new THREE.Group();
  private corridor: THREE.Mesh | null = null;
  private highlight: THREE.Mesh | null = null;
  private routeObj: THREE.Group | null = null;
  private routeEnd: THREE.Vector3 | null = null;
  private routeFull: XY[] | null = null;

  private readonly meEl: HTMLElement;
  private readonly pinEl: HTMLElement;
  private readonly doorEl: HTMLElement;
  private doorPos = new THREE.Vector3();
  private userPos = new THREE.Vector3();

  private filter: MapFilter = 'all';
  private selection: string | null = null;
  private routeIds: { from: string; to: string } | null = null;
  private user: XY | null = null;
  private insets = { top: 140, bottom: 220 };
  private size = { w: 0, h: 0 };
  /** Quanto (px) o centro da câmera está abaixo do meio da tela, ver `viewShiftTarget`. */
  private viewShift = 0;
  private viewShiftReady = false;
  private fly: {
    t0: number;
    dur: number;
    fromT: THREE.Vector3;
    fromP: THREE.Vector3;
    toT: THREE.Vector3;
    toP: THREE.Vector3;
  } | null = null;

  // render sob demanda: só desenha quando algo mudou
  private raf = 0;
  private needsRender = true;
  private labelsDirty = true;
  private lastFrame = 0;
  private lastAnim = 0;
  private reduceMotion = false;
  private wasMoving = false;
  private deferTimer = 0;
  private deferPending = true;
  private firstFrameSent = false;

  private resizeObs: ResizeObserver;
  private down: [number, number] | null = null;
  private readonly activePointers = new Set<number>();
  private hadMultiTouch = false;
  private disposed = false;

  // contexto WebGL perdido (GPU reiniciada, pressão de memória): o three se refaz no "restored"
  private canvas: HTMLCanvasElement;
  private contextLost = false;
  private lostTimer = 0;
  private active = true;
  // o pedido de recriar o motor sai uma vez só: dois avisos seguidos virariam tela de erro
  private recoveryRequested = false;
  private renderFailed = false;

  constructor(
    container: HTMLElement,
    data: CampusMapData,
    private cb: EngineCallbacks,
    opts: EngineOptions = {}
  ) {
    this.D = data;
    this.R = Math.max(...data.half);

    this.styleEl = document.createElement('style');
    this.styleEl.textContent = CSS;
    container.appendChild(this.styleEl);
    this.root = document.createElement('div');
    this.root.className = 'cm-root';
    this.reduceMotion =
      opts.reduceMotion ?? window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.root.classList.toggle('still', this.reduceMotion);
    container.appendChild(this.root);
    const canvas = document.createElement('canvas');
    this.root.appendChild(canvas);
    this.labelsEl = document.createElement('div');
    this.labelsEl.className = 'cm-labels';
    this.root.appendChild(this.labelsEl);

    this.mobile = /iPhone|iPad|Android/i.test(navigator.userAgent);
    const forced = opts.quality && opts.quality !== 'auto' ? opts.quality : null;
    this.autoQuality = !forced;
    const guess = forced ?? guessQuality();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: guess !== 'low',
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.canvas = canvas;
    canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
    document.addEventListener('visibilitychange', this.onVisibility);
    const initial = forced ?? lower(guess, gpuQuality(this.renderer.getContext()));
    // no mobile a maquete fosca usa Lambert por fragmento (muito mais leve que PBR com o mesmo visual)
    this.cheap = initial === 'low' || this.mobile;
    // no WebKit (iOS e Safari) a comparação de profundidade por hardware do PCF devolve tudo como
    // sombra: o campus inteiro ficava escuro dentro do alcance do sol. Lá a sombra suave vai por VSM
    this.renderer.shadowMap.type = pcfBroken() ? THREE.VSMShadowMap : THREE.PCFShadowMap;
    // a cena é estática e o sol não se move: o mapa de sombra só é refeito quando algo que faz
    // sombra muda (árvores entrando, detalhes dos prédios, qualidade)
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.outer = data.around?.m ?? EDGE_FADE;
    this.edgeHalf = {
      value: new THREE.Vector2(data.half[0] + this.outer, data.half[1] + this.outer),
    };
    this.applyEdgeFade(this.edgeMat);

    const R = this.R;
    this.scene.background = new THREE.Color(LIGHT.fog);
    this.scene.fog = new THREE.Fog(LIGHT.fog, R * 3.8, R * 6.5);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xc9c4b8, 1.55);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff4e2, 2.1);
    this.sun.position.set(-R * 0.63, R * 1.14, R * 0.48);
    Object.assign(this.sun.shadow.camera, {
      left: -R * 1.2,
      right: R * 1.2,
      top: R * 1.2,
      bottom: -R * 1.2,
      near: 10,
      far: R * 3.3,
    });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    this.sun.shadow.radius = this.mobile ? 1.5 : 2.5; // borda suave (PCFSoftShadowMap saiu do three)
    this.scene.add(this.sun);

    this.facadeLight = this.facadeTexture(LIGHT.facade);
    this.facadeDark = this.facadeTexture(DARK.facade);
    this.ringMat = pulseMaterial(LIGHT.ring, 0.5, true, this.pulseTime);
    this.discMat = pulseMaterial(LIGHT.ringDisc, 0.75, false, this.pulseTime);

    // primeiro quadro só com chão e prédios; árvores, contornos e sombra entram logo depois
    // (grafo de caminhada só é construído na primeira rota/ETA)
    this.buildGround();
    this.buildBuildings();
    this.buildPlaces();
    this.buildPois();

    this.meEl = this.overlay('me');
    this.pinEl = this.overlay('pin');
    this.doorEl = this.overlay('door');
    this.doorEl.innerHTML = '<i></i>Entrada';
    this.scene.add(this.stopRings);
    this.setStops(
      opts.stops ??
        data.stops.map((s, i) => ({
          id: `stop:osm${i}`,
          name: s.name,
          p: s.p,
          lines: s.lines ?? [],
        }))
    );

    if (opts.insets) this.insets = { ...opts.insets };

    // câmera
    this.controls = new MapControls(this.camera, canvas);
    // amortecimento curto: o mapa acompanha o dedo e ainda desliza um pouco ao soltar
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.2;
    // pinça rende mais que o movimento dos dedos (1 = proporcional), pra atravessar o campus rápido
    this.controls.zoomSpeed = 1.25;
    this.controls.minDistance = 90;
    this.controls.maxDistance = Math.max(950, R * 3.4);
    this.camera.far = Math.max(5000, this.controls.maxDistance * 2.5);
    this.controls.maxPolarAngle = 1.2;
    this.controls.minPolarAngle = 0;
    // no toque, dois dedos fazem zoom + arraste (DOLLY_PAN) sem disputar com zoomToCursor/reflow
    this.controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
    this.controls.zoomToCursor = !this.mobile;
    // gestos só arrastam e dão zoom; girar é pelo slider e inclinar pelo botão 2D/3D
    this.controls.enableRotate = false;
    // vista inicial: em cima do campus, centrada no prédio "de casa" ou nos destaques
    this.homeFocus = opts.homeFocus?.toUpperCase() ?? null;
    this.HOME = this.homeView(this.focusPoint(this.homeFocus));
    this.camera.position.copy(this.HOME.pos);
    this.controls.target.copy(this.HOME.target);
    queueMicrotask(() => this.reportHeading());
    const [HW, HH] = data.half;
    this.controls.addEventListener('start', () => {
      this.touched = true;
      this.fly = null;
    });
    this.controls.addEventListener('end', () => this.reportHeading());
    this.controls.addEventListener('change', () => {
      const tx = THREE.MathUtils.clamp(this.controls.target.x, -HW, HW);
      const tz = THREE.MathUtils.clamp(this.controls.target.z, -HH, HH);
      const dx = tx - this.controls.target.x;
      const dz = tz - this.controls.target.z;
      if (dx !== 0 || dz !== 0) {
        this.controls.target.x = tx;
        this.controls.target.z = tz;
        this.camera.position.x += dx;
        this.camera.position.z += dz;
      }
      this.controls.target.y = 0;
      this.wake(); // o loop compara a pose e decide se redesenha
    });

    // toque num prédio (sem arrastar nem após pinça com dois dedos)
    canvas.addEventListener('pointerdown', (e) => {
      // toque no canvas = mapa na tela: se o "ativo" vindo do nativo se perdeu no caminho, o
      // loop ficaria parado para sempre (mapa congelado com os rótulos ainda clicáveis)
      if (!this.active && !document.hidden) {
        this.cb.onIssue?.('inactive-touch');
        this.setActive(true);
      }
      this.activePointers.add(e.pointerId);
      if (this.activePointers.size > 1) {
        this.hadMultiTouch = true;
        this.down = null;
      } else {
        this.hadMultiTouch = false;
        this.down = [e.clientX, e.clientY];
      }
    });
    canvas.addEventListener('pointerup', (e) => {
      this.activePointers.delete(e.pointerId);
      if (!this.hadMultiTouch) this.onTap(e);
      if (this.activePointers.size === 0) {
        this.hadMultiTouch = false;
        this.down = null;
      }
    });
    canvas.addEventListener('pointercancel', (e) => {
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size === 0) {
        this.hadMultiTouch = false;
        this.down = null;
      }
    });

    this.applyQuality(initial, true);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(this.root);
    this.resize();
    this.applyTheme(Boolean(opts.dark));
    this.refreshLook();
    this.invalidate();
  }

  /** Grafo de caminhada sob demanda: não atrasa o primeiro quadro. */
  private get graph(): WalkGraph {
    return (this._graph ??= new WalkGraph(this.D.graph));
  }

  private focusPoint(key: string | null): XY | undefined {
    if (!key) return undefined;
    const b =
      this.buildings.find((x) => x.cat && !x.parent && x.short?.toUpperCase() === key) ??
      this.buildings.find((x) => x.short?.toUpperCase() === key);
    return b?.c;
  }

  // -------------------------------------------------------------------------
  // API pública (chamada pelo componente DOM quando as props mudam)
  // -------------------------------------------------------------------------

  /** Nível de qualidade em uso. */
  get quality(): MapQuality {
    return this.q;
  }

  /** Força um nível ('auto' volta a detectar pelo FPS a partir do nível atual). */
  setQuality(q: MapQuality | 'auto') {
    this.autoQuality = q === 'auto';
    this.frameTimes = [];
    if (q !== 'auto' && q !== this.q) this.applyQuality(q);
  }

  /** "Reduzir movimento": a câmera salta direto ao destino e as animações contínuas param. */
  setReduceMotion(reduce: boolean) {
    if (reduce === this.reduceMotion) return;
    this.reduceMotion = reduce;
    this.root.classList.toggle('still', reduce);
    const dot = (this.routeObj?.userData as { dot?: THREE.Mesh } | undefined)?.dot;
    if (dot) dot.visible = this.spec.anim && !reduce;
    if (reduce && this.fly) {
      this.controls.target.copy(this.fly.toT);
      this.camera.position.copy(this.fly.toP);
      this.fly = null;
    }
    this.invalidate();
  }

  setDark(dark: boolean) {
    if (dark !== this.dark) {
      this.applyTheme(dark);
      this.invalidate();
    }
  }

  /**
   * Prédio "de casa" do aluno (sigla do centro onde ele tem mais aulas, ex.: "CTC"). Vira a vista
   * inicial e o destino do botão de recentrar; se o mapa ainda não foi mexido, a câmera vai já.
   */
  setHomeFocus(code: string | null) {
    const key = code?.toUpperCase() ?? null;
    if (key === this.homeFocus) return;
    this.homeFocus = key;
    this.HOME = this.homeView(this.focusPoint(key));
    if (!this.touched && !this.selection && !this.routeIds) {
      this.fly = null;
      this.camera.position.copy(this.HOME.pos);
      this.controls.target.copy(this.HOME.target);
      this.invalidate();
    }
  }

  /** Gira a câmera em volta do alvo na hora, sem voo (slider de girar): mantém distância e inclinação. */
  setHeading(azimuth: number) {
    const t = this.fly?.toT ?? this.controls.target;
    if (this.fly) {
      this.controls.target.copy(t);
      this.fly = null;
    }
    const off = this.camera.position.clone().sub(t);
    const dist = off.length();
    // de cima (2D) o rumo ainda precisa de um resto de inclinação para existir
    const p = Math.max(0.001, Math.acos(THREE.MathUtils.clamp(off.y / dist, -1, 1)));
    const az = azimuth;
    this.camera.position
      .set(Math.sin(p) * Math.sin(az), Math.cos(p), Math.sin(p) * Math.cos(az))
      .multiplyScalar(dist)
      .add(t);
    this.lastHeading = az;
    this.invalidate();
  }

  private lastHeading = NaN;
  private reportHeading() {
    const az = this.currentAzimuth();
    if (Math.abs(az - this.lastHeading) < 0.005) return;
    this.lastHeading = az;
    this.cb.onHeading?.(az);
  }

  setInsets(top: number, bottom: number) {
    if (top === this.insets.top && bottom === this.insets.bottom) return;
    this.insets = { top, bottom };
    this.invalidate();
  }

  setFilter(f: MapFilter) {
    if (f === this.filter) return;
    const wasBus = this.filter === 'stop';
    this.filter = f;
    const bus = f === 'stop';
    this.root.classList.toggle('busfocus', bus);
    if (this.corridor) this.corridor.visible = bus;
    this.stopRings.visible = bus;
    this.labelOrder = null;
    this.refreshLook();
    if (bus && !wasBus && !this.selection && !this.routeIds)
      this.flyTo(this.HOME.target.clone(), this.R * 3.2, 0.55);
  }

  /** Substitui os pontos de ônibus (ex.: pontos oficiais vindos do Convex). */
  setStops(stops: MapStop[]) {
    this.stops = stops;
    for (const L of this.labels.filter((l) => l.kind === 'stop')) L.el.remove();
    this.labels = this.labels.filter((l) => l.kind !== 'stop');
    this.labelOrder = null;
    for (let i = this.places.length - 1; i >= 0; i--)
      if (this.places[i].kind === 'stop') this.places.splice(i, 1);
    for (const [id, p] of this.byId) if (p.kind === 'stop') this.byId.delete(id);

    for (const o of this.stopRings.children) (o as THREE.Mesh).geometry.dispose();
    this.stopRings.clear();
    const frag = document.createDocumentFragment();
    for (const s of stops) {
      const place: MapPlace = { id: s.id, kind: 'stop', name: s.name, p: s.p };
      this.places.push(place);
      this.byId.set(place.id, place);
      const el = document.createElement('div');
      const ls = s.lines;
      const sum = ls.length
        ? ` <b>${escapeHtml(ls.slice(0, 3).join(' '))}${ls.length > 3 ? ` +${ls.length - 3}` : ''}</b>`
        : '';
      const cap = shortStop(s.name);
      el.className = 'stop';
      el.style.opacity = '0';
      el.style.visibility = 'hidden';
      el.style.pointerEvents = 'none';
      el.innerHTML = `<div class="ic">${BUS_SVG}</div><div class="cap">${escapeHtml(cap)}${sum}</div>`;
      el.addEventListener('click', () => this.cb.onSelect(place));
      frag.appendChild(el);
      const capW =
        22 +
        cap.length * 6.3 +
        (ls.length ? 8 + Math.min(3, ls.length) * 24 + (ls.length > 3 ? 20 : 0) : 0);
      this.labels.push({
        el,
        place,
        pos: toV(s.p, 1),
        prio: 0,
        kind: 'stop',
        bw: 0,
        bh: 0,
        capW,
        lines: ls,
        shown: false,
      });
    }
    this.labelsEl.appendChild(frag);
    // anéis instanciados: 2 draw calls para todos os pontos (antes eram 2 por ponto)
    if (stops.length) {
      const phase = new THREE.InstancedBufferAttribute(
        Float32Array.from(stops, (_, i) => i * 1.7),
        1
      );
      const ringGeo = new THREE.RingGeometry(8, 11, 40).rotateX(-Math.PI / 2);
      const discGeo = new THREE.CircleGeometry(8, 40).rotateX(-Math.PI / 2);
      ringGeo.setAttribute('aPhase', phase);
      discGeo.setAttribute('aPhase', phase);
      const ring = new THREE.InstancedMesh(ringGeo, this.ringMat, stops.length);
      const disc = new THREE.InstancedMesh(discGeo, this.discMat, stops.length);
      const m = new THREE.Matrix4();
      stops.forEach((s, i) => {
        m.makeTranslation(s.p[0], 0.7, -s.p[1]);
        ring.setMatrixAt(i, m);
        disc.setMatrixAt(i, m);
      });
      // o pulso aumenta o anel em até 22% no shader: a esfera de recorte precisa de folga
      for (const im of [ring, disc]) {
        im.computeBoundingSphere();
        im.boundingSphere!.radius += 14;
      }
      this.stopRings.add(ring, disc);
    }
    this.stopRings.visible = this.filter === 'stop';
    this.invalidate();
  }

  /** Corredores (todas as linhas, no modo ônibus) e linhas em destaque (ponto selecionado). */
  setBusOverlay(corridors: XY[][], highlight: XY[][]) {
    for (const m of [this.corridor, this.highlight]) {
      if (!m) continue;
      this.scene.remove(m);
      m.geometry.dispose();
    }
    this.corridor = corridors.length
      ? this.ribbons(corridors, 3.4, 0.42, this.mat('corridor', this.palette.corridor))
      : null;
    if (this.corridor) this.corridor.visible = this.filter === 'stop';
    this.highlight = highlight.length
      ? this.ribbons(highlight, 4.4, 0.48, this.basic('line', this.palette.line))
      : null;
    this.invalidate();
  }

  setUser(p: XY | null) {
    const [HW, HH] = this.D.half;
    this.user = p && Math.abs(p[0]) < HW + 150 && Math.abs(p[1]) < HH + 150 ? p : null;
    if (this.user) this.userPos.copy(toV(this.user, 1));
    this.meEl.classList.toggle('cm-hidden', !this.user);
    this.invalidate();
  }

  setSelection(id: string | null) {
    if (id === this.selection) return;
    if (id && !this.selection && !this.routeIds) this.rememberView();
    this.selection = id;
    this.labelOrder = null;
    this.refreshLook();
    const pl = id ? this.byId.get(id) : null;
    this.updateDoor();
    if (!pl || this.routeIds) return;
    const [x, y] = pl.p;
    if (pl.kind === 'stop')
      this.frame(
        [
          [x - 110, y - 70],
          [x + 110, y + 130],
        ],
        0.7
      );
    else
      this.frame(
        [
          [x - 70, y - 70],
          [x + 70, y + 70],
        ],
        0.85,
        this.currentAzimuth()
      );
  }

  /** Desenha a rota entre dois lugares ("me" = sua localização) e devolve o resumo. */
  setRoute(req: { from: string; to: string } | null) {
    const same =
      req && this.routeIds && req.from === this.routeIds.from && req.to === this.routeIds.to;
    if (same) return;
    if (req && !this.routeIds && !this.selection) this.rememberView();
    this.routeIds = req;
    this.labelOrder = null;
    this.clearRoute();
    this.refreshLook();
    this.updateDoor();
    if (!req) return;
    const from = this.endpoint(req.from);
    const to = this.endpoint(req.to);
    const r = from && to ? this.graph.route(from.node, to.node) : null;
    if (!r || !from || !to) {
      this.cb.onRoute(null);
      return;
    }
    const pts = r.path.map((i) => this.graph.nodes[i]);
    const full: XY[] = [from.p ?? pts[0], ...pts, to.p ?? pts[pts.length - 1]];
    const curve = new THREE.CatmullRomCurve3(
      full.map((p) => toV(p, 1.4)),
      false,
      'catmullrom',
      0.05
    );
    const seg = Math.max(40, full.length * 6);
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, seg, 1.9, 6, false),
      new THREE.MeshBasicMaterial({
        color: this.palette.route,
        transparent: true,
        depthTest: false,
      })
    );
    const halo = new THREE.Mesh(
      new THREE.TubeGeometry(curve, seg, 3.6, 6, false),
      new THREE.MeshBasicMaterial({
        color: this.palette.routeHalo,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
      })
    );
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(3.2, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false })
    );
    dot.visible = this.spec.anim && !this.reduceMotion;
    halo.renderOrder = 10;
    tube.renderOrder = 11;
    dot.renderOrder = 12;
    this.routeObj = new THREE.Group();
    this.routeObj.add(halo, tube, dot);
    this.routeObj.userData = { curve, dot };
    this.scene.add(this.routeObj);
    this.routeEnd = toV(to.p ?? pts[pts.length - 1], 1);
    this.pinEl.classList.remove('cm-hidden');

    const { length, stairs } = this.graph.stats(r);
    const lengthM = length + Math.hypot(full[0][0] - pts[0][0], full[0][1] - pts[0][1]);
    this.cb.onRoute({
      fromId: req.from,
      toId: req.to,
      lengthM,
      minutes: minutesFor(lengthM, stairs),
      stairs,
      steps: this.graph.directions(r, (p) => this.landmarkNear(p)),
    });
    this.routeFull = full;
    this.frame(full, 0.6);
  }

  /** Tempo a pé de `origin` ("me" ou id) até cada id pedido. */
  computeEtas(origin: string, ids: string[]) {
    const from = this.endpoint(origin);
    const out: Record<string, { lengthM: number; minutes: number }> = {};
    if (from) {
      const ends = ids.map((id) => this.endpoint(id));
      // uma busca só para todos os destinos
      const routes = this.graph.routesFrom(
        from.node,
        ends.map((e) => (e ? e.node : -1))
      );
      ids.forEach((id, i) => {
        const r = ends[i] && routes[i];
        if (!r) return;
        const { length, stairs } = this.graph.stats(r);
        out[id] = { lengthM: length, minutes: minutesFor(length, stairs) };
      });
    }
    this.cb.onEtas(out);
  }

  command(cmd: CameraCommand) {
    const dist = this.camera.position.distanceTo(this.controls.target);
    switch (cmd.type) {
      case 'home':
        this.flyTo(this.HOME.target.clone(), this.HOME.pos.distanceTo(this.HOME.target), 0.85);
        break;
      case 'overview':
        this.flyTo(this.HOME.target.clone(), this.R * 3.2, 0.55);
        break;
      case 'back': {
        const v = this.before ?? this.HOME;
        this.before = null;
        const off = v.pos.clone().sub(v.target);
        this.flyTo(
          v.target.clone(),
          off.length(),
          Math.acos(THREE.MathUtils.clamp(off.y / off.length(), -1, 1)),
          Math.atan2(off.x, off.z)
        );
        break;
      }
      case 'north':
        this.flyTo(this.controls.target.clone(), dist, this.controls.getPolarAngle(), 0);
        break;
      case 'tilt':
        this.flyTo(this.controls.target.clone(), dist, cmd.flat ? 0.001 : 0.85);
        break;
      case 'refit':
        if (this.routeObj && this.routeFull) this.frame(this.routeFull, 0.6);
        break;
      case 'focus':
        this.frame(
          [
            [cmd.p[0] - 90, cmd.p[1] - 90],
            [cmd.p[0] + 90, cmd.p[1] + 90],
          ],
          0.8,
          this.currentAzimuth()
        );
        break;
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.deferTimer);
    clearTimeout(this.lostTimer);
    // antes do forceContextLoss abaixo, que dispara o mesmo evento
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored, false);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.resizeObs.disconnect();
    this.controls.dispose();
    // libera tudo da GPU já (a WebView pode demorar a coletar o contexto)
    const mats = new Set<THREE.Material>([
      ...Object.values(this.mats),
      ...this.slabMats,
      this.edgeMat,
      this.ringMat,
      this.discMat,
    ]);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material)
        for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    for (const m of mats) m.dispose();
    this.facadeLight.dispose();
    this.facadeDark.dispose();
    this.sun.shadow.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.root.remove();
    this.styleEl.remove();
  }

  // -------------------------------------------------------------------------
  // Render sob demanda
  // -------------------------------------------------------------------------

  private onContextLost = (e: Event) => {
    // sem preventDefault o navegador nunca devolve o contexto
    e.preventDefault();
    if (this.disposed) return;
    this.contextLost = true;
    this.armLostTimer();
  };

  // Em segundo plano o sistema derruba o contexto e o Android não pausa a WebView
  // (`document.hidden` fica false): o prazo só corre com o mapa ativo.
  setActive(active: boolean) {
    if (this.active === active) return;
    this.active = active;
    if (!active) {
      clearTimeout(this.lostTimer);
      if (this.raf) {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      }
    } else {
      this.resume();
    }
  }

  private onVisibility = () => {
    if (!document.hidden && this.active) this.resume();
    else if (this.contextLost) this.armLostTimer();
  };

  /**
   * Volta a desenhar depois de a aba ou o app ficarem escondidos. Um rAF agendado com a WebView
   * fora da tela pode nunca disparar no iPhone, e com `raf` preso nenhum `wake()` agenda outro;
   * o iOS também pode ter descartado o conteúdo do canvas sem avisar. Então: descarta o rAF
   * pendente, confere o contexto e pede um quadro novo.
   */
  private resume() {
    if (this.disposed) return;
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    if (!this.contextLost && this.renderer.getContext().isContextLost()) {
      // perdido sem o evento: não haverá "restored", então recria o motor já
      this.contextLost = true;
      this.requestRecovery('context-lost-silent');
      return;
    }
    if (this.contextLost) this.armLostTimer();
    this.invalidate();
  }

  private requestRecovery(reason: string, detail?: string) {
    if (this.recoveryRequested || this.disposed) return;
    this.recoveryRequested = true;
    clearTimeout(this.lostTimer);
    this.cb.onIssue?.(reason, detail);
    this.cb.onContextLost?.();
  }

  private armLostTimer() {
    clearTimeout(this.lostTimer);
    if (!this.active || document.hidden) return;
    this.lostTimer = window.setTimeout(() => {
      if (this.disposed || !this.contextLost) return;
      if (!this.active || document.hidden) return; // setActive rearma ao voltar
      this.requestRecovery('context-lost');
    }, CONTEXT_RESTORE_MS);
  }

  private onContextRestored = () => {
    if (this.disposed) return;
    this.contextLost = false;
    clearTimeout(this.lostTimer);
    // o three recria o estado e reenvia geometrias/texturas sozinho; o mapa de sombra é refeito
    // só sob demanda (autoUpdate desligado), então pede de novo, e o quadro também
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    if (this.spec.shadows && this.sun.shadow.intensity > 0) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.invalidate();
  };

  /** Pede um quadro (com rótulos reposicionados) no próximo requestAnimationFrame. */
  private invalidate() {
    this.needsRender = true;
    this.labelsDirty = true;
    this.wake();
  }

  private wake() {
    // inativo, só marca o que mudou: `resume()` desenha ao voltar (rAF agendado com a WebView
    // escondida pode nunca disparar e deixaria `raf` preso)
    if (!this.raf && !this.disposed && this.active) this.raf = requestAnimationFrame(this.loop);
  }

  private applyQuality(q: MapQuality, first = false) {
    const s = QUALITY[q];
    this.q = q;
    this.spec = s;
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, s.maxDpr));
    const size = this.mobile ? s.shadowMobile : s.shadowDesktop;
    const shadowsChanged = r.shadowMap.enabled !== s.shadows;
    r.shadowMap.enabled = s.shadows;
    this.sun.castShadow = s.shadows;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    if (shadowsChanged && !first) {
      // os shaders com/sem sombra são programas diferentes
      const all = [...Object.values(this.mats), ...this.slabMats];
      for (const m of all) m.needsUpdate = true;
    }
    // no 1º quadro evita assar o shadow map 2048×2048 sem árvores (seria refeito 16 ms depois em
    // buildDeferred); shadow.intensity=0 mantém os mesmos shaders compilados sem escurecer a cena
    if (first && s.shadows) {
      this.sun.shadow.intensity = 0;
      r.shadowMap.needsUpdate = false;
    } else {
      this.sun.shadow.intensity = s.shadows ? 1 : 0;
      r.shadowMap.needsUpdate = s.shadows;
    }
    if (this.edges) this.edges.visible = s.edges;
    else if (s.edges && this.treesBuilt) this.buildEdges();
    for (const t of this.trees) t.mesh.count = s.liteTrees ? t.lite : t.full;
    const dot = this.routeObj?.userData.dot as THREE.Mesh | undefined;
    if (dot) dot.visible = s.anim;
    this.frameTimes = [];
    if (!first) {
      this.resize();
      this.invalidate();
    }
    this.cb.onQuality?.(q);
  }

  /**
   * Mede o intervalo entre quadros enquanto a câmera mexe; se a mediana ficar lenta, desce um
   * nível (nunca sobe sozinho, para não ficar oscilando).
   */
  private sampleFps(dt: number) {
    if (!this.autoQuality || this.q === 'low') return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 40) return;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    const med = sorted[sorted.length >> 1];
    this.frameTimes = [];
    // alto→médio abaixo de ~38 fps; médio→baixo abaixo de ~25 fps (30 fps do modo econômico
    // do iPhone não conta como lento)
    if (this.q === 'high' && med > 26) this.applyQuality('medium');
    else if (this.q === 'medium' && med > 40) this.applyQuality('low');
  }

  // -------------------------------------------------------------------------
  // Construção da cena
  // -------------------------------------------------------------------------

  /**
   * Dissolve a borda do mapa na cor da névoa/fundo sem usar `clippingPlanes` nem `discard`
   * (que desligam Early-Z/HSR nas GPUs mobile, especialmente Apple Silicon).
   */
  private applyEdgeFade(
    mat: THREE.Material,
    extra?: (sh: THREE.WebGLProgramParametersWithUniforms) => void,
    cacheKey = 'cm-edge'
  ) {
    const edgeHalf = this.edgeHalf;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uCmHalf = edgeHalf;
      sh.vertexShader =
        'varying vec2 vCmXZ;\n' +
        sh.vertexShader.replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          {
            vec4 cmWp = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              cmWp = instanceMatrix * cmWp;
            #endif
            vCmXZ = (modelMatrix * cmWp).xz;
          }`
        );
      sh.fragmentShader =
        'uniform vec2 uCmHalf;\nvarying vec2 vCmXZ;\n' +
        sh.fragmentShader.replace(
          '#include <fog_fragment>',
          `#include <fog_fragment>
          #ifdef USE_FOG
            vec2 cmDist = uCmHalf - abs(vCmXZ);
            float cmFade = smoothstep(0.0, ${EDGE_FADE.toFixed(1)}, min(cmDist.x, cmDist.y));
            cmFade *= cmFade;
            gl_FragColor.rgb = mix(fogColor, gl_FragColor.rgb, cmFade);
          #endif`
        );
      extra?.(sh);
    };
    mat.customProgramCacheKey = () => cacheKey;
  }

  /** MeshStandard (desktop) ou Lambert por fragmento (mobile/aparelho fraco: bem mais leve). */
  private lit(p: THREE.MeshStandardMaterialParameters): LitMaterial {
    let m: LitMaterial;
    if (!this.cheap) {
      m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...p });
    } else {
      const q = { ...p };
      delete q.roughness;
      delete q.metalness;
      m = new THREE.MeshLambertMaterial(q as THREE.MeshLambertMaterialParameters);
    }
    this.applyEdgeFade(m);
    return m;
  }

  private mat(key: string, color: number, opts: THREE.MeshStandardMaterialParameters = {}) {
    if (!this.mats[key]) this.mats[key] = this.lit({ color, ...opts });
    return this.mats[key] as LitMaterial;
  }

  private basic(key: string, color: number) {
    if (!this.mats[key]) {
      const m = new THREE.MeshBasicMaterial({ color });
      this.applyEdgeFade(m);
      this.mats[key] = m;
    }
    return this.mats[key] as THREE.MeshBasicMaterial;
  }

  /** Camadas do chão ficam a centímetros umas das outras: só a altura não basta para o depth buffer
   *  decidir quem fica por cima com a câmera longe (piscava ao mexer). O polygonOffset puxa cada camada
   *  para a frente em passos proporcionais à altura dela, então a ordem vale em qualquer zoom. */
  private groundLayer(material: THREE.Material, y: number) {
    material.polygonOffset = true;
    material.polygonOffsetFactor = -1;
    material.polygonOffsetUnits = -2 * Math.round(y * 50);
  }

  private flat(rings: XY[][], y: number, material: THREE.Material) {
    this.groundLayer(material, y);
    const geos = rings
      .filter((r) => r.length > 2)
      .map((r) => {
        const g = new THREE.ShapeGeometry(
          new THREE.Shape(r.map((p) => new THREE.Vector2(p[0], p[1])))
        );
        g.rotateX(-Math.PI / 2);
        g.translate(0, y, 0);
        return g;
      });
    if (!geos.length) return;
    const m = new THREE.Mesh(mergeGeometries(geos), material);
    for (const g of geos) g.dispose();
    m.receiveShadow = true;
    this.scene.add(m);
  }

  private ribbons(lines: XY[][], width: number, y: number, material: THREE.Material) {
    this.groundLayer(material, y);
    const pos: number[] = [];
    const idx: number[] = [];
    for (const pts of lines) {
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const L = Math.hypot(dx, dy) || 1;
        const nx = ((-dy / L) * width) / 2;
        const ny = ((dx / L) * width) / 2;
        const ex = (dx / L) * width * 0.35; // estende um pouco para as juntas se sobreporem
        const ey = (dy / L) * width * 0.35;
        const base = pos.length / 3;
        pos.push(
          a[0] - ex + nx,
          y,
          -(a[1] - ey + ny),
          a[0] - ex - nx,
          y,
          -(a[1] - ey - ny),
          b[0] + ex + nx,
          y,
          -(b[1] + ey + ny),
          b[0] + ex - nx,
          y,
          -(b[1] + ey - ny)
        );
        idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    // tudo plano no chão: normal fixa para cima (computeVertexNormals daria o mesmo, mais caro)
    const nor = new Float32Array(pos.length);
    for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, material);
    m.receiveShadow = true;
    this.scene.add(m);
    return m;
  }

  private buildGround() {
    const D = this.D;
    const [HW, HH] = D.half;
    for (let i = 0; i < 6; i++)
      this.slabMats.push(this.lit({ color: LIGHT.slab[i], vertexColors: true }));
    // chão contínuo até o fim do entorno: a cidade em volta se dissolve no fundo em vez de terminar
    // num degrau
    const A = D.around;
    const groundGeo = shade(
      new THREE.PlaneGeometry((HW + this.outer) * 2, (HH + this.outer) * 2).rotateX(-Math.PI / 2),
      () => 1
    );
    const ground = new THREE.Mesh(groundGeo, this.slabMats[2]);
    ground.receiveShadow = true;
    this.scene.add(ground);
    const p = LIGHT;
    this.flat(D.campus, 0.05, this.mat('campus', p.campus));
    this.flat(D.parking, 0.1, this.mat('parking', p.parking));
    this.flat(
      D.greens.filter((g) => !g.wood).map((g) => g.r),
      0.12,
      this.mat('green', p.green)
    );
    this.flat(
      D.greens
        .filter((g) => g.wood)
        .map((g) => g.r)
        .concat(A?.wood ?? []),
      0.14,
      this.mat('wood', p.wood)
    );
    this.flat(D.pitches, 0.16, this.mat('pitch', p.pitch));
    this.flat(D.water.concat(A?.water ?? []), 0.18, this.mat('water', p.water));
    this.ribbons(D.rivers, 4, 0.2, this.mat('river', p.river));
    this.ribbons(
      D.roads.filter((r) => r.k === 'foot').map((r) => r.p),
      2.2,
      0.3,
      this.mat('foot', p.foot)
    );
    this.ribbons(
      D.roads
        .filter((r) => r.k === 'street')
        .map((r) => r.p)
        .concat(A?.street ?? []),
      6.5,
      0.34,
      this.mat('street', p.street)
    );
    this.ribbons(
      D.roads
        .filter((r) => r.k === 'road')
        .map((r) => r.p)
        .concat(A?.road ?? []),
      11,
      0.38,
      this.mat('road', p.road)
    );
  }

  private facadeTexture([wall, slabC, glass, glassHi]: string[]) {
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 136;
    const g = c.getContext('2d')!;
    g.fillStyle = wall;
    g.fillRect(0, 0, 96, 136);
    g.fillStyle = slabC;
    g.fillRect(0, 124, 96, 12); // laje entre andares
    g.fillStyle = glass;
    g.fillRect(10, 34, 76, 66); // vidro
    g.fillStyle = glassHi;
    g.fillRect(10, 34, 76, 16); // reflexo do céu
    g.fillStyle = wall;
    g.fillRect(46, 34, 4, 66);
    g.fillRect(10, 72, 76, 3); // caixilhos
    g.fillStyle = 'rgba(0,0,0,.10)';
    g.fillRect(10, 100, 76, 3); // peitoril
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = this.cheap ? 1 : 8;
    // UV lateral do ExtrudeGeometry é (comprimento, 1 - altura) em metros: inverte V p/ os andares começarem no chão
    t.repeat.set(1 / BAY, -1 / FLOOR);
    t.offset.set(0, 1 / FLOOR);
    return t;
  }

  private buildBuildings() {
    const D = this.D;
    const p = LIGHT;
    this.mat('ctxWall', p.ctxWall);
    this.mat('ctxRoof', p.ctxRoof);
    this.mat('wall', p.wall);
    this.mat('roof', p.roof);
    this.mat('cRoof', p.cRoof);
    this.mat('sRoof', p.sRoof);
    this.mat('selRoof', p.selRoof);
    this.mat('fWall', 0xffffff, { map: this.facadeLight });
    this.mat('selWall', p.selWall, { map: this.facadeLight });
    this.mat('parapet', p.parapet);
    this.mat('base', p.base);
    this.mat('glass', p.glass, { roughness: 0.35, metalness: 0.1 });

    const inCampus = (pt: XY) => D.campus.some((r) => pip(pt, r));
    // lotes por aparência: 530 meshes (×2 materiais, ×2 com a sombra) viram ~6
    const keyOf = (group: FilterGroup | null, campus: boolean) =>
      `${group ?? '-'}|${campus ? 1 : 0}`;
    const pending = new Map<
      string,
      {
        group: FilterGroup | null;
        campus: boolean;
        items: { B: Building; g: THREE.BufferGeometry }[];
        details: Record<DetailKey, THREE.BufferGeometry[]>;
      }
    >();
    const [EW, EH] = D.half.map((v) => v + EDGE_FADE * 0.7);
    for (const b of D.buildings) {
      if (b.r.length < 3) continue;
      // prédio comum atravessando o fim da faixa seria cortado oco pelos planos de recorte: fica de fora
      if (!b.cat && b.r.some(([x, y]) => Math.abs(x) > EW || Math.abs(y) > EH)) continue;
      const c = centroid(b.r);
      const a = areaOf(b.r);
      const campus = inCampus(c);
      let h = b.h || (a < 60 ? 3.5 : campus ? 7.5 : 7);
      if (b.cat && !b.h) h = 2 * FLOOR;
      const floors = Math.max(1, Math.round(h / 3.6));
      const g = new THREE.ExtrudeGeometry(
        new THREE.Shape(b.r.map((q) => new THREE.Vector2(q[0], q[1]))),
        {
          depth: h,
          bevelEnabled: false,
        }
      );
      if (b.cat) {
        // altura real: estica a textura para caber um número inteiro de andares
        const k = FLOOR / (h / floors);
        const uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (1 - uv.getY(i)) * k);
      }
      g.rotateX(-Math.PI / 2);
      const group: FilterGroup | null = b.cat ? (b.cat === 'servico' ? 'servico' : 'centro') : null;
      const key = keyOf(group, campus);
      let P = pending.get(key);
      if (!P) {
        P = { group, campus, items: [], details: { parapet: [], base: [], glass: [] } };
        pending.set(key, P);
      }
      const B: Building = {
        ...b,
        h,
        c,
        area: a,
        campus,
        floors,
        batch: -1,
        roof: [0, 0],
        wall: [0, 0],
      };
      this.buildings.push(B);
      P.items.push({ B, g });
      if (b.cat) {
        const parts = this.detailParts(B);
        for (const k of Object.keys(parts) as DetailKey[]) P.details[k].push(...parts[k]);
      }
    }

    const index = new Map(this.buildings.map((B, i) => [B, i]));
    for (const P of pending.values()) {
      // telhados (grupo 0 do ExtrudeGeometry) primeiro, paredes (grupo 1) depois: 2 grupos no lote
      let nRoof = 0;
      let nWall = 0;
      for (const { g } of P.items)
        for (const gr of g.groups) {
          if (gr.materialIndex === 0) nRoof += gr.count;
          else nWall += gr.count;
        }
      const n = nRoof + nWall;
      const pos = new Float32Array(n * 3);
      const nor = new Float32Array(n * 3);
      const uv = new Float32Array(n * 2);
      const owner = new Uint16Array(n / 3);
      let r0 = 0;
      let w0 = nRoof;
      const bi = this.batches.length;
      for (const { B, g } of P.items) {
        const id = index.get(B)!;
        const gp = g.attributes.position.array as Float32Array;
        const gn = g.attributes.normal.array as Float32Array;
        const gu = g.attributes.uv.array as Float32Array;
        B.batch = bi;
        for (const gr of g.groups) {
          const roof = gr.materialIndex === 0;
          const at = roof ? r0 : w0;
          pos.set(gp.subarray(gr.start * 3, (gr.start + gr.count) * 3), at * 3);
          nor.set(gn.subarray(gr.start * 3, (gr.start + gr.count) * 3), at * 3);
          uv.set(gu.subarray(gr.start * 2, (gr.start + gr.count) * 2), at * 2);
          owner.fill(id, at / 3, (at + gr.count) / 3);
          // ExtrudeGeometry sem chanfro tem um grupo de cada; guarda a faixa para a seleção
          if (roof) {
            B.roof = [at, gr.count];
            r0 += gr.count;
          } else {
            B.wall = [at, gr.count];
            w0 += gr.count;
          }
        }
        g.dispose();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.addGroup(0, nRoof, 0);
      geo.addGroup(nRoof, nWall, 1);
      const mesh = new THREE.Mesh(geo, [this.mats.roof, this.mats.wall]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      const details = P.group ? this.detailsGroup(P.details) : null;
      if (details) this.scene.add(details);
      this.batches.push({ mesh, group: P.group, campus: P.campus, owner, details });
    }
  }

  /**
   * Contornos dos prédios. Num prisma reto as arestas "vivas" são as bordas de cima e de baixo e
   * as verticais onde a parede vira mais de 35°: calcular direto evita o EdgesGeometry (caro).
   */
  private buildEdges() {
    const out: number[] = [];
    const cos35 = Math.cos((35 * Math.PI) / 180);
    for (const B of this.buildings) {
      const r = B.r;
      const n = r.length;
      const h = B.h;
      for (let i = 0; i < n; i++) {
        const a = r[i];
        const b = r[(i + 1) % n];
        const z = r[(i + n - 1) % n];
        out.push(a[0], 0, -a[1], b[0], 0, -b[1], a[0], h, -a[1], b[0], h, -b[1]);
        const ux = a[0] - z[0];
        const uy = a[1] - z[1];
        const vx = b[0] - a[0];
        const vy = b[1] - a[1];
        const cos = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
        if (cos < cos35) out.push(a[0], 0, -a[1], a[0], h, -a[1]);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    this.edges = new THREE.LineSegments(g, this.edgeMat);
    this.edges.visible = this.spec.edges;
    this.scene.add(this.edges);
  }

  /** Platibanda, embasamento e marquise com porta na entrada (geometrias soltas, por material). */
  private detailParts(B: Building) {
    const parts: Record<DetailKey, THREE.BufferGeometry[]> = {
      parapet: [],
      base: [],
      glass: [],
    };
    const r = B.r;
    const h = B.h;
    const box = (
      key: DetailKey,
      w: number,
      hh: number,
      d: number,
      x: number,
      y: number,
      z: number,
      rot = 0
    ) => {
      const g = new THREE.BoxGeometry(w, hh, d);
      g.rotateY(rot);
      g.translate(x, y, -z);
      parts[key].push(g);
    };
    for (let i = 0; i < r.length; i++) {
      const a = r[i];
      const b = r[(i + 1) % r.length];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const L = Math.hypot(dx, dy);
      if (L < 0.5) continue;
      const ang = Math.atan2(dy, dx);
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2;
      box('parapet', L + 0.5, 1.0, 0.5, mx, h + 0.5, my, ang);
      box('base', L + 0.3, 0.7, 0.35, mx, 0.35, my, ang);
    }
    if (B.ent) {
      const a = r[B.ent.e];
      const b = r[(B.ent.e + 1) % r.length];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const L = Math.hypot(dx, dy) || 1;
      const ang = Math.atan2(dy, dx);
      let nx = -dy / L;
      let ny = dx / L;
      const [ex, ey] = B.ent.p;
      if (pip([ex + nx * 1.5, ey + ny * 1.5], r)) {
        nx = -nx;
        ny = -ny;
      }
      const cw = Math.min(9, Math.max(4, L * 0.5));
      const top = Math.min(3.2, h * 0.75);
      box('parapet', cw, 0.4, 3.4, ex + nx * 1.7, top, ey + ny * 1.7, ang);
      box(
        'parapet',
        0.25,
        top,
        0.25,
        ex + nx * 3.2 - (dx / L) * cw * 0.45,
        top / 2,
        ey + ny * 3.2 - (dy / L) * cw * 0.45,
        ang
      );
      box(
        'parapet',
        0.25,
        top,
        0.25,
        ex + nx * 3.2 + (dx / L) * cw * 0.45,
        top / 2,
        ey + ny * 3.2 + (dy / L) * cw * 0.45,
        ang
      );
      box(
        'glass',
        Math.min(4, cw * 0.6),
        top - 0.3,
        0.25,
        ex + nx * 0.12,
        (top - 0.3) / 2,
        ey + ny * 0.12,
        ang
      );
    }
    return parts;
  }

  private detailsGroup(parts: Record<DetailKey, THREE.BufferGeometry[]>) {
    const grp = new THREE.Group();
    for (const k of Object.keys(parts) as DetailKey[]) {
      if (!parts[k].length) continue;
      const m = new THREE.Mesh(mergeGeometries(parts[k]), this.mats[k]);
      for (const g of parts[k]) g.dispose();
      m.castShadow = true;
      m.receiveShadow = true;
      grp.add(m);
    }
    return grp.children.length ? grp : null;
  }

  private buildTrees() {
    this.treesBuilt = true;
    const trees = this.D.trees ?? [];
    if (!trees.length) return;
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // copa em cachos: bolhas facetadas, mais escuras embaixo e mais claras no topo
    const canopyGeo = (blobs: number[][]) => {
      const parts = blobs.map(([x, y, z, r]) => {
        const b = new THREE.IcosahedronGeometry(r, 0);
        b.translate(x, y, z);
        return b;
      });
      const g = mergeGeometries(parts);
      for (const b of parts) b.dispose();
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      const pos = g.attributes.position;
      const col: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        const t = (pos.getY(i) - min.y) / (max.y - min.y);
        const k = 0.74 + 0.42 * Math.pow(t, 1.1);
        col.push(k, k, k);
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      return g;
    };
    const SHAPES = {
      round: canopyGeo([
        [0, 0.08, 0, 1.05],
        [0.58, -0.16, 0.24, 0.74],
        [-0.54, -0.14, -0.26, 0.76],
      ]),
      tall: canopyGeo([
        [0, 0, 0, 0.84],
        [0, 0.76, 0.05, 0.64],
        [0.14, -0.68, -0.1, 0.72],
      ]),
      bush: canopyGeo([
        [0, 0, 0, 1.02],
        [0.52, -0.2, 0.12, 0.72],
      ]),
    };
    const trunkGeo = new THREE.CylinderGeometry(0.55, 1, 1, 5);
    trunkGeo.translate(0, 0.5, 0);
    // IcosahedronGeometry(r, 0) já é não-indexada com normais por face: dispensa flatShading
    // (evita derivadas dFdx/dFdy por pixel no fragment shader)
    const canopyMat = this.mat('canopy', this.palette.canopy, {
      vertexColors: true,
      roughness: 0.95,
    });
    const treeTime = this.treeTime;
    // vento: balança a copa conforme a altura, com fase por árvore (encadeado com o edge fade)
    this.applyEdgeFade(
      canopyMat,
      (sh) => {
        sh.uniforms.uTime = treeTime;
        sh.vertexShader =
          'uniform float uTime;\n' +
          sh.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
          float ph = instanceMatrix[3].x * 0.07 + instanceMatrix[3].z * 0.05;
          float sway = sin(uTime * 1.1 + ph) * 0.045 + sin(uTime * 2.3 + ph * 1.7) * 0.02;
          transformed.x += sway * (transformed.y + 1.0);
          transformed.z += sway * 0.6 * (transformed.y + 1.0);`
          );
      },
      'cm-edge-wind'
    );
    const trunkMat = this.mat('trunk', this.palette.trunk);
    const GREENS = [0x86b25c, 0x95be68, 0x79a855, 0xa3c873, 0x8ab862, 0xafcf7e];
    const BLOOM = [0xe7c84b, 0xe9a9c0]; // alguns ipês amarelos e rosa, como no campus
    const D = this.D;
    // modo leve: sem arbustos; árvores do campus inteiras e 1 de cada 3 no entorno. As leves vêm
    // primeiro em cada lista, aí trocar de nível é só mudar o `count` das instâncias.
    const lite = trees.map(
      ([x, y, hgt], i) => hgt >= 5 && (i % 3 === 0 || D.campus.some((r) => pip([x, y], r)))
    );
    const groups: Record<keyof typeof SHAPES, number[]> = { round: [], tall: [], bush: [] };
    trees.forEach(([, , hgt, cr], i) => {
      const kind = hgt < 5 ? 'bush' : hgt > 14 && hgt / cr > 3.6 ? 'tall' : 'round';
      groups[kind].push(i);
    });
    const o = new THREE.Object3D();
    const col = new THREE.Color();
    const trunkM: THREE.Matrix4[] = new Array(trees.length);
    // sorteios na mesma ordem de antes (cores e giros iguais ao visual aprovado)
    const placed: { kind: keyof typeof SHAPES; i: number; m: THREE.Matrix4; c: THREE.Color }[] = [];
    for (const kind of Object.keys(groups) as (keyof typeof SHAPES)[]) {
      for (const i of groups[kind]) {
        const [x, y, hgt, cr] = trees[i];
        const rx = kind === 'tall' ? cr * 0.85 : cr;
        const ry = kind === 'tall' ? cr * 1.35 : kind === 'bush' ? cr * 0.7 : cr * 0.9;
        const cy = Math.max(ry * 0.9, hgt - ry * 0.95);
        o.position.set(x, cy, -y);
        o.rotation.set(0, rnd() * 6.28, 0);
        o.scale.set(rx, ry, rx * (0.9 + rnd() * 0.2));
        o.updateMatrix();
        const m = o.matrix.clone();
        const r = rnd();
        const c = new THREE.Color().setHex(
          r < 0.025 ? BLOOM[0] : r < 0.04 ? BLOOM[1] : GREENS[Math.floor(rnd() * GREENS.length)]
        );
        c.offsetHSL(0, 0, (rnd() - 0.5) * 0.05);
        placed.push({ kind, i, m, c });
        const th = Math.max(0.8, cy - ry * 0.4);
        const tr = kind === 'bush' ? 0.18 : 0.22 + cr * 0.045;
        o.position.set(x, 0, -y);
        o.rotation.set(0, 0, 0);
        o.scale.set(tr, th, tr);
        o.updateMatrix();
        trunkM[i] = o.matrix.clone();
      }
    }
    const byLite = (a: { i: number }, b: { i: number }) => Number(lite[b.i]) - Number(lite[a.i]);
    placed.sort(byLite); // estável: mantém a ordem dentro de cada metade
    for (const kind of Object.keys(groups) as (keyof typeof SHAPES)[]) {
      const list = placed.filter((t) => t.kind === kind);
      if (!list.length) continue;
      const mesh = new THREE.InstancedMesh(SHAPES[kind], canopyMat, list.length);
      list.forEach((t, j) => {
        mesh.setMatrixAt(j, t.m);
        col.copy(t.c);
        mesh.setColorAt(j, col);
      });
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      this.scene.add(mesh);
      this.trees.push({ mesh, full: list.length, lite: list.filter((t) => lite[t.i]).length });
    }
    const order = placed.map((t) => t.i);
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, order.length);
    order.forEach((i, j) => trunks.setMatrixAt(j, trunkM[i]));
    trunks.castShadow = false;
    this.scene.add(trunks);
    this.trees.push({
      mesh: trunks,
      full: order.length,
      lite: order.filter((i) => lite[i]).length,
    });
    for (const t of this.trees) {
      t.mesh.computeBoundingSphere();
      t.mesh.count = this.spec.liteTrees ? t.lite : t.full;
    }
  }

  /** Etapa 2 da construção, depois do primeiro quadro: árvores, contornos e shadow map único. */
  private buildDeferred = () => {
    if (this.disposed) return;
    this.buildTrees();
    if (this.spec.edges) this.buildEdges();
    if (this.spec.shadows) {
      this.sun.shadow.intensity = 1;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.invalidate();
  };

  /** Lugares pesquisáveis + rótulos dos prédios em destaque. */
  private buildPlaces() {
    const add = (place: MapPlace) => {
      this.places.push(place);
      this.byId.set(place.id, place);
      return place;
    };
    const frag = document.createDocumentFragment();
    for (const b of this.buildings) {
      if (!b.cat && !(b.name && b.campus)) continue;
      b.place = add({
        id: b.id,
        kind: 'building',
        name: b.name ?? '',
        short: b.short,
        category: b.cat,
        parent: b.parent,
        campus: b.campus,
        floors: b.floors,
        heightM: Math.round(b.h),
        heightSource: b.hs,
        entranceSource: b.ent?.src,
        p: b.c,
      });
      if (b.cat && !b.parent && b.short) {
        const el = document.createElement('div');
        el.className = `lbl ${b.cat}`;
        el.innerHTML = `<div class="pill">${escapeHtml(b.short)}</div><div class="stem"></div>`;
        const place = b.place;
        el.addEventListener('click', () => this.cb.onSelect(place));
        const bw = 16 + b.short.length * 7;
        el.style.minWidth = `${bw}px`;
        el.style.opacity = '0';
        el.style.visibility = 'hidden';
        el.style.pointerEvents = 'none';
        frag.appendChild(el);
        this.labels.push({
          el,
          place,
          pos: toV(b.c, b.h + 2),
          prio: { centro: 3, depto: 2, servico: 1 }[b.cat],
          kind: b.cat,
          b,
          bw,
          bh: 30,
          shown: false,
        });
      }
    }
    this.labelsEl.appendChild(frag);
  }

  /**
   * Lanchonetes, bancos, praças, quadras e afins da lista manual (`data/pois.ts`): ícone + nome, sem
   * geometria.
   */
  private buildPois() {
    const pois = CAMPUS_POIS[this.D.meta.key];
    if (!pois?.length) return;
    const { toLocal } = makeProjection(this.D.meta.bbox);
    const frag = document.createDocumentFragment();
    for (const poi of pois) {
      const p = toLocal(poi.lat, poi.lon);
      const place: MapPlace = {
        id: `poi:${poi.id}`,
        kind: 'poi',
        name: poi.name,
        short: poi.building,
        campus: this.D.campus.some((r) => pip(p, r)),
        poi: { type: poi.type, where: poi.where, hours: poi.hours, tags: poi.tags },
        p,
      };
      this.places.push(place);
      this.byId.set(place.id, place);
      // shopping fora do campus também acende o próprio prédio quando selecionado
      const host = this.buildings.find((b) => (b.campus || poi.type === 'shopping') && pip(p, b.r));
      if (host) this.poiHost.set(place.id, host);
      const el = document.createElement('div');
      el.className = 'poi';
      el.style.opacity = '0';
      el.style.visibility = 'hidden';
      el.style.pointerEvents = 'none';
      el.innerHTML = `<div class="ic">${POI_SVG[poi.type]}</div><div class="cap">${escapeHtml(poi.name)}</div>`;
      el.addEventListener('click', () => this.cb.onSelect(place));
      frag.appendChild(el);
      this.labels.push({
        el,
        place,
        pos: toV(p, 2),
        prio: 0.5,
        kind: 'poi',
        bw: 0,
        bh: 0,
        capW: 4 + poi.name.length * 5.9,
        openArea: poi.type === 'praca' || poi.type === 'esporte',
        shown: false,
      });
    }
    this.labelsEl.appendChild(frag);
  }

  private overlay(cls: string) {
    const el = document.createElement('div');
    el.className = `${cls} cm-hidden`;
    this.labelsEl.appendChild(el);
    return el;
  }

  // -------------------------------------------------------------------------
  // Estado visual
  // -------------------------------------------------------------------------

  private applyTheme(dark: boolean) {
    this.dark = dark;
    this.palette = dark ? DARK : LIGHT;
    const p = this.palette;
    this.root.classList.toggle('dark', dark);
    this.root.style.background = p.bg;
    (this.scene.background as THREE.Color).setHex(p.fog);
    (this.scene.fog as THREE.Fog).color.setHex(p.fog);
    this.hemi.color.setHex(p.hemiSky);
    this.hemi.groundColor.setHex(p.hemiGround);
    this.hemi.intensity = p.hemi;
    this.sun.intensity = p.sun;
    this.slabMats.forEach((m, i) => m.color.setHex(p.slab[i]));
    const keys = [
      'campus',
      'parking',
      'green',
      'wood',
      'pitch',
      'water',
      'river',
      'foot',
      'street',
      'road',
      'ctxWall',
      'ctxRoof',
      'wall',
      'roof',
      'cRoof',
      'sRoof',
      'selRoof',
      'parapet',
      'base',
      'glass',
      'trunk',
      'canopy',
      'corridor',
      'line',
    ] as const;
    for (const k of keys) this.mats[k]?.color.setHex(p[k]);
    const facade = dark ? this.facadeDark : this.facadeLight;
    const fWall = this.mats.fWall as LitMaterial;
    const selWall = this.mats.selWall as LitMaterial;
    if (fWall.map !== facade) {
      // trocar só a textura (mesmo formato) não muda o programa: dispensa needsUpdate
      fWall.map = facade;
      selWall.map = facade;
    }
    fWall.color.setHex(0xffffff);
    selWall.color.setHex(p.selWall);
    this.edgeMat.opacity = p.edgeOpacity;
    this.ringMat.color.setHex(p.ring);
    this.discMat.color.setHex(p.ringDisc);
    if (this.routeObj) {
      const [halo, tube] = this.routeObj.children as THREE.Mesh[];
      (halo.material as THREE.MeshBasicMaterial).color.setHex(p.routeHalo);
      (tube.material as THREE.MeshBasicMaterial).color.setHex(p.route);
    }
  }

  private groupOn(group: FilterGroup | null) {
    if (!group) return false;
    return this.filter === 'all' || this.filter === group;
  }

  private isOn(b: Building) {
    if (!b.cat) return false;
    return this.groupOn(b.cat === 'servico' ? 'servico' : 'centro');
  }

  private refreshLook() {
    const target = this.routeIds?.to ?? this.selection;
    let shadowDirty = false;
    for (const L of this.batches) {
      const on = this.groupOn(L.group);
      L.mesh.material = on
        ? [
            // o azul mais claro só separa serviço de centro quando os dois aparecem juntos
            L.group === 'servico' && this.filter === 'all' ? this.mats.sRoof : this.mats.cRoof,
            this.mats.fWall,
          ]
        : L.campus
          ? [this.mats.roof, this.mats.wall]
          : [this.mats.ctxRoof, this.mats.ctxWall];
      if (L.details && L.details.visible !== on) {
        L.details.visible = on;
        shadowDirty = true;
      }
    }
    // prédio selecionado: cópia com o material de seleção desenhada por cima do lote
    const b = target ? this.buildings.find((x) => x.id === target) : undefined;
    const selKey = b ? `${b.id}|${this.isOn(b)}` : null;
    if (selKey !== this.selFor) {
      if (this.selObj) {
        this.scene.remove(this.selObj);
        this.selObj.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        if (this.selObj.userData.details) shadowDirty = true;
        this.selObj = null;
      }
      this.selFor = selKey;
      if (b) {
        this.selObj = this.selectionMesh(b);
        this.scene.add(this.selObj);
        if (this.selObj.userData.details) shadowDirty = true;
      }
    }
    if (shadowDirty) this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  }

  private selectionMesh(B: Building) {
    const src = this.batches[B.batch].mesh.geometry;
    const geo = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv'] as const) {
      const a = src.attributes[name] as THREE.BufferAttribute;
      const s = a.itemSize;
      const arr = new Float32Array((B.roof[1] + B.wall[1]) * s);
      const sa = a.array as Float32Array;
      arr.set(sa.subarray(B.roof[0] * s, (B.roof[0] + B.roof[1]) * s), 0);
      arr.set(sa.subarray(B.wall[0] * s, (B.wall[0] + B.wall[1]) * s), B.roof[1] * s);
      geo.setAttribute(name, new THREE.BufferAttribute(arr, s));
    }
    geo.addGroup(0, B.roof[1], 0);
    geo.addGroup(B.roof[1], B.wall[1], 1);
    const mesh = new THREE.Mesh(geo, [this.mats.selRoof, this.mats.selWall]);
    // mesma geometria do lote: desenhada depois, com profundidade igual, ganha o teste (LEQUAL)
    mesh.renderOrder = 1;
    mesh.receiveShadow = true;
    const grp = new THREE.Group();
    grp.add(mesh);
    // destaque fora do filtro: os detalhes do lote estão ocultos, então vêm junto
    if (B.cat && !this.isOn(B)) {
      const d = this.detailsGroup(this.detailParts(B));
      if (d) {
        grp.add(d);
        grp.userData.details = true;
      }
    }
    return grp;
  }

  private updateDoor() {
    const id = this.routeIds?.to ?? this.selection;
    const b = id ? (this.poiHost.get(id) ?? this.buildings.find((x) => x.id === id)) : undefined;
    this.doorEl.classList.toggle('cm-hidden', !b?.ent);
    if (b?.ent) this.doorPos.copy(toV(b.ent.p, 0.5));
    this.invalidate();
  }

  private clearRoute() {
    if (this.routeObj) {
      this.scene.remove(this.routeObj);
      for (const o of this.routeObj.children as THREE.Mesh[]) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    }
    this.routeObj = null;
    this.routeEnd = null;
    this.routeFull = null;
    this.pinEl.classList.add('cm-hidden');
    this.invalidate();
  }

  private landmarkNear(p: XY) {
    let best: string | undefined;
    let bd = 90;
    for (const b of this.buildings) {
      if (!b.cat || b.parent || !b.short) continue;
      const d = Math.hypot(b.c[0] - p[0], b.c[1] - p[1]);
      if (d < bd) {
        bd = d;
        best = b.short;
      }
    }
    return best;
  }

  /** Ponto de partida/chegada de rota: porta do prédio, ponto de ônibus ou sua localização. */
  private endpoint(id: string): { node: number; p: XY | null } | null {
    if (id === 'me')
      return this.user ? { node: this.graph.nearest([this.user]), p: this.user } : null;
    const pl = this.byId.get(id);
    if (!pl) return null;
    if (pl.kind === 'building') {
      const b = this.buildings.find((x) => x.id === id);
      if (b?.ent) return { node: this.graph.nearest([b.ent.p]), p: b.ent.p };
      return { node: this.graph.nearest(b ? b.r : [pl.p]), p: null };
    }
    const host = pl.kind === 'poi' ? this.poiHost.get(id) : undefined;
    if (host?.ent) return { node: this.graph.nearest([host.ent.p]), p: host.ent.p };
    return { node: this.graph.nearest([pl.p]), p: pl.p };
  }

  private onTap(e: PointerEvent) {
    if (!this.down || Math.hypot(e.clientX - this.down[0], e.clientY - this.down[1]) > 6) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    // raycast nos lotes: o triângulo atingido diz o prédio
    const hit = ray.intersectObjects(
      this.batches.map((L) => L.mesh),
      false
    )[0];
    const L = hit && this.batches.find((x) => x.mesh === hit.object);
    if (!hit || !L || hit.faceIndex == null) {
      this.cb.onSelect(null);
      return;
    }
    const b = this.buildings[L.owner[hit.faceIndex]];
    const place =
      b.place ??
      ({
        id: b.id,
        kind: 'building',
        name: b.name ?? '',
        campus: b.campus,
        floors: b.floors,
        heightM: Math.round(b.h),
        heightSource: b.hs,
        p: b.c,
      } satisfies MapPlace);
    if (!this.byId.has(place.id)) this.byId.set(place.id, place);
    this.cb.onSelect(place);
  }

  // -------------------------------------------------------------------------
  // Câmera
  // -------------------------------------------------------------------------

  /**
   * Centro = mediana dos prédios em destaque; distância cobre os destaques a até ~450 m dele
   * (descarta os isolados), com a mesma inclinação e direção da POC aprovada.
   */
  private homeView(focus?: XY) {
    const R = this.R;
    const az = 0.343;
    const polar = 0.9;
    const pts = this.buildings.filter((b) => b.cat && !b.parent).map((b) => b.c);
    if (focus) return this.viewAt(focus, 1000, az, polar);
    if (!pts.length) {
      return this.viewAt([0, 0], Math.min(R * 3.0, this.controls.maxDistance), az, polar);
    }
    const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
    const c: XY = [med(pts.map((p) => p[0])), med(pts.map((p) => p[1]))];
    const near = pts.filter((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) < 450);
    const span = Math.max(
      ...near.map((p) => Math.abs(p[0] - c[0])),
      ...near.map((p) => Math.abs(p[1] - c[1])),
      200
    );
    return this.viewAt(c, THREE.MathUtils.clamp(span * 3, 900, R * 3), az, polar);
  }

  private viewAt(c: XY, dist: number, az: number, polar: number) {
    // desloca o alvo para o sul (em direção à câmera): o card de baixo cobre parte da tela
    const target = toV([c[0] + Math.sin(az) * dist * 0.12, c[1] - Math.cos(az) * dist * 0.12]);
    const pos = new THREE.Vector3(
      Math.sin(polar) * Math.sin(az),
      Math.cos(polar),
      Math.sin(polar) * Math.cos(az)
    )
      .multiplyScalar(dist)
      .add(target);
    return { target, pos };
  }

  /** Guarda a vista atual (ou o destino do voo em andamento) para o `back`. */
  private rememberView() {
    this.before = {
      target: (this.fly?.toT ?? this.controls.target).clone(),
      pos: (this.fly?.toP ?? this.camera.position).clone(),
    };
  }

  private currentAzimuth() {
    return Math.atan2(
      this.camera.position.x - this.controls.target.x,
      this.camera.position.z - this.controls.target.z
    );
  }

  private flyTo(target: THREE.Vector3, dist: number, polar = 0.85, azimuth: number | null = null) {
    const az = azimuth ?? this.currentAzimuth();
    const pos = new THREE.Vector3(
      Math.sin(polar) * Math.sin(az),
      Math.cos(polar),
      Math.sin(polar) * Math.cos(az)
    )
      .multiplyScalar(dist)
      .add(target);
    if (this.reduceMotion) {
      this.fly = null;
      this.controls.target.copy(target);
      this.camera.position.copy(pos);
      this.invalidate();
      this.reportHeading();
      return;
    }
    this.fly = {
      t0: performance.now(),
      dur: 900,
      fromT: this.controls.target.clone(),
      fromP: this.camera.position.clone(),
      toT: target,
      toP: pos,
    };
    this.wake();
  }

  /**
   * Enquadra pontos no espaço livre entre a busca (topo) e o card (embaixo). Sem `az`, a câmera olha
   * "ao longo" dos pontos (origem embaixo, destino em cima), o que aproveita a tela alta do celular.
   */
  private frame(pts: XY[], polar = 0.75, az?: number) {
    const a = pts[0];
    const b = pts[pts.length - 1];
    const azimuth = az ?? Math.atan2(a[0] - b[0], -(a[1] - b[1]));
    const h = this.size.h || this.root.clientHeight || 800;
    const top = 1 - (2 * this.insets.top) / h;
    const bottom = 1 - (2 * (h - this.insets.bottom - 24)) / h;
    const cam = this.camera.clone();
    // enquadra já com o centro que a câmera vai ter quando o recorte atual assentar
    this.applyViewShift(cam, this.viewShiftTarget());
    const V = pts.map((p) => toV(p, 2));
    const fwd = new THREE.Vector3(-Math.sin(azimuth), 0, -Math.cos(azimuth));
    const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth));
    const t = toV([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    let d = 900;
    const q = new THREE.Vector3();
    for (let i = 0; i < 40; i++) {
      cam.position
        .set(
          Math.sin(polar) * Math.sin(azimuth),
          Math.cos(polar),
          Math.sin(polar) * Math.cos(azimuth)
        )
        .multiplyScalar(d)
        .add(t);
      cam.lookAt(t);
      cam.updateMatrixWorld();
      let x0 = 1e9;
      let x1 = -1e9;
      let y0 = 1e9;
      let y1 = -1e9;
      for (const v of V) {
        q.copy(v).project(cam);
        x0 = Math.min(x0, q.x);
        x1 = Math.max(x1, q.x);
        y0 = Math.min(y0, q.y);
        y1 = Math.max(y1, q.y);
      }
      const k = Math.max((x1 - x0) / 1.6, (y1 - y0) / Math.max(0.2, (top - bottom) * 0.85), 0.05);
      d = THREE.MathUtils.clamp(d * (0.5 + 0.5 * k), 150, this.controls.maxDistance);
      const dy = (y0 + y1) / 2 - (top + bottom) / 2;
      const dx = (x0 + x1) / 2;
      t.addScaledVector(fwd, dy * d * 0.35).addScaledVector(right, dx * d * 0.22);
    }
    this.flyTo(t, d, polar, azimuth);
  }

  private resize() {
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    if (!w || !h) return;
    this.size = { w, h };
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.applyViewShift(this.camera, this.viewShift);
    this.invalidate();
  }

  /**
   * O alvo da câmera (centro do zoom, do giro e dos enquadramentos) fica no meio da área livre
   * entre a barra de cima e o card, não no meio da tela: com o card aberto, o meio da tela fica
   * atrás dele e só a parte de cima do que a câmera mira aparecia.
   */
  private viewShiftTarget() {
    const max = this.size.h * 0.35;
    return THREE.MathUtils.clamp((this.insets.top - this.insets.bottom) / 2, -max, max);
  }

  private applyViewShift(cam: THREE.PerspectiveCamera, shift: number) {
    const { w, h } = this.size;
    if (w && h) cam.setViewOffset(w, h, 0, -shift, w, h);
    else cam.updateProjectionMatrix();
  }

  /** Leva o centro da câmera até a área livre atual; `true` enquanto ainda está a caminho. */
  private stepViewShift(dt: number) {
    if (!this.size.h) return false;
    const to = this.viewShiftTarget();
    if (this.viewShiftReady && this.viewShift === to) return false;
    const left = to - this.viewShift;
    // a primeira medida e o "reduzir movimento" vão direto; o resto desliza junto com o card
    const direct = !this.viewShiftReady || this.reduceMotion || Math.abs(left) < 0.25;
    this.viewShift = direct ? to : this.viewShift + left * (1 - Math.exp(-Math.min(dt, 50) / 110));
    this.viewShiftReady = true;
    this.applyViewShift(this.camera, this.viewShift);
    this.needsRender = true;
    this.labelsDirty = true;
    return this.viewShift !== to;
  }

  // -------------------------------------------------------------------------
  // Quadro a quadro
  // -------------------------------------------------------------------------

  private readonly v = new THREE.Vector3();
  private readonly lastPos = new THREE.Vector3();
  private readonly lastQuat = new THREE.Quaternion();

  private placeLabels() {
    const { w, h } = this.size;
    if (!w || !h) return;
    const dist = this.camera.position.distanceTo(this.controls.target);
    const focus = this.filter === 'stop';
    const S = focus ? 26 : 18;
    const sel = this.routeIds?.to ?? this.selection;
    const from = this.routeIds?.from;
    const isSel = (L: Label) => L.place.id === sel || L.place.id === from;
    // a ordem só depende do estado (seleção/rota/pontos), não da câmera
    if (!this.labelOrder)
      this.labelOrder = [...this.labels].sort(
        (a, b) =>
          Number(isSel(b)) - Number(isSel(a)) ||
          b.prio - a.prio ||
          (b.lines?.length ?? 0) - (a.lines?.length ?? 0)
      );
    const taken: number[] = [];
    const hits = (r0: number, r1: number, r2: number, r3: number) => {
      for (let i = 0; i < taken.length; i += 4) {
        if (
          r0 < taken[i + 2] + 3 &&
          r2 > taken[i] - 3 &&
          r1 < taken[i + 3] + 2 &&
          r3 > taken[i + 1] - 2
        )
          return true;
      }
      return false;
    };
    const minY = this.insets.top + 4;
    const maxY = h - this.insets.bottom - 6;
    for (const L of this.labelOrder) {
      const selected = isSel(L);
      let on: boolean;
      if (L.kind === 'stop')
        on = (this.filter === 'all' || focus) && (focus || dist < 1300 || !!this.routeIds);
      else if (L.kind === 'poi')
        on =
          !this.routeIds &&
          (L.openArea
            ? this.filter === 'all' && dist < 1300
            : (this.filter === 'servico' && dist < 1700) || (this.filter === 'all' && dist < 750));
      // serviços no meio de tudo só de perto (senão disputam espaço com os centros); com o filtro
      // deles ligado aparecem em qualquer zoom, como os centros
      else
        on =
          !!L.b &&
          this.isOn(L.b) &&
          (L.kind !== 'servico' || this.filter === 'servico' || dist < 1500);
      let show = on || selected;
      let x = 0;
      let y = 0;
      if (show) {
        this.v.copy(L.pos).project(this.camera);
        x = ((this.v.x + 1) / 2) * w;
        y = ((1 - this.v.y) / 2) * h;
        show = this.v.z < 1 && x > -40 && x < w + 40 && y > minY && y < maxY;
      }
      const icon = L.kind === 'stop' || L.kind === 'poi';
      const iconS = L.kind === 'poi' ? 18 : S;
      const bw = icon ? iconS : L.bw;
      const bh = icon ? iconS : L.bh;
      const r0 = x - bw / 2;
      const r1 = icon ? y - iconS / 2 : y - bh;
      let r2 = x + bw / 2;
      const r3 = icon ? y + iconS / 2 : y;
      if ((L.kind === 'stop' && focus) || L.kind === 'poi') {
        // tenta com legenda; se bater em outra, mostra só o ícone
        const capR2 = r2 + 5 + (L.capW ?? 0);
        const capOk = show && (selected || !hits(r0, r1, capR2, r3));
        if (L.nocap !== !capOk) {
          L.nocap = !capOk;
          L.el.classList.toggle('nocap', !capOk);
        }
        if (capOk) r2 = capR2;
      }
      if (show && !selected && hits(r0, r1, r2, r3)) show = false;
      if (show) taken.push(r0, r1, r2, r3);
      // só escreve no DOM o que mudou (estilo inline força recálculo de estilo na WebView)
      if (L.shown !== show) {
        L.shown = show;
        L.el.style.opacity = show ? '1' : '0';
        L.el.style.visibility = show ? 'visible' : 'hidden';
        L.el.style.pointerEvents = show ? 'auto' : 'none';
      }
      if (L.sel !== selected) {
        L.sel = selected;
        L.el.classList.toggle('sel', selected);
      }
      if (show) {
        const tx = Math.round(r0 * 2) / 2;
        const ty = Math.round(r1 * 2) / 2;
        if (tx !== L.tx || ty !== L.ty) {
          L.tx = tx;
          L.ty = ty;
          L.el.style.transform = `translate3d(${tx}px,${ty}px,0)`;
        }
      }
    }
    const put = (el: HTMLElement, p: THREE.Vector3) => {
      if (el.classList.contains('cm-hidden')) return;
      this.v.copy(p).project(this.camera);
      const px = Math.round(((this.v.x + 1) / 2) * w * 2) / 2;
      const py = Math.round(((1 - this.v.y) / 2) * h * 2) / 2;
      el.style.transform = `translate3d(${px}px,${py}px,0)`;
    };
    if (this.user) put(this.meEl, this.userPos);
    if (this.routeEnd) put(this.pinEl, this.routeEnd);
    put(this.doorEl, this.doorPos);
  }

  /** Plano de corte próximo acompanha o zoom: com 5 m fixos e a câmera a quilômetros, a precisão
   *  de profundidade lá no chão caía para dezenas de centímetros e as camadas brigavam. */
  private fitNear() {
    const near = Math.max(5, this.camera.position.distanceTo(this.controls.target) * 0.08);
    if (Math.abs(near - this.camera.near) / this.camera.near > 0.15) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
  }

  private loop = (now: number) => {
    this.raf = 0;
    if (this.disposed || !this.active) return;
    const dt = this.lastFrame ? now - this.lastFrame : 16;
    this.lastFrame = now;
    let moving = false;
    if (this.fly) {
      const t = Math.min(1, Math.max(0, (now - this.fly.t0) / this.fly.dur));
      const k = 1 - Math.pow(1 - t, 3);
      this.controls.target.lerpVectors(this.fly.fromT, this.fly.toT, k);
      this.camera.position.lerpVectors(this.fly.fromP, this.fly.toP, k);
      if (t === 1) {
        this.fly = null;
        this.reportHeading();
      }
      moving = true;
    }
    // true enquanto o gesto ou o amortecimento ainda mexem a câmera
    if (this.controls.update()) moving = true;
    const shifting = this.stepViewShift(dt);
    // o fim do amortecimento leva ~2 s em passos sub-pixel: só redesenha se a pose mudou de
    // verdade (~0,3 px), mas continua o loop até os controles pararem
    let posed = false;
    if (moving) {
      const tol = this.camera.position.distanceTo(this.controls.target) * 2e-4;
      if (
        this.camera.position.distanceToSquared(this.lastPos) > tol * tol ||
        8 * (1 - Math.abs(this.camera.quaternion.dot(this.lastQuat))) > 4e-8
      ) {
        this.needsRender = true;
        this.labelsDirty = true;
        posed = true;
      }
    }
    // animações contínuas (pulso dos pontos, bolinha da rota) a ~30 fps, só quando visíveis
    const animating =
      this.spec.anim &&
      !this.reduceMotion &&
      ((this.stopRings.visible && this.stops.length > 0) || !!this.routeObj);
    if (animating && (moving || now - this.lastAnim >= 32)) {
      this.lastAnim = now;
      this.pulseTime.value = now / 1000;
      if (this.routeObj) {
        const { curve, dot } = this.routeObj.userData as {
          curve: THREE.CatmullRomCurve3;
          dot: THREE.Mesh;
        };
        dot.position.copy(curve.getPointAt((now / 4000) % 1)).y += 1.2;
      }
      this.needsRender = true;
    }
    let rendered = false;
    if (this.needsRender && this.size.w > 0 && this.size.h > 0) {
      this.fitNear();
      // vento: o tempo só anda nos quadros desenhados (parado, as copas ficam paradas e nada é
      // redesenhado); dt limitado para não dar salto ao voltar a mexer
      if (this.spec.wind && !this.reduceMotion) this.treeTime.value += Math.min(dt, 50) / 1000;
      try {
        this.renderer.render(this.scene, this.camera);
        rendered = true;
      } catch (err) {
        // um quadro que quebra quebraria todos os seguintes: recria o motor (uma vez) em vez de
        // ficar com o canvas vazio
        if (!this.renderFailed) {
          this.renderFailed = true;
          this.requestRecovery('render-error', err instanceof Error ? err.message : String(err));
        }
      }
      this.needsRender = false;
      this.lastPos.copy(this.camera.position);
      this.lastQuat.copy(this.camera.quaternion);
      if (this.deferPending) {
        // primeiro quadro na tela: o resto da cena entra logo depois
        this.deferPending = false;
        this.deferTimer = window.setTimeout(this.buildDeferred, 16);
      }
    }
    if (this.labelsDirty && this.size.w > 0 && this.size.h > 0) {
      this.labelsDirty = false;
      this.placeLabels();
    }
    if (rendered && !this.firstFrameSent) {
      this.firstFrameSent = true;
      this.cb.onFirstFrame?.();
    }
    if (posed && this.wasMoving && dt < 250) this.sampleFps(dt);
    this.wasMoving = posed;
    if (moving || animating || shifting) this.wake();
  };
}
