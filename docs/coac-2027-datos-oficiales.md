# COAC 2027 · Datos oficiales incorporados

Revisión: 31 de diciembre de 2026. Horas en Europe/Madrid.

Los datos estructurados están en `src/lib/catalogue-2027.json` (agrupaciones y sesiones) y en `src/lib/coac-2027-official.json` (calendario, fases, cupos, puntuación, bajas y fuentes). Los datos pendientes se marcan como tales; no se ha inventado ninguno.

## Lo confirmado

| Dato | Valor | Fuente |
| --- | --- | --- |
| Primera sesión | Viernes 8 de enero de 2027, 20:00, Gran Teatro Falla | Ayuntamiento (sorteo) y calendario aprobado el 15/10/2026 |
| Abre el concurso | Coro «Un coro increíble» | Ayuntamiento (sorteo) |
| Preliminares | 8 al 21 de enero, 14 sesiones a las 20:00 | Ayuntamiento |
| Cuartos de final | 24 al 29 de enero (sin cuartetos) | Ayuntamiento |
| Semifinales | 1, 2 y 3 de febrero | Ayuntamiento |
| Gran Final | Viernes 5 de febrero | Ayuntamiento |
| Agrupaciones adultas en el sorteo | 120: 16 coros, 53 comparsas, 43 chirigotas, 8 cuartetos | PDF oficial del orden de actuación |
| Plazas | Hasta 46 en cuartos, 27 en semifinales y 4 por modalidad en la final | Bases 2027 (según prensa) |
| Acumulación | Los puntos se suman entre fases | Bases 2026, art. 19-25; mantenido en 2027 según Código Carnaval |

## Cambios en el catálogo

- **Orden de actuación:** se han creado las 14 sesiones de preliminares con las 120 agrupaciones en el orden del PDF oficial. Cada actuación tiene como apertura de votos la hora de comienzo de su sesión (20:00, 19:00 UTC). El directo puede ajustar estas horas.
- **Bajas:** cinco agrupaciones del listado aportado no figuran en el sorteo oficial y se retiran del catálogo público: Las princiternas y Los Juguetes (comparsas), ¿Tienes un minuto? y ¡Qué cuadro de chirigota! (chirigotas) y El poblado (coro). Cuadra con las cifras oficiales: 125 inscritas en octubre y 120 en el sorteo. No se borra ningún voto ni pronóstico guardado.
- **Modalidad corregida:** ¡Vámonos de frente! es chirigota.
- **Nombres corregidos según el PDF oficial:** En la orillita de la Caleta; A caraperro; Los pititi; Los universibarrios; La malhablá; Aquí vive un comparsista; Oh, claro que sí, mi amo; Payoyo el mío (Especie en peligro de propagación); Tu va pa entro (De demoniacas maneras); Ay, ay, ay... como han cambiao los Jackson Five; 5.500 + IVA, si no, no I.V.A.; El mario de turmana; Los muertos del frío; La tita Laura (De beata a farmear aura); Que no te entherian; Los que vienen de o mar o montes, los de Alicante; Voxes negras (Prioridad nazi-oná); Un cuarteto para enmarcar; De aquí no se mueve ni Dios; Los caballeros inclusivos y el Santo Grial del Carnaval; No me pises que llevas chanclas. Se confirman además La Rebujina, Los Carapremios, No va dá tú ná y Pppfffff...!!!.
- **Autorías:** 37 agrupaciones no tenían autoría. Se han completado con La Web del Carnaval, que no es una fuente oficial (el PDF del Ayuntamiento no incluye autores). Quedan marcadas en la revisión de administración.
- **Identificadores:** las sesiones y actuaciones usan los mismos identificadores que el catálogo ya publicado (`coac27-pre-08`, `coac27-pre-08-01`…), para que los votos, cartones de bingo y demás datos que apunten a ellos sigan funcionando.
- `sourceLabel` guarda el nombre exactamente como aparece en el PDF oficial y `source` indica la procedencia de cada campo.

## Pendiente de confirmar

