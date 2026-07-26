/**
 * Lectura y normalización de extractos bancarios en CSV.
 *
 * El objetivo es que el usuario pueda exportar sus movimientos desde la banca
 * electrónica sin editarlos: se reconocen los nombres de columna habituales en
 * español y en inglés, el separador se detecta automáticamente, y los formatos
 * de fecha e importe más frecuentes (incluido el formato europeo con coma
 * decimal y punto de millares) se interpretan sin configuración.
 */
import Papa from "papaparse";

export interface TransaccionCruda {
  fecha: string; // ISO 8601 (AAAA-MM-DD)
  descripcion: string;
  importe: number; // negativo = gasto, positivo = ingreso
}

export interface ResultadoLectura {
  transacciones: TransaccionCruda[];
  columnas: { fecha: string; descripcion: string; importe: string };
  descartadas: number;
  avisos: string[];
}

const ALIAS_FECHA = ["fecha", "date", "fecha operacion", "fecha operación", "f. operacion",
  "fecha valor", "transaction date", "posted date", "fecha_operacion", "dia"];
const ALIAS_DESCRIPCION = ["descripcion", "descripción", "concepto", "description", "detalle",
  "memo", "narrative", "merchant", "movimiento", "referencia", "transaction", "name"];
const ALIAS_IMPORTE = ["importe", "amount", "cantidad", "monto", "valor", "debit", "cargo",
  "importe eur", "importe (eur)", "transaction amount"];

function normalizar(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function elegirColumna(cabeceras: string[], alias: string[]): string | null {
  const norm = cabeceras.map((c) => ({ original: c, n: normalizar(c) }));
  for (const a of alias) {
    const exacta = norm.find((c) => c.n === normalizar(a));
    if (exacta) return exacta.original;
  }
  for (const a of alias) {
    const parcial = norm.find((c) => c.n.includes(normalizar(a)));
    if (parcial) return parcial.original;
  }
  return null;
}

/** Interpreta los formatos de fecha más habituales y devuelve ISO 8601. */
export function parsearFecha(valor: string): string | null {
  const v = String(valor ?? "").trim();
  if (!v) return null;

  // AAAA-MM-DD o AAAA/MM/DD
  let m = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);

  // DD-MM-AAAA o DD/MM/AAAA (convención europea, la del usuario objetivo)
  m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) {
    const [, a, b, anio] = m;
    // Si el primer campo no puede ser un día, se asume orden americano MM/DD
    if (+a > 12) return iso(+anio, +b, +a);
    if (+b > 12) return iso(+anio, +a, +b);
    return iso(+anio, +b, +a);
  }

  // DD-MM-AA
  m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/);
  if (m) return iso(2000 + +m[3], +m[2], +m[1]);

  const d = new Date(v);
  if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return null;
}

function iso(anio: number, mes: number, dia: number): string | null {
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  return `${anio}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/** Interpreta importes en formato europeo (1.234,56) y anglosajón (1,234.56). */
export function parsearImporte(valor: unknown): number | null {
  if (typeof valor === "number") return isFinite(valor) ? valor : null;
  let v = String(valor ?? "").trim();
  if (!v) return null;

  let negativo = false;
  if (/^\(.*\)$/.test(v)) {
    negativo = true; // (123,45) = negativo en algunos extractos
    v = v.slice(1, -1);
  }
  v = v.replace(/[€$£\s]/g, "");
  if (v.startsWith("-")) {
    negativo = true;
    v = v.slice(1);
  } else if (v.startsWith("+")) {
    v = v.slice(1);
  }

  const ultimaComa = v.lastIndexOf(",");
  const ultimoPunto = v.lastIndexOf(".");
  if (ultimaComa > -1 && ultimoPunto > -1) {
    // El separador decimal es el que aparece más a la derecha
    if (ultimaComa > ultimoPunto) v = v.replace(/\./g, "").replace(",", ".");
    else v = v.replace(/,/g, "");
  } else if (ultimaComa > -1) {
    // Coma sola: decimal si deja 1-2 dígitos a la derecha, si no, de millares
    v = v.length - ultimaComa - 1 <= 2 ? v.replace(",", ".") : v.replace(/,/g, "");
  }

  const n = parseFloat(v);
  if (!isFinite(n)) return null;
  return negativo ? -Math.abs(n) : n;
}

export function leerCsv(texto: string): ResultadoLectura {
  const parseado = Papa.parse<Record<string, string>>(texto, {
    header: true,
    skipEmptyLines: "greedy",
    delimitersToGuess: [",", ";", "\t", "|"],
    transformHeader: (h) => h.trim(),
  });

  const cabeceras = (parseado.meta.fields ?? []).filter(Boolean);
  if (cabeceras.length === 0) {
    throw new Error("El archivo no contiene una fila de cabecera reconocible.");
  }

  const colFecha = elegirColumna(cabeceras, ALIAS_FECHA);
  const colDesc = elegirColumna(cabeceras, ALIAS_DESCRIPCION);
  const colImporte = elegirColumna(cabeceras, ALIAS_IMPORTE);

  const faltan: string[] = [];
  if (!colFecha) faltan.push("fecha");
  if (!colDesc) faltan.push("descripción");
  if (!colImporte) faltan.push("importe");
  if (faltan.length) {
    throw new Error(
      `No se ha encontrado la columna de ${faltan.join(", ")}. ` +
        `Columnas detectadas en el archivo: ${cabeceras.join(", ")}.`
    );
  }

  const avisos: string[] = [];
  const transacciones: TransaccionCruda[] = [];
  let descartadas = 0;

  for (const fila of parseado.data) {
    const descripcion = String(fila[colDesc!] ?? "").trim();
    const fecha = parsearFecha(String(fila[colFecha!] ?? ""));
    const importe = parsearImporte(fila[colImporte!]);

    if (!descripcion || fecha === null || importe === null) {
      descartadas++;
      continue;
    }
    transacciones.push({ fecha, descripcion, importe });
  }

  if (transacciones.length === 0) {
    throw new Error(
      "No se ha podido interpretar ninguna fila. Revise el formato de fecha e importe."
    );
  }
  if (descartadas > 0) {
    avisos.push(
      `${descartadas} ${descartadas === 1 ? "fila descartada" : "filas descartadas"} por fecha, importe o descripción no interpretables.`
    );
  }
  if (transacciones.every((t) => t.importe >= 0)) {
    avisos.push(
      "Todos los importes son positivos: se interpretarán como gastos. Si el archivo distingue cargos y abonos con signo, revise la columna seleccionada."
    );
  }

  transacciones.sort((a, b) => a.fecha.localeCompare(b.fecha));
  return {
    transacciones,
    columnas: { fecha: colFecha!, descripcion: colDesc!, importe: colImporte! },
    descartadas,
    avisos,
  };
}

export function exportarCsv(filas: Record<string, string | number>[]): string {
  return Papa.unparse(filas, { delimiter: "," });
}
