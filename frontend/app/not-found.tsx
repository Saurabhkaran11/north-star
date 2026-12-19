import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center justify-items-start gap-3 px-5">
      <h1 className="text-2xl font-semibold tracking-tight">There is no page here</h1>
      <p className="text-muted-foreground">The address may be mistyped, or the page may have moved.</p>
      <div className="flex gap-2"><Link href="/overview" className={buttonVariants()}>Open the workspace</Link><Link href="/" className={buttonVariants({ variant: "outline" })}>Go to the home page</Link></div>
    </main>
  );
}