1. **Dos nombres** con lecturas distintas entre fuentes, marcados «Nombre por revisar»: Luzciérnagas (otras webs: Luciérnagas) y La auténtica carnevale (otras webs: carnavale).
2. **Autorías** tomadas de fuente no oficial (37) y **localidades** sin documentar: La explosión, Pa haberlos matao, Me llega hasta el cuello.
3. **Reparto por modalidad** de las 46 plazas de cuartos y las 27 de semifinales. Solo se ha localizado el total. Los cupos de 2026 (cuartos 10/20/20/6, semifinales 7/10/10/5) quedan como referencia y no se aplican.
4. **Texto oficial de las bases 2027.** La tabla de puntuación procede de las bases 2026 (art. 25), que según Código Carnaval se mantiene en 2027 (art. 31-33). Hay que cotejarla con el BOP.
5. **Hora de la Gran Final** y hora oficial de cuartos y semifinales (las 20:00 de cuartos y semifinales proceden de fuentes no oficiales).
6. **Participantes y orden** de cuartos, semifinales y final: se publicarán tras cada fallo del jurado. Se añaden como sesiones nuevas desde Administración › Sesiones, con la fase correspondiente.
7. **Cambios de orden desde el sorteo:** La Web del Carnaval indica que Martínez Ares (Los Pecadores) renunció a ser cabeza de serie y actúa sexto el 20 de enero, que es lo que ya refleja el PDF oficial. No se ha localizado ninguna baja posterior al sorteo.
8. **Fotografías y dirección musical:** no hay fuente oficial; los campos siguen vacíos.

## Puntuación oficial por modalidad (puntos máximos por vocal)

| Apartado | Coro | Comparsa | Chirigota | Cuarteto |
| --- | ---: | ---: | ---: | ---: |
| Presentación | 6 | 6 | 6 | — |
| Tangos (2) | 22 + 22 | — | — | — |
| Pasodobles (2) | — | 22 + 22 | 12 + 12 | — |
| Parodia | — | — | — | 44 |
| Cuplés (2) | 9 + 9 | 9 + 9 | 18 + 18 | 12 + 12 |
| Estribillos (2) | 3 + 3 | 3 + 3 | 4 + 4 | 3 + 3 |
| Popurrí | 20 | 20 | 20 | — |
| Tema libre / otras composiciones | — | — | — | 20 |
| Tipo | 4 | 4 | 4 | 4 |
| Impresión general | 2 | 2 | 2 | 2 |
| **Total** | **100** | **100** | **100** | **100** |

Cada composición se puntúa con letra, música y afinación (0-10), se hace la media y se multiplica por su coeficiente. En cuartetos, la parodia y las otras composiciones se puntúan con letra e interpretación. Tipo (0-8) e impresión general (0-4) se multiplican por 0,5. El jurado descarta la nota más alta y la más baja.

## Importante para producción

El servidor solo usa `catalogue-2027.json` si la base de datos no tiene un catálogo guardado desde Administración (clave `catalog` de la tabla `settings`). Si ya se guardó uno, este catálogo no se verá hasta cargarlo en producción. Esa carga corresponde al despliegue.

## Fuentes

Oficiales:
- [Ayuntamiento de Cádiz · El coro «Un coro increíble» abrirá el COAC 2027 el próximo 8 de enero (08/11/2026)](https://transparencia.cadiz.es/el-coro-un-coro-increible-abrira-el-coac-2027-el-proximo-8-de-enero/)
- [Ayuntamiento de Cádiz · PDF del orden de actuación de adultos COAC 2027](https://transparencia.cadiz.es/wp-content/uploads/2026/11/ORDEN-DE-ACTUACION-ADULTOS-COAC-2027.pdf)
- [Bases COAC adultos 2026](https://www.carnavaldecadiz.com/wp-content/uploads/2025/09/2.-BASES-COAC-ADULTOS-2026.pdf)

Prensa y webs especializadas:
- [Cádiz Directo · Calendario definitivo del COAC 2027](https://www.cadizdirecto.com/cadiz/el-ayuntamiento-anuncia-el-calendario-definitivo-del-coac-2027-con-preliminares-de-hasta-diez-agrupaciones/)
- [Cadiznoticias · Calendario del COAC 2027](https://cadiznoticias.es/el-calendario-del-coac-2027-fija-el-inicio-el-8-de-enero-y-la-gran-final-el-5-de-febrero/)
- [Cadiznoticias · 46 agrupaciones en cuartos y 27 en semifinales](https://cadiznoticias.es/el-coac-2027-tendra-46-agrupaciones-en-cuartos-y-27-en-semifinales/)
- [101TV · Aprobadas las bases del COAC 2027](https://www.101tv.es/andalucia/aprobadas-las-bases-oficiales-para-el-concurso-oficial-de-agrupaciones-carnavalescas-de-cadiz-2027/)
- [Código Carnaval · Sistema de puntuación](https://www.codigocarnaval.com/coac/sistema-de-puntuacion/)
- [La Web del Carnaval · Orden de actuación COAC 2027](https://lawebdelcarnaval.org/orden-de-actuacion-coac-2027/)
