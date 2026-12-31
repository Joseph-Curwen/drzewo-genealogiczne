import { redirect } from "next/navigation";

/** Stroną startową jest płótno drzewa. */
export default function HomePage() {
  redirect("/drzewo");
}
