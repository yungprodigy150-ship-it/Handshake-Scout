import { useState } from 'react';
import { ArrowRight, Globe, ShieldCheck, Terminal } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase';

export function AuthGate() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090B10] text-slate-100 flex items-center justify-center p-4 sm:p-8">
      <div className="max-w-4xl w-full grid grid-cols-1 lg:grid-cols-12 bg-[#11151E] border border-slate-800/80 rounded-2xl overflow-hidden">
        <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between gap-8 border-b lg:border-b-0 lg:border-r border-slate-800/80">
          <div className="space-y-6">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl overflow-hidden border border-slate-700/80 bg-[#090B10] shrink-0">
                <img
                  src="/src/assets/images/scout_emblem_1795769470422.jpg"
                  alt="Handshake Scout Emblem"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-white">Handshake Scout</h1>
                <p className="text-sm text-slate-400">Autonomous AI Growth &amp; Internet Operations</p>
              </div>
            </div>

            <p className="text-base text-slate-300 leading-relaxed max-w-xl">
              An independent digital organization built to research markets, operate live Chromium sessions, discover
              qualified prospects, manage authorized channels, and execute zero-budget growth operations.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="p-4 rounded-xl bg-[#0D1118] border border-slate-800/70 space-y-2">
                <Terminal className="w-4 h-4 text-blue-400" />
                <div className="text-sm font-medium text-slate-100">Autonomy Engine</div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Decomposes directives across 10 specialized agents with persistent task recovery.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-[#0D1118] border border-slate-800/70 space-y-2">
                <Globe className="w-4 h-4 text-blue-400" />
                <div className="text-sm font-medium text-slate-100">Live Chromium</div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Real Playwright browser execution with multi-tab control and DOM extraction.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-[#0D1118] border border-slate-800/70 space-y-2">
                <ShieldCheck className="w-4 h-4 text-blue-400" />
                <div className="text-sm font-medium text-slate-100">Zero-Budget Guard</div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Prioritizes free-tier and open-source tools with mandatory operator approvals.
                </p>
              </div>
            </div>
          </div>

          <div className="text-xs text-slate-500">
            Separate growth organization supporting Handshake and future promoted products.
          </div>
        </div>

        <div className="lg:col-span-5 p-6 sm:p-10 flex flex-col justify-center bg-[#0D1118] gap-6">
          <div className="space-y-2">
            <h2 className="text-xl font-semibold text-white">Operator Authentication</h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Sign in with your verified Google account to access your isolated Firestore memory, live browser context,
              and autonomous execution console.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-800/60 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={handleSignIn}
            disabled={loading}
            className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>{loading ? 'Authenticating...' : 'Continue with Google'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <p className="text-xs text-slate-500 leading-relaxed">
            All API credentials stay strictly on the server. Consequential actions require your explicit approval.
          </p>
        </div>
      </div>
    </div>
  );
}
