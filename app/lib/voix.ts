import { createHash } from "node:crypto";

export const VOIX_MODELE = "eleven_flash_v2_5";
export const VOIX_ID = "JBFqnCBsd6RMkjVDRZzb";
export const VOIX_FORMAT = "mp3_44100_64";
export const CARACTERES_MAX_REQUETE = 1500;
export const CARACTERES_MAX_JOUR = 6000;

/** Why the premium voice does not read this time: shown as is, the browser voice reads instead. */
export class RefusVoix extends Error {}

export type Synthese = (texte: string) => Promise<ArrayBuffer>;

export interface Lecture {
  audio: ArrayBuffer;
  caracteres: number;
  depuisCache: boolean;
  restantJour: number;
}

export function empreinte(texte: string): string {
  return createHash("sha256").update(`${VOIX_MODELE}|${VOIX_ID}|${texte}`).digest("hex");
}

const jourUtc = () => new Date().toISOString().slice(0, 10);

/** Pays each text once (in-flight calls shared), within a per-request and a per-day character cap. */
export function creerLecteur(synthese: Synthese, aujourdhui: () => string = jourUtc) {
  const cache = new Map<string, Promise<ArrayBuffer>>();
  const consommes = new Map<string, number>();
  const restant = () => CARACTERES_MAX_JOUR - (consommes.get(aujourdhui()) ?? 0);

  async function lire(texte: string): Promise<Lecture> {
    const cle = empreinte(texte);
    const enCache = cache.get(cle);
    if (enCache) return { audio: await enCache, caracteres: 0, depuisCache: true, restantJour: restant() };
    const n = texte.length;
    if (n > CARACTERES_MAX_REQUETE) throw new RefusVoix(`Texte de ${n} caractères, plafond de ${CARACTERES_MAX_REQUETE} par lecture.`);
    const jour = aujourdhui();
    const deja = consommes.get(jour) ?? 0;
    if (deja + n > CARACTERES_MAX_JOUR) throw new RefusVoix(`Plafond du jour atteint : ${deja} caractères lus sur ${CARACTERES_MAX_JOUR}.`);
    consommes.set(jour, deja + n);
    const appel = synthese(texte);
    cache.set(cle, appel);
    try {
      return { audio: await appel, caracteres: n, depuisCache: false, restantJour: restant() };
    } catch (e) {
      cache.delete(cle);
      consommes.set(jour, (consommes.get(jour) ?? 0) - n);
      throw e;
    }
  }

  return { lire, restant };
}

export function syntheseElevenLabs(cle: string, appeler: typeof fetch = fetch): Synthese {
  return async (texte) => {
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${VOIX_ID}?output_format=${VOIX_FORMAT}`;
    let r: Response;
    try {
      r = await appeler(url, {
        method: "POST",
        headers: { "xi-api-key": cle, "content-type": "application/json", accept: "audio/mpeg" },
        body: JSON.stringify({ text: texte, model_id: VOIX_MODELE, language_code: "fr" }),
      });
    } catch (e) {
      throw new RefusVoix(`ElevenLabs injoignable : ${(e as Error).message}.`);
    }
    if (!r.ok) throw new RefusVoix(`ElevenLabs a refusé la lecture (HTTP ${r.status}) : ${(await r.text()).slice(0, 200)}`);
    return r.arrayBuffer();
  };
}
