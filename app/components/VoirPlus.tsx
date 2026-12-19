import Link from "next/link";

export { nombreVisible, PAS } from "@/lib/pagination";

/**
 * Server-side twin of ListePaginee for lists too heavy to ship whole to the browser (hundreds of engine cards,
 * 3 500 proposals): the page renders the first `n` rows, this link asks for the next ones and keeps the filters.
 */
export function VoirPlus({ total, n, href }: { total: number; n: number; href: string }) {
  if (total <= n) return null;
  return (
    <Link href={href} scroll={false} className="mt-3 block w-full border border-filet py-3 text-center text-sm hover:border-encre">
      Voir plus ({(total - n).toLocaleString("fr-FR")} restants)
    </Link>
  );
}

