"use client";

import type { Clasificador } from "@/lib/clasificador";
import { numero } from "@/lib/formato";

/**
 * Ficha del modelo desplegado.
 *
 * Su propósito no es decorativo. El trabajo sostiene que el artefacto evaluado y
 * el que ejecuta el navegador son el mismo, y que ese artefacto es portable a
 * cualquier entorno de ejecución. Ambas afirmaciones son comprobables solo si el
 * fichero está a la vista y se puede descargar: esta vista lo expone, junto con
 * el resultado de la verificación de equivalencia que la aplicación ejecuta al
 * arrancar.
 */

const FICHEROS = [
  {
    ruta: "/modelo/modelo.onnx",
    nombre: "modelo.onnx",
    descripcion:
      "El grafo completo: tokenización, n-gramas, TF-IDF, normalización y clasificador. " +
      "Es el mismo fichero que evalúa el notebook.",
  },
  {
    ruta: "/modelo/metadatos.json",
    nombre: "metadatos.json",
    descripcion: "Categorías, corpus de origen, semilla y F1 alcanzado.",
  },
  {
    ruta: "/modelo/validacion.json",
    nombre: "validacion.json",
    descripcion:
      "Casos de prueba con las puntuaciones que produjo scikit-learn en Python. " +
      "Son los que esta aplicación reproduce al cargarse.",
  },
];

function IconoDescarga() {
  return (
    <svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M10 3v10m0 0 4-4m-4 4-4-4" stroke="currentColor" strokeWidth="1.7"
        strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3.5 15.5v1a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-1" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function PanelModelo({ clasificador }: { clasificador: Clasificador }) {
  const { meta, validacion } = clasificador;

  return (
    <>
      <div className="rejilla-2">
        <div className="tarjeta">
          <div className="titulo-panel">Modelo en ejecución</div>
          <p className="subtitulo-panel">
            Seleccionado como ganador del estudio comparativo de la memoria.
          </p>
          <dl className="ficha">
            <dt>Arquitectura</dt>
            <dd>{meta.nombre}</dd>
            <dt>F1-macro (prueba)</dt>
            <dd>{meta.f1_macro}</dd>
            <dt>Corpus de entrenamiento</dt>
            <dd className="mono">{meta.corpus}</dd>
            <dt>Semilla aleatoria</dt>
            <dd>{meta.semilla}</dd>
            <dt>Términos del vocabulario</dt>
            <dd>{numero(meta.n_terminos)}</dd>
            <dt>Pesos del clasificador</dt>
            <dd>{numero(meta.n_pesos)}</dd>
            <dt>Formato</dt>
            <dd>ONNX · opset {meta.opset}</dd>
            <dt>Entorno de ejecución</dt>
            <dd>ONNX Runtime Web (WebAssembly), en este navegador</dd>
          </dl>
        </div>

        <div className="tarjeta">
          <div className="titulo-panel">Verificación de equivalencia</div>
          <p className="subtitulo-panel">
            Se ejecuta automáticamente al cargar la página, antes de clasificar nada.
          </p>

          {validacion.ejecutada ? (
            <div className={validacion.correcta ? "verificacion-ok" : "verificacion-ko"}>
              {validacion.correcta ? (
                <>
                  <strong>Equivalencia confirmada.</strong> Este navegador ha reproducido las
                  puntuaciones que scikit-learn produjo en Python en{" "}
                  {validacion.coincidencias} de {validacion.casos} casos de prueba, con un
                  error numérico máximo de {validacion.errorMaximo.toExponential(1)}.
                </>
              ) : (
                <>
                  <strong>Equivalencia no confirmada.</strong> Coinciden{" "}
                  {validacion.coincidencias} de {validacion.casos} casos, con un error máximo
                  de {validacion.errorMaximo.toExponential(1)}. Las predicciones de esta
                  sesión podrían no corresponderse con las del modelo evaluado.
                </>
              )}
            </div>
          ) : (
            <p className="vacio">
              No se ha encontrado el fichero de validación, de modo que la comprobación no se
              ha ejecutado.
            </p>
          )}

          <p className="nota-metodo">
            Exportar un modelo a otro formato puede alterar su comportamiento sin ningún
            síntoma visible: la aplicación seguiría respondiendo con normalidad mientras las
            métricas del documento dejarían de describir lo que el usuario ve. Por eso la
            comprobación no se hizo una vez durante el desarrollo, sino que se repite en cada
            carga.
          </p>
        </div>
      </div>

      <div className="tarjeta" style={{ marginTop: 18 }}>
        <div className="titulo-panel">Descargar el modelo</div>
        <p className="subtitulo-panel">
          ONNX es un formato de intercambio abierto. El mismo fichero se ejecuta en un
          servicio Python, en Node, en la JVM o en .NET, de modo que cualquiera puede
          reproducir estas predicciones fuera de esta aplicación.
        </p>

        <div style={{ display: "grid", gap: 10 }}>
          {FICHEROS.map((f) => (
            <div
              key={f.ruta}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 14,
                border: "1px solid var(--borde)",
                borderRadius: "var(--radio-s)",
                padding: "11px 14px",
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="mono" style={{ fontWeight: 600 }}>{f.nombre}</div>
                <div style={{ fontSize: 12.5, color: "var(--tinta-secundaria)" }}>
                  {f.descripcion}
                </div>
              </div>
              <a className="boton" href={f.ruta} download>
                <IconoDescarga />
                Descargar
              </a>
            </div>
          ))}
        </div>

        <p className="nota-metodo">
          Para ejecutarlo en Python basta con{" "}
          <code className="mono">onnxruntime</code>: la entrada es un tensor de cadenas con la
          descripción ya normalizada y la salida, la categoría y las puntuaciones por clase.
          El notebook de la memoria incluye el código exacto.
        </p>
      </div>

      <div className="tarjeta" style={{ marginTop: 18 }}>
        <div className="titulo-panel">Categorías que reconoce</div>
        <p className="subtitulo-panel">
          Taxonomía del corpus de entrenamiento. Una descripción que no encaje en ninguna se
          asignará igualmente a la más próxima.
        </p>
        <div className="lista-clases">
          {meta.clases.map((c) => (
            <span className="distintivo" key={c}>{c}</span>
          ))}
        </div>
      </div>
    </>
  );
}
