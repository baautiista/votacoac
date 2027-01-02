'use client';
import { useState } from 'react';
import { Instagram, Loader2 } from 'lucide-react';
import { useApp } from './app-provider';
import type { GroupCategory } from '@/lib/types';
import { loadScoreScale, personalStory, type PersonalStoryKind } from '@/lib/social-designs';
import { renderDesign, shareCanvas } from '@/lib/social-render';

/** Genera una imagen 1080×1920 con lo tuyo (votos, quiniela o clasificación) y abre el menú de compartir del móvil. */
export function StoryShareButton({ kind, selection, label = 'Compartir en Stories' }: { kind: PersonalStoryKind; selection?: Record<GroupCategory, string[]>; label?: string }) {
  const { state } = useApp(); const [busy, setBusy] = useState(false); const [note, setNote] = useState('');
  const share = async () => {
    setBusy(true); setNote('');
    try { await loadScoreScale(); const built = personalStory(state, kind, selection); const canvas = await renderDesign(built.spec, 'story'); const result = await shareCanvas(canvas, `${built.filename}.png`, built.caption); if (result === 'downloaded') setNote('Imagen descargada. Súbela a tus Stories desde la galería.'); }
    catch (error) { setNote((error as Error).message); } finally { setBusy(false); }
  };
  return <span className="story-share"><button type="button" className="action-button action-white story-share-button" disabled={busy} onClick={() => { void share(); }}>{busy ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <Instagram size={17} aria-hidden="true" />}{label}</button>{note && <small role="status">{note}</small>}</span>;
}
