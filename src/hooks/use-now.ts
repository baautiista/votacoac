'use client';
import { useEffect, useState } from 'react';
import { useApp } from '@/components/app-provider';
/** Hora corregida con el reloj del servidor, para cuentas atrás que no dependen del reloj del móvil. */
export function useNow(interval = 1000) {
  const { clockOffset } = useApp(); const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), interval); return () => clearInterval(t); }, [interval]);
  return now + clockOffset;
}
