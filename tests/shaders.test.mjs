// Limites des téléphones : un programme de rendu ne doit pas dépasser 256 vecteurs de paramètres
// (uniforms) dans le shader de fragments, ni 16 textures (ex. Galaxy S23). Au-delà, le programme ne
// se compile pas et la visionneuse reste noire. On garde une marge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VIEW_FRAG_SRC, EXPORT_FRAG_SRC } from '../src/shaders.js';

const SIZE = { float: 1, int: 1, bool: 1, vec2: 1, vec3: 1, vec4: 1, ivec2: 1, ivec3: 1, ivec4: 1, mat2: 2, mat3: 3, mat4: 4 };
function count(src) {
  let vectors = 0, samplers = 0;
  for (const m of src.matchAll(/uniform\s+(\w+)\s+(\w+)(?:\[(\d+)\])?/g)) {
    const n = m[3] ? +m[3] : 1;
    if (m[1].startsWith('sampler')) samplers += n;
    else {
      assert.ok(SIZE[m[1]], `type inconnu : ${m[1]}`);
      vectors += SIZE[m[1]] * n;
    }
  }
  return { vectors, samplers };
}

test('shader de la visionneuse : dans les limites des téléphones', () => {
  const c = count(VIEW_FRAG_SRC);
  assert.ok(c.vectors <= 240, `${c.vectors} vecteurs de paramètres (limite 256 sur téléphone, marge 16)`);
  assert.ok(c.samplers <= 16, `${c.samplers} textures (limite 16)`);
});

test('shader de conversion : dans les limites des téléphones', () => {
  const c = count(EXPORT_FRAG_SRC);
  assert.ok(c.vectors <= 240 && c.samplers <= 16, JSON.stringify(c));
});
