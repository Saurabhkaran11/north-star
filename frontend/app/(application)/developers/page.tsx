import type { Metadata } from "next";
import { DevelopersPage } from "@/features/developers/developers-page";

export const metadata: Metadata = { title: "Developers" };

export default function Page() {
  return <DevelopersPage />;
}
