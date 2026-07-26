# Asistente de clasificación de transacciones bancarias

**Desplegado en https://tfm-grupo-5.vercel.app**

Prototipo del Trabajo Final de Máster del **Grupo #5** — Máster en Machine Learning e
Inteligencia Artificial, OBS Business School / UNIE Universidad.

Clasifica automáticamente las transacciones de un extracto bancario en categorías de gasto,
detecta importes atípicos y presenta un cuadro de mando con la distribución y la evolución
del gasto. **Toda la inferencia se ejecuta en el navegador del usuario.**

---

## Qué demuestra este prototipo

El estudio comparativo del TFM concluye que, para la clasificación de transacciones
bancarias, un modelo lineal sobre TF-IDF iguala en precisión a arquitecturas mucho más
costosas. El prototipo no ilustra esa conclusión: **la encarna**. El modelo ganador ocupa
unos cientos de kilobytes, se descarga junto con la página y clasifica un extracto completo
en milisegundos sobre el propio dispositivo, sin servidor de inferencia.

De ahí se siguen tres propiedades que la memoria desarrolla:

| Propiedad | Cómo se consigue |
|---|---|
| **Privacidad desde el diseño** | Ningún dato bancario abandona el dispositivo. La minimización del tratamiento (art. 5.1.c RGPD) y la protección desde el diseño (art. 25 RGPD) son una propiedad de la arquitectura, no una política de retención. |
| **Coste marginal nulo** | El cómputo lo asume el dispositivo del usuario. Solo se paga alojamiento estático. Es la columna A de la simulación de costes de la memoria. |
| **Portabilidad** | El artefacto es un fichero ONNX estándar. El mismo binario se ejecuta en el navegador, en un servicio Python, en Node, en la JVM o en .NET. Migrar a una API dedicada es un cambio de entorno de ejecución, no de modelo. |

---

## Arquitectura

```
CSV del usuario
      │
      ▼
 lectura y normalización         src/lib/csv.ts
 (detección de columnas y separador, formatos de fecha e importe)
      │
      ▼
 normalización del texto         src/lib/clasificador.ts · limpiarTexto()
 (idéntica a limpiar_texto del notebook)
      │
      ▼
 modelo.onnx  ──►  ONNX Runtime Web (WebAssembly)
 (tokenización + n-gramas + TF-IDF + L2 + clasificador lineal, en un solo grafo)
      │
      ▼
 detección de anomalías          src/lib/anomalias.ts
 (Z robusto sobre MAD, en escala logarítmica, por categoría)
      │
      ▼
 cuadro de mando                 src/components/
```

El pipeline completo vive dentro del grafo ONNX. No hay reimplementación del vectorizador
en JavaScript y, por tanto, **no hay riesgo de que el prototipo y el modelo evaluado en la
memoria diverjan**. La única etapa fuera del grafo es la normalización previa del texto,
porque ONNX no dispone de operadores de expresiones regulares.

### Verificación de equivalencia

Al arrancar, la aplicación ejecuta los casos de `public/modelo/validacion.json` —generados
desde scikit-learn en Python— y comprueba que reproduce las mismas puntuaciones. El
resultado se muestra en la cabecera:

> ✅ Equivalencia con scikit-learn verificada (60 casos)

Si la comprobación fallara, el distintivo lo indicaría. Es la respuesta a la pregunta
«¿cómo saben que la aplicación hace lo mismo que su modelo?».

---

## Puesta en marcha

Requiere Node.js 18 o superior.

```bash
npm install
npm run dev          # http://localhost:3000
```

`npm install` descarga `onnxruntime-web`; el script `prebuild`/`predev` copia
automáticamente el binario WebAssembly necesario (13,5 MB) a `public/ort/`. Ese directorio
**no se versiona**: se regenera en cada compilación, de modo que la versión del runtime y la
del paquete no puedan desincronizarse.

Compilación de producción:

```bash
npm run build
npm start
```

---

## Despliegue en Vercel

1. Subir el repositorio a GitHub.
2. En Vercel, *Add New… → Project* e importar el repositorio.
3. Vercel detecta Next.js automáticamente. No hace falta configurar nada: el comando de
   compilación por defecto (`npm run build`) dispara el script `prebuild`, que copia el
   runtime de ONNX.

No hay variables de entorno ni servicios externos. El resultado es un despliegue estático
con inferencia en el cliente, compatible con el plan gratuito.

---

## Actualizar el modelo

El repositorio incluye un **modelo de arranque** entrenado sobre un corpus sintético, para
que la aplicación funcione antes de terminar el entrenamiento. La interfaz lo señala con un
distintivo naranja.

Para instalar el modelo definitivo, ejecutar el notebook
`TFM_Entrega3_Experimentos.ipynb` y copiar los tres ficheros que genera en
`public/modelo/`:

```
resultados_entrega3/modelo.onnx        →  public/modelo/modelo.onnx
resultados_entrega3/metadatos.json     →  public/modelo/metadatos.json
resultados_entrega3/validacion.json    →  public/modelo/validacion.json
```

El distintivo naranja desaparece y la cabecera pasa a mostrar el F1 real del modelo. No hay
que tocar código: la aplicación lee las categorías y los metadatos del propio fichero.

