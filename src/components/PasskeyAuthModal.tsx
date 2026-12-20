import React, { useState, useEffect } from 'react';
import {
  X,
  KeyRound,
  ShieldCheck,
  Fingerprint,
  LogOut,
  Trash2,
  AlertTriangle,
  UserCheck,
} from 'lucide-react';
import {
  IdentitySession,
  PasskeyCredentialRecord,
  WebAuthnCapabilityReport,
} from '../domain/identity';
import { ThemeMode, UserRole } from '../types';
import { CornerFlourish } from './OrnamentalFlourish';

interface PasskeyAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  session: IdentitySession;
  passkeys: PasskeyCredentialRecord[];
  capabilities: WebAuthnCapabilityReport;
  isBusy: boolean;
  authError: string | null;
  currentRole: UserRole;
  theme?: ThemeMode;
  onRegisterPasskey: (
    displayName: string,
    role: UserRole,
    masterInviteCode?: string
  ) => Promise<void> | void;
  onSignInWithPasskey: () => Promise<void> | void;
  onCreateDemoFallback: (displayName: string, role: UserRole) => Promise<void> | void;
  onSignInDemoFallback?: (credentialId?: string) => Promise<void> | void;
  onSignOut: () => Promise<void> | void;
  onRevokePasskey: (credentialId: string) => Promise<void> | void;
}

