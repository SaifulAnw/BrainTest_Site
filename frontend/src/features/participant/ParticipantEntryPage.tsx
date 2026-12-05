import { FormEvent, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { startParticipantSession } from '../../lib/participant-api';
import { saveAttemptSession } from '../../lib/participant-session';

export function ParticipantEntryPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [accessToken, setAccessToken] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [participantCode, setParticipantCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(() =>
    searchParams.get('reason') === 'session-expired'
      ? 'Sesi Anda telah berakhir. Silakan masukkan kembali access token untuk memulai sesi baru.'
      : null,
  );
  const [participantCodeRequired, setParticipantCodeRequired] = useState(false);
  const [emailRequired, setEmailRequired] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!accessToken.trim() || !fullName.trim()) {
      setErrorMsg('Access token dan nama lengkap wajib diisi.');
      return;
    }

    setLoading(true);
    try {
      const data = await startParticipantSession({
        access_token: accessToken.trim(),
        full_name: fullName.trim(),
        email: email.trim() || null,
        participant_code: participantCode.trim() || null,
      });

      let sessionPersistenceWarning: string | null = null;
      if (data.session_token) {
        try {
          saveAttemptSession(
            data.attempt.id,
            data.session_token,
            data.attempt,
            data.questions,
          );
        } catch {
          sessionPersistenceWarning =
            'Sesi tetap dapat digunakan di halaman ini, tetapi refresh halaman mungkin tidak dapat melanjutkan attempt.';
        }
      }

      navigate(`/participant/attempts/${data.attempt.id}`, {
        state: {
          attempt: data.attempt,
          questions: data.questions,
          resumed: data.resumed,
          sessionToken: data.session_token,
          sessionPersistenceWarning,
        },
      });
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { error?: { message?: string }; detail?: string } } })?.response?.data?.error
          ?.message ||
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        'Gagal memulai sesi ujian.';
      if (detail.toLowerCase().includes('participant id is required')) {
        setParticipantCodeRequired(true);
      }
      if (detail.toLowerCase().includes('email is required')) {
        setEmailRequired(true);
      }
      setErrorMsg(detail);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="participant-entry-page min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <span className="inline-flex items-center rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600">
            BrainTest · Participant Entry
          </span>
          <h1 className="mt-3 text-xl font-semibold tracking-tight text-slate-950">
            Masuk Sesi Assessment
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Masukkan access token yang diberikan admin beserta identitas peserta.
          </p>
        </div>

        <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="access-token" className="mb-1.5 block text-sm font-medium text-slate-900">
                Access token <span className="text-red-600">*</span>
              </label>
              <input
                id="access-token"
                type="text"
                placeholder="Tempel token akses dari admin"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
                required
              />
              <p className="mt-1 text-xs text-slate-500">
                Token dibuat oleh admin pada assessment berstatus published.
              </p>
            </div>

            <div>
              <label htmlFor="full-name" className="mb-1.5 block text-sm font-medium text-slate-900">
                Nama lengkap <span className="text-red-600">*</span>
              </label>
              <input
                id="full-name"
                type="text"
                placeholder="Contoh: Budi Santoso"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
                required
              />
            </div>

            <div>
              <label htmlFor="participant-email" className="mb-1.5 block text-sm font-medium text-slate-900">
                Email{emailRequired && <span className="text-red-600"> *</span>}
              </label>
              <input
                id="participant-email"
                type="email"
                placeholder="nama@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required={emailRequired}
                className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="participant-code" className="block text-sm font-medium text-slate-900">
                  Participant ID
                </label>
                <span
                  className={`text-xs font-medium ${
                    participantCodeRequired ? 'text-amber-700' : 'text-slate-500'
                  }`}
                >
                  {participantCodeRequired ? 'Required' : 'Optional'}
                </span>
              </div>
              <input
                id="participant-code"
                type="text"
                placeholder="Nomor Induk Mahasiswa / Kode Peserta"
                value={participantCode}
                onChange={(e) => setParticipantCode(e.target.value)}
                required={participantCodeRequired}
                className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
              />
              <p className="mt-1 text-xs text-slate-500">
                Diisi jika assessment mengaktifkan opsi require participant ID.
              </p>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="h-10 w-full rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? 'Starting session...' : 'Mulai sesi'}
            </button>
          </form>
        </section>

        <p className="text-center text-xs text-slate-500">
          Session credential disimpan otomatis di browser untuk kebutuhan resume attempt.
        </p>
      </div>
    </div>
  );
}