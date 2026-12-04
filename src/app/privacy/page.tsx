import { PublicDoc, supportEmail } from "@/components/PublicDoc";

export const metadata = { title: "Privacy policy" };

/**
 * Privacy policy for the Kudu Systems website and the iOS / Android apps. Apple and Google
 * both require a public link to one. No sign-in needed.
 */
export default function PrivacyPage() {
  const email = supportEmail();
  const contact = email ? <a href={`mailto:${email}`}>{email}</a> : "the Kudu Systems support address";
  return (
    <PublicDoc title="Privacy policy" updated="4 December 2026">
      <p>
        This policy explains how Kudu Systems (&ldquo;Kudu&rdquo;, &ldquo;we&rdquo;) handles personal information in the Kudu Systems CRM &amp; BPA Online System: the website
        and the Kudu Systems apps for iPhone and Android. We follow the Protection of Personal Information Act, 2013 (POPIA).
      </p>

      <h2>Who is responsible for the information</h2>
      <p>
        Kudu Systems is used by businesses (&ldquo;companies&rdquo;) to manage their customers, quotations, job cards, invoices and staff. Each company keeps its
        own data in its own separate database. For the information a company records about its customers and staff, that company is the responsible party
        and Kudu processes it on the company&rsquo;s behalf. For the accounts of people who sign in, Kudu and the company are both responsible.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li><strong>Sign-in details:</strong> name, email address, company code and a password (stored only as a one-way hash), your role and branch.</li>
        <li><strong>Business records entered by the company:</strong> customers and their contacts, addresses and phone numbers, quotations, job cards, invoices, payments, tasks, queries, forms, documents, stock and expenses.</li>
        <li><strong>Job card content:</strong> photos taken or chosen on the phone, customer signatures, ratings and comments, and the times work started and ended.</li>
        <li><strong>Phone details for notifications:</strong> if you allow notifications, a push token from Apple or Google so we can tell you about new jobs, tasks and approvals.</li>
        <li><strong>Jobs kept on the phone:</strong> technicians&rsquo; open jobs are stored on the phone so they can work without signal. They are deleted when you sign out.</li>
      </ul>
      <p>
        The apps do not collect your location, contacts, or advertising identifiers, do not track you across other apps or websites, and contain no advertising
        or analytics services.
      </p>

      <h2>How the camera and photos are used</h2>
      <p>
        The camera and photo library are used only when you choose to add a photo to a job card or expense claim. Photos are uploaded to your company&rsquo;s
        records and are not used for anything else.
      </p>

      <h2>Why we use it</h2>
      <ul>
        <li>To let you sign in and to keep each company&rsquo;s data separate and secure.</li>
        <li>To provide the service: scheduling and completing jobs, producing quotations, job cards, warranties and invoices, and reporting.</li>
        <li>To send notifications you allowed, and emails the company sends from its own mailbox.</li>
        <li>To meet legal obligations, such as tax records.</li>
      </ul>

      <h2>Who we share it with</h2>
      <p>We do not sell personal information. It is shared only with service providers that run the system for us, under contract:</p>
      <ul>
        <li>Vercel (hosting) and Neon (database), which may store data outside South Africa with safeguards required by POPIA.</li>
        <li>Apple and Google, only to deliver push notifications.</li>
        <li>Services a company chooses to connect, such as its email provider, Google Calendar or accounting software.</li>
      </ul>

      <h2>How long we keep it</h2>
      <p>
        Records are kept for as long as the company uses Kudu Systems and as the law requires (for example, five years for tax records). When a company
        stops using Kudu Systems, its data is deleted on request once any legally required period has passed.
      </p>

      <h2>Your rights and deleting your account</h2>
      <p>
        You may ask to see, correct or delete your personal information, or object to its use. Staff accounts are created and removed by the company&rsquo;s
        administrator; ask them, or contact us at {contact} and we will arrange it within 30 days. Customers can ask the business they deal with, or us. You may
        also complain to the Information Regulator (South Africa) at <a href="https://inforegulator.org.za">inforegulator.org.za</a>.
      </p>

      <h2>Security</h2>
      <p>
        All traffic is encrypted (HTTPS). Passwords are hashed, connection secrets are encrypted, and each company&rsquo;s data sits in its own database.
      </p>

      <h2>Children</h2>
      <p>Kudu Systems is a business tool and is not meant for children under 18.</p>

      <h2>Changes and contact</h2>
      <p>
        We will post any change to this policy on this page. Questions: {contact}.
      </p>
    </PublicDoc>
  );
}
