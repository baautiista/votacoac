# Entorno privado de ensayo de VotaCOAC

Todo lo que hay en esta carpeta funciona en local y no toca la web pública ni su base de datos. Los scripts de carga y de simulación se niegan a ejecutarse contra cualquier dirección que no sea `localhost`.

## Qué es

- `server.mjs` ejecuta el **mismo Worker que se publica** (`dist/server/index.js`, generado por `npm run build`) sobre Node, con una base SQLite privada (`rehearsal/.data/ensayo.sqlite`) a la que se aplican las mismas migraciones de `drizzle/`. Mide el tiempo que pasa cada consulta dentro de la base de datos y lo expone en `/__rehearsal/stats`.
- `seed.mjs` crea la base de ensayo: las agrupaciones del catálogo 2027, un calendario **ficticio** de ensayo (no es el orden oficial), sesiones vacías de cuartos, semifinales y final, y miles de aficionados ficticios (`aficionN@ensayo.votacoac.test`) con su sesión ya iniciada.
- `load.mjs` lanza la prueba de carga progresiva (100 → 10.000 usuarios simultáneos).
- `night.mjs` simula una noche de concurso completa en 18 pasos y comprueba cada uno contra la API y la base de datos.

## Uso

```sh
npm ci && npm run build
node rehearsal/seed.mjs --users 10000 --start-in-minutes -400   # noche ya empezada, para la carga
node rehearsal/server.mjs &                                       # http://localhost:8787
node rehearsal/load.mjs --stages 100,500,1000,2500,5000,10000 --hold 120

node rehearsal/seed.mjs --users 3000 --start-in-minutes 5         # noche a punto de empezar
node rehearsal/server.mjs &
node rehearsal/night.mjs --fans 2000
```

Los resultados se guardan en `rehearsal/results/`. La administración del ensayo es `admin@ensayo.votacoac.test` y solo existe en esta base local.

## Cómo leer las cifras

- **Ocupación de la base de datos** (`utilisation`): segundos de trabajo de la base por cada segundo real. D1 ejecuta las consultas de una base de una en una, así que por encima de ~0,7 hay colas. Es la cifra más trasladable a producción.
- **Latencias**: el servidor de ensayo es un único proceso Node en la misma máquina que el generador de carga. En producción el Worker se reparte en muchas instancias, pero D1 añade la red entre Worker y base. Por eso las latencias absolutas son orientativas; la ocupación de la base y la integridad (duplicados, votos perdidos) son las comprobaciones fiables.

## Comprobar la web publicada (solo lectura)

`verify-production.mjs` solo hace peticiones GET: no inicia sesión, no vota y no escribe nada. Sirve antes y después de cada despliegue.

```sh
NODE_USE_ENV_PROXY=1 node rehearsal/verify-production.mjs --url https://votacoac.es --expect-schema 4 --screens rehearsal/results/capturas-produccion
```

(`NODE_USE_ENV_PROXY=1` solo hace falta detrás de un proxy.) La comprobación clave es «VOTACIONES CERRADAS: el concurso no está iniciado».
