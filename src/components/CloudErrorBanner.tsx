import { AlertTriangle, RefreshCw, X } from 'lucide-react';
import { type ParsedCloudError } from '../services/firebase';

interface CloudErrorBannerProps {
  error: ParsedCloudError;
  onRetry?: () => void;
  onDismiss?: () => void;
  retrying?: boolean;
}

export function CloudErrorBanner({
  error,
  onRetry,
  onDismiss,
  retrying = false,
}: CloudErrorBannerProps) {
  return (
    <div
      role="alert"
      className="bg-red-50 border-b border-red-200 px-5 py-2.5 flex items-start sm:items-center justify-between gap-4 shrink-0"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
        <div className="min-w-0 text-xs leading-snug text-red-800">
          <span className="font-semibold text-red-900">{error.title}:</span>{' '}
          <span>{error.message}</span>
          {error.detail && (
            <span className="block font-mono text-[11px] text-red-700/90 truncate mt-0.5">
              {error.detail}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-900 bg-white border border-red-200 rounded-md hover:bg-red-100/60 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${retrying ? 'animate-spin' : ''}`} />
            Retry
          </button>
        )}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss error banner"
            className="p-1 text-red-500 hover:text-red-800 hover:bg-red-100/70 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
