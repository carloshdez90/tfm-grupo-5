"""Genera extractos bancarios sintéticos para probar la carga del prototipo.

No basta con un fichero bien formado. Los extractos reales llegan en formatos muy
distintos según la entidad, y buena parte del trabajo de la aplicación consiste en
absorber esa variedad sin pedirle al usuario que edite nada. Por eso se generan
seis ficheros que cubren desde el caso limpio hasta el que debe fallar con un
mensaje útil.
"""
import csv, datetime as dt, os, random

random.seed(7)
DESTINO = "/tmp/e3/entrega 3/prototipo/public/ejemplos"
os.makedirs(DESTINO, exist_ok=True)

# Comercios agrupados por la categoría que se espera que el modelo asigne.
# La mediana y la dispersión reproducen el orden de magnitud de cada tipo de gasto.
CATALOGO = [
    # (comercio, mediana €, sigma, peso)
    ("WHOLE FOODS MKT", 62, 0.45, 9), ("TRADER JOES", 48, 0.45, 7),
    ("SAFEWAY STORE", 55, 0.5, 6), ("KROGER", 51, 0.5, 6), ("ALDI", 34, 0.45, 5),
    ("CHIPOTLE", 14, 0.35, 8), ("STARBUCKS STORE", 6, 0.3, 10),
    ("PANERA BREAD", 17, 0.4, 5), ("OLIVE GARDEN", 42, 0.4, 3),
    ("UBER TRIP", 18, 0.55, 9), ("LYFT RIDE", 16, 0.55, 6),
    ("SHELL OIL", 52, 0.35, 7), ("CHEVRON", 49, 0.35, 5),
    ("METRO TRANSIT PASS", 75, 0.15, 3),
    ("NETFLIX COM", 15.99, 0.02, 4), ("SPOTIFY USA", 10.99, 0.02, 4),
    ("ADOBE CREATIVE CLD", 24.99, 0.02, 2), ("MICROSOFT 365", 9.99, 0.02, 2),
    ("AMC THEATRES", 22, 0.3, 3), ("STEAM GAMES", 28, 0.6, 3),
    ("CVS PHARMACY", 24, 0.55, 6), ("WALGREENS", 21, 0.55, 5),
    ("QUEST DIAGNOSTICS", 88, 0.45, 2), ("DENTAL CARE ASSOC", 140, 0.4, 2),
    ("AMAZON MKTPLACE", 39, 0.75, 11), ("TARGET", 58, 0.6, 7),
    ("BEST BUY", 130, 0.7, 3), ("HOME DEPOT", 76, 0.7, 4), ("IKEA", 95, 0.65, 2),
    ("DELTA AIR LINES", 310, 0.5, 2), ("MARRIOTT HOTELS", 220, 0.45, 2),
    ("AIRBNB", 190, 0.5, 2), ("HERTZ RENT A CAR", 165, 0.4, 2),
    ("PGE ELECTRIC", 86, 0.3, 4), ("COMCAST CABLE", 79, 0.15, 4),
    ("VERIZON WRLS", 68, 0.15, 4), ("CITY WATER DEPT", 42, 0.3, 3),
    ("GEICO AUTO", 118, 0.15, 3), ("STATE FARM INS", 132, 0.15, 2),
    ("RENT PAYMENT PROP MGMT", 1450, 0.05, 3),
    ("MORTGAGE PAYMENT", 1180, 0.03, 3),
    ("ZELLE TRANSFER TO", 160, 0.7, 5), ("VENMO CASHOUT", 90, 0.7, 4),
    ("ATM WITHDRAWAL", 80, 0.4, 5),
    ("MONTHLY SERVICE FEE", 12, 0.1, 3), ("OVERDRAFT FEE", 35, 0.05, 2),
    ("GREAT CLIPS", 28, 0.25, 3), ("PLANET FITNESS", 24.99, 0.02, 3),
    ("SEPHORA", 62, 0.6, 2),
    ("COURSERA", 49, 0.3, 2), ("UNIVERSITY TUITION", 890, 0.25, 1),
]
INGRESOS = [("DIRECT DEPOSIT PAYROLL", 2350, 0.06), ("EMPLOYER PAYROLL", 2180, 0.06)]

FORMATOS = [
    "[debit] {m} {n}", "POS PURCHASE {m} #{n}", "{m} CARD {n}",
    "ACH DEBIT {m} REF{n}", "PURCHASE AUTHORIZED ON {m} S{n}",
    "PREAUTHORIZED WITHDRAWAL TO {m}",
]
PESOS = [c[3] for c in CATALOGO]


def movimiento(fecha):
    c = random.choices(CATALOGO, weights=PESOS, k=1)[0]
    comercio, mediana, sigma, _ = c
    desc = random.choice(FORMATOS).format(m=comercio, n=random.randint(100, 999999))
    importe = -round(mediana * pow(2.718281828, random.gauss(0, sigma)), 2)
    return fecha, desc, importe


