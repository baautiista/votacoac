import { z } from 'zod';

export const AdvancedVotingInputSchema = z.object({
  groupType: z.enum(['Coro', 'Comparsa', 'Chirigota', 'Cuarteto']),
  presentation: z.number().min(0).max(10),
  pasodobles1: z.number().min(0).max(10),
  pasodobles2: z.number().min(0).max(10),
  cuples1: z.number().min(0).max(10),
  cuples2: z.number().min(0).max(10),
  estribillos1: z.number().min(0).max(10),
  estribillos2: z.number().min(0).max(10),
  popurri: z.number().min(0).max(10),
  tipo: z.number().min(0).max(8),
  impresionGeneral: z.number().min(0).max(4),
});
export type AdvancedVotingInput = z.infer<typeof AdvancedVotingInputSchema>;
export type AdvancedVotingOutput = { finalScore: number };

/**
 * Coeficientes de las bases del COAC (art. 25 de 2026, mantenidos en 2027 según la fuente recogida en
 * src/lib/coac-2027-official.json). Cada apartado se puntúa de 0 a 10 y se multiplica por su coeficiente;
 * tipo (0-8) e impresión general (0-4) por 0,5. El máximo es 100 en todas las modalidades, como la nota de un vocal.
 * En coros los campos pasodobles1/2 son los tangos; en cuartetos presentation es la parodia y popurri el tema libre.
 */
export const JURY_MAX = 100;
export const juryCoefficients: Record<AdvancedVotingInput['groupType'], Record<'presentation' | 'pasodobles' | 'cuples' | 'estribillos' | 'popurri', number>> = {
  Coro: { presentation: 0.6, pasodobles: 2.2, cuples: 0.9, estribillos: 0.3, popurri: 2 },
  Comparsa: { presentation: 0.6, pasodobles: 2.2, cuples: 0.9, estribillos: 0.3, popurri: 2 },
  Chirigota: { presentation: 0.6, pasodobles: 1.2, cuples: 1.8, estribillos: 0.4, popurri: 2 },
  Cuarteto: { presentation: 4.4, pasodobles: 0, cuples: 1.2, estribillos: 0.3, popurri: 2 },
};
export async function advancedVotingWithAutoCalculation(input: AdvancedVotingInput): Promise<AdvancedVotingOutput> {
  const v = AdvancedVotingInputSchema.parse(input); const c = juryCoefficients[v.groupType];
  const total = v.presentation * c.presentation + (v.pasodobles1 + v.pasodobles2) * c.pasodobles + (v.cuples1 + v.cuples2) * c.cuples
    + (v.estribillos1 + v.estribillos2) * c.estribillos + v.popurri * c.popurri + v.tipo * 0.5 + v.impresionGeneral * 0.5;
  return { finalScore: Math.round(total * 100) / 100 };
}
