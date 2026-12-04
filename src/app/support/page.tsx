import Link from "next/link";
import { PublicDoc, supportEmail } from "@/components/PublicDoc";

export const metadata = { title: "Support" };

/** Support page for the App Store and Google Play listings. No sign-in needed. */
export default function SupportPage() {
  const email = supportEmail();
  return (
    <PublicDoc title="Kudu Systems support">
      <p>
        Kudu Systems is the CRM &amp; BPA system for service businesses: customers, quotations, job cards with photos and client sign-off, invoices, tasks,
        approvals and reports, on the web and in the iPhone and Android apps.
      </p>
      <h2>Getting help</h2>
      <ul>
        <li>
          <strong>Can&rsquo;t sign in?</strong> You need your company code, email and password. Your company&rsquo;s administrator creates accounts and can reset your
          password in Settings → Users.
        </li>
        <li>
          <strong>Working without signal:</strong> open <strong>My jobs (offline)</strong> while you still have signal; your open jobs are then kept on the phone and
          send themselves when you are back online.
        </li>
        <li>
          <strong>Notifications:</strong> allow notifications when the app asks. To change it later, use the phone&rsquo;s Settings → Notifications → Kudu Systems.
        </li>
        <li>
          <strong>Connecting Gmail, Outlook, Google Calendar or Google Ads:</strong> do this once from a computer&rsquo;s web browser. Google and Microsoft do not allow
          those sign-ins inside an app.
        </li>
      </ul>
      <h2>Contact</h2>
      <p>{email ? <>Email <a href={`mailto:${email}`}>{email}</a>. We reply within one business day.</> : "Contact your company's administrator."}</p>
      <p>
        <Link href="/privacy">Privacy policy</Link>
      </p>
    </PublicDoc>
  );
}
