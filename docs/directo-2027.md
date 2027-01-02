# Directo y votaciones · COAC 2027

## Reglas
- Ninguna votación real se guarda hasta pulsar **INICIAR COAC 2027** en Administración › Directo. El botón exige pasar la comprobación previa (base de datos, interruptor de votaciones, edición real, calendario con actuaciones) y una confirmación.
- Cada actuación tiene su propia ventana de votación. Se abre al poner la agrupación en escena (con el automatismo activado) o con «Abrir votación», y se cierra con «Cerrar votación» o sola unos minutos después de que la agrupación deje el escenario (10 por defecto, configurable).
- Un voto por persona, actuación y tipo (Apto/No apto, jurado, Aguja de Oro). Repetirlo, recargar, abrir varias pestañas o reintentar tras perder la conexión actualiza ese mismo voto; nunca crea otro. Se puede corregir mientras su ventana siga abierta.
- El modo jurado usa los coeficientes de las bases: máximo 100 en todas las modalidades. El servidor recalcula siempre la nota.
- El horario solo genera **sugerencias** (iniciar sesión, siguiente agrupación, terminar descanso, finalizar). Nunca cambia de agrupación por sí solo: hay que confirmarlas con un toque.
- Si dos móviles pulsan a la vez, solo vale la primera orden; el segundo ve el estado nuevo.

## Primera noche, paso a paso
1. Administración › Directo. Revisa la comprobación previa y pulsa **INICIAR COAC 2027**.
2. Elige la sesión y pulsa el botón azul inferior **Iniciar sesión**.
3. Cuando salga cada agrupación, pulsa **Siguiente: nombre**. La votación se abre sola y la anterior se cierra a los minutos de gracia.
4. Descanso: **Descanso N min**. Para volver, el botón azul pasa a **Reanudar**.
5. Retrasos: escribe un aviso y los minutos de retraso en «Aviso para el público».
6. Al acabar: **Finalizar sesión**. La portada muestra la cuenta atrás de la siguiente.

## Si algo falla durante el directo
- Has pasado de agrupación por error: **Volver a la anterior** (cierra la votación equivocada y reabre la anterior).
- Cambio de orden: flechas ↑ ↓ en «Orden de la sesión». Baja: icono de persona tachada (se puede deshacer).
- Algo raro en la web pública: **Pausar el directo** muestra «Directo en pausa» sin perder votos; **Reanudar directo** vuelve.
- Votos que no deberían entrar: **Cerrar votación**.
- Emergencia total: **Detener el concurso (emergencia)** cierra todas las votaciones y vuelve al estado previo. Queda en el registro de auditoría.
- El «Registro de la noche» lista cada orden con hora y autor.

## API
- `GET /api/live`: vista pública (caché de 2 s).
- `GET /api/admin/live` y `POST /api/admin/live` con `{ action, revision, ... }`. Acciones en `server/live.mjs`.
- Tablas (migración `0004_live_control`): `live_state`, `vote_windows`, `live_log` y `votes.updated_at`.

## Votación diaria automática (desde el 2 de enero de 2027)

- Activada por defecto. Cada día de sesión, las agrupaciones de esa sesión se pueden votar desde las **20:00** hasta las **12:00 del día siguiente** (hora de Madrid). Nadie tiene que pulsar nada.
- La portada muestra primero las agrupaciones de la sesión del día o, si hoy no hay sesión, las de la próxima con su fecha. Antes de las 20:00 se ven con el aviso «Las votaciones se abren hoy a las 20:00».
- Se cambia en Administración › Directo › «Votación diaria automática»: activar o desactivar, y horas de apertura y cierre. Al desactivarla se cierran al momento las votaciones abiertas por horario. Los votos guardados se conservan.
- INICIAR COAC 2027 pasa a ser opcional y se pulsa una sola vez: solo hace falta para llevar el directo desde el móvil (agrupación en escena, descansos y avisos).
- El interruptor general de votaciones de la edición sigue mandando sobre todo lo anterior.
- Una agrupación marcada como baja no se vota aunque su sesión esté abierta.
