import type { ResultadoAnomalia } from "./anomalias";

export interface Transaccion {
  id: number;
  fecha: string; // ISO 8601
  descripcion: string;
  importe: number; // negativo = gasto, positivo = ingreso
  categoria: string; // categoría vigente (puede haberse reclasificado)
  categoriaModelo: string; // categoría original predicha por el modelo
  margen: number;
  confianza: number;
  sinEvidencia: boolean;
  reclasificada: boolean;
  anomalia: ResultadoAnomalia;
  descartadaComoAnomalia: boolean;
}

export interface Filtros {
  categoria: string | null;
  desde: string | null;
  hasta: string | null;
  soloAnomalias: boolean;
  busqueda: string;
}

export const FILTROS_VACIOS: Filtros = {
  categoria: null,
  desde: null,
  hasta: null,
  soloAnomalias: false,
  busqueda: "",
};
