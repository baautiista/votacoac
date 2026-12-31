# Diseños para redes, avisos push y panel de seguimiento

## Diseños para redes (Administración → Diseños para redes)
Doce plantillas con datos reales de la web: orden de actuación, empieza la sesión, agrupación actuando, resultado de una agrupación, favorita de la noche, clasificación de la sesión, clasificación general por modalidades, mejores repertorios, pases de fase del público, público frente al jurado oficial, ganadores del COAC popular y estadísticas de la noche.

- Formatos: Instagram vertical 1080×1350, Stories 1080×1920 y horizontal 1920×1080.
- Un botón descarga el PNG; otro abre el menú de compartir del móvil; otro descarga los tres formatos.
- Cada diseño trae un texto sugerido listo para copiar, con votacoac.es y @carnavalinense.
- Nada se publica de forma automática.
- La nota del jurado popular se muestra sobre 10 de su modalidad (cada modalidad tiene un máximo distinto) y siempre con el número de votos. Solo entran actuaciones con el mínimo de votos configurado en «Semáforo» (traffic.minVotes).
- Los diseños populares llevan la leyenda «Veredicto popular de VotaCOAC · No es el fallo oficial del jurado».

Los usuarios pueden compartir en Stories sus votos (Mi Carnaval → Historial), su temporada (cabecera de Mi Carnaval) y su quiniela (Las cinco del público).

## Avisos push
1. Genera las claves: `node scripts/vapid-keys.mjs`.
2. Añade en el alojamiento las variables `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT` y el secreto `VAPID_PRIVATE_KEY`.
3. Despliega. Sin esas claves la web funciona igual, pero los avisos aparecen como «se activarán muy pronto».

Cada dispositivo elige qué recibir (página `#avisos`). En iPhone y iPad solo funcionan con la web instalada en la pantalla de inicio (iOS 16.4 o posterior).

Garantías:
- Cada aviso tiene una clave única: el mismo aviso nunca se encola dos veces.
- Se envía en lotes de 30 (PUSH_BATCH) reclamados de forma atómica: aunque varias peticiones empujen la cola a la vez, nadie recibe dos veces el mismo aviso.
- Como máximo 6 avisos automáticos del mismo tipo por hora (PUSH_HOURLY_MAX). Los enviados a mano no cuentan.
- Las suscripciones caducadas (404/410) se borran solas.
- Solo se aceptan servicios push reales (Google, Mozilla, Apple, Microsoft): el Worker no puede usarse para llamar a otras direcciones.
- La cola avanza con las visitas (señal de presencia) y con el panel de seguimiento abierto.

Avisos automáticos: el directo llama a `announceToPush(db, env, catalog, kind, payload, ctx)` de `server/notifications.mjs` (comienza el concurso, sesión, fase, actuación, votación abierta, fin de sesión y favoritas). Publicar un fallo oficial avisa una vez por fase y modalidad. Clasificación publicada y pronósticos abiertos se envían desde Administración → Avisos push.

## Panel de seguimiento (Administración → Seguimiento)
Se actualiza cada 30 segundos. La «jornada» va de 10:00 a 10:00 (hora de Cádiz), para que una sesión que acaba de madrugada cuente en su noche.

Muestra: lo que ve el público (estado del directo), conectados en los últimos 5 minutos, votos de la jornada y de la última hora, personas que votan, registrados, votos totales, evolución cada 15 minutos, participación por agrupación, estado de base de datos, errores y avisos, última copia, filas por tabla y tamaño de la base de datos, errores recientes y alertas.

Registro de la jornada: incidencias anotadas a mano (con gravedad y sesión, se pueden resolver), acciones de administración, acciones del directo y avisos enviados. Las alertas críticas crean una incidencia automática (una por hora y tipo).

Copia de seguridad: «Descargar copia de seguridad» genera un JSON con programación, configuración, resultados, pronósticos, favoritos, votos y estado del directo. No incluye emails, contraseñas ni sesiones. Descárgala antes de cada sesión.

Los «conectados» se cuentan con una señal anónima cada 2 minutos por navegador (sin datos personales), que solo escribe si han pasado más de 90 segundos.