const PasskeyAuthModalContent: React.FC<Omit<PasskeyAuthModalProps, 'isOpen'>> = ({
  onClose,
  session,
  passkeys,
  capabilities,
  isBusy,
  authError,
  currentRole,
  onRegisterPasskey,
  onSignInWithPasskey,
  onCreateDemoFallback,
  onSignInDemoFallback,
  onSignOut,
  onRevokePasskey,
}) => {
  const [displayName, setDisplayName] = useState<string>(
    currentRole === 'master' ? 'Elena Vasiliev' : 'Marina Sol'
  );
  const [selectedRole, setSelectedRole] = useState<UserRole>(currentRole);
  const [masterInviteCode, setMasterInviteCode] = useState<string>('');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const simPasskeys = passkeys.filter((p) => p.isSimulatedFallback);

  const handleSubmitCreate = (e: React.FormEvent) => {
    e.preventDefault();
    void onRegisterPasskey(displayName, selectedRole, masterInviteCode.trim() || undefined);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="passkey-modal-title"
    >
      <button
        type="button"
        aria-label="Закрыть окно Passkey"
        onClick={onClose}
        className="absolute inset-0 w-full h-full cursor-default"
      />
      <div className="relative z-10 w-full max-w-xl rounded-xl overflow-hidden border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-xl flex flex-col max-h-[92vh]">
        <CornerFlourish position="top-left" />
        <CornerFlourish position="top-right" />

        {/* Header */}
        <div className="p-5 sm:p-6 border-b border-[var(--border)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--accent)] shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="passkey-modal-title"
                className="font-display font-medium text-lg text-[var(--text)]"
              >
                Passkeys & WebAuthn{' '}
                {session.authenticated && session.verificationScope === 'server_spki_verified'
                  ? '[SERVER SPKI]'
                  : '[LOCAL_ONLY]'}
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Без паролей · приватный ключ остаётся в TPM / Enclave устройства
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer shrink-0"
            aria-label="Закрыть окно Passkey"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
          {/* Honesty Notice */}
          <div className="p-3.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-xs text-[var(--text-secondary)] flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-[var(--success)]" />
            <div className="space-y-1">
              <p className="font-medium text-[var(--text)]">
                {capabilities.isSupported
                  ? capabilities.platformAuthenticatorAvailable
                    ? 'WebAuthn поддерживается этим устройством (биометрия / аппаратный ключ готовы).'
                    : 'WebAuthn API доступен (внешний ключ безопасности / системный Passkey + discoverable lookup).'
                  : `WebAuthn ограничен средой: ${capabilities.reason || 'недоступен в текущей песочнице.'}`}
              </p>
              <p className="text-[11px]">
                Сервер <span className="font-mono">/api/auth/webauthn/*</span> выдаёт одноразовый
                challenge с TTL и при наличии зарегистрированного SPKI-ключа подтверждает
                криптоподпись + <span className="font-mono">HttpOnly</span> сессию (иначе остаётся
                честный режим <span className="font-mono font-semibold">LOCAL_ONLY</span>).
              </p>
            </div>
          </div>

          {/* Active Session Banner */}
          {session.authenticated && (
            <div
              className={`p-4 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                session.authMethod === 'demo_passkey_sim'
                  ? 'bg-red-500/5 border-red-500/35'
                  : session.authMethod === 'webauthn_presence_only'
                    ? 'bg-amber-500/5 border-amber-500/35'
                    : 'bg-emerald-500/5 border-emerald-500/35'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <UserCheck className="w-5 h-5 text-[var(--success)] shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-display font-medium text-base text-[var(--text)]">
                      {session.displayName ?? 'Guest'}
                    </span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--surface-muted)] text-[var(--text-secondary)] uppercase">
                      Роль: {session.role}
                    </span>
                    {session.verificationScope === 'server_spki_verified' &&
                      session.authMethod !== 'demo_passkey_sim' && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-[var(--success)] border border-emerald-500/35 font-semibold">
                          SERVER SPKI + HTTPONLY
                        </span>
                      )}
                    {session.authMethod === 'demo_passkey_sim' && (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-red-500/15 text-[var(--danger)] border border-red-500/35 font-semibold">
                        [SIM] DEMO PREVIEW
                      </span>
                    )}
                    {session.authMethod === 'webauthn_presence_only' && (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-[var(--warning)] border border-amber-500/35 font-semibold">
                        PRESENCE ONLY · NO SPKI
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5 break-words">
                    ID: {session.credentialId?.slice(0, 18)}... · Scope: {session.verificationScope}{' '}
                    · TTL до:{' '}
                    {session.expiresAt ? new Date(session.expiresAt).toLocaleTimeString() : '—'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onSignOut()}
                className="editorial-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium cursor-pointer self-start sm:self-center disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Выйти</span>
              </button>
            </div>
          )}

          {/* Error Feedback */}
          {authError && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/35 text-xs text-[var(--danger)] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          {/* Create Passkey Form */}
          <form onSubmit={handleSubmitCreate} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="passkey-display-name"
                  className="block text-[11px] font-medium mb-1 text-[var(--text-secondary)]"
                >
                  Имя профиля (Passkey label)
                </label>
                <input
                  id="passkey-display-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={48}
                  required
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div>
                <label
                  htmlFor="passkey-demo-role"
                  className="block text-[11px] font-medium mb-1 text-[var(--text-secondary)]"
                >
                  Превью-роль (UI)
                </label>
                <select
                  id="passkey-demo-role"
                  value={selectedRole}
                  onChange={(e) => setSelectedRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                >
                  <option value="client">Клиент</option>
                  <option value="master">Мастер (нужен инвайт)</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="passkey-master-invite"
                className="block text-[11px] font-medium mb-1 text-[var(--text-secondary)]"
              >
                Одноразовый инвайт-код мастера (опционально, назначается сервером)
              </label>
              <input
                id="passkey-master-invite"
                type="password"
                value={masterInviteCode}
                onChange={(e) => setMasterInviteCode(e.target.value)}
                maxLength={64}
                placeholder="Оставьте пустым для роли client"
                autoComplete="off"
                className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="submit"
                disabled={isBusy || !capabilities.isSupported}
                className="editorial-btn-primary text-xs py-2.5 px-4 inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Fingerprint className="w-4 h-4" />
                <span>{isBusy ? 'Запрос устройства...' : 'Создать WebAuthn Passkey'}</span>
              </button>

              {capabilities.isSupported && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onSignInWithPasskey()}
                  className="editorial-btn-secondary px-4 py-2.5 text-xs font-medium inline-flex items-center gap-2 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Проверить Passkey</span>
                </button>
              )}

              {simPasskeys.length > 0 && onSignInDemoFallback && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onSignInDemoFallback(simPasskeys[0].id)}
                  className="px-3.5 py-2.5 rounded-lg text-xs font-mono border border-amber-500/35 bg-amber-500/10 text-[var(--warning)] hover:bg-amber-500/15 transition-colors cursor-pointer"
                >
                  Войти с [SIM] ключом
                </button>
              )}

              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onCreateDemoFallback(displayName, selectedRole)}
                className="px-3.5 py-2.5 rounded-lg text-xs font-mono border border-red-500/35 bg-red-500/10 text-[var(--danger)] hover:bg-red-500/15 transition-colors cursor-pointer"
              >
                [SIM] Новый демо-ключ
              </button>
            </div>
          </form>

          {/* Registered Credentials Registry */}
          <div className="space-y-2 pt-3 border-t border-[var(--border)]">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              Публичные ключи в локальном реестре ({passkeys.length})
            </h3>

            {passkeys.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] py-2">
                Локальный реестр IndexedDB пуст (для уже созданного аппаратного ключа сработает
                discoverable lookup).
              </p>
            ) : (
              <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                {passkeys.map((pk) => (
                  <div
                    key={pk.id}
                    className="p-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-[var(--text)] truncate">
                          {pk.displayName}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] uppercase">
                          demo:{pk.role}
                        </span>
                        {pk.isSimulatedFallback && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-red-500/10 text-[var(--danger)] border border-red-500/35">
                            [SIM]
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] font-mono text-[var(--text-muted)] truncate mt-0.5">
                        Credential: {pk.id.slice(0, 22)}... · RP: {pk.rpId} · Counter:{' '}
                        {pk.signCount ?? 0}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void onRevokePasskey(pk.id)}
                      className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-red-500/10 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                      title="Удалить ключ из реестра"
                      aria-label={`Удалить ключ ${pk.displayName}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const PasskeyAuthModal: React.FC<PasskeyAuthModalProps> = ({ isOpen, ...rest }) => {
  if (!isOpen) return null;
  return <PasskeyAuthModalContent {...rest} />;
};
