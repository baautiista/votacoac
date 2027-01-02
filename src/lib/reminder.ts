/** Recordatorio de calendario (.ics) para una actuación. Procede de la versión publicada en Sites. */
const stamp = (time: string | number) => new Date(time).toISOString().replace(/[-:]|\.\d{3}/g, '');
const escape = (text: string) => text.replace(/\\/g, '\\\\').replace(/[,;]/g, '\\$&').replace(/[\r\n]+/g, ' ');
export function calendarReminder(name: string, actTime: string, id: string, detail = '') {
  const start = stamp(actTime); const end = stamp(Date.parse(actTime) + 3600000);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VotaCOAC//Calendario//ES', 'BEGIN:VEVENT', `UID:${id}-${start}@votacoac.es`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${start}`, `DTEND:${end}`, `SUMMARY:${escape(name + ' · COAC 2027')}`, `DESCRIPTION:${escape((detail ? detail + '. ' : '') + 'Hora de inicio de la función: la actuación puede ser más tarde. Vota en votacoac.es')}`, 'LOCATION:Gran Teatro Falla\\, Cádiz', 'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', `DESCRIPTION:${escape(name)}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'];
  const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = 'votacoac-recordatorio.ics'; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
