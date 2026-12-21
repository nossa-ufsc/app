// Qualidade (aparelhos fracos degradam só o necessário).

export type MapQuality = 'high' | 'medium' | 'low';
export const TIERS: MapQuality[] = ['high', 'medium', 'low'];

export interface QualitySpec {
  /** teto do devicePixelRatio (pixels por quadro é o maior custo de GPU) */
  maxDpr: number;
  shadows: boolean;
  shadowMobile: number;
  shadowDesktop: number;
  /** vento nas copas (só anda nos quadros que já iam ser desenhados) */
  wind: boolean;
  /** pulso dos pontos de ônibus e bolinha da rota (~30 fps enquanto visíveis) */
  anim: boolean;
  /** linhas de contorno dos prédios */
  edges: boolean;
  /** só as árvores do campus (+1/3 das de fora), sem arbustos */
  liteTrees: boolean;
}

export const QUALITY: Record<MapQuality, QualitySpec> = {
  high: {
    maxDpr: 2,
    shadows: true,
    shadowMobile: 1024,
    shadowDesktop: 4096,
    wind: true,
    anim: true,
    edges: true,
    liteTrees: false,
  },
  medium: {
    maxDpr: 1.5,
    shadows: true,
    shadowMobile: 512,
    shadowDesktop: 2048,
    wind: true,
    anim: true,
    edges: true,
    liteTrees: false,
  },
  low: {
    maxDpr: 1,
    shadows: false,
    shadowMobile: 512,
    shadowDesktop: 512,
    wind: false,
    anim: false,
    edges: false,
    liteTrees: true,
  },
};

export const lower = (a: MapQuality, b: MapQuality) =>
  TIERS.indexOf(a) > TIERS.indexOf(b) ? a : b;

/** Palpite inicial sem GPU (decide o antialias, que não muda depois de criar o contexto). */
export function guessQuality(): MapQuality {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const ua = nav.userAgent;
  const android = /Android/i.test(ua);
  const ios = /iPhone|iPad|iPod/i.test(ua);
  const cores = nav.hardwareConcurrency || 4;
  const mem = nav.deviceMemory; // Chrome/WebView Android; não existe no iOS
  if ((mem && mem <= 2) || (android && cores <= 4)) return 'low';
  if (android && (!mem || mem <= 4)) return 'medium';
  // iPhone 8/SE (tela de 4,7") têm 2–3 GB e GPU antiga: começa no médio, o FPS decide o resto
  if (ios && Math.max(screen.width, screen.height) <= 667) return 'medium';
  return 'high';
}

/** Rebaixa pelo nome da GPU (WEBGL_debug_renderer_info), quando o navegador expõe. */
export function gpuQuality(gl: WebGLRenderingContext | WebGL2RenderingContext): MapQuality {
  let gpu = '';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) gpu = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
  } catch {
    // sem a extensão: fica com o palpite e com a medição de FPS
  }
  if (
    /SwiftShader|llvmpipe|Mali-(4\d\d|T\d|G31|G51|G52)|PowerVR|SGX|Vivante|VideoCore|Adreno \(TM\) ([1-4]\d\d|50\d|51\d)\b/i.test(
      gpu
    )
  )
    return 'low';
  if (/Mali-G(57|68|71|72)|Adreno \(TM\) (53\d|60\d|61\d)\b/i.test(gpu)) return 'medium';
  return 'high';
}

/** WebKit (todo navegador no iOS e o Safari no Mac) não faz a amostragem com comparação do PCF. */
export function pcfBroken() {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/i.test(ua) || (/AppleWebKit/i.test(ua) && !/Chrom|Android/i.test(ua));
}
