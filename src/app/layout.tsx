import type { Metadata } from 'next';
import { AppProvider } from '@/components/app-provider';
import { Toaster } from '@/components/ui/toaster';
import { MotionProvider } from '@/components/motion';
import { PwaBoot } from '@/components/pwa-tools';
import './globals.css';
import './identidad.css';

export const metadata: Metadata = {
  title: 'VotaCOAC · Tu voz en el Carnaval de Cádiz',
  description: 'Vota a tus agrupaciones favoritas del COAC, consulta los rankings y crea tu quiniela del Carnaval de Cádiz.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <link rel="manifest" href="/manifest.json?v=4" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="VotaCOAC" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="theme-color" content="#3B84FA" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Montserrat:wght@500;600;700;800;900&family=Nunito+Sans:opsz,wght@6..12,400;6..12,600;6..12,700;6..12,800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="font-sans antialiased flex flex-col min-h-screen">
        <MotionProvider>
        <AppProvider><PwaBoot /><div className="flex-grow">{children}</div></AppProvider>
        <Toaster />
        </MotionProvider>
      </body>
    </html>
  );
}
