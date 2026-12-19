import s from "./IphonesAccueil.module.css";

/** Logical width of the phone screens: the pages render in their real mobile layout, then scale down. */
const LARGEUR_MOBILE = 390;
const HAUTEUR_MOBILE = 844;

const ECRANS: { chemin: string; titre: string; place: string }[] = [
  { chemin: "/bras-droit", titre: "À signer, sur téléphone", place: s.gauche },
  { chemin: "/terrain", titre: "Terrain, sur téléphone", place: s.centre },
  { chemin: "/file", titre: "File du jour, sur téléphone", place: s.droite },
];

/**
 * Three iPhones in 3D beside the morning headline, each showing a live page of the app in its mobile layout.
 * Desktop only: a phone inside a phone says nothing. Decorative, so hidden from assistive tech and not focusable.
 */
export function IphonesAccueil() {
  return (
    <div className={s.scene} aria-hidden="true">
      {ECRANS.map((e) => (
        <div key={e.chemin} className={`${s.telephone} ${e.place}`}>
          <span className={s.bouton} />
          <div className={s.ecran}>
            <iframe
              src={e.chemin}
              title={e.titre}
              tabIndex={-1}
              loading="lazy"
              width={LARGEUR_MOBILE}
              height={HAUTEUR_MOBILE}
              className={s.page}
            />
            <span className={s.ile} />
            <span className={s.reflet} />
          </div>
        </div>
      ))}
    </div>
  );
}
