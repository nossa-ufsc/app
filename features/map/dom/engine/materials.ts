import * as THREE from 'three';

/** Material dos anéis dos pontos: pulso calculado no shader (nada por ponto na CPU). */
export function pulseMaterial(
  color: number,
  opacity: number,
  fade: boolean,
  time: { value: number }
): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader =
      'uniform float uTime;\nattribute float aPhase;\nvarying float vK;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vK = 1.0 + 0.22 * sin(uTime / 0.38 + aPhase);
        transformed.xz *= vK;`
      );
    if (fade)
      sh.fragmentShader =
        'varying float vK;\n' +
        sh.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          diffuseColor.a = 0.55 - 0.25 * (vK - 1.0) / 0.22;`
        );
  };
  // o onBeforeCompile é a mesma função nos dois: separa os programas pela chave
  m.customProgramCacheKey = () => (fade ? 'pulse-fade' : 'pulse');
  return m;
}

// ---------------------------------------------------------------------------
