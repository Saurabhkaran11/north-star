import type { Metadata } from "next";
import { ListingDoctorPage } from "@/features/listing-doctor/listing-doctor-page";
import { pickTab } from "@/lib/tabs";

export const metadata: Metadata = { title: "Listing Doctor" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { tab } = await searchParams;
  return <ListingDoctorPage tab={pickTab(tab, ["history"])} />;
}
