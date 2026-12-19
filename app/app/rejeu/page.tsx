import { permanentRedirect } from "next/navigation";

// The replay moved into the proofs page; old links (and the pitch) keep working.
export default function PageRejeu() {
  permanentRedirect("/preuves#rejeu");
}
