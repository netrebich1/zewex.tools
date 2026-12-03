import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy Policy — Zewex Tools" };

/**
 * Публичная политика конфиденциальности (единственная страница портала без входа, см. PUBLIC в middleware.ts).
 * Нужна Google для публикации OAuth-приложения «Zewex Tools» (вход через Google для чтения отчётов AdSense и Analytics):
 * адрес указан в Google Cloud → Google Auth Platform → Branding. При смене того, какие данные Google читает портал, — обновить текст.
 */
export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10 text-[15px] leading-relaxed">
      <h1 className="text-2xl font-semibold">Zewex Tools — Privacy Policy</h1>
      <p className="mt-1 text-[13px] opacity-70">Last updated: December 3, 2026</p>

      <p className="mt-6">Zewex Tools (zewex.tools) is a private internal tool used by a small team to manage its own websites. It is not offered to the public: only invited team members can sign in.</p>

      <h2 className="mt-8 text-lg font-semibold">What Google data the tool accesses</h2>
      <p className="mt-2">When a team member connects a Google account, the tool asks for read-only access to:</p>
      <ul className="mt-2 list-disc space-y-1 pl-6">
        <li>Google AdSense reports of that account (earnings and page views by site and day);</li>
        <li>Google Analytics reports of that account (traffic statistics of the team&apos;s own sites), if Analytics is connected;</li>
        <li>the email address of the Google account, to label the connection.</li>
      </ul>
      <p className="mt-2">The tool cannot change anything in these accounts.</p>

      <h2 className="mt-8 text-lg font-semibold">How the data is used</h2>
      <p className="mt-2">The data is used only to show the team its own earnings and traffic statistics inside the tool and in the team&apos;s own internal reports. It is not sold, not used for advertising, and not shared with anyone outside the team.</p>
      <p className="mt-2">Use of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.</p>

      <h2 className="mt-8 text-lg font-semibold">Storage and security</h2>
      <p className="mt-2">Access tokens are stored encrypted on the tool&apos;s own server. Daily report figures are stored in the tool&apos;s database and are visible only to authorised team members.</p>

      <h2 className="mt-8 text-lg font-semibold">Revoking access and deleting data</h2>
      <p className="mt-2">Access can be revoked at any time at <a className="underline" href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>. A team administrator can disconnect an account inside the tool, which deletes its token and the report data collected from it.</p>

      <h2 className="mt-8 text-lg font-semibold">Contact</h2>
      <p className="mt-2">Questions about this policy can be sent to the team administrator who invited you to the tool.</p>
    </main>
  );
}
