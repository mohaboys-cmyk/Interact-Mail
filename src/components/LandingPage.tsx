import React, { useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Copy,
  Check,
  KeyRound,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  Terminal,
  WifiOff,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface LandingPageProps {
  onSignIn: () => Promise<void>;
  signingIn: boolean;
  authError: string;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const DOCKER_COMPOSE_SNIPPET = `services:
  interact-mail:
    image: ghcr.io/interact-mail/server:2.4
    ports:
      - "443:8443"
      - "993:993"
      - "587:587"
    environment:
      - ZERO_KNOWLEDGE_STORAGE=true
      - SMTP_TLS_POLICY=strict
    volumes:
      - ./vault:/var/lib/interact/vault`;

export const LandingPage: React.FC<LandingPageProps> = ({
  onSignIn,
  signingIn,
  authError,
  theme,
  onToggleTheme,
}) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [vaultImgFailed, setVaultImgFailed] = useState(false);
  const [copiedCompose, setCopiedCompose] = useState(false);

  const handleCopyCompose = () => {
    void navigator.clipboard.writeText(DOCKER_COMPOSE_SNIPPET);
    setCopiedCompose(true);
    setTimeout(() => setCopiedCompose(false), 1800);
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] dark:bg-[#0D1016] text-slate-900 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#F6F8FC]/90 dark:bg-[#0D1016]/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            Interact Mail
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#security" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Security
            </a>
            <a href="#workspace" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Workspace
            </a>
            <a href="#compliance" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Compliance
            </a>
            <a href="#developers" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Developers
            </a>
          </nav>

          <button
            type="button"
            onClick={() => void onSignIn()}
            disabled={signingIn}
            className="px-4 py-2 text-xs font-semibold rounded-full bg-[#0B57D0] dark:bg-sky-600 text-white hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {signingIn ? 'Signing in...' : 'Sign In'}
          </button>
        </div>
      </header>

      <main id="top" className="max-w-[1200px] mx-auto px-6">
        {/* Hero Split */}
        <section className="py-16 lg:py-24 grid lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-medium text-[#0B57D0] dark:text-sky-400">
              Personal Email Provider · Priority Inbox · End-to-End Encrypted
            </p>
            <h1 className="mt-4 font-display text-4xl sm:text-5xl font-bold tracking-tight leading-[1.1] text-slate-900 dark:text-slate-50 [text-wrap:balance]">
              Create your email account and manage mail effortlessly.
            </h1>
            <p className="mt-5 text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-[54ch]">
              Claim a personal <span className="font-mono text-sm text-slate-800 dark:text-slate-200">@interact.mail</span> address to send and receive messages inside a familiar Priority Inbox with Primary, Social, and Promotions tabs, offline support, calendar, contacts, and private browser-side encryption.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void onSignIn()}
                disabled={signingIn}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0B57D0] dark:bg-sky-600 text-white text-sm font-semibold hover:opacity-95 transition-opacity whitespace-nowrap disabled:opacity-60"
              >
                <span>{signingIn ? 'Connecting Account...' : 'Create @interact.mail Account'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <PWAInstallButton />
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label="Toggle color theme"
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
              </button>
            </div>

            {authError && (
              <p className="mt-4 text-sm text-red-700 dark:text-red-400" role="alert">
                {authError}
              </p>
            )}

            <p className="mt-6 text-xs text-slate-500 dark:text-slate-400">
              Sign in securely with Google to claim your mailbox · Browser keys generated locally · Zero ad tracking
            </p>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[300px] lg:min-h-[400px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
              {!heroImgFailed ? (
                <img
                  src="/src/assets/images/hero_interact_mail_1798618899969.jpg"
                  alt="Calm minimalist desk workspace running Interact Mail"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center">
                  <Lock className="w-10 h-10 text-[#0F4C81] dark:text-sky-400" />
                  <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-200">
                    End-to-End Encrypted Workspace
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Full-width 4-column architecture strip */}
        <section className="py-8 border-y border-slate-200 dark:border-slate-800 grid grid-cols-2 lg:grid-cols-4 gap-8">
          <div>
            <p className="font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">RSA-2048</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Plus AES-GCM-256 hybrid encryption</p>
          </div>
          <div>
            <p className="font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">Offline</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Multi-tab IndexedDB sync &amp; PWA install</p>
          </div>
          <div>
            <p className="font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">SOC 2 · GDPR</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">HIPAA readiness &amp; public audits</p>
          </div>
          <div>
            <p className="font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">24/7 SLA</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Priority enterprise technical support</p>
          </div>
        </section>

        {/* Security & Zero-Knowledge */}
        <section id="security" className="py-20 grid lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-5">
            <div className="aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
              {!vaultImgFailed ? (
                <img
                  src="/src/assets/images/security_vault_visual_1798618899416.jpg"
                  alt="Titanium and glass prism symbolizing zero-knowledge encryption"
                  referrerPolicy="no-referrer"
                  onError={() => setVaultImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <KeyRound className="w-10 h-10 text-[#0F4C81] dark:text-sky-400" />
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-6">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Zero-Knowledge Architecture</p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 [text-wrap:balance]">
                Keys generated on your device, never handed over.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                Every message sent between Interact Mail accounts is encrypted inside your browser before transmission using the recipient&apos;s verified public key. Only the holder of the matching private key can decrypt the message body.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-6 pt-4 border-t border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Verified Key Fingerprints</h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Inspect SHA-256 fingerprints for every contact and rotate keys anytime from your Security Vault.
                </p>
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Encrypted Daily Backups</h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Export password-protected PBKDF2-SHA256 + AES-GCM snapshots whenever you need portable archives.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Workspace Features */}
        <section id="workspace" className="py-16 border-t border-slate-200 dark:border-slate-800">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Unified Suite</p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Everything required for daily correspondence.
            </h2>
          </div>

          <div className="mt-10 grid md:grid-cols-3 gap-x-8 gap-y-10">
            <div className="space-y-2">
              <Lock className="w-5 h-5 text-[#0F4C81] dark:text-sky-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Smart Inbox &amp; Filtering</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Clean reading pane, rule-based auto-labeling, live client-side search, file attachments, and push notifications for incoming mail.
              </p>
            </div>
            <div className="space-y-2">
              <Calendar className="w-5 h-5 text-[#0F4C81] dark:text-sky-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Calendar &amp; Contacts</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Built-in monthly calendar, agenda view, and encrypted address book linking verified key fingerprints directly to compose autocomplete.
              </p>
            </div>
            <div className="space-y-2">
              <WifiOff className="w-5 h-5 text-[#0F4C81] dark:text-sky-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Offline &amp; Third-Party Clients</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Read cached messages without a connection, export RFC 5322 <span className="font-mono text-xs">.eml</span> files, and use bridge guides for Thunderbird, Outlook, and Apple Mail.
              </p>
            </div>
          </div>
        </section>

        {/* Compliance & Enterprise */}
        <section id="compliance" className="py-16 border-t border-slate-200 dark:border-slate-800 grid lg:grid-cols-12 gap-10">
          <div className="lg:col-span-5">
            <ShieldCheck className="w-5 h-5 text-[#0F4C81] dark:text-sky-400" />
            <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Enterprise governance &amp; public audits.
            </h2>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Manage custom domains with DKIM, SPF, and DMARC records, configure SAML 2.0 / OIDC SSO, and enforce role-based access control across Owner, Admin, Auditor, Member, and Guest roles.
            </p>
          </div>
          <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#111827] divide-y divide-slate-200 dark:divide-slate-800">
            {[
              { name: 'GDPR Data Sovereignty', detail: 'Data minimization, portable export, right to erasure', status: 'Ready' },
              { name: 'HIPAA Security Controls', detail: 'Zero-knowledge storage, audit trail, BAA template', status: 'Ready' },
              { name: 'SOC 2 Type II Readiness', detail: 'Continuous access review, key rotation, strict RBAC', status: 'In Review' },
              { name: 'Third-Party Crypto Audit', detail: 'Independent review of RSA-OAEP & AES-GCM pipeline', status: 'Published' },
            ].map((row) => (
              <div key={row.name} className="px-5 py-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{row.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{row.detail}</p>
                </div>
                <span className="text-xs font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
                  {row.status}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Developers & Self-Hosting */}
        <section id="developers" className="py-16 border-t border-slate-200 dark:border-slate-800 grid lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5">
            <Terminal className="w-5 h-5 text-[#0F4C81] dark:text-sky-400" />
            <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Open source &amp; self-hosting ready.
            </h2>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Inspect every line of client-side cryptography, integrate transactional mail via REST APIs and hashed keys, or deploy the container stack on your own infrastructure.
            </p>
          </div>
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900 text-slate-100 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between">
              <span className="font-mono text-xs text-slate-400">docker-compose.yml</span>
              <button
                type="button"
                onClick={handleCopyCompose}
                className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white transition-colors"
              >
                {copiedCompose ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCompose ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="p-4 text-xs font-mono leading-relaxed overflow-x-auto text-slate-200">
              <code>{DOCKER_COMPOSE_SNIPPET}</code>
            </pre>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 py-8 mt-8">
        <div className="max-w-[1200px] mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <p>© {new Date().getFullYear()} Interact Mail · Open-source encrypted communications</p>
          <p>GDPR · HIPAA Ready · SOC 2 Type II · TLS 1.3</p>
        </div>
      </footer>
    </div>
  );
};
