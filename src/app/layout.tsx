import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Clasificación de transacciones bancarias · TFM Grupo #5",
  description:
    "Prototipo del Trabajo Final de Máster del Grupo #5 (OBS Business School / UNIE): clasificación automática de transacciones bancarias con NLP, ejecutada íntegramente en el navegador.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
