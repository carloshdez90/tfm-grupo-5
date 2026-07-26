/**
 * Copia a public/ort/ únicamente los binarios de onnxruntime-web que el
 * prototipo necesita.
 *
 * El paquete distribuye ~93 MB de variantes (WebGPU/JSEP, Asyncify, JSPI,
 * WebGL). El prototipo usa exclusivamente el proveedor de ejecución WASM sobre
 * CPU, de modo que basta con la variante base. Copiarlo desde node_modules en
 * cada compilación —en lugar de versionar el binario— evita que la versión del
 * runtime y la del paquete se desincronicen.
 */
import { cpSync, mkdirSync, existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const NECESARIOS = ["ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.mjs"];

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const origen = join(raiz, "node_modules", "onnxruntime-web", "dist");
const destino = join(raiz, "public", "ort");

if (!existsSync(origen)) {
  console.error("No se encuentra onnxruntime-web. Ejecute `npm install` antes de compilar.");
  process.exit(1);
}

mkdirSync(destino, { recursive: true });
let total = 0;
for (const f of NECESARIOS) {
  const ruta = join(origen, f);
  if (!existsSync(ruta)) {
    console.error(`Falta ${f} en onnxruntime-web/dist. ¿Ha cambiado la versión del paquete?`);
    process.exit(1);
  }
  cpSync(ruta, join(destino, f));
  total += statSync(ruta).size;
}
console.log(`onnxruntime-web: ${NECESARIOS.length} ficheros (${(total / 1e6).toFixed(1)} MB) en public/ort/`);
