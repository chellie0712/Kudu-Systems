import Image from "next/image";
import Link from "next/link";

/** Page shell for the public information pages (privacy policy, support) the app stores link to. */
export function PublicDoc({ title, updated, children }: { title: string; updated?: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-charcoal-800 px-4 py-8">
      <article className="mx-auto max-w-3xl rounded-xl border-t-4 border-kudu-600 bg-white p-6 shadow-xl md:p-10">
        <Link href="/login">
          <Image src="/kudu-logo-sm.png" alt="Kudu Systems" width={600} height={389} className="mb-6 h-20 w-auto" priority />
        </Link>
        <h1 className="text-2xl font-bold text-charcoal-800">{title}</h1>
        {updated && <p className="mt-1 text-sm text-charcoal-500">Last updated {updated}</p>}
        <div className="public-doc mt-6 space-y-4 text-sm leading-relaxed text-charcoal-700">{children}</div>
      </article>
    </div>
  );
}

/** Contact address shown on the public pages: SUPPORT_EMAIL in the Vercel settings. */
export const supportEmail = () => (process.env.SUPPORT_EMAIL ?? "").trim();
