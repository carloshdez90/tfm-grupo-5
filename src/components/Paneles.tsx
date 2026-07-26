"use client";

import type { Transaccion } from "@/lib/tipos";
import { euros, fechaCorta, numero } from "@/lib/formato";
import { UMBRAL_Z } from "@/lib/anomalias";

/* ------------------------------- Indicadores ------------------------------- */

export function Kpi({
  etiqueta,
  valor,
  apoyo,
}: {
  etiqueta: string;
  valor: string;
  apoyo?: string;
}) {
  return (
    <div className="kpi">
      <div className="etiqueta">{etiqueta}</div>
      <div className="valor">{valor}</div>
      {apoyo && <div className="apoyo">{apoyo}</div>}
    </div>
  );
}

/* ----------------------------- Consola de alertas -------------------------- */

function IconoAlerta() {
  return (
    <svg className="icono" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M10 2.8 18 17H2L10 2.8Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M10 8v3.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="10" cy="14.2" r="0.95" fill="currentColor" />
    </svg>
  );
}

export function ConsolaAlertas({
  anomalias,
  onDescartar,
}: {
  anomalias: Transaccion[];
  onDescartar: (id: number) => void;
}) {
  if (anomalias.length === 0) {
    return (
      <div className="vacio">
        No se han detectado transacciones atípicas en el periodo seleccionado.
      </div>
    );
  }

  return (
    <div>
      {anomalias.map((t) => (
        <div className="alerta" key={t.id}>
          <IconoAlerta />
          <div className="cuerpo">
            <div className="titulo">
              {/* El color nunca va solo: icono + etiqueta textual */}
              <span>
                Atípica · {t.categoria}
              </span>
              <span className="numerico">{euros(t.importe)}</span>
            </div>
            <div className="motivo">
              {fechaCorta(t.fecha)} · {t.anomalia.motivo} Habitual en la categoría:{" "}
              {euros(-Math.abs(t.anomalia.referencia))}.
            </div>
            <button className="boton-tenue" onClick={() => onDescartar(t.id)}>
              Descartar esta alerta
            </button>
          </div>
        </div>
      ))}
      <p className="nota-metodo">
        Método: puntuación Z robusta sobre la desviación absoluta mediana (MAD),
        calculada en escala logarítmica dentro de cada categoría, con umbral |Z| &gt;{" "}
        {UMBRAL_Z}. Las alertas son orientativas: señalan importes que se apartan del
        patrón habitual, no errores confirmados.
      </p>
    </div>
  );
}

/* ------------------------- Tabla de transacciones -------------------------- */

export function TablaTransacciones({
  transacciones,
  clases,
  onReclasificar,
  limite,
  onAmpliarLimite,
}: {
  transacciones: Transaccion[];
  clases: string[];
  onReclasificar: (id: number, categoria: string) => void;
  limite: number;
  onAmpliarLimite: () => void;
}) {
  if (transacciones.length === 0) {
    return <div className="vacio">Ninguna transacción coincide con los filtros activos.</div>;
  }

  const visibles = transacciones.slice(0, limite);

  return (
    <>
      <div className="contenedor-tabla">
        <table>
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Descripción</th>
              <th className="numerico">Importe</th>
              <th>Categoría</th>
              <th className="numerico">Margen</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((t) => (
              <tr key={t.id} className={t.anomalia.esAnomala && !t.descartadaComoAnomalia ? "anomala" : ""}>
                <td className="numerico">{fechaCorta(t.fecha)}</td>
                <td>
                  <span className="descripcion-tx" title={t.descripcion}>
                    {t.descripcion}
                  </span>
                </td>
                <td className="numerico">{euros(t.importe)}</td>
                <td>
                  <select
                    value={t.categoria}
                    onChange={(e) => onReclasificar(t.id, e.target.value)}
                    aria-label={`Categoría de la transacción del ${fechaCorta(t.fecha)}`}
                  >
                    {clases.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="numerico" title="Diferencia entre la puntuación de la primera y la segunda categoría. No es una probabilidad.">
                  {t.margen.toFixed(2)}
                </td>
                <td>
                  {t.sinEvidencia ? (
                    <span className="distintivo aviso">Sin términos conocidos</span>
                  ) : t.reclasificada ? (
                    <span className="distintivo">Reclasificada · modelo: {t.categoriaModelo}</span>
                  ) : t.anomalia.esAnomala && !t.descartadaComoAnomalia ? (
                    <span className="distintivo">Atípica</span>
                  ) : (
                    <span style={{ color: "var(--tinta-tenue)", fontSize: 12.5 }}>—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {transacciones.length > visibles.length && (
        <p className="nota-metodo">
          Mostrando {numero(visibles.length)} de {numero(transacciones.length)} transacciones.{" "}
          <button className="boton-tenue" onClick={onAmpliarLimite}>
            Mostrar más
          </button>
        </p>
      )}
    </>
  );
}
