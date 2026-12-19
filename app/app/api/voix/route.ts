import { briefingDuJour } from "@/lib/briefing-serveur";
import { DonneesAbsentes } from "@/lib/data";
import { CARACTERES_MAX_JOUR, CARACTERES_MAX_REQUETE, creerLecteur, RefusVoix, syntheseElevenLabs, VOIX_MODELE } from "@/lib/voix";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

let lecteur: ReturnType<typeof creerLecteur> | null = null;

function lecteurOuNull() {
  const cle = process.env.ELEVENLABS_API_KEY;
  if (!cle) return null;
  lecteur ??= creerLecteur(syntheseElevenLabs(cle));
  return lecteur;
}

export async function GET() {
  const l = lecteurOuNull();
  return Response.json({
    premium: l !== null,
    modele: VOIX_MODELE,
    restant_jour: l ? l.restant() : 0,
    plafond_jour: CARACTERES_MAX_JOUR,
    plafond_lecture: CARACTERES_MAX_REQUETE,
  });
}

export async function POST() {
  const l = lecteurOuNull();
  if (!l) return Response.json({ erreur: "Premium voice not configured on this server (ELEVENLABS_API_KEY missing)." }, { status: 503 });
  let parole: string;
  try {
    parole = (await briefingDuJour()).parole;
  } catch (e) {
    if (e instanceof DonneesAbsentes) return Response.json({ erreur: e.message }, { status: 503 });
    throw e;
  }
  try {
    const lecture = await l.lire(parole);
    return new Response(lecture.audio, {
      headers: {
        "content-type": "audio/mpeg",
        "x-voix-caracteres": String(lecture.caracteres),
        "x-voix-cache": String(lecture.depuisCache),
        "x-voix-restant": String(lecture.restantJour),
      },
    });
  } catch (e) {
    if (e instanceof RefusVoix) return Response.json({ erreur: e.message }, { status: 503 });
    throw e;
  }
}
