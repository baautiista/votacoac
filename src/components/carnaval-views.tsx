'use client';
import { useApp } from './app-provider';
export { RankingsPanel } from './rankings-view';
const questions = [
  ['¿Qué es VotaCOAC?', 'Una web independiente para vivir el Carnaval de Cádiz desde la afición. Puedes votar a las agrupaciones, consultar las clasificaciones populares y guardar tus pronósticos. No pertenece al jurado oficial del COAC.'],
  ['¿Las agrupaciones de esta edición son reales?', 'Esta edición COAC 2027 utiliza agrupaciones y sesiones ficticias. Sirve para probar la web. Los votos que se guardan son votos de prueba; no representan resultados oficiales ni agrupaciones inscritas.'],
  ['¿Cómo puedo votar?', 'Crea una cuenta con tu email y una contraseña de al menos 10 caracteres. En Agrupaciones puedes emitir un Apto / No apto y una puntuación avanzada por actuación. La Aguja de Oro permite una valoración del tipo del 1 al 10 por agrupación.'],
  ['¿Puedo cambiar un voto?', 'Cada voto enviado es definitivo para esa actuación y tipo de votación. Puedes revisar todos los apartados antes de guardarlo. Tu historial está en Mi Carnaval.'],
  ['¿Cómo se calcula la puntuación?', 'El formulario aplica los coeficientes de cada modalidad a los apartados del repertorio. Son los mismos pesos que usa el jurado oficial según las bases, y el máximo es 100 puntos en todas las modalidades. Es una valoración popular, independiente del fallo oficial.'],
  ['¿Cómo funciona Las cinco del público?', 'Elige cinco agrupaciones de cada modalidad y pulsa Guardar mi quiniela con tu cuenta. La selección del público reúne las elecciones de todos. Al terminar el concurso verás tus aciertos cuando administración publique las cinco definitivas. El orden de tu selección no cambia los aciertos.'],
  ['¿Cómo funciona el bingo personal?', 'Escribes diez situaciones distintas, por ejemplo «Cuplé a Andy y Lucas». Puedes editar el cartón hasta que marques una casilla o administración lo revise. Marca lo que ocurra; cada casilla queda pendiente hasta que administración la valide. Solo las casillas marcadas y validadas cuentan en la clasificación de una función.'],
  ['¿Cómo recupero mi contraseña?', 'Al registrarte recibes un código personal. Guárdalo: lo necesitarás junto a tu email para elegir una contraseña nueva. Desde Mi Carnaval puedes generar otro código. No se envían correos de recuperación.'],
  ['¿Qué datos se muestran a otras personas?', 'Se muestran las puntuaciones medias, el número de selecciones por agrupación, los alias de las ligas y las cifras generales de participación. Tu email, tus favoritas, tu quiniela y tu historial son privados. El administrador puede ver el nombre y email de las cuentas para gestionarlas.'],
];
export function HelpView({ compact = false }: { compact?: boolean }) {
  const { state } = useApp();
  const visible = (state.catalog.edition.demo ? questions : questions.filter((_, i) => i !== 1)).slice(0, compact ? 4 : questions.length);
  return <section className={`help-section ${compact ? 'help-compact' : ''}`}><span className="mini-label">Sin perder el compás</span><h2>¿Alguna duda?</h2><div className="faq-list">{visible.map(([question, answer]) => <details key={question}><summary>{question}<span aria-hidden="true">+</span></summary><p>{answer}</p></details>)}</div>{!compact && <p className="small-note mt-6">En la versión de demostración las votaciones están abiertas. El administrador puede programar la apertura de cada actuación y cerrar la votación de la edición.</p>}</section>;
}
