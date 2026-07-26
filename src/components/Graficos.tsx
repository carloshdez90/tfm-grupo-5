"use client";

import { useState } from "react";
import { euros, eurosCompacto, fechaCorta, fechaLarga } from "@/lib/formato";

/* ---------------------------------------------------------------------------
   Los dos gráficos codifican una única serie de magnitud, de modo que el color
   no transporta identidad: se usa un solo tono de la rampa secuencial y las
   categorías se identifican por su etiqueta directa. No hay leyenda porque no
   hay nada que desambiguar, y no hay segundo eje.
   --------------------------------------------------------------------------- */

interface Emergente {
  x: number;
  y: number;
  titulo: string;
  detalle: string;
}

function CapaEmergente({ e }: { e: Emergente | null }) {
  if (!e) return null;
  return (
    <div
      className="emergente"
      style={{ left: e.x + 14, top: e.y - 8 }}
      role="status"
      aria-live="polite"
    >
      <div className="titulo">{e.titulo}</div>
      <div className="detalle">{e.detalle}</div>
    </div>
  );
}

/* --------------------------- Gasto por categoría --------------------------- */

export function GraficoCategorias({
  datos,
  categoriaResaltada,
  onSeleccionar,
}: {
  datos: { categoria: string; total: number; n: number }[];
  categoriaResaltada: string | null;
  onSeleccionar: (c: string | null) => void;
}) {
  const [emergente, setEmergente] = useState<Emergente | null>(null);

  if (datos.length === 0) {
    return <div className="vacio">No hay gastos que mostrar con los filtros activos.</div>;
  }

  const visibles = datos.slice(0, 12);
  const max = Math.max(...visibles.map((d) => d.total), 1);
  const totalGeneral = datos.reduce((s, d) => s + d.total, 0);

  const altoFila = 27;
  const anchoEtiqueta = 132;
  const anchoValor = 74;
  const ancho = 620;
  const alto = visibles.length * altoFila + 8;
  const anchoBarraMax = ancho - anchoEtiqueta - anchoValor;

  return (
    <>
      <svg
        className="grafico"
        viewBox={`0 0 ${ancho} ${alto}`}
        width="100%"
        height={alto}
        role="img"
        aria-label="Gasto total por categoría"
      >
        {visibles.map((d, i) => {
          const y = i * altoFila;
          const w = Math.max((d.total / max) * anchoBarraMax, 2);
          const atenuada = categoriaResaltada !== null && categoriaResaltada !== d.categoria;
          return (
            <g
              key={d.categoria}
              onMouseMove={(ev) =>
                setEmergente({
                  x: ev.clientX,
                  y: ev.clientY,
                  titulo: d.categoria,
                  detalle: `${euros(d.total)} · ${d.n} ${d.n === 1 ? "transacción" : "transacciones"} · ${((d.total / totalGeneral) * 100).toFixed(1)} % del gasto`,
                })
              }
              onMouseLeave={() => setEmergente(null)}
              onClick={() =>
                onSeleccionar(categoriaResaltada === d.categoria ? null : d.categoria)
              }
              style={{ cursor: "pointer" }}
            >
              <rect x={0} y={y} width={ancho} height={altoFila} fill="transparent" />
              <text x={anchoEtiqueta - 10} y={y + altoFila / 2 + 4} textAnchor="end" className="etiqueta-serie">
                {d.categoria.length > 18 ? d.categoria.slice(0, 17) + "…" : d.categoria}
              </text>
              {/* 2px de separación respecto a la fila contigua; extremo redondeado 4px */}
              <rect
                className={`barra${atenuada ? " atenuada" : ""}`}
                x={anchoEtiqueta}
                y={y + 4}
                width={w}
                height={altoFila - 10}
                rx={4}
              />
              <text
                x={anchoEtiqueta + w + 8}
                y={y + altoFila / 2 + 4}
                className="etiqueta-valor"
              >
                {eurosCompacto(d.total)}
              </text>
            </g>
          );
        })}
      </svg>
      {datos.length > visibles.length && (
        <p className="nota-metodo">
          Se muestran las {visibles.length} categorías de mayor gasto de {datos.length}.
          La tabla inferior contiene todas.
        </p>
      )}
      <CapaEmergente e={emergente} />
    </>
  );
}

