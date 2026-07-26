/**
 * Detección de transacciones atípicas.
 *
 * Método: puntuación Z robusta basada en la desviación absoluta mediana (MAD),
 * calculada sobre el logaritmo del importe e independientemente dentro de cada
 * categoría de gasto.
 *
 * ---------------------------------------------------------------------------
 * Justificación de las tres decisiones del método
 * ---------------------------------------------------------------------------
 *
 * 1. Por qué MAD y no media y desviación típica.
 *    El criterio ingenuo es inadecuado porque la media y la desviación típica
 *    son ellas mismas sensibles a los valores extremos: unas pocas
 *    transacciones atípicas inflan la desviación y acaban enmascarándose a sí
 *    mismas. La mediana y la MAD tienen un punto de ruptura del 50 %, de modo
 *    que hasta la mitad de las observaciones pueden ser atípicas sin desplazar
 *    al estimador. La constante 0,6745 —el cuantil 0,75 de la normal estándar—
 *    escala la MAD para hacerla comparable con una desviación típica bajo
 *    normalidad, y el umbral |M| > 3,5 es el recomendado por Iglewicz y Hoaglin
 *    (1993).
 *
 * 2. Por qué sobre el logaritmo del importe.
 *    Los importes de gasto no se distribuyen de forma simétrica: son positivos
 *    y con cola derecha larga, razonablemente aproximables por una lognormal.
 *    Aplicado directamente sobre el importe, el criterio marca como atípica
 *    buena parte de la cola derecha legítima —un 7 % de las transacciones en
 *    nuestras pruebas—, lo que genera una consola de alertas inservible.
 *    Trabajar en escala logarítmica convierte la dispersión multiplicativa en
 *    aditiva y aproxima la simetría que el criterio presupone. El efecto
 *    práctico es que la pregunta deja de ser «¿cuántos euros por encima de la
 *    mediana?» y pasa a ser «¿cuántas VECES el gasto habitual?», que es la
 *    forma natural de razonar sobre gasto doméstico.
 *
 * 3. Por qué por categoría y con un mínimo de observaciones.
 *    Un cargo de 900 € es normal en vivienda y extraordinario en alimentación;
 *    el patrón solo tiene sentido dentro de la categoría. Y si la categoría
 *    tiene menos de MIN_OBS transacciones no se evalúa: sobre tres datos no hay
 *    patrón que establecer, solo falsos positivos.
 *
 * Degradación controlada: si la MAD de una categoría es cero —caso frecuente en
 * suscripciones, donde muchas transacciones comparten importe— se recurre al
 * criterio del rango intercuartílico (Tukey), que no depende de una escala nula.
 *
 * Referencia: Iglewicz, B. y Hoaglin, D. C. (1993). *How to Detect and Handle
 * Outliers*. ASQC Quality Press (The ASQC Basic References in Quality Control,
 * vol. 16).
 */

export const CONSTANTE_MAD = 0.6745;
export const UMBRAL_Z = 3.5;
export const MIN_OBS = 8;
export const FACTOR_IQR = 1.5;

export type MetodoAnomalia = "mad-log" | "iqr-log" | "sin-datos";

export interface ResultadoAnomalia {
  esAnomala: boolean;
  /** |Z robusto| en escala logarítmica, o distancia en unidades de IQR. */
  puntuacion: number;
  metodo: MetodoAnomalia;
  /** Importe típico de la categoría, en unidades originales. */
  referencia: number;
  /** Cuántas veces el importe habitual representa esta transacción. */
  multiplo: number;
  motivo: string;
}

