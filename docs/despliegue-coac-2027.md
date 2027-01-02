# Despliegue de VotaCOAC para el COAC 2027

Procedimiento para publicar la versión final (rama de integración de la PR 9) y volver atrás si algo falla. Primera sesión: **viernes 8 de enero de 2027, 20:00 h (hora de Madrid)**.

## 0. Antes de empezar (bloqueante)

- [ ] **Exportar el proyecto publicado en Sites.** La versión publicada tiene funciones que no están en el repositorio («Apuesta por los pases», «Construye tu equipo», recordatorios por agrupación, filtros por fase y función, «Valora el tipo», `/api/competition/ranking`). Publicar desde el repositorio las sustituye. Esa exportación es además la copia para volver atrás.
- [ ] Miguel confirma que esas funciones se pueden descartar, o se incorporan antes al repositorio.
- [ ] Las PR están fusionadas en `main` en este orden: 6 → 8 → 7 → 5 → 9 (o directamente la PR 9, que ya integra las otras).

## 1. Comprobaciones en el repositorio

```sh
npm ci
npm run typecheck
npm run test:server
npm run build
```

Ensayo privado completo (ver `rehearsal/README.md`):

```sh
node rehearsal/seed.mjs --users 3000 --start-in-minutes 5 && node rehearsal/server.mjs &
node rehearsal/night.mjs --fans 2000            # noche completa, 45 comprobaciones
node rehearsal/seed.mjs --users 3000 --start-in-minutes 1   # (reinicia el servidor)
node rehearsal/contest.mjs                      # preliminares → Gran Final, 19 comprobaciones
node rehearsal/migration-check.mjs --state rehearsal/results/produccion-state-2026-12-31.json --new dist/server/index.js --old <build anterior>/dist/server/index.js
```

## 2. Foto previa de producción (solo lectura)

```sh
node rehearsal/verify-production.mjs --url https://votacoac.es > antes.txt
```

## 3. Publicar

Publicar el resultado de `npm run build` en el mismo proyecto de Sites (`.openai/hosting.json`, base de datos `DB`). La publicación aplica antes las migraciones `0003_push_monitoring` y `0004_live_control`; las dos solo añaden tablas, índices y una columna, no borran ni modifican datos, y la versión anterior sigue funcionando con la base ya migrada (comprobado con `migration-check.mjs`).

## 4. Primeros minutos después de publicar

1. Entrar como administración y **descargar la copia de seguridad** (Administración › Seguimiento, o `GET /api/admin/backup`). Guardarla fuera de la web.
2. Revisar referencias a las cinco agrupaciones retiradas:
   `node rehearsal/check-removed-groups.mjs copia.json` (o el aviso del botón de carga del calendario, si está disponible).
3. Administración › Sesiones › **Cargar el calendario oficial**: muestra la vista previa (5 agrupaciones retiradas, nombres y autorías corregidos) y avisa si algún dato apunta a las retiradas antes de confirmar. Hasta ese momento la web sigue mostrando el catálogo guardado de 125 agrupaciones.
4. Verificar:
   ```sh
   node rehearsal/verify-production.mjs --url https://votacoac.es --expect-schema 4 --screens capturas-produccion
   ```
   Debe salir **«VOTACIONES CERRADAS: el concurso no está iniciado»**, ninguna actuación con votación abierta, modo previo («antes») y la cuenta atrás al 8 de enero a las 20:00.
5. Comprobar en el móvil la portada, el registro y la instalación como aplicación.

## 5. Volver atrás

- **Código:** volver a publicar la exportación del paso 0 (o el build de la versión anterior). La base migrada es compatible con ella.
- **Datos:** no hace falta deshacer las migraciones. Si se cargó un catálogo equivocado, la copia del paso 4.1 contiene el `settings.catalog` anterior y `edition_catalogs` guarda el previo de cada edición.
- Tras volver atrás, repetir `verify-production.mjs`.

## 6. Noche del 8 de enero

Ver el manual de la primera noche del informe final. Resumen: Administración › Directo → **INICIAR COAC 2027** (pide escribir la confirmación y comprueba los servicios) → Iniciar sesión → Siguiente para cada agrupación. Las votaciones solo se abren para la agrupación que está en escena.