/* --------------------------- Evolución temporal ---------------------------- */

export function GraficoTemporal({
  datos,
}: {
  datos: { fecha: string; total: number }[];
}) {
  const [emergente, setEmergente] = useState<Emergente | null>(null);
  const [indice, setIndice] = useState<number | null>(null);

  if (datos.length < 2) {
    return <div className="vacio">Se necesitan al menos dos periodos para dibujar una tendencia.</div>;
  }

  const ancho = 620;
  const alto = 220;
  const margen = { arriba: 14, derecha: 16, abajo: 30, izquierda: 54 };
  const w = ancho - margen.izquierda - margen.derecha;
  const h = alto - margen.arriba - margen.abajo;

  const max = Math.max(...datos.map((d) => d.total), 1);
  const x = (i: number) => margen.izquierda + (i / (datos.length - 1)) * w;
  const y = (v: number) => margen.arriba + h - (v / max) * h;

  const linea = datos.map((d, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(d.total)}`).join(" ");
  const area = `${linea} L${x(datos.length - 1)},${margen.arriba + h} L${x(0)},${margen.arriba + h} Z`;

  const ticksY = [0, 0.5, 1].map((f) => f * max);
  const pasoX = Math.max(1, Math.ceil(datos.length / 6));

  return (
    <>
      <svg
        className="grafico"
        viewBox={`0 0 ${ancho} ${alto}`}
        width="100%"
        height={alto}
        role="img"
        aria-label="Evolución del gasto a lo largo del periodo"
        onMouseLeave={() => {
          setEmergente(null);
          setIndice(null);
        }}
        onMouseMove={(ev) => {
          const caja = (ev.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((ev.clientX - caja.left) / caja.width) * ancho;
          const i = Math.round(((px - margen.izquierda) / w) * (datos.length - 1));
          const j = Math.min(datos.length - 1, Math.max(0, i));
          setIndice(j);
          setEmergente({
            x: ev.clientX,
            y: ev.clientY,
            titulo: fechaLarga(datos[j].fecha),
            detalle: euros(datos[j].total),
          });
        }}
      >
        {ticksY.map((v, i) => (
          <g key={i}>
            <line className="rejilla" x1={margen.izquierda} x2={ancho - margen.derecha} y1={y(v)} y2={y(v)} />
            <text x={margen.izquierda - 8} y={y(v) + 4} textAnchor="end">
              {eurosCompacto(v)}
            </text>
          </g>
        ))}

        <path d={area} fill="var(--serie-1)" opacity={0.1} />
        <path d={linea} fill="none" stroke="var(--serie-1)" strokeWidth={2} strokeLinejoin="round" />

        {indice !== null && (
          <g>
            <line
              className="eje"
              x1={x(indice)}
              x2={x(indice)}
              y1={margen.arriba}
              y2={margen.arriba + h}
              strokeDasharray="3 3"
            />
            {/* anillo de superficie de 2px sobre la marca superpuesta */}
            <circle cx={x(indice)} cy={y(datos[indice].total)} r={6} fill="var(--superficie)" />
            <circle cx={x(indice)} cy={y(datos[indice].total)} r={4.5} fill="var(--serie-1)" />
          </g>
        )}

        <line className="eje" x1={margen.izquierda} x2={ancho - margen.derecha} y1={margen.arriba + h} y2={margen.arriba + h} />
        {(() => {
          // Se muestran marcas cada `pasoX` posiciones más la última. Si la última
          // cae demasiado cerca de la anterior, las etiquetas se solapan: en ese
          // caso se omite la penúltima, no la última, porque el final del periodo
          // es la referencia que el usuario busca.
          const indices = datos.map((_, i) => i).filter((i) => i % pasoX === 0);
          const ultimo = datos.length - 1;
          if (indices[indices.length - 1] !== ultimo) {
            if (ultimo - indices[indices.length - 1] < pasoX * 0.6) indices.pop();
            indices.push(ultimo);
          }
          return indices.map((i) => (
            <text key={datos[i].fecha} x={x(i)} y={alto - 10}
              textAnchor={i === 0 ? "start" : i === ultimo ? "end" : "middle"}>
              {fechaCorta(datos[i].fecha)}
            </text>
          ));
        })()}
      </svg>
      <CapaEmergente e={emergente} />
    </>
  );
}