function mediana(valores: number[]): number {
  if (valores.length === 0) return 0;
  const v = [...valores].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

function cuantil(ordenados: number[], q: number): number {
  if (ordenados.length === 0) return 0;
  const pos = (ordenados.length - 1) * q;
  const base = Math.floor(pos);
  const resto = pos - base;
  const siguiente = ordenados[base + 1] ?? ordenados[base];
  return ordenados[base] + resto * (siguiente - ordenados[base]);
}

/** Desplazamiento que evita log(0) sin distorsionar los importes reales. */
const EPS = 0.01;
const alLog = (v: number) => Math.log(Math.max(v, 0) + EPS);

interface EstadisticaCategoria {
  medianaLog: number;
  madLog: number;
  q1: number;
  q3: number;
  n: number;
}

/**
 * Evalúa cada importe contra el patrón de su propia categoría.
 * @param importes valor absoluto del importe de cada transacción
 * @param categorias categoría asignada a cada transacción (misma longitud)
 */
export function detectarAnomalias(
  importes: number[],
  categorias: string[]
): ResultadoAnomalia[] {
  const porCategoria = new Map<string, number[]>();
  for (let i = 0; i < importes.length; i++) {
    const lista = porCategoria.get(categorias[i]);
    if (lista) lista.push(importes[i]);
    else porCategoria.set(categorias[i], [importes[i]]);
  }

  const stats = new Map<string, EstadisticaCategoria>();
  porCategoria.forEach((valores, categoria) => {
    const logs = valores.map(alLog);
    const medLog = mediana(logs);
    const madLog = mediana(logs.map((v) => Math.abs(v - medLog)));
    const ordenadosLog = [...logs].sort((a, b) => a - b);
    stats.set(categoria, {
      medianaLog: medLog,
      madLog,
      q1: cuantil(ordenadosLog, 0.25),
      q3: cuantil(ordenadosLog, 0.75),
      n: valores.length,
    });
  });

  return importes.map((importe, i) => {
    const s = stats.get(categorias[i]);
    const referencia = s ? Math.exp(s.medianaLog) - EPS : 0;
    const multiplo = referencia > 0 ? importe / referencia : 0;

    if (!s || s.n < MIN_OBS) {
      return {
        esAnomala: false,
        puntuacion: 0,
        metodo: "sin-datos",
        referencia,
        multiplo,
        motivo: `La categoría tiene ${s?.n ?? 0} transacciones; se requieren ${MIN_OBS} para establecer un patrón.`,
      };
    }

    const desviacion = alLog(importe) - s.medianaLog;

    if (s.madLog > 0) {
      const z = Math.abs((CONSTANTE_MAD * desviacion) / s.madLog);
      const esAnomala = z > UMBRAL_Z;
      return {
        esAnomala,
        puntuacion: z,
        metodo: "mad-log",
        referencia,
        multiplo,
        motivo: esAnomala
          ? `Importe ${multiplo >= 1 ? `${multiplo.toFixed(1)} veces mayor` : `${(1 / Math.max(multiplo, 1e-9)).toFixed(1)} veces menor`} que el habitual de la categoría.`
          : "Dentro del patrón habitual de la categoría.",
      };
    }

    // MAD nula: todas las transacciones comparten (casi) el mismo importe.
    const iqr = s.q3 - s.q1;
    if (iqr === 0) {
      const fuera = Math.abs(desviacion) > 1e-9;
      return {
        esAnomala: fuera,
        puntuacion: fuera ? Infinity : 0,
        metodo: "iqr-log",
        referencia,
        multiplo,
        motivo: fuera
          ? "Todas las transacciones de la categoría comparten importe salvo esta."
          : "Importe idéntico al del resto de la categoría.",
      };
    }
    const limSup = s.q3 + FACTOR_IQR * iqr;
    const limInf = s.q1 - FACTOR_IQR * iqr;
    const v = alLog(importe);
    const fuera = v > limSup || v < limInf;
    const distancia = fuera ? Math.max(v - limSup, limInf - v) / iqr : 0;
    return {
      esAnomala: fuera,
      puntuacion: distancia,
      metodo: "iqr-log",
      referencia,
      multiplo,
      motivo: fuera
        ? `Fuera del rango habitual de la categoría en ${distancia.toFixed(1)} rangos intercuartílicos.`
        : "Dentro del rango intercuartílico habitual.",
    };
  });
}