---

## Extractos de prueba

El directorio `public/ejemplos/` contiene siete extractos sintéticos que cubren los formatos
que la aplicación debe absorber. Están servidos como recursos estáticos, de modo que también
se descargan desde el despliegue: `https://tfm-grupo-5.vercel.app/ejemplos/<fichero>`.

| Fichero | Qué prueba |
|---|---|
| `01_extracto_banca_espanola.csv` | Punto y coma, fecha DD/MM/AAAA, coma decimal, símbolo de euro |
| `02_extracto_banca_us.csv` | Coma, fecha MM/DD/AAAA, punto decimal |
| `03_extracto_corto.csv` | 19 movimientos, para una demostración rápida |
| `04_extracto_anual.csv` | 1.854 movimientos, para ver el rendimiento con volumen |
| `05_extracto_contable_tabulador.csv` | Tabulador como separador e importes negativos entre paréntesis |
| `06_extracto_con_errores.csv` | Filas sin importe, fechas ilegibles, descripciones vacías y líneas en blanco |
| `07_falta_columna_importe.csv` | Falta una columna obligatoria: debe fallar indicando cuál |

Los dos últimos existen para comprobar el comportamiento ante entradas defectuosas, que es
donde una aplicación de carga de ficheros se rompe en la práctica. Se regeneran con
`generar_csv_prueba.py`.

## Formato del CSV de entrada

Se necesitan tres columnas: fecha, descripción e importe. Los nombres se reconocen
automáticamente en español y en inglés (`fecha`/`date`, `descripción`/`concepto`/
`description`, `importe`/`amount`, entre otros) y el separador se detecta solo (coma, punto y
coma, tabulador o barra vertical).

```csv
fecha,descripcion,importe
2026-04-25,"POS PURCHASE WHOLE FOODS MKT #4471",-62.30
2026-04-26,"[debit] NETFLIX COM 15.99",-15.99
2026-04-30,"DIRECT DEPOSIT PAYROLL",2100.00
```

Se admiten fechas en formato ISO, europeo (DD/MM/AAAA) y americano (MM/DD/AAAA), e importes
con coma o punto decimal, con símbolo de moneda y con negativos entre paréntesis. Los
importes negativos son gastos; los positivos, ingresos.

El botón **Usar extracto de demostración** carga `public/extracto_demo.csv`, con 240
transacciones y varias anomalías deliberadas.

---

## Detección de anomalías

Puntuación Z robusta basada en la desviación absoluta mediana (MAD), calculada **sobre el
logaritmo del importe** e independientemente **dentro de cada categoría**, con umbral
|Z| > 3,5 (Iglewicz y Hoaglin, 1993).

Las tres decisiones están justificadas en `src/lib/anomalias.ts`. En resumen: la MAD resiste
a los propios valores extremos que se quieren detectar, cosa que la desviación típica no
hace; la escala logarítmica se ajusta a la asimetría de los importes de gasto y convierte la
pregunta en «¿cuántas veces el gasto habitual?»; y la segmentación por categoría es
necesaria porque 900 € es normal en vivienda y extraordinario en alimentación. Una categoría
con menos de 8 transacciones no se evalúa.

---

## Estructura del proyecto

```
src/
  app/
    page.tsx              orquestación del flujo y estado de la aplicación
    layout.tsx            documento raíz
    globals.css           sistema de tokens (color, tipografía, superficies)
  lib/
    clasificador.ts       motor ONNX, normalización de texto y validación
    csv.ts                lectura de extractos y normalización de columnas
    anomalias.ts          detección de importes atípicos
    tipos.ts              modelo de datos de la aplicación
    formato.ts            formateo de moneda y fechas en español
  components/
    Graficos.tsx          gráficos SVG (distribución y evolución)
    Paneles.tsx           indicadores, consola de alertas y tabla
scripts/
  copiar-ort.mjs          copia el runtime WebAssembly a public/ort/
public/
  modelo/                 modelo.onnx, metadatos.json, validacion.json
  extracto_demo.csv       extracto de demostración
```

Los gráficos se implementan en SVG sin librería de visualización. La paleta procede de un
sistema validado para separación de color en deficiencias de visión cromática y contraste
sobre superficie clara y oscura; los dos gráficos codifican una sola serie de magnitud, de
modo que el color no transporta identidad y la lectura no depende de distinguir tonos.
La interfaz se adapta automáticamente al modo oscuro del sistema.

---

## Limitaciones conocidas

- El modelo está entrenado en **inglés**, sobre corpus estadounidenses. Las descripciones de
  la banca española se clasificarán mal. Es una limitación heredada de la disponibilidad de
  corpus, documentada en la memoria.
- El margen que muestra la tabla **no es una probabilidad**: `LinearSVC` no las produce. Es
  la diferencia entre la puntuación de la primera y la segunda categoría, y así se etiqueta.
- Las reclasificaciones manuales afectan solo a la sesión en curso; no reentrenan el modelo
  ni se conservan al recargar la página.
- Es un prototipo demostrativo, no un producto financiero. No se conecta a cuentas reales ni
  persiste dato alguno.
