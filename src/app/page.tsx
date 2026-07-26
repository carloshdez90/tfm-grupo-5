"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clasificador } from "@/lib/clasificador";
import { leerCsv, exportarCsv, type TransaccionCruda } from "@/lib/csv";
import { detectarAnomalias } from "@/lib/anomalias";
import { FILTROS_VACIOS, type Filtros, type Transaccion } from "@/lib/tipos";
import { euros, fechaLarga, numero } from "@/lib/formato";
import { GraficoCategorias, GraficoTemporal } from "@/components/Graficos";
import { ConsolaAlertas, Kpi, TablaTransacciones } from "@/components/Paneles";
import { PanelModelo } from "@/components/PanelModelo";

interface Medicion {
  n: number;
  ms: number;
}

type Vista = "resumen" | "transacciones" | "alertas" | "modelo";

const VISTAS: { id: Vista; etiqueta: string }[] = [
  { id: "resumen", etiqueta: "Resumen" },
  { id: "transacciones", etiqueta: "Transacciones" },
  { id: "alertas", etiqueta: "Alertas" },
  { id: "modelo", etiqueta: "Modelo" },
];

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
  const [vista, setVista] = useState<Vista>("resumen");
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
      setVista("resumen");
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

  const filtrosActivos =
    filtros.categoria !== null || filtros.desde !== null || filtros.hasta !== null ||
    filtros.soloAnomalias || filtros.busqueda.trim() !== "";

  // --- Fragmentos reutilizables --------------------------------------------

  const zonaCarga = (compacta: boolean) => (
    <div
      className={`zona-carga${compacta ? " compacta" : ""}${arrastrando ? " activa" : ""}`}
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
      <h2>{compacta ? "Cargar otro extracto" : "Cargue su extracto bancario"}</h2>
      <p>
        Un archivo CSV con columnas de fecha, descripción e importe. Se reconocen los
        nombres de columna habituales en español y en inglés, y el separador se detecta
        automáticamente. Arrastre el archivo aquí o utilice el botón.
      </p>
      <div className="acciones-carga">
        <button className="boton primario" onClick={() => inputRef.current?.click()}
          disabled={!clasificador}>
          Seleccionar archivo CSV
        </button>
        <button className="boton" onClick={cargarDemo} disabled={!clasificador}>
          Usar extracto de demostración
        </button>
      </div>
      {!clasificador && !errorModelo && (
        <p style={{ marginTop: 16, marginBottom: 0 }}>Cargando el modelo…</p>
      )}
    </div>
  );

  const barraFiltros = (
    <div className="barra-filtros">
      <label>
        Categoría
        <select value={filtros.categoria ?? ""}
          onChange={(e) => setFiltros((f) => ({ ...f, categoria: e.target.value || null }))}>
          <option value="">Todas</option>
          {(clasificador?.clases ?? []).map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        Desde
        <input type="date" value={filtros.desde ?? ""}
          onChange={(e) => setFiltros((f) => ({ ...f, desde: e.target.value || null }))} />
      </label>
      <label>
        Hasta
        <input type="date" value={filtros.hasta ?? ""}
          onChange={(e) => setFiltros((f) => ({ ...f, hasta: e.target.value || null }))} />
      </label>
      <label>
        Buscar
        <input type="search" placeholder="texto de la descripción" value={filtros.busqueda}
          onChange={(e) => setFiltros((f) => ({ ...f, busqueda: e.target.value }))} />
      </label>
      <label>
        <input type="checkbox" checked={filtros.soloAnomalias}
          onChange={(e) => setFiltros((f) => ({ ...f, soloAnomalias: e.target.checked }))} />
        Solo atípicas
      </label>
      {filtrosActivos && (
        <button className="boton-tenue" onClick={() => setFiltros(FILTROS_VACIOS)}>
          Restablecer filtros
        </button>
      )}
    </div>
  );

  // --- Interfaz -------------------------------------------------------------

  return (
    <>
      <header className="barra-superior">
        <div className="contenido">
          <div className="marca-app">
            <span className="titulo">Asistente de clasificación de transacciones</span>
            <span className="sub">TFM Grupo #5 · OBS Business School / UNIE</span>
          </div>
          <div className="acciones-barra">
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
              <span className="distintivo aviso">Modelo de arranque</span>
            )}
            {transacciones && (
              <>
                <button className="boton" onClick={() => inputRef.current?.click()}>
                  Cargar otro
                </button>
                <button className="boton primario" onClick={descargar}>
                  Descargar CSV
                </button>
              </>
            )}
          </div>
        </div>

        {transacciones && (
          <nav className="pestanas" role="tablist" aria-label="Secciones">
            {VISTAS.map((v) => (
              <button
                key={v.id}
                role="tab"
                className="pestana"
                aria-selected={vista === v.id}
                onClick={() => setVista(v.id)}
              >
                {v.etiqueta}
                {v.id === "alertas" && anomalias.length > 0 && (
                  <span className="cuenta">{anomalias.length}</span>
                )}
                {v.id === "transacciones" && (
                  <span className="cuenta">{numero(filtradas.length)}</span>
                )}
              </button>
            ))}
          </nav>
        )}
      </header>

      <main className="lienzo">
        {errorModelo && (
          <div className="error">
            <strong>No se ha podido cargar el modelo.</strong> {errorModelo}
          </div>
        )}

        <input ref={inputRef} type="file" accept=".csv,text/csv" className="oculto-visualmente"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) manejarArchivo(f);
            e.target.value = "";
          }} />

        {/* ---------------------------- Sin datos ---------------------------- */}
        {!transacciones && (
          <div className="pantalla-inicial">
            <h1>Clasifique su extracto bancario</h1>
            <p>
              Prototipo demostrativo del modelo ganador del estudio comparativo de técnicas
              de NLP del Trabajo Final de Máster.
            </p>
            {zonaCarga(false)}
            {error && (
              <div className="error" style={{ textAlign: "left" }}>
                <strong>No se ha podido procesar el archivo.</strong> {error}
              </div>
            )}
            <div className="tira-propiedades">
              <div className="propiedad">
                <div className="t">Sin servidor de inferencia</div>
                <div className="d">
                  El modelo se descarga con la página y clasifica en su dispositivo. Ningún
                  dato bancario se transmite.
                </div>
              </div>
              <div className="propiedad">
                <div className="t">Equivalencia verificada</div>
                <div className="d">
                  Al arrancar comprueba que reproduce las puntuaciones del modelo evaluado en
                  Python. El resultado está en la pestaña Modelo.
                </div>
              </div>
              <div className="propiedad">
                <div className="t">Artefacto abierto</div>
                <div className="d">
                  El fichero ONNX puede descargarse y ejecutarse en cualquier otro entorno,
                  sin reentrenar ni reconvertir.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ---------------------------- Con datos ---------------------------- */}
        {transacciones && (
          <>
            {error && (
              <div className="error">
                <strong>No se ha podido procesar el archivo.</strong> {error}
              </div>
            )}
            {avisos.map((a, i) => (
              <p key={i} className="nota-metodo">{a}</p>
            ))}

            <div className="fila-kpi" style={{ marginTop: 4 }}>
              <Kpi etiqueta="Gasto del periodo" valor={euros(totalGasto)}
                apoyo={rango ? `${fechaLarga(rango.desde)} – ${fechaLarga(rango.hasta)}` : undefined} />
              <Kpi etiqueta="Transacciones" valor={numero(filtradas.length)}
                apoyo={medicion
                  ? `Clasificadas en ${medicion.ms.toFixed(0)} ms · ${numero(Math.round(medicion.n / (medicion.ms / 1000)))} tx/s`
                  : undefined} />
              <Kpi etiqueta="Mayor categoría" valor={mayorCategoria ? mayorCategoria.categoria : "—"}
                apoyo={mayorCategoria
                  ? `${euros(mayorCategoria.total)} · ${((mayorCategoria.total / totalGasto) * 100).toFixed(0)} % del gasto`
                  : undefined} />
              <Kpi etiqueta="Transacciones atípicas" valor={numero(anomalias.length)}
                apoyo={totalIngreso > 0 ? `Ingresos del periodo: ${euros(totalIngreso)}` : "Sobre gastos"} />
            </div>

            {vista === "resumen" && (
              <>
                <div className="rejilla-2" style={{ marginTop: 20 }}>
                  <div className="tarjeta">
                    <div className="titulo-panel">Distribución del gasto por categoría</div>
                    <p className="subtitulo-panel">
                      Pulse una barra para ver sus transacciones.
                    </p>
                    <GraficoCategorias datos={porCategoria} categoriaResaltada={filtros.categoria}
                      onSeleccionar={(c) => {
                        setFiltros((f) => ({ ...f, categoria: c }));
                        if (c) setVista("transacciones");
                      }} />
                  </div>
                  <div className="tarjeta">
                    <div className="titulo-panel">Evolución semanal del gasto</div>
                    <p className="subtitulo-panel">
                      Suma de los gastos de cada semana del periodo cargado.
                    </p>
                    <GraficoTemporal datos={serieTemporal} />
                  </div>
                </div>

                <div className="seccion" style={{ marginTop: 20 }}>
                  <div className="cabecera-seccion">
                    <h2>Alertas recientes</h2>
                    {anomalias.length > 3 && (
                      <button className="boton-tenue" onClick={() => setVista("alertas")}>
                        Ver las {anomalias.length} alertas
                      </button>
                    )}
                  </div>
                  <div className="tarjeta">
                    <ConsolaAlertas anomalias={anomalias.slice(0, 3)} onDescartar={descartarAlerta} />
                  </div>
                </div>
              </>
            )}

            {vista === "transacciones" && (
              <div className="seccion" style={{ marginTop: 12 }}>
                <div className="cabecera-seccion">
                  <h2>Transacciones clasificadas</h2>
                  <span className="apoyo">
                    La categoría puede corregirse manualmente; la corrección afecta solo a esta
                    sesión y no modifica el modelo.
                  </span>
                </div>
                {barraFiltros}
                <TablaTransacciones transacciones={filtradas} clases={clasificador?.clases ?? []}
                  onReclasificar={reclasificar} limite={limite}
                  onAmpliarLimite={() => setLimite((l) => l + 100)} />
              </div>
            )}

            {vista === "alertas" && (
              <div className="seccion" style={{ marginTop: 12 }}>
                <div className="cabecera-seccion">
                  <h2>Consola de alertas</h2>
                  <span className="apoyo">
                    Transacciones que se apartan del patrón habitual de su propia categoría.
                  </span>
                </div>
                {barraFiltros}
                <div className="tarjeta">
                  <ConsolaAlertas anomalias={anomalias} onDescartar={descartarAlerta} />
                </div>
              </div>
            )}

            {vista === "modelo" && clasificador && (
              <div className="seccion" style={{ marginTop: 12 }}>
                <div className="cabecera-seccion">
                  <h2>Modelo desplegado</h2>
                  <span className="apoyo">
                    Ficha técnica, verificación de equivalencia y descarga del artefacto.
                  </span>
                </div>
                <PanelModelo clasificador={clasificador} />
              </div>
            )}

            <div className="seccion" style={{ marginTop: 24 }}>{zonaCarga(true)}</div>
          </>
        )}

        <footer className="pie">
          <span>
            Trabajo Final de Máster · Grupo #5 · Máster en Machine Learning e Inteligencia
            Artificial · OBS Business School / UNIE Universidad
          </span>
          <span>
            {clasificador
              ? `${clasificador.meta.nombre} · ONNX opset ${clasificador.meta.opset} · inferencia en el navegador (WebAssembly)`
              : ""}
          </span>
        </footer>
      </main>
    </>
  );

}