def serie(n_dias, por_dia, fin=dt.date(2026, 7, 24), nomina=True):
    filas = []
    inicio = fin - dt.timedelta(days=n_dias)
    for d in range(n_dias + 1):
        fecha = inicio + dt.timedelta(days=d)
        for _ in range(max(0, int(random.gauss(por_dia, 1.2)))):
            filas.append(movimiento(fecha))
        if nomina and fecha.day in (1, 15):
            m, med, sg = random.choice(INGRESOS)
            filas.append((fecha, f"ACH CREDIT {m} REF{random.randint(1000, 999999)}",
                          round(med * pow(2.718281828, random.gauss(0, sg)), 2)))
    filas.sort(key=lambda r: r[0])
    return filas


def escribir(nombre, cabeceras, filas, sep=",", fmt_fecha="%Y-%m-%d", coma_decimal=False,
             moneda="", parentesis=False):
    ruta = os.path.join(DESTINO, nombre)
    with open(ruta, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh, delimiter=sep, quoting=csv.QUOTE_MINIMAL)
        w.writerow(cabeceras)
        for fecha, desc, imp in filas:
            if parentesis and imp < 0:
                texto = f"({abs(imp):.2f})"
            else:
                texto = f"{imp:.2f}"
            if coma_decimal:
                texto = texto.replace(".", ",")
            if moneda:
                texto = f"{texto} {moneda}"
            w.writerow([fecha.strftime(fmt_fecha), desc, texto])
    return ruta, len(filas)


generados = []

# 1 · Formato español: punto y coma, fecha DD/MM/AAAA, coma decimal, símbolo de euro
generados.append(escribir(
    "01_extracto_banca_espanola.csv", ["Fecha", "Concepto", "Importe"],
    serie(90, 2.6), sep=";", fmt_fecha="%d/%m/%Y", coma_decimal=True, moneda="€"))

# 2 · Formato anglosajón: coma, fecha MM/DD/AAAA, punto decimal
generados.append(escribir(
    "02_extracto_banca_us.csv", ["Transaction Date", "Description", "Amount"],
    serie(90, 2.6), fmt_fecha="%m/%d/%Y"))

# 3 · Extracto corto, para una demostración rápida
generados.append(escribir(
    "03_extracto_corto.csv", ["fecha", "descripcion", "importe"],
    serie(20, 0.9)))

# 4 · Extracto de un año, para ver el rendimiento con volumen
generados.append(escribir(
    "04_extracto_anual.csv", ["fecha", "descripcion", "importe"],
    serie(365, 5.5)))

# 5 · Cargos entre paréntesis y tabulador como separador, convención contable
generados.append(escribir(
    "05_extracto_contable_tabulador.csv", ["fecha valor", "detalle", "cantidad"],
    serie(60, 2.2), sep="\t", parentesis=True))

# 6 · Fichero con problemas deliberados: filas incompletas, fechas ilegibles,
#     líneas en blanco y comas dentro de la descripción. Sirve para comprobar que
#     la aplicación descarta lo que no puede interpretar, avisa de cuántas filas
#     ha descartado y sigue funcionando con el resto.
ruta = os.path.join(DESTINO, "06_extracto_con_errores.csv")
filas = serie(45, 2.0)
with open(ruta, "w", newline="", encoding="utf-8") as fh:
    w = csv.writer(fh)
    w.writerow(["fecha", "descripcion", "importe"])
    for i, (fecha, desc, imp) in enumerate(filas):
        if i % 17 == 5:
            w.writerow([fecha.isoformat(), desc, ""])            # importe ausente
        elif i % 17 == 9:
            w.writerow(["fecha ilegible", desc, f"{imp:.2f}"])   # fecha no interpretable
        elif i % 17 == 13:
            w.writerow([fecha.isoformat(), "", f"{imp:.2f}"])    # descripción vacía
        elif i % 23 == 3:
            w.writerow([fecha.isoformat(), f"{desc}, SUCURSAL 4471", f"{imp:.2f}"])
            fh.write("\n")                                       # línea en blanco
        else:
            w.writerow([fecha.isoformat(), desc, f"{imp:.2f}"])
generados.append((ruta, len(filas)))

# 7 · Sin columna de importe: debe fallar con un mensaje que diga cuál falta
ruta = os.path.join(DESTINO, "07_falta_columna_importe.csv")
with open(ruta, "w", newline="", encoding="utf-8") as fh:
    w = csv.writer(fh)
    w.writerow(["fecha", "descripcion", "saldo posterior"])
    for fecha, desc, imp in serie(15, 1.2)[:30]:
        w.writerow([fecha.isoformat(), desc, f"{random.uniform(500, 9000):.2f}"])
generados.append((ruta, 30))

print(f"{'FICHERO':<40} {'FILAS':>7}  {'KB':>7}")
print("-" * 60)
for ruta, n in generados:
    print(f"{os.path.basename(ruta):<40} {n:>7}  {os.path.getsize(ruta) / 1024:>7.1f}")
