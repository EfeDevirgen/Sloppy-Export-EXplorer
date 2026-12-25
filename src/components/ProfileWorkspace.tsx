import { useState } from 'react';
import { Check, CheckCircle2, Copy, Download, User } from 'lucide-react';
import type { InstagramProfile } from '../types/archive';
import { copyTextToClipboard, triggerBlobDownload } from '../utils/clipboardAndDownload';

interface ProfileWorkspaceProps {
  profile: InstagramProfile;
  restoredFields: Record<string, boolean>;
  onToggleFieldRestored: (fieldKey: string) => void;
}

export function ProfileWorkspace({
  profile,
  restoredFields,
  onToggleFieldRestored,
}: ProfileWorkspaceProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fields = [
    { key: 'username', label: 'Username', value: profile.username, multiline: false },
    { key: 'fullName', label: 'Display Name', value: profile.fullName, multiline: false },
    { key: 'bio', label: 'Bio', value: profile.bio, multiline: true },
    { key: 'website', label: 'Website Link', value: profile.website, multiline: false },
    { key: 'email', label: 'Contact Email', value: profile.email, multiline: false },
    { key: 'phoneNumber', label: 'Phone Number', value: profile.phoneNumber, multiline: false },
    { key: 'dateOfBirth', label: 'Date of Birth', value: profile.dateOfBirth, multiline: false },
    { key: 'gender', label: 'Gender', value: profile.gender, multiline: false },
    { key: 'privateAccount', label: 'Private Account', value: profile.privateAccount || '', multiline: false },
    ...(profile.extraFields || []).map((f, idx) => ({
      key: `extra_${idx}_${f.label}`,
      label: f.label,
      value: f.value,
      multiline: f.value.includes('\n'),
    })),
  ].filter((f) => f.value && f.value.trim().length > 0);

  const handleCopy = async (key: string, value: string) => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    }
  };

  const handleCopyAllProfile = async () => {
    const text = fields.map((f) => `${f.label}:\n${f.value}`).join('\n\n');
    await handleCopy('all_profile', text);
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-7 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Profile & Bio
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Copy your account identity fields one by one onto your new Instagram profile.
          </p>
        </div>

        {fields.length > 0 && (
          <button
            type="button"
            onClick={handleCopyAllProfile}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors whitespace-nowrap"
          >
            {copiedKey === 'all_profile' ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Copied Profile Sheet</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span>Copy All Fields</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Profile Photo & Identity Header */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
        <div className="flex items-center gap-4 min-w-0">
          <div className="h-16 w-16 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center">
            {profile.profilePhoto?.objectUrl ? (
              <img
                src={profile.profilePhoto.objectUrl}
                alt={profile.username || 'Profile photo'}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <User className="h-7 w-7 text-slate-400 dark:text-slate-500" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              {profile.fullName || profile.username || 'Instagram Account'}
            </h2>
            {profile.username && (
              <p className="text-sm text-slate-500 dark:text-slate-400 font-mono truncate">
                @{profile.username}
              </p>
            )}
          </div>
        </div>

        {profile.profilePhoto?.blob && (
          <button
            type="button"
            onClick={() =>
              triggerBlobDownload(
                profile.profilePhoto!.blob!,
                profile.profilePhoto!.fileName || 'profile_photo.jpg'
              )
            }
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download Profile Photo</span>
          </button>
        )}
      </section>

      {/* Copyable fields */}
      {fields.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2 max-w-xl mx-auto">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No personal information file found in this ZIP
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Meta only includes bio, name, and website details when "Personal information" is
            selected in Meta Accounts Center → Download your information. You can inspect all files
            inside your ZIP under Import & Activity → ZIP Files.
          </p>
        </div>
      ) : (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
          {fields.map((field) => {
            const isRestored = Boolean(restoredFields[field.key]);
            return (
              <div
                key={field.key}
                className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {field.label}
                  </div>
                  <div
                    className={`text-sm text-slate-900 dark:text-slate-100 select-all ${
                      field.multiline ? 'whitespace-pre-wrap leading-relaxed' : 'font-medium'
                    }`}
                  >
                    {field.value}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopy(field.key, field.value)}
                    aria-label={`Copy ${field.label}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors whitespace-nowrap"
                  >
                    {copiedKey === field.key ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleFieldRestored(field.key)}
                    aria-label={`Mark ${field.label} as restored`}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      isRestored
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isRestored ? 'Restored' : 'Done'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
