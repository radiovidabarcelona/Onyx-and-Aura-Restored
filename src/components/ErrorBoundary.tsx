import { Component, ErrorInfo, ReactNode } from 'react';
import { Download, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { ThemeMode } from '../types';
import { StorageBackendKind, StorageHealth } from '../domain/storage';
import {
  emergencyDeleteLocalDatabase,
  exportQuarantinedEntriesFromDefaultDb,
  getActiveStorageStatus,
} from '../infrastructure/storage/indexedDbAdapter';

export interface ErrorBoundaryProps {
  children: ReactNode;
  level?: 'root' | 'section';
  sectionName?: string;
  theme?: ThemeMode;
  storageBackend?: StorageBackendKind;
  storageHealth?: StorageHealth;
  onReset?: () => void;
  onEmergencyReset?: () => Promise<void> | void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  isWiping: boolean;
  quarantineStatus?: string;
}

/**
 * Multi-level React Error Boundary for Onyx-Aura / Nailix.
 * - level="root": Protects the entire tree, dynamically reflects actual storage engine/health
 *   (IndexedDB vs Degraded vs Memory Only, L-01), offers emergency reset (L-06),
 *   and allows exporting quarantined raw records before wiping (N-03).
 * - level="section": Isolates [SIM] or heavy sections cleanly.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    isWiping: false,
  };

  public static getDerivedStateFromError(): { hasError: boolean } {
    return {
      hasError: true,
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error(
      `[ErrorBoundary:${this.props.level || 'section'}${
        this.props.sectionName ? `:${this.props.sectionName}` : ''
      }]`,
      error,
      errorInfo.componentStack
    );
  }

  private handleReset = (): void => {
    this.setState({ hasError: false });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  private handleFullReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  private handleExportQuarantine = (): void => {
    const run = async () => {
      const dump = await exportQuarantinedEntriesFromDefaultDb();
      if (!dump || Object.keys(dump).length === 0) {
        this.setState({ quarantineStatus: 'Записей в карантине не найдено.' });
        return;
      }
      const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nailix-quarantine-${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      this.setState({ quarantineStatus: 'Архив карантина выгружен (.json).' });
    };
    void run().catch(() => {
      this.setState({ quarantineStatus: 'Не удалось выгрузить карантин.' });
    });
  };

  private handleEmergencyWipe = (): void => {
    this.setState({ isWiping: true });
    const exec = async () => {
      try {
        if (this.props.onEmergencyReset) {
          await this.props.onEmergencyReset();
        } else {
          await emergencyDeleteLocalDatabase();
        }
      } finally {
        if (typeof window !== 'undefined') {
          window.location.reload();
        }
      }
    };
    void exec().catch(() => {
      this.setState({ isWiping: false });
    });
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { level = 'section', sectionName, theme = 'dark' } = this.props;
    const isDark = theme === 'dark';

    const activeStatus = getActiveStorageStatus();
    const backend = this.props.storageBackend ?? activeStatus.backend;
    const health = this.props.storageHealth ?? activeStatus.health;

    if (level === 'root') {
      const storageNote =
        backend === 'memory' || health === 'memory_only'
          ? 'Локальное хранилище сейчас работает во временном режиме памяти (данные этой вкладки не записаны на диск).'
          : health === 'degraded'
            ? 'База IndexedDB работает с частичным сбоем записи: часть недавних изменений может оставаться только в памяти этой вкладки.'
            : 'Ваши локальные данные (записи, отзывы, чат, избранное и точки карты) находятся в базе IndexedDB этого браузера.';

      return (
        <div
          className={`min-h-screen flex items-center justify-center p-6 ${
            isDark ? 'dark bg-[#111110] text-[#f5f3ef]' : 'bg-[#faf9f7] text-[#1c1917]'
          }`}
        >
          <div className="max-w-lg w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] p-8 text-center shadow-sm">
            <div className="mx-auto mb-5 w-12 h-12 rounded-xl flex items-center justify-center border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--accent)]">
              <ShieldAlert className="w-6 h-6" />
            </div>

            <h1 className="font-display text-2xl font-medium tracking-tight mb-2">
              Салон временно на паузе
            </h1>
            <p className="text-sm leading-relaxed mb-6 text-[var(--text-secondary)]">
              Возникла непредвиденная ошибка интерфейса. {storageNote}
            </p>

            {this.state.quarantineStatus && (
              <p className="text-xs font-mono text-[var(--warning)] mb-3">
                {this.state.quarantineStatus}
              </p>
            )}

            <div className="flex flex-col sm:flex-row flex-wrap gap-2.5 justify-center">
              <button
                type="button"
                onClick={this.handleReset}
                className="editorial-btn-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Попробовать восстановить
              </button>
              <button
                type="button"
                onClick={this.handleFullReload}
                className="editorial-btn-secondary inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium cursor-pointer"
              >
                Обновить страницу
              </button>
              <button
                type="button"
                onClick={this.handleExportQuarantine}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium border border-[var(--border-strong)] bg-[var(--surface-muted)] text-[var(--text)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Экспорт карантина (.json)
              </button>
              <button
                type="button"
                disabled={this.state.isWiping}
                onClick={this.handleEmergencyWipe}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium border border-red-600/35 bg-red-500/10 text-[var(--danger)] hover:bg-red-500/15 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                {this.state.isWiping ? 'Очищаем...' : 'Сбросить локальные данные'}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div
        role="alert"
        className={`max-w-3xl mx-auto my-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] p-6 text-center transition-colors ${
          isDark ? 'dark' : ''
        }`}
      >
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-lg flex items-center justify-center border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--accent)]">
            <ShieldAlert className="w-5 h-5" />
          </div>

          <div>
            <h2 className="font-display text-lg font-medium">
              {sectionName
                ? `Секция «${sectionName}» отдохнёт пару секунд`
                : 'Секция временно недоступна'}
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-[var(--text-secondary)]">
              Произошёл локальный сбой в этом модуле. Остальные разделы салона продолжают работать в
              штатном режиме.
            </p>
          </div>

          <button
            type="button"
            onClick={this.handleReset}
            className="editorial-btn-secondary mt-1 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Перезагрузить секцию
          </button>
        </div>
      </div>
    );
  }
}
