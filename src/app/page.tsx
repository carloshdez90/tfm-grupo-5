"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clasificador } from "@/lib/clasificador";
import { leerCsv, exportarCsv, type TransaccionCruda } from "@/lib/csv";
import { detectarAnomalias } from "@/lib/anomalias";
import { FILTROS_VACIOS, type Filtros, type Transaccion } from "@/lib/tipos";
import { euros, fechaLarga, numero } from "@/lib/formato";
import { GraficoCategorias, GraficoTemporal } from "@/components/Graficos";
import { ConsolaAlertas, Kpi, TablaTransacciones } from "@/components/Paneles";

interface Medicion {
  n: number;
  ms: number;
}

export default function Pagina() {
  const [clasificador, setClasificador] = useState<Clasificador | null>(null);
  const [errorModelo, setErrorModelo] = useState<string | null>(null);
  const [transacciones, setTransacciones] = useState<Transaccion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [medicion, setMedicion] = useState<Medicion | null>(null);
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_VACIOS);
  const [limite, setLimite] = useState(60);
  const [arrastrando, setArrastrando] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // El modelo y el runtime se descargan una sola vez y quedan en memoria del
  // navegador. Al crearse, el clasificador ejecuta la comprobación de
  // equivalencia contra los casos generados desde scikit-learn.
  useEffect(() => {
    let vigente = true;
    Clasificador.crear()
      .then((c) => {
        if (vigente) setClasificador(c);
      })
      .catch((e: Error) => {
        if (vigente) setErrorModelo(e.message);
      });
    return () => {
      vigente = false;
    };
  }, []);

  /** Clasifica un lote de transacciones y calcula las anomalías por categoría. */
  const procesar = useCallback(
    async (crudas: TransaccionCruda[], clf: Clasificador) => {
      const t0 = performance.now();
      // Una sola invocación del grafo ONNX para todo el extracto.
      const predicciones = await clf.clasificarLote(crudas.map((t) => t.descripcion));
      const ms = performance.now() - t0;

      // Las anomalías se evalúan solo sobre gastos: un ingreso alto no es
      // un hallazgo relevante para el usuario de esta herramienta.
      const anomalias = detectarAnomalias(
        crudas.map((t) => Math.abs(t.importe)),
        predicciones.map((p) => p.categoria)
      );

      const resultado: Transaccion[] = crudas.map((t, i) => ({
        id: i,
        fecha: t.fecha,
        descripcion: t.descripcion,
        importe: t.importe,
        categoria: predicciones[i].categoria,
        categoriaModelo: predicciones[i].categoria,
        margen: predicciones[i].margen,
        confianza: predicciones[i].confianza,
        sinEvidencia: predicciones[i].sinEvidencia,
        reclasificada: false,
        anomalia: t.importe < 0 ? anomalias[i] : { ...anomalias[i], esAnomala: false },
        descartadaComoAnomalia: false,
      }));

      setTransacciones(resultado);
      setMedicion({ n: crudas.length, ms });
      setFiltros(FILTROS_VACIOS);
      setLimite(60);
    },
    []
  );

  const manejarTexto = useCallback(
    async (texto: string) => {
      if (!clasificador) return;
      setError(null);
      setAvisos([]);
      try {
        const { transacciones: crudas, avisos: av } = leerCsv(texto);
        setAvisos(av);
        await procesar(crudas, clasificador);
      } catch (e) {
        setError((e as Error).message);
        setTransacciones(null);
      }
    },
    [clasificador, procesar]
  );

  const manejarArchivo = useCallback(
    (archivo: File) => {
      const lector = new FileReader();
      lector.onload = () => manejarTexto(String(lector.result));
      lector.onerror = () => setError("No se ha podido leer el archivo.");
      lector.readAsText(archivo);
    },
    [manejarTexto]
  );

  const cargarDemo = useCallback(async () => {
    try {
      const r = await fetch("/extracto_demo.csv");
      manejarTexto(await r.text());
    } catch {
      setError("No se ha podido cargar el extracto de demostración.");
    }
  }, [manejarTexto]);

  const reclasificar = useCallback((id: number, categoria: string) => {
    setTransacciones((prev) =>
      prev
        ? prev.map((t) =>
            t.id === id
              ? { ...t, categoria, reclasificada: categoria !== t.categoriaModelo }
              : t
          )
        : prev
    );
  }, []);

  const descartarAlerta = useCallback((id: number) => {
    setTransacciones((prev) =>
      prev ? prev.map((t) => (t.id === id ? { ...t, descartadaComoAnomalia: true } : t)) : prev
    );
  }, []);

  // --- Derivados -----------------------------------------------------------

  const filtradas = useMemo(() => {
    if (!transacciones) return [];
    const b = filtros.busqueda.trim().toLowerCase();
    return transacciones.filter((t) => {
      if (filtros.categoria && t.categoria !== filtros.categoria) return false;
      if (filtros.desde && t.fecha < filtros.desde) return false;
      if (filtros.hasta && t.fecha > filtros.hasta) return false;
      if (filtros.soloAnomalias && !(t.anomalia.esAnomala && !t.descartadaComoAnomalia)) return false;
      if (b && !t.descripcion.toLowerCase().includes(b)) return false;
      return true;
    });
  }, [transacciones, filtros]);

  const gastos = useMemo(() => filtradas.filter((t) => t.importe < 0), [filtradas]);

  const porCategoria = useMemo(() => {
    const m = new Map<string, { total: number; n: number }>();
    for (const t of gastos) {
      const a = m.get(t.categoria) ?? { total: 0, n: 0 };
      a.total += Math.abs(t.importe);
      a.n += 1;
      m.set(t.categoria, a);
    }
    return [...m.entries()]
      .map(([categoria, v]) => ({ categoria, ...v }))
      .sort((a, b) => b.total - a.total);
  }, [gastos]);

  const serieTemporal = useMemo(() => {
    // Agregación semanal: con 3 meses de datos, el gasto diario es demasiado
    // ruidoso para leer una tendencia.
    const m = new Map<string, number>();
    for (const t of gastos) {
      const d = new Date(t.fecha + "T00:00:00");
      const dia = (d.getDay() + 6) % 7; // lunes = 0
      d.setDate(d.getDate() - dia);
      const clave = d.toISOString().slice(0, 10);
      m.set(clave, (m.get(clave) ?? 0) + Math.abs(t.importe));
    }
    return [...m.entries()]
      .map(([fecha, total]) => ({ fecha, total }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
  }, [gastos]);

  const anomalias = useMemo(
    () =>
      filtradas
        .filter((t) => t.anomalia.esAnomala && !t.descartadaComoAnomalia)
        .sort((a, b) => b.anomalia.puntuacion - a.anomalia.puntuacion),
    [filtradas]
  );

  const totalGasto = gastos.reduce((s, t) => s + Math.abs(t.importe), 0);
  const totalIngreso = filtradas.filter((t) => t.importe > 0).reduce((s, t) => s + t.importe, 0);
  const mayorCategoria = porCategoria[0];

  const rango = useMemo(() => {
    if (filtradas.length === 0) return null;
    const fechas = filtradas.map((t) => t.fecha).sort();
    return { desde: fechas[0], hasta: fechas[fechas.length - 1] };
  }, [filtradas]);

  const descargar = useCallback(() => {
    if (!transacciones) return;
    const csv = exportarCsv(
      transacciones.map((t) => ({
        fecha: t.fecha,
        descripcion: t.descripcion,
        importe: t.importe,
        categoria: t.categoria,
        categoria_modelo: t.categoriaModelo,
        reclasificada: t.reclasificada ? "si" : "no",
        margen: t.margen.toFixed(4),
        atipica: t.anomalia.esAnomala && !t.descartadaComoAnomalia ? "si" : "no",
      }))
    );
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "transacciones_clasificadas.csv";
    a.click();
    URL.revokeObjectURL(url);
  }, [transacciones]);

  // --- Interfaz ------------------------------------------------------------

  return (
    <main className="envoltorio">
      <header className="cabecera">
        <div>
          <div className="marca">TFM Grupo #5 · OBS Business School / UNIE</div>
          <h1>Asistente de clasificación de transacciones bancarias</h1>
          <p>
            Prototipo demostrativo del modelo ganador del estudio comparativo de técnicas
            de NLP. La clasificación se ejecuta íntegramente en este navegador.
          </p>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-end" }}>
          <span className="distintivo privacidad">
            <svg width="13" height="13" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M10 2.5 16 5v5c0 3.6-2.4 6.6-6 7.5-3.6-.9-6-3.9-6-7.5V5l6-2.5Z"
                stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
              <path d="m7.2 10 2 2 3.6-3.8" stroke="currentColor" strokeWidth="1.6"
                strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Sus datos no salen del navegador
          </span>
          {clasificador?.meta.demo && (
            <span className="distintivo aviso">
              Modelo de arranque · sustituir por el del notebook
            </span>
          )}
          {clasificador && !clasificador.meta.demo && (
            <span className="distintivo">
              {clasificador.meta.nombre} · F1 {clasificador.meta.f1_macro}
            </span>
          )}
          {clasificador?.validacion.ejecutada && (
            <span
              className={`distintivo${clasificador.validacion.correcta ? "" : " aviso"}`}
              title={
                `El navegador ha reproducido las puntuaciones de scikit-learn en ` +
                `${clasificador.validacion.coincidencias} de ${clasificador.validacion.casos} casos ` +
                `(error numérico máximo ${clasificador.validacion.errorMaximo.toExponential(1)}).`
              }
            >
              {clasificador.validacion.correcta
                ? `Equivalencia con scikit-learn verificada (${clasificador.validacion.casos} casos)`
                : "Equivalencia con scikit-learn NO verificada"}
            </span>
          )}
        </div>
      </header>

      {errorModelo && (
        <div className="error">
          <strong>No se ha podido cargar el modelo.</strong> {errorModelo}
        </div>
      )}

      {/* ------------------------------ Carga ------------------------------ */}
      <div
        className={`zona-carga${arrastrando ? " activa" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setArrastrando(true);
        }}
        onDragLeave={() => setArrastrando(false)}
        onDrop={(e) => {
          e.preventDefault();
          setArrastrando(false);
          const f = e.dataTransfer.files?.[0];
          if (f) manejarArchivo(f);
        }}
      >
        <h2>{transacciones ? "Cargar otro extracto" : "Cargue su extracto bancario"}</h2>
        <p>
          Un archivo CSV con columnas de fecha, descripción e importe. Se reconocen los
          nombres de columna habituales en español y en inglés, y el separador se detecta
          automáticamente. Arrastre el archivo aquí o utilice el botón.
        </p>
        <div className="acciones-carga">
          <button
            className="boton primario"
            onClick={() => inputRef.current?.click()}
            disabled={!clasificador}
          >
            Seleccionar archivo CSV
          </button>
          <button className="boton" onClick={cargarDemo} disabled={!clasificador}>
            Usar extracto de demostración
          </button>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          className="oculto-visualmente"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) manejarArchivo(f);
            e.target.value = "";
          }}
        />
        {!clasificador && !errorModelo && (
          <p style={{ marginTop: 16, marginBottom: 0 }}>Cargando el modelo…</p>
        )}
      </div>

      {error && (
        <div className="error">
          <strong>No se ha podido procesar el archivo.</strong> {error}
        </div>
      )}
      {avisos.map((a, i) => (
        <p key={i} className="nota-metodo">
          {a}
        </p>
      ))}

      {/* ---------------------------- Resultados --------------------------- */}
      {transacciones && (
        <>
          <div className="fila-kpi">
            <Kpi
              etiqueta="Gasto del periodo"
              valor={euros(totalGasto)}
              apoyo={rango ? `${fechaLarga(rango.desde)} – ${fechaLarga(rango.hasta)}` : undefined}
            />
            <Kpi
              etiqueta="Transacciones"
              valor={numero(filtradas.length)}
              apoyo={
                medicion
                  ? `Clasificadas en ${medicion.ms.toFixed(0)} ms · ${numero(
                      Math.round(medicion.n / (medicion.ms / 1000))
                    )} tx/s`
                  : undefined
              }
            />
            <Kpi
              etiqueta="Mayor categoría"
              valor={mayorCategoria ? mayorCategoria.categoria : "—"}
              apoyo={
                mayorCategoria
                  ? `${euros(mayorCategoria.total)} · ${((mayorCategoria.total / totalGasto) * 100).toFixed(0)} % del gasto`
                  : undefined
              }
            />
            <Kpi
              etiqueta="Transacciones atípicas"
              valor={numero(anomalias.length)}
              apoyo={totalIngreso > 0 ? `Ingresos del periodo: ${euros(totalIngreso)}` : "Sobre gastos"}
            />
          </div>

          <div className="barra-filtros">
            <label>
              Categoría
              <select
                value={filtros.categoria ?? ""}
                onChange={(e) =>
                  setFiltros((f) => ({ ...f, categoria: e.target.value || null }))
                }
              >
                <option value="">Todas</option>
                {(clasificador?.clases ?? []).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Desde
              <input
                type="date"
                value={filtros.desde ?? ""}
                onChange={(e) => setFiltros((f) => ({ ...f, desde: e.target.value || null }))}
              />
            </label>
            <label>
              Hasta
              <input
                type="date"
                value={filtros.hasta ?? ""}
                onChange={(e) => setFiltros((f) => ({ ...f, hasta: e.target.value || null }))}
              />
            </label>
            <label>
              Buscar
              <input
                type="search"
                placeholder="texto de la descripción"
                value={filtros.busqueda}
                onChange={(e) => setFiltros((f) => ({ ...f, busqueda: e.target.value }))}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={filtros.soloAnomalias}
                onChange={(e) => setFiltros((f) => ({ ...f, soloAnomalias: e.target.checked }))}
              />
              Solo atípicas
            </label>
            <button className="boton-tenue" onClick={() => setFiltros(FILTROS_VACIOS)}>
              Restablecer
            </button>
            <div style={{ marginLeft: "auto" }}>
              <button className="boton" onClick={descargar}>
                Descargar CSV clasificado
              </button>
            </div>
          </div>

          <div className="rejilla-paneles">
            <div className="tarjeta">
              <div className="titulo-panel">Distribución del gasto por categoría</div>
              <p className="subtitulo-panel">
                Pulse una barra para filtrar el resto del panel por esa categoría.
              </p>
              <GraficoCategorias
                datos={porCategoria}
                categoriaResaltada={filtros.categoria}
                onSeleccionar={(c) => setFiltros((f) => ({ ...f, categoria: c }))}
              />
            </div>

            <div className="tarjeta">
              <div className="titulo-panel">Consola de alertas</div>
              <p className="subtitulo-panel">
                Transacciones que se apartan del patrón habitual de su categoría.
              </p>
              <ConsolaAlertas anomalias={anomalias} onDescartar={descartarAlerta} />
            </div>
          </div>

          <div className="tarjeta" style={{ marginTop: 18 }}>
            <div className="titulo-panel">Evolución semanal del gasto</div>
            <p className="subtitulo-panel">
              Suma de los gastos de cada semana del periodo cargado.
            </p>
            <GraficoTemporal datos={serieTemporal} />
          </div>

          <div style={{ marginTop: 26 }}>
            <div className="titulo-panel">Transacciones clasificadas</div>
            <p className="subtitulo-panel">
              La categoría puede corregirse manualmente. La corrección afecta solo a esta
              sesión y no modifica el modelo.
            </p>
            <TablaTransacciones
              transacciones={filtradas}
              clases={clasificador?.clases ?? []}
              onReclasificar={reclasificar}
              limite={limite}
              onAmpliarLimite={() => setLimite((l) => l + 100)}
            />
          </div>
        </>
      )}

      <footer className="pie">
        <span>
          Trabajo Final de Máster · Grupo #5 · Máster en Machine Learning e Inteligencia
          Artificial · OBS Business School / UNIE Universidad
        </span>
        <span>
          {clasificador
            ? `${clasificador.meta.nombre} · ONNX opset ${clasificador.meta.opset} · ${numero(clasificador.meta.n_terminos)} términos · inferencia en el navegador (WebAssembly)`
            : ""}
        </span>
      </footer>
    </main>
  );
}
