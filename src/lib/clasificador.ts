/**
 * Motor de inferencia del prototipo.
 *
 * ---------------------------------------------------------------------------
 * Decisión de arquitectura: ONNX Runtime Web
 * ---------------------------------------------------------------------------
 *
 * El modelo se entrena en Python con scikit-learn y se exporta a ONNX (Open
 * Neural Network Exchange, proyecto de la Linux Foundation) mediante skl2onnx.
 * El grafo exportado contiene el pipeline COMPLETO —tokenización, generación de
 * n-gramas, ponderación TF-IDF, normalización L2 y clasificador lineal— de modo
 * que su entrada es la descripción de la transacción y su salida la categoría.
 *
 * Esto tiene tres consecuencias que justifican la elección frente a
 * reimplementar el pipeline en JavaScript o a servirlo desde una API en Python:
 *
 * 1. NO HAY REIMPLEMENTACIÓN, luego no hay riesgo de divergencia. El artefacto
 *    que se evalúa en la memoria es literalmente el mismo binario que ejecuta
 *    el navegador. La equivalencia se comprueba además en tiempo de ejecución
 *    contra los casos de `validacion.json`, generados desde scikit-learn.
 *
 * 2. PORTABILIDAD SIN CONVERSIÓN. El mismo fichero .onnx se ejecuta en el
 *    navegador (onnxruntime-web), en un servicio Python (onnxruntime), en Node,
 *    en la JVM o en .NET. Si el sistema necesitara pasar a una API dedicada por
 *    volumen o por integración, la migración no exige reentrenar ni reconvertir
 *    el modelo: es un cambio de entorno de ejecución, no de artefacto. Es el
 *    mismo principio de interoperabilidad por capas que plantea RAMI 4.0.
 *
 * 3. CUMPLIMIENTO DESDE EL DISEÑO. Al ejecutarse en el dispositivo, ningún dato
 *    bancario se transmite ni se almacena en un servidor. La minimización del
 *    tratamiento (art. 5.1.c RGPD) y la protección de datos desde el diseño
 *    (art. 25 RGPD) no dependen de una política de retención: son una propiedad
 *    de la arquitectura.
 *
 * La única etapa que queda fuera del grafo es la normalización previa del texto
 * (`limpiarTexto`), porque ONNX no dispone de operadores de expresiones
 * regulares. Es una transformación determinista y sin estado, idéntica a la
 * función `limpiar_texto` del notebook.
 */

import type { InferenceSession, Tensor } from "onnxruntime-web";

// --- Normalización (equivalente a `limpiar_texto` del notebook) -------------
const RE_IMPORTE = /\b\d+[.,]\d{2}\b/g;
const RE_NUM_LARGO = /\b\d{4,}\b/g;
const RE_ESPECIAL = /[^a-z0-9\s]/g;
const RE_ESPACIOS = /\s+/g;

export function limpiarTexto(entrada: unknown): string {
  let t = String(entrada ?? "").toLowerCase();
  t = t.split("[debit]").join(" debit ").split("[credit]").join(" credit ");
  t = t.replace(RE_IMPORTE, " importe ");
  t = t.replace(RE_NUM_LARGO, " num ");
  t = t.replace(RE_ESPECIAL, " ");
  t = t.replace(RE_ESPACIOS, " ").trim();

  // Se descartan los tokens de un solo carácter. No es un detalle cosmético:
  // el patrón de tokenización de scikit-learn (\b\w\w+\b) exige dos o más
  // caracteres y los ignora, mientras que el tokenizador del grafo ONNX los
  // conserva. Como la limpieza convierte los caracteres especiales en espacios,
  // comercios como H-E-B o H&M producen precisamente eso ("h e b", "h m"), y sin
  // este filtro el navegador construiría n-gramas que el modelo nunca vio.
  // El notebook aplica exactamente la misma operación antes de entrenar y de
  // exportar, y verifica que no altera la representación.
  return t
    .split(" ")
    .filter((p) => p.length > 1)
    .join(" ");
}

export interface Metadatos {
  nombre: string;
  demo?: boolean;
  corpus: string;
  semilla: number;
  f1_macro: number;
  clases: string[];
  n_terminos: number;
  n_pesos: number;
  opset: number;
}

export interface Prediccion {
  categoria: string;
  indice: number;
  margen: number;
  confianza: number;
  sinEvidencia: boolean;
}

export interface ResultadoValidacion {
  ejecutada: boolean;
  casos: number;
  coincidencias: number;
  errorMaximo: number;
  correcta: boolean;
}

const RUTA_MODELO = "/modelo/modelo.onnx";
const RUTA_METADATOS = "/modelo/metadatos.json";
const RUTA_VALIDACION = "/modelo/validacion.json";

export class Clasificador {
  private constructor(
    private readonly sesion: InferenceSession,
    private readonly crearTensor: (datos: string[], forma: number[]) => Tensor,
    readonly meta: Metadatos,
    /** Puntuaciones de un texto sin ningún término conocido: sirve de referencia. */
    private readonly puntuacionesVacias: Float32Array,
    readonly validacion: ResultadoValidacion
  ) {}

  get clases(): string[] {
    return this.meta.clases;
  }

  private get nombreEntrada(): string {
    return this.sesion.inputNames[0];
  }

  /**
   * Clasifica un lote de descripciones en una sola invocación del grafo.
   * Es sustancialmente más rápido que una llamada por transacción, y es el modo
   * en que el prototipo procesa un extracto completo.
   */
  async clasificarLote(textosCrudos: string[]): Promise<Prediccion[]> {
    if (textosCrudos.length === 0) return [];

    const limpios = textosCrudos.map(limpiarTexto);
    const tensor = this.crearTensor(limpios, [limpios.length, 1]);
    const salida = await this.sesion.run({ [this.nombreEntrada]: tensor });

    const etiquetas = salida[this.sesion.outputNames[0]].data as BigInt64Array | Int32Array;
    const puntuaciones = salida[this.sesion.outputNames[1]].data as Float32Array;
    const nClases = this.meta.clases.length;

    return limpios.map((_, i) => {
      const base = i * nClases;
      const indice = Number(etiquetas[i]);

      let mejor = base;
      for (let k = base; k < base + nClases; k++) if (puntuaciones[k] > puntuaciones[mejor]) mejor = k;
      let segundo = mejor === base ? base + 1 : base;
      for (let k = base; k < base + nClases; k++)
        if (k !== mejor && puntuaciones[k] > puntuaciones[segundo]) segundo = k;

      // Margen entre la primera y la segunda categoría. NO es una probabilidad:
      // LinearSVC no las produce, y la interfaz lo etiqueta siempre como margen.
      const margen = puntuaciones[mejor] - puntuaciones[segundo];

      // Sin evidencia: el vector TF-IDF es nulo porque ningún término de la
      // descripción está en el vocabulario, de modo que la salida coincide con
      // la del texto vacío (solo el término independiente del clasificador).
      let sinEvidencia = true;
      for (let k = 0; k < nClases; k++) {
        if (Math.abs(puntuaciones[base + k] - this.puntuacionesVacias[k]) > 1e-6) {
          sinEvidencia = false;
          break;
        }
      }

      return {
        categoria: this.meta.clases[indice] ?? "desconocida",
        indice,
        margen,
        confianza: 1 / (1 + Math.exp(-margen * 2)),
        sinEvidencia,
      };
    });
  }

  /** Carga el modelo, los metadatos y ejecuta la comprobación de equivalencia. */
  static async crear(): Promise<Clasificador> {
    // Importación dinámica: onnxruntime-web solo existe en el navegador.
    const ort = await import("onnxruntime-web/wasm");
    ort.env.wasm.wasmPaths = "/ort/";
    ort.env.wasm.numThreads = 1; // evita depender de cabeceras COOP/COEP
    ort.env.logLevel = "error";

    const [respModelo, respMeta] = await Promise.all([
      fetch(RUTA_MODELO),
      fetch(RUTA_METADATOS),
    ]);
    if (!respModelo.ok) {
      throw new Error(
        `No se ha encontrado el modelo en ${RUTA_MODELO} (HTTP ${respModelo.status}). ` +
          `Genere modelo.onnx con el notebook de la Entrega 3 y colóquelo en public/modelo/.`
      );
    }
    if (!respMeta.ok) {
      throw new Error(`No se han encontrado los metadatos en ${RUTA_METADATOS}.`);
    }

    const meta = (await respMeta.json()) as Metadatos;
    const sesion = await ort.InferenceSession.create(await respModelo.arrayBuffer(), {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });

    const crearTensor = (datos: string[], forma: number[]) =>
      new ort.Tensor("string", datos, forma) as unknown as Tensor;

    // Referencia de "sin evidencia": salida del grafo ante una cadena vacía.
    const vacio = await sesion.run({
      [sesion.inputNames[0]]: crearTensor([""], [1, 1]) as never,
    });
    const puntuacionesVacias = Float32Array.from(
      vacio[sesion.outputNames[1]].data as Float32Array
    );

    const validacion = await ejecutarValidacion(sesion, crearTensor, meta);

    return new Clasificador(sesion, crearTensor, meta, puntuacionesVacias, validacion);
  }
}

/**
 * Comprueba en el navegador que el grafo reproduce las puntuaciones que
 * scikit-learn produjo en Python para un conjunto de casos de prueba.
 * Si el fichero de validación no está presente, la comprobación se omite.
 */
async function ejecutarValidacion(
  sesion: InferenceSession,
  crearTensor: (datos: string[], forma: number[]) => Tensor,
  meta: Metadatos
): Promise<ResultadoValidacion> {
  const vacio: ResultadoValidacion = {
    ejecutada: false,
    casos: 0,
    coincidencias: 0,
    errorMaximo: 0,
    correcta: false,
  };
  try {
    const r = await fetch(RUTA_VALIDACION);
    if (!r.ok) return vacio;

    const { casos } = (await r.json()) as {
      casos: { texto_limpio: string; clase: number; puntuaciones: number[] }[];
    };
    if (!casos?.length) return vacio;

    const salida = await sesion.run({
      [sesion.inputNames[0]]: crearTensor(
        casos.map((c) => c.texto_limpio),
        [casos.length, 1]
      ) as never,
    });

    const etiquetas = salida[sesion.outputNames[0]].data as BigInt64Array | Int32Array;
    const puntuaciones = salida[sesion.outputNames[1]].data as Float32Array;
    const n = meta.clases.length;

    let coincidencias = 0;
    let errorMaximo = 0;
    for (let i = 0; i < casos.length; i++) {
      if (Number(etiquetas[i]) === casos[i].clase) coincidencias++;
      for (let k = 0; k < n; k++) {
        errorMaximo = Math.max(
          errorMaximo,
          Math.abs(puntuaciones[i * n + k] - casos[i].puntuaciones[k])
        );
      }
    }

    return {
      ejecutada: true,
      casos: casos.length,
      coincidencias,
      errorMaximo,
      correcta: coincidencias === casos.length && errorMaximo < 1e-3,
    };
  } catch {
    return vacio;
  }
}
